
const express = require("express");
const cors = require("cors");
require("dotenv").config();
const { searchSponsors } = require("./services/tavilyservice");
const { analyzeWithGemini } = require("./services/geminiservice");
const { discoverSponsors } = require("./agent/sponsorgraph");
const { searchSponsorContact } = require("./services/hunterservice");


const app = express();

console.log(
  "Tavily API key loaded:",
  Boolean(process.env.TAVILY_API_KEY)
);

// Middleware
app.use(cors());
app.use(express.json());

// Test route
app.get("/", (req, res) => {
  res.send("SponsorScout AI Backend is running!");
});

// Health-check API
app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "SponsorScout AI backend is working!"
  });
});
// Discover potential sponsors using the AI agent
app.post("/api/sponsors/discover", async (req, res) => {
  try {
    const {
      eventName,
      description,
      category,
      location,
      audienceSize,
      audienceType,
      sponsorshipNeeds,
      budget
    } = req.body;

    // Validate required event details
    if (
      !eventName ||
      !description ||
      !category ||
      !location ||
      !audienceSize ||
      !audienceType ||
      !Array.isArray(sponsorshipNeeds) ||
      sponsorshipNeeds.length === 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide all required event details."
      });
    }

    const event = {
      eventName,
      description,
      category,
      location,
      audienceSize,
      audienceType,
      sponsorshipNeeds,
      budget: budget || "Not specified"
    };

    console.log("Starting sponsor discovery for:", eventName);

    // Run the LangGraph agent
    const sponsors = await discoverSponsors(event);

    res.status(200).json({
      success: true,
      message: "Sponsor discovery completed successfully!",
      sponsors
    });

  } catch (error) {
    console.error("Sponsor discovery failed:", error);

    res.status(500).json({
      success: false,
      message: "Unable to discover sponsors at the moment.",
      error: error.message
    });
  }
});
app.get("/api/test-search", async (req, res) => {
  try {
    const results = await searchSponsors(
      "Indian companies that sponsor college technology events"
    );

    res.json({
      success: true,
      results: results
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Tavily search failed",
      error: error.message
    });
  }
});
app.get("/api/test-gemini", async (req, res) => {
  try {
    const answer = await analyzeWithGemini(
      "In two simple sentences, explain why technology companies might sponsor college hackathons."
    );

    res.json({
      success: true,
      answer: answer
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Gemini test failed",
      error: error.message
    });
  }
});
// Test the complete SponsorScout AI agent
app.post("/api/test-agent", async (req, res) => {
  try {
    const event = req.body;

    console.log("Starting SponsorScout AI agent...");

    const sponsors = await discoverSponsors(event);

    res.json({
      success: true,
      message: "Sponsor discovery completed!",
      sponsors: sponsors
    });

  } catch (error) {
    console.error("Agent failed:", error.message);

    res.status(500).json({
      success: false,
      message: "Sponsor discovery failed.",
      error: error.message
    });
  }
});

// Look up verified sponsor contact details via Hunter
app.post("/api/contacts/lookup", async (req, res) => {
  try {
    const { companyName, website } = req.body || {};

    if (
      !companyName ||
      typeof companyName !== "string" ||
      companyName.trim().length < 2
    ) {
      return res.status(400).json({
        success: false,
        message: "Company name is required for contact lookup."
      });
    }

    const contact = await searchSponsorContact(
      companyName.trim(),
      website || null
    );

    if (!contact) {
      return res.json({
        success: true,
        contact: null,
        message: "No contact found for this company."
      });
    }

    const { resolvedWebsite, ...contactFields } = contact;

    return res.json({
      success: true,
      contact: {
        ...contactFields,
        website: website || resolvedWebsite || null
      }
    });
  } catch (error) {
    console.error("Contact lookup failed:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to look up contact details.",
      error: error.message
    });
  }
});

// Generate a personalized sponsorship email using Tavily + Gemini
app.post("/api/outreach/generate", async (req, res) => {
  try {
    const {
      companyName,
      companyCategory,
      companyWebsite,
      category,
      contactName,
      contactPosition,
      contactEmail,
      eventName,
      eventDescription,
      description,
      eventCategory,
      eventLocation,
      location,
      audienceType,
      audienceSize,
      sponsorshipNeeds,
      budget
    } = req.body || {};

    if (!companyName) {
      return res.status(400).json({
        success: false,
        message: "Company name is required."
      });
    }

    let resolvedContactName = contactName || "";
    let resolvedContactPosition = contactPosition || "";
    let resolvedContactEmail = contactEmail || "";
    let resolvedWebsite = companyWebsite || "";
    let hunterContact = null;

    if (!resolvedContactEmail || !resolvedContactName) {
      try {
        const lookedUp = await searchSponsorContact(
          companyName,
          resolvedWebsite || null
        );
        if (lookedUp) {
          hunterContact = lookedUp;
          resolvedContactName = resolvedContactName || lookedUp.contactName || "";
          resolvedContactPosition =
            resolvedContactPosition || lookedUp.contactPosition || "";
          resolvedContactEmail =
            resolvedContactEmail || lookedUp.contactEmail || "";
          resolvedWebsite = resolvedWebsite || lookedUp.resolvedWebsite || "";
        }
      } catch (lookupError) {
        console.warn(
          `Pre-generation Hunter lookup skipped for ${companyName}:`,
          lookupError.message
        );
      }
    }

    const resolvedCompanyCategory =
      companyCategory || (!eventCategory ? category : null) || "Not specified";
    const resolvedEventDescription =
      eventDescription || description || "Not provided";
    const resolvedEventCategory = eventCategory || "Not specified";
    const resolvedEventLocation = eventLocation || location || "Not provided";

    console.log("Researching sponsor:", companyName);

    // STEP 1: Tavily researches the selected company
    const research = await searchSponsors(
      `${companyName} official website products services initiatives sponsorship partnerships CSR college events`
    );

    if (!research || research.length === 0) {
      return res.status(404).json({
        success: false,
        message: "No research results found for this company."
      });
    }

    const researchText = research
      .map((item, index) => `
Source ${index + 1}:
Title: ${item.title || "Untitled"}
URL: ${item.url || "Not available"}
Information: ${item.content || "No details available"}
      `)
      .join("\n");

    // STEP 2: Gemini uses the research to write the email
    const prompt = `
You are SponsorScout, an expert sponsorship outreach assistant.

Write a professional, personalized sponsorship email using the research below.

COMPANY DETAILS:
Company: ${companyName}
Industry: ${resolvedCompanyCategory}
Website: ${resolvedWebsite || "Not specified"}
Contact person: ${resolvedContactName || "Sponsorship Team"}${resolvedContactPosition ? ` (${resolvedContactPosition})` : ""}

EVENT DETAILS:
Event name: ${eventName || "Not provided"}
Event category: ${resolvedEventCategory}
Description: ${resolvedEventDescription}
Location: ${resolvedEventLocation}
Audience: ${audienceType || "Not provided"}
Audience size: ${audienceSize || "Not provided"}
Sponsorship needs: ${
      Array.isArray(sponsorshipNeeds)
        ? sponsorshipNeeds.join(", ")
        : sponsorshipNeeds || "Not provided"
    }
Estimated budget: ${budget || "Not specified"}

TAVILY RESEARCH:
${researchText}

INSTRUCTIONS:
1. Address the email to the contact person if provided.
2. Personalize the email using relevant company information.
3. Explain why the company could be a suitable sponsor.
4. Clearly communicate the event's sponsorship opportunity.
5. Keep the tone professional, natural and persuasive.
6. Do not invent facts, statistics, partnerships or company initiatives.
7. If event details are missing, do not make them up. Use general wording.
8. Do not include fake contact details.
9. Return only the email body, without a subject line or explanations.
`;

    const generatedEmail = await analyzeWithGemini(prompt);

    res.json({
      success: true,
      message: generatedEmail.trim(),
      contact: hunterContact
        ? {
            contactName: resolvedContactName || null,
            contactEmail: resolvedContactEmail || null,
            contactPosition: resolvedContactPosition || null,
            website: resolvedWebsite || null
          }
        : null,
      research: research.map((item) => ({
        title: item.title,
        url: item.url
      }))
    });

  } catch (error) {
    console.error("Email generation failed:", error);

    res.status(500).json({
      success: false,
      message: "Unable to generate the email.",
      error: error.message
    });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`SponsorScout AI backend running at http://localhost:${PORT}`);
});
