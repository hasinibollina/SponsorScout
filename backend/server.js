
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
const {
  createUserSupabaseClient,
  validateMeetingEligibility,
  validateMeetingInput
} = require("./services/meetingservice");
const { sendOutreachEmail } = require("./services/emailservice");
const { isHunterQuotaExhausted } = require("./services/hunterservice");
const { syncSponsorRepliesFromInbox } = require("./services/replysyncservice");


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
        hunterQuotaExhausted: isHunterQuotaExhausted(),
        message: isHunterQuotaExhausted()
          ? "Hunter API monthly quota reached (50/50) and no public email was found via Tavily."
          : "No contact found for this company."
      });
    }

    const { resolvedWebsite, ...contactFields } = contact;

    return res.json({
      success: true,
      hunterQuotaExhausted: isHunterQuotaExhausted(),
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
    const isStaleSupportEmail =
      typeof contactEmail === "string" &&
      /^(support|help|care|customercare|orders?|billing|refunds?|noreply|no-reply)@/i.test(
        contactEmail.trim()
      );
    let resolvedContactEmail = isStaleSupportEmail ? "" : contactEmail || "";
    let resolvedWebsite = companyWebsite || "";
    let resolvedVerificationStatus = isStaleSupportEmail
      ? ""
      : verificationStatus || "";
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
      // Keep generated email body intact if metadata parsing fails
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

// Schedule a sponsor meeting (enforces interested-only eligibility and ownership)
app.post("/api/meetings", async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Authorization token is required."
      });
    }

    const userClient = createUserSupabaseClient(authHeader);
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired user session."
      });
    }

    const {
      sponsorId,
      scheduledAt,
      meetingType,
      meetingLocationOrLink,
      agenda,
      agreedFactors
    } = req.body || {};

    const inputError = validateMeetingInput({
      sponsorId,
      scheduledAt,
      meetingType,
      meetingLocationOrLink,
      agenda,
      agreedFactors
    });

    if (inputError) {
      return res.status(400).json({ success: false, message: inputError });
    }

    const [{ data: profile }, { data: sponsor, error: sponsorError }] =
      await Promise.all([
        userClient
          .from("profiles")
          .select("role")
          .eq("id", authData.user.id)
          .single(),
        userClient
          .from("sponsors")
          .select("id, company_name, status, assigned_employee_id")
          .eq("id", sponsorId)
          .single()
      ]);

    if (sponsorError && sponsorError.code !== "PGRST116") {
      return res.status(400).json({
        success: false,
        message: sponsorError.message
      });
    }

    const eligibility = validateMeetingEligibility(
      sponsor,
      authData.user.id,
      profile?.role === "admin"
    );

    if (!eligibility.ok) {
      return res.status(eligibility.status).json({
        success: false,
        message: eligibility.message
      });
    }

    const { data: created, error: insertError } = await userClient
      .from("meetings")
      .insert({
        sponsor_id: sponsor.id,
        employee_id: sponsor.assigned_employee_id,
        scheduled_at: new Date(scheduledAt).toISOString(),
        meeting_type: meetingType,
        meeting_location_or_link: meetingLocationOrLink.trim(),
        agenda: agenda.trim(),
        agreed_factors:
          typeof agreedFactors === "string" && agreedFactors.trim()
            ? agreedFactors.trim()
            : null,
        status: "upcoming",
        created_by: authData.user.id
      })
      .select("*")
      .single();

    if (insertError) {
      return res.status(400).json({
        success: false,
        message: insertError.message
      });
    }

    return res.status(201).json({
      success: true,
      meeting: created
    });
  } catch (error) {
    console.error("Meeting scheduling failed:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to schedule meeting.",
      error: error.message
    });
  }
});

// Update / reschedule / complete / cancel an existing meeting
app.patch("/api/meetings/:id", async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Authorization token is required."
      });
    }

    const userClient = createUserSupabaseClient(authHeader);
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired user session."
      });
    }

    const updates = {};
    const {
      scheduledAt,
      meetingType,
      meetingLocationOrLink,
      agenda,
      agreedFactors,
      status,
      discussionNotes,
      outcome,
      needsReview,
      reviewReason
    } = req.body || {};

    if (scheduledAt !== undefined) {
      if (Number.isNaN(new Date(scheduledAt).getTime())) {
        return res.status(400).json({
          success: false,
          message: "Invalid meeting date and time."
        });
      }
      updates.scheduled_at = new Date(scheduledAt).toISOString();
    }
    if (meetingType !== undefined) updates.meeting_type = meetingType;
    if (meetingLocationOrLink !== undefined) {
      updates.meeting_location_or_link = String(meetingLocationOrLink).trim();
    }
    if (agenda !== undefined) updates.agenda = String(agenda).trim();
    if (agreedFactors !== undefined) {
      updates.agreed_factors =
        agreedFactors && String(agreedFactors).trim()
          ? String(agreedFactors).trim()
          : null;
    }
    if (status !== undefined) updates.status = status;
    if (discussionNotes !== undefined) {
      updates.discussion_notes = String(discussionNotes).trim() || null;
    }
    if (outcome !== undefined) updates.outcome = String(outcome).trim() || null;
    if (needsReview !== undefined) updates.needs_review = Boolean(needsReview);
    if (reviewReason !== undefined) {
      updates.review_reason = reviewReason ? String(reviewReason).trim() : null;
    }

    const { data: updated, error: updateError } = await userClient
      .from("meetings")
      .update(updates)
      .eq("id", req.params.id)
      .select("*")
      .single();

    if (updateError) {
      return res.status(400).json({
        success: false,
        message: updateError.message
      });
    }

    return res.json({
      success: true,
      meeting: updated
    });
  } catch (error) {
    console.error("Meeting update failed:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to update meeting.",
      error: error.message
    });
  }
});

app.post("/api/outreach/send", async (req, res) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      success: false,
      message: "Authentication required."
    });
  }

  if (process.env.EMAIL_SENDING_ENABLED !== "true") {
    return res.status(403).json({
      success: false,
      disabled: true,
      message: "Email sending is currently disabled."
    });
  }

  const { approvalId } = req.body;

  if (!approvalId) {
    return res.status(400).json({
      success: false,
      message: "Approval ID is required."
    });
  }

  let userClient;
  let emailData;
  let emailOutcomeUncertain = false;

  try {
    userClient = createUserSupabaseClient(authHeader);

    const { data: authData, error: authError } =
      await userClient.auth.getUser();

    if (authError || !authData.user) {
      return res.status(401).json({
        success: false,
        message: "Invalid authentication."
      });
    }

    const { data, error: beginError } = await userClient.rpc(
      "begin_outreach_send",
      { p_approval_id: approvalId }
    );

    if (beginError) {
      throw beginError;
    }

    emailData = data;

    let emailResult;

    try {
      emailResult = await sendOutreachEmail({
        to: emailData.recipient_email,
        subject: emailData.subject,
        message: emailData.message,
        approvalId
      });
    } catch (sendError) {
  const { error: failError } = await userClient.rpc(
    "fail_outreach_send",
    {
      p_approval_id: approvalId,
      p_error: sendError.message
    }
  );

 if (failError) {
  console.error(
    "Could not update email failure status:",
    failError
  );
emailOutcomeUncertain = true;
  throw new Error(
    "Email outcome is uncertain. Do not retry until the email status has been checked."
  );
}

  throw sendError;
}

    const { data: finalData, error: finalError } =
      await userClient.rpc("finalize_outreach_send", {
        p_approval_id: approvalId,
        p_provider_message_id: emailResult.emailId
      });

    if (finalError) {
      console.error("Email sent, but database finalization failed:", {
  approvalId,
  resendEmailId: emailResult.emailId,
  error: finalError
});

      return res.status(500).json({
  success: false,
  emailSent: true,
  emailOutcomeUncertain: true,
  message: "Email was sent, but database recording failed. Do not retry until the email status has been checked."
});
    }

    return res.json(finalData);

  } catch (error) {
    console.error("Outreach email error:", error);

    return res.status(500).json({
      success: false,
      message: error.message || "Could not send outreach email."
    });
  }
});

// Automatically inspect Gmail inbox replies, classify via Gemini, and update sponsor statuses
app.post("/api/outreach/sync-replies", async (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      success: false,
      message: "Authorization token is required."
    });
  }

  try {
    const userClient = createUserSupabaseClient(authHeader);
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired session."
      });
    }

    const { data: profile } = await userClient
      .from("profiles")
      .select("role")
      .eq("id", authData.user.id)
      .single();

    const result = await syncSponsorRepliesFromInbox({
      userClient,
      userId: authData.user.id,
      isAdmin: profile?.role === "admin"
    });

    return res.json(result);
  } catch (error) {
    console.error("Automatic reply sync failed:", error.message);
    return res.status(500).json({
      success: false,
      message: error.message || "Could not sync sponsor email replies."
    });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`SponsorScout AI backend running at http://localhost:${PORT}`);
});
