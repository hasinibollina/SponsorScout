
const express = require("express");
const cors = require("cors");
require("dotenv").config();
const { searchSponsors } = require("./services/tavilyservice");
const { analyzeWithGemini } = require("./services/geminiservice");
const {
  discoverSponsors,
  lookupSponsorContactWithFallback,
  verifySponsorEvidence
} = require("./agent/sponsorgraph");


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

// Re-verify sponsor research evidence and sources on demand
app.post("/api/sponsors/verify", async (req, res) => {
  try {
    const { companyName, website } = req.body || {};

    if (
      !companyName ||
      typeof companyName !== "string" ||
      companyName.trim().length < 2
    ) {
      return res.status(400).json({
        success: false,
        message: "Company name is required for verification."
      });
    }

    const verification = await verifySponsorEvidence(
      companyName.trim(),
      website || null
    );

    return res.json({
      success: true,
      verification
    });
  } catch (error) {
    console.error("Sponsor verification failed:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to verify sponsor evidence right now.",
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

    const contact = await lookupSponsorContactWithFallback(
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

// Outreach volume & follow-up policy limits
const DAILY_EMAIL_MIN_TARGET = 20;
const DAILY_EMAIL_MAX_LIMIT = 40;
const MAX_FOLLOWUPS_PER_SPONSOR = 2;

app.get("/api/outreach/limits", (req, res) => {
  res.json({
    success: true,
    dailyMinTarget: DAILY_EMAIL_MIN_TARGET,
    dailyMaxLimit: DAILY_EMAIL_MAX_LIMIT,
    maxFollowUpsPerSponsor: MAX_FOLLOWUPS_PER_SPONSOR
  });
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
      verificationStatus,
      actionType,
      followUpNumber,
      previousSubject,
      previousMessage,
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

    const isFollowUp =
      actionType === "follow_up" ||
      actionType === "follow_up_1" ||
      actionType === "follow_up_2";
    const resolvedFollowUpNumber = isFollowUp
      ? Number(followUpNumber) || 1
      : 0;

    if (isFollowUp && resolvedFollowUpNumber > MAX_FOLLOWUPS_PER_SPONSOR) {
      return res.status(400).json({
        success: false,
        message: `Maximum of ${MAX_FOLLOWUPS_PER_SPONSOR} follow-ups allowed per sponsor.`
      });
    }

    let resolvedContactName = contactName || "";
    let resolvedContactPosition = contactPosition || "";
    let resolvedContactEmail = contactEmail || "";
    let resolvedWebsite = companyWebsite || "";
    let resolvedVerificationStatus = verificationStatus || "";
    let resolvedContactPageUrl = "";
    let resolvedContactProvider = "";
    let discoveredContact = null;

    if (!resolvedContactEmail || !resolvedContactName) {
      try {
        const lookedUp = await lookupSponsorContactWithFallback(
          companyName,
          resolvedWebsite || null
        );
        if (lookedUp) {
          discoveredContact = lookedUp;
          resolvedContactName = resolvedContactName || lookedUp.contactName || "";
          resolvedContactPosition =
            resolvedContactPosition || lookedUp.contactPosition || "";
          resolvedContactEmail =
            resolvedContactEmail || lookedUp.contactEmail || "";
          resolvedContactPageUrl = lookedUp.contactPageUrl || "";
          resolvedContactProvider = lookedUp.contactProvider || "";
          resolvedWebsite = resolvedWebsite || lookedUp.resolvedWebsite || "";
          resolvedVerificationStatus =
            resolvedVerificationStatus || lookedUp.verificationStatus || "";
        }
      } catch (lookupError) {
        console.warn(
          `Pre-generation contact lookup skipped for ${companyName}:`,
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

    const outreachStageInstruction = isFollowUp
      ? `This is FOLLOW-UP #${resolvedFollowUpNumber} of at most ${MAX_FOLLOWUPS_PER_SPONSOR}. Keep it concise and polite, referencing the earlier outreach${
          previousSubject ? ` ("${previousSubject}")` : ""
        }${
          previousMessage
            ? ` with brief context: "${String(previousMessage).slice(0, 300)}"`
            : ""
        }. Do not fabricate any reply or prior commitment.`
      : "This is the INITIAL outreach email.";

    // STEP 2: Gemini uses the research to write the email with strict anti-fabrication
    const prompt = `
You are SponsorScout, an expert sponsorship outreach assistant.

${outreachStageInstruction}

Write a professional, personalized sponsorship email using ONLY verified details from the company details and Tavily research below.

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

STRICT ANTI-FABRICATION & VERIFICATION RULES:
1. Address the email to the contact person if provided.
2. NEVER fabricate company details, products, initiatives, statistics, partnerships, or past sponsorship options/history.
3. Do NOT claim the company previously sponsored this event or similar events unless explicitly confirmed in TAVILY RESEARCH.
4. Do NOT present unverified or assumed sponsorship programs as fact. Keep sponsorship proposals framed as opportunities for the event.
5. If any company detail, past sponsorship reference, or fit assumption is uncertain or unverified, do NOT include it as fact in the email; instead list it inside "unverifiedFlags".
6. Keep the tone professional, concise, natural, and persuasive.
7. Return ONLY valid JSON with no markdown fences, following this exact schema:
{
  "emailBody": "Only the email body text without a subject line",
  "verifiedFactsUsed": ["Fact directly supported by TAVILY RESEARCH or COMPANY DETAILS"],
  "unverifiedFlags": ["Any unverified detail or gap that must be flagged for human review"]
}
`;

    const rawResponse = await analyzeWithGemini(prompt);
    let emailBody = rawResponse.trim();
    let verifiedFactsUsed = [];
    let unverifiedFlags = [];

    try {
      const cleaned = rawResponse
        .replace(/```json/gi, "")
        .replace(/```/g, "")
        .trim();
      const parsed = JSON.parse(cleaned);
      if (parsed && typeof parsed.emailBody === "string" && parsed.emailBody.trim()) {
        emailBody = parsed.emailBody.trim();
      }
      if (Array.isArray(parsed?.verifiedFactsUsed)) {
        verifiedFactsUsed = parsed.verifiedFactsUsed.filter(
          (item) => typeof item === "string" && item.trim()
        );
      }
      if (Array.isArray(parsed?.unverifiedFlags)) {
        unverifiedFlags = parsed.unverifiedFlags.filter(
          (item) => typeof item === "string" && item.trim()
        );
      }
    } catch {
      unverifiedFlags.push(
        "AI output did not return structured verification metadata; please review claims against the research sources."
      );
    }

    if (!resolvedWebsite) {
      unverifiedFlags.push(
        "Company official website was not verified before generation."
      );
    }
    if (!resolvedContactEmail) {
      unverifiedFlags.push(
        "No verified recipient contact email was resolved automatically."
      );
    } else if (
      resolvedVerificationStatus &&
      resolvedVerificationStatus !== "valid"
    ) {
      unverifiedFlags.push(
        `Recipient email verification status is "${resolvedVerificationStatus}" (not confirmed valid).`
      );
    }

    res.json({
      success: true,
      message: emailBody,
      verifiedFactsUsed: [...new Set(verifiedFactsUsed)],
      unverifiedFlags: [...new Set(unverifiedFlags)],
      contact: discoveredContact
        ? {
            contactName: resolvedContactName || null,
            contactEmail: resolvedContactEmail || null,
            contactPageUrl: resolvedContactPageUrl || null,
            contactPosition: resolvedContactPosition || null,
            verificationStatus: resolvedVerificationStatus || null,
            contactProvider: resolvedContactProvider || null,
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
