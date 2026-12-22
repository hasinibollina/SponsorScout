
const { StateGraph, Annotation, START, END } = require("@langchain/langgraph");
const {
  searchSponsors,
  searchContactWithTavily,
} = require("../services/tavilyservice");
const { analyzeWithGemini } = require("../services/geminiservice");
const {
  searchSponsorContact,
  isBlockedDomain,
} = require("../services/hunterservice");

/**
 * Parses Gemini text output into JSON, stripping markdown fences, surrounding
 * prose, and trailing commas; recovers individual items if an array is malformed.
 */
function parseGeminiJson(rawText, expectType = "array") {
  const withoutFences = String(rawText || "")
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();

  const tryParse = (text) => {
    try {
      return JSON.parse(text);
    } catch {
      const noTrailingCommas = text.replace(/,\s*([}\]])/g, "$1");
      return JSON.parse(noTrailingCommas);
    }
  };

  try {
    return tryParse(withoutFences);
  } catch {
    const openChar = expectType === "object" ? "{" : "[";
    const closeChar = expectType === "object" ? "}" : "]";
    const startIdx = withoutFences.indexOf(openChar);
    const endIdx = withoutFences.lastIndexOf(closeChar);

    if (startIdx !== -1 && endIdx > startIdx) {
      const sliced = withoutFences.slice(startIdx, endIdx + 1);
      try {
        return tryParse(sliced);
      } catch {
        // Fall through to object recovery for arrays
      }
    }

    if (expectType === "array") {
      const recovered = [];
      let depth = 0;
      let inString = false;
      let escaped = false;
      let objStart = -1;

      for (let i = 0; i < withoutFences.length; i++) {
        const ch = withoutFences[i];
        if (inString) {
          if (escaped) {
            escaped = false;
          } else if (ch === "\\") {
            escaped = true;
          } else if (ch === '"') {
            inString = false;
          }
          continue;
        }
        if (ch === '"') {
          inString = true;
        } else if (ch === "{") {
          if (depth === 0) objStart = i;
          depth++;
        } else if (ch === "}" && depth > 0) {
          depth--;
          if (depth === 0 && objStart !== -1) {
            try {
              recovered.push(tryParse(withoutFences.slice(objStart, i + 1)));
            } catch {
              // Skip single corrupted object instead of failing whole batch
            }
            objStart = -1;
          }
        }
      }

      if (recovered.length > 0) {
        return recovered;
      }
    }

    throw new SyntaxError("Unable to parse valid JSON from Gemini output.");
  }
}

// Node 1: Plan sponsor searches
async function planSearches(state) {
  const event = state.event;

  // Fallback queries in case Gemini fails
  const fallbackQueries = [
    `${event.category} event sponsors India`,
    `companies sponsoring college events and festivals India`,
    `companies supporting ${event.audienceType} events India`,
    `CSR sponsorship opportunities ${event.location} India`,
    `brands providing ${event.sponsorshipNeeds.join(" ")} sponsorship India`,
  ];

  const prompt = `
Generate 5 targeted web search queries to find potential sponsors
for this event in India.

Event: ${event.eventName}
Description: ${event.description}
Category: ${event.category}
Location: ${event.location}
Audience size: ${event.audienceSize}
Audience type: ${event.audienceType}
Sponsorship needs: ${event.sponsorshipNeeds.join(", ")}

Return ONLY a valid JSON array containing 5 search query strings.
`;

  try {
    console.log("Gemini: Planning sponsor searches...");

    const response = await analyzeWithGemini(prompt);

    const searchQueries = parseGeminiJson(response, "array");

    if (
      !Array.isArray(searchQueries) ||
      searchQueries.length === 0 ||
      !searchQueries.every((query) => typeof query === "string")
    ) {
      throw new Error("Gemini returned invalid search queries.");
    }

    console.log("Gemini: Search queries generated successfully.");

    return { searchQueries };
  } catch (error) {
    console.error(
      "Gemini query planning failed. Using fallback queries:",
      error.message
    );

    return { searchQueries: fallbackQueries };
  }
}
// Node 2: Search the web using Tavily
async function researchSponsors(state) {
  const allResults = [];

  for (const query of state.searchQueries) {
    console.log("Searching the web for:", query);

    const results = await searchSponsors(query);

    // Keep track of which query produced each result
    for (const result of results) {
      allResults.push({
        ...result,
        searchQuery: query
      });
    }
  }

  console.log("Total search results:", allResults.length);

  return {
    searchResults: allResults
  };
}

// Node 3: Analyse potential sponsors using Gemini


async function analyzeSponsors(state) {
  console.log("Sponsor analysis: Preparing research data...");

  // Keep only useful research fields.
  const compactResults = state.searchResults.map((result) => ({
    title: result.title,
    url: result.url,
    content: (result.content || "").slice(0, 1200),
  }));

  // Divide the research results into batches of 5.
  const batchSize = 13;
  const batches = [];

  for (let i = 0; i < compactResults.length; i += batchSize) {
    batches.push(compactResults.slice(i, i + batchSize));
  }

  console.log(
    `Sponsor analysis: Processing ${compactResults.length} results in ${batches.length} batches.`
  );

  const allSponsors = [];

  // Analyze each batch separately.
  for (let i = 0; i < batches.length; i++) {
    console.log(
      `Sponsor analysis: Analyzing batch ${i + 1}/${batches.length}...`
    );

    const prompt = `
You are an expert sponsorship research analyst.

Evaluate potential sponsors for this event using ONLY the research evidence provided.

EVENT DETAILS:
${JSON.stringify(state.event)}

WEB RESEARCH RESULTS:
${JSON.stringify(batches[i])}

Identify up to 10 potential sponsor companies from this batch.

Return ONLY a valid JSON array.

Each object must follow this structure:

[
  {
  "companyName": "Company name",
  "industry": "Industry",
  "reason": "Why this company may fit the event",
  "sponsorshipBasis": "Potential sponsorship fit based on industry and services",
  "confirmedPastSponsorships": [],
  "verifiedInvolvement": [],
  "evidenceItems": [
    {
      "claim": "Specific claim directly observed in the research",
      "category": "confirmed_sponsorship",
      "activityType": "previous_sponsorship",
      "sourceUrl": "https://example.com/article"
    }
  ],
  "potentialSupport": ["Cloud Credits"],
  "relevanceScore": 85,
  "evidence": "Information found in the research",
  "verifiedFacts": ["Fact directly observed in the supplied research"],
  "unverifiedNotes": ["Any inferred detail or unconfirmed sponsorship option"],
  "sourceUrls": ["https://example.com"],
  "officialWebsite": "https://company.com"
}
]

IMPORTANT:
- Do not fabricate or invent company details, products, CSR programs, past sponsorships, or commitments.
- Do not claim that a company previously sponsored hackathons, hosted events, or supported student competitions unless WEB RESEARCH RESULTS explicitly provides evidence for it.
- In evidenceItems:
  - Use category "confirmed_sponsorship" ONLY for claims about previous sponsorships, partnerships, event support, or CSR activities explicitly backed by a sourceUrl from WEB RESEARCH RESULTS.
  - Use category "general_company_info" for general company background, products, or industry facts backed by a sourceUrl from WEB RESEARCH RESULTS.
  - activityType must be one of: "previous_sponsorship", "partnership", "event_support", "csr_activity", "company_profile".
  - Every evidenceItem MUST include an exact sourceUrl copied from WEB RESEARCH RESULTS.
  - If no sponsorship/CSR/partnership evidence exists, do NOT invent any confirmed_sponsorship items; include general_company_info items or leave evidenceItems empty and note it in unverifiedNotes.
- Clearly distinguish sponsorshipBasis using ONLY one of these exact strings:
  1. "Confirmed past sponsorship activity" (ONLY when confirmedPastSponsorships has explicit evidence from WEB RESEARCH RESULTS)
  2. "Verified event or community involvement" (ONLY when verifiedInvolvement has explicit evidence from WEB RESEARCH RESULTS)
  3. "Potential sponsorship fit based on industry and services" (when fit is inferred from industry/products without confirmed sponsorship history)
- Never present relevanceScore as proof of sponsorship interest; it is strictly an illustrative match score.
- Do not present unverified or inferred sponsorship options as confirmed facts.
- Put only strictly observed facts from this batch's research in verifiedFacts.
- Put any inferred assumptions or unverified details (such as unconfirmed support types or past sponsorship uncertainty) in unverifiedNotes.
- Use only companies supported by this batch's research.
- Use only exact URLs supplied in this batch.
- Choose sources relevant to the individual company.
- Return an empty sourceUrls array if no relevant source exists.
- Scores must be numbers from 0 to 100.
- Do not claim that potential sponsors have agreed to sponsor the event.
- Return valid JSON only. No Markdown.
- Identify the company's official homepage URL in officialWebsite (for example, "https://company.com") whenever clearly supported by the research or the company's official identity.
- Do not use news websites, directories, event listings, or social media profiles
  as the company's official website.
- If the official website cannot be identified confidently,
  return null for officialWebsite.
`;

    const response = await analyzeWithGemini(prompt);

    let batchSponsors;
    try {
      batchSponsors = parseGeminiJson(response, "array");
    } catch (parseErr) {
      console.warn(
        `Sponsor analysis: Batch ${i + 1} returned malformed JSON (${parseErr.message}). Retrying once...`
      );
      const retryResponse = await analyzeWithGemini(prompt);
      try {
        batchSponsors = parseGeminiJson(retryResponse, "array");
      } catch (retryErr) {
        console.error(
          `Sponsor analysis: Skipping batch ${i + 1} due to unparseable JSON:`,
          retryErr.message
        );
        continue;
      }
    }

    if (!Array.isArray(batchSponsors)) {
      throw new Error(
        `Gemini returned an invalid sponsor array for batch ${i + 1}.`
      );
    }

    console.log(
      `Sponsor analysis: Batch ${i + 1} identified ${batchSponsors.length} sponsors.`
    );

    allSponsors.push(...batchSponsors);
  }

  // Remove duplicate companies.
  const uniqueSponsors = [];
  const seenCompanies = new Set();

  for (const sponsor of allSponsors) {
    const companyKey = (sponsor.companyName || "")
      .trim()
      .toLowerCase();

    if (!companyKey || seenCompanies.has(companyKey)) {
      continue;
    }

    seenCompanies.add(companyKey);
    uniqueSponsors.push(sponsor);
  }

  // Verify that every source URL and evidence item actually appeared in the research.
  const checkedAt = new Date().toISOString();
  const analyzedWithVerifiedSources = uniqueSponsors.map((sponsor) =>
    buildVerifiedSponsorRecord(sponsor, compactResults, checkedAt)
  );

  console.log(
    `Sponsor analysis: Completed. Found ${analyzedWithVerifiedSources.length} unique sponsors.`
  );

  return { analyzedSponsors: analyzedWithVerifiedSources };
}

const VALID_ACTIVITY_TYPES = new Set([
  "previous_sponsorship",
  "partnership",
  "event_support",
  "csr_activity",
  "company_profile",
]);

function isValidHttpUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function buildVerifiedSponsorRecord(sponsor, compactResults, checkedAt = new Date().toISOString()) {
  const resultUrls = new Set(
    (compactResults || []).map((result) => result.url).filter(Boolean)
  );

  const relevantUrls = (sponsor.sourceUrls || []).filter((url) =>
    resultUrls.has(url)
  );

  let verifiedWebsite = null;
  let websiteVerified = false;

  if (sponsor.officialWebsite) {
    try {
      const candidate = new URL(
        sponsor.officialWebsite.startsWith("http")
          ? sponsor.officialWebsite
          : `https://${sponsor.officialWebsite}`
      );

      if (
        ["https:", "http:"].includes(candidate.protocol) &&
        candidate.hostname.includes(".") &&
        !isBlockedDomain(candidate.hostname)
      ) {
        verifiedWebsite = candidate.origin;
        const candidateHost = candidate.hostname.replace(/^www\./, "").toLowerCase();
        websiteVerified = relevantUrls.some((source) => {
          try {
            return (
              new URL(source).hostname.replace(/^www\./, "").toLowerCase() ===
              candidateHost
            );
          } catch {
            return false;
          }
        });
      }
    } catch {
      verifiedWebsite = null;
      websiteVerified = false;
    }
  }

  const unverifiedFlags = Array.isArray(sponsor.unverifiedNotes)
    ? sponsor.unverifiedNotes.filter((item) => typeof item === "string" && item.trim())
    : [];

  const verifiedEvidenceItems = [];
  if (Array.isArray(sponsor.evidenceItems)) {
    for (const item of sponsor.evidenceItems) {
      if (!item || typeof item.claim !== "string" || !item.claim.trim()) {
        continue;
      }

      const sourceUrl =
        typeof item.sourceUrl === "string" &&
        resultUrls.has(item.sourceUrl) &&
        isValidHttpUrl(item.sourceUrl)
          ? item.sourceUrl
          : null;

      if (!sourceUrl) {
        unverifiedFlags.push(
          `Claim could not be verified with a supporting source URL: "${item.claim.trim()}".`
        );
        continue;
      }

      const category =
        item.category === "confirmed_sponsorship"
          ? "confirmed_sponsorship"
          : "general_company_info";

      const activityType = VALID_ACTIVITY_TYPES.has(item.activityType)
        ? item.activityType
        : category === "confirmed_sponsorship"
        ? "event_support"
        : "company_profile";

      verifiedEvidenceItems.push({
        claim: item.claim.trim(),
        category,
        activityType,
        sourceUrl,
        verificationStatus: "verified",
      });
    }
  }

  // If Gemini returned general evidence and verified source URLs without structured evidenceItems,
  // expose the source-backed general company summary without fabricating sponsorship claims.
  if (
    verifiedEvidenceItems.length === 0 &&
    typeof sponsor.evidence === "string" &&
    sponsor.evidence.trim() &&
    relevantUrls.length > 0
  ) {
    verifiedEvidenceItems.push({
      claim: sponsor.evidence.trim(),
      category: "general_company_info",
      activityType: "company_profile",
      sourceUrl: relevantUrls[0],
      verificationStatus: "partially_verified",
    });
  }

  const confirmedEvidence = verifiedEvidenceItems.filter(
    (item) => item.category === "confirmed_sponsorship"
  );
  const generalEvidence = verifiedEvidenceItems.filter(
    (item) => item.category === "general_company_info"
  );

  const verifiedFacts = Array.isArray(sponsor.verifiedFacts)
    ? sponsor.verifiedFacts.filter((item) => typeof item === "string" && item.trim())
    : [];

  let confirmedPastSponsorships = Array.isArray(sponsor.confirmedPastSponsorships)
    ? sponsor.confirmedPastSponsorships.filter(
        (item) => typeof item === "string" && item.trim()
      )
    : [];

  if (confirmedEvidence.length > 0) {
    const evidenceClaims = confirmedEvidence.map((item) => item.claim);
    confirmedPastSponsorships = [...new Set([...confirmedPastSponsorships, ...evidenceClaims])];
  }

  const verifiedInvolvement = Array.isArray(sponsor.verifiedInvolvement)
    ? sponsor.verifiedInvolvement.filter(
        (item) => typeof item === "string" && item.trim()
      )
    : [];

  const allSources = [
    ...new Set([
      ...relevantUrls,
      ...verifiedEvidenceItems.map((item) => item.sourceUrl),
    ]),
  ];

  let sponsorshipBasis = "Potential sponsorship fit based on industry and services";
  if (
    (sponsor.sponsorshipBasis === "Confirmed past sponsorship activity" ||
      confirmedEvidence.some((item) => item.activityType === "previous_sponsorship")) &&
    confirmedPastSponsorships.length > 0 &&
    allSources.length > 0
  ) {
    sponsorshipBasis = "Confirmed past sponsorship activity";
  } else if (
    (sponsor.sponsorshipBasis === "Verified event or community involvement" ||
      confirmedEvidence.length > 0) &&
    (verifiedInvolvement.length > 0 || confirmedEvidence.length > 0) &&
    allSources.length > 0
  ) {
    sponsorshipBasis = "Verified event or community involvement";
  }

  if (confirmedEvidence.length === 0) {
    unverifiedFlags.push(
      "Confirmed past sponsorships, partnerships, event support, or CSR activities could not be verified from the retrieved sources."
    );
  }

  if (verifiedWebsite && !websiteVerified) {
    unverifiedFlags.push(
      "Company website URL was inferred and not directly present in the cited research sources."
    );
  } else if (!verifiedWebsite) {
    unverifiedFlags.push(
      "Official company website could not be verified from the research sources."
    );
  }

  if (Array.isArray(sponsor.potentialSupport) && sponsor.potentialSupport.length > 0) {
    unverifiedFlags.push(
      "Potential support categories are AI-estimated fit options, not confirmed past or offered sponsorships."
    );
  }

  let verificationLevel = "unverified";
  let verificationSummary =
    "Unverified information: supporting research evidence could not be verified from retrieved sources.";

  if (allSources.length > 0 && verifiedEvidenceItems.length > 0) {
    if (confirmedEvidence.length > 0 && websiteVerified) {
      verificationLevel = "verified";
      verificationSummary =
        "Verified information: confirmed sponsorship, partnership, event support, or CSR evidence and official company sources were verified with source URLs.";
    } else {
      verificationLevel = "partially_verified";
      verificationSummary =
        confirmedEvidence.length > 0
          ? "Partially verified information: sponsorship/partnership evidence is backed by source URLs, while the official company website was not directly verified in those sources."
          : "Partially verified information: general company information is backed by source URLs, but previous sponsorships, partnerships, event support, or CSR activities could not be verified.";
    }
  }

  return {
    companyName: sponsor.companyName,
    industry: sponsor.industry,
    reason: sponsor.reason,
    sponsorshipBasis,
    confirmedPastSponsorships,
    verifiedInvolvement,
    evidenceItems: verifiedEvidenceItems,
    generalCompanyEvidence: generalEvidence,
    verificationLevel,
    verificationSummary,
    lastCheckedAt: checkedAt,
    potentialSupport: Array.isArray(sponsor.potentialSupport)
      ? sponsor.potentialSupport
      : [],
    relevanceScore: Number(sponsor.relevanceScore),
    evidence: sponsor.evidence,
    verifiedFacts,
    unverifiedFlags: [...new Set(unverifiedFlags)],
    websiteVerified,
    hasUnverifiedInfo: unverifiedFlags.length > 0,
    sources: allSources,
    website: verifiedWebsite,
  };
}


// Node 4: Rank potential sponsors
function rankSponsors(state) {
  const seenCompanies = new Set();

  const finalSponsors = [...state.analyzedSponsors]
    .filter((sponsor) => {
      // Check company name
      if (
        typeof sponsor.companyName !== "string" ||
        !sponsor.companyName.trim()
      ) {
        return false;
      }

      // Check relevance score
      if (
        typeof sponsor.relevanceScore !== "number" ||
        !Number.isFinite(sponsor.relevanceScore) ||
        sponsor.relevanceScore < 0 ||
        sponsor.relevanceScore > 100
      ) {
        return false;
      }

      // Check research evidence
      if (
        typeof sponsor.evidence !== "string" ||
        !sponsor.evidence.trim()
      ) {
        return false;
      }

      // Check source URLs
      if (
        !Array.isArray(sponsor.sources) ||
        !sponsor.sources.some((source) => {
          try {
            const url = new URL(source);
            return url.protocol === "https:" || url.protocol === "http:";
          } catch {
            return false;
          }
        })
      ) {
        return false;
      }

      // Remove duplicate companies
      const companyKey = sponsor.companyName.trim().toLowerCase();

      if (seenCompanies.has(companyKey)) {
        return false;
      }
      seenCompanies.add(companyKey);
      return true;
    })
    .sort((a, b) => b.relevanceScore - a.relevanceScore)
    .slice(0, 10)
    .map((sponsor, index) => ({
      ...sponsor,
      companyName: sponsor.companyName.trim(),
      rank: index + 1,
    }));
  return { finalSponsors };
}
// Node 5: Find sponsor contacts (Hunter first, Tavily fallback)

async function lookupSponsorContactWithFallback(companyName, website = null) {
  if (!companyName || typeof companyName !== "string" || !companyName.trim()) {
    return null;
  }

  const trimmedName = companyName.trim();

  // 1. Always try Hunter first (strictly verified + role-filtered)
  try {
    const hunterContact = await searchSponsorContact(trimmedName, website);
    if (hunterContact) {
      return {
        ...hunterContact,
        contactSources: (hunterContact.contactSources || []).slice(0, 3),
      };
    }
  } catch (hunterError) {
    console.error(
      `Hunter contact lookup failed for ${trimmedName}:`,
      hunterError.message
    );
  }

  // 2. Fall back to Tavily only when Hunter returns no suitable contact (or errors)
  console.log(`Falling back to Tavily contact discovery for: ${trimmedName}`);
  try {
    const tavilyContact = await searchContactWithTavily(trimmedName, website);
    if (tavilyContact) {
      return {
        ...tavilyContact,
        contactSources: (tavilyContact.contactSources || []).slice(0, 3),
      };
    }
  } catch (tavilyError) {
    console.error(
      `Tavily fallback contact lookup failed for ${trimmedName}:`,
      tavilyError.message
    );
  }

  return null;
}

async function findSponsorContacts(state) {
  console.log("Finding sponsor contacts (Hunter first, Tavily fallback)...");

  // Ensure one company never receives duplicate contact lookups.
  const sponsors = [];
  const seenCompanies = new Set();
  for (const sponsor of state.finalSponsors || []) {
    const key = (sponsor.companyName || "").trim().toLowerCase();
    if (!key || seenCompanies.has(key)) continue;
    seenCompanies.add(key);
    sponsors.push(sponsor);
  }

  const sponsorsWithContacts = [];
  const batchSize = 3;

  for (let i = 0; i < sponsors.length; i += batchSize) {
    const batch = sponsors.slice(i, i + batchSize);
    const batchResults = await Promise.all(
      batch.map(async (sponsor) => {
        try {
          const contact = await lookupSponsorContactWithFallback(
            sponsor.companyName,
            sponsor.website || null
          );

          if (!contact) {
            console.log(`No suitable contact found: ${sponsor.companyName}`);
            const nextFlags = [
              ...(sponsor.unverifiedFlags || []),
              "No suitable contact was found by Hunter or Tavily.",
            ];

            return {
              ...sponsor,
              contactName: null,
              contactEmail: null,
              contactPosition: null,
              contactDepartment: null,
              verificationStatus: null,
              contactMatchType: null,
              contactPageUrl: null,
              contactSources: [],
              contactProvider: null,
              unverifiedFlags: [...new Set(nextFlags)],
              hasUnverifiedInfo: nextFlags.length > 0,
            };
          }

          const { resolvedWebsite, ...contactFields } = contact;
          const nextFlags = [...(sponsor.unverifiedFlags || [])];
          if (contactFields.contactProvider === "Tavily") {
            nextFlags.push(
              "Contact information was gathered via Tavily from public sources and is not verified by Hunter."
            );
          }

          console.log(
            `Contact found via ${contactFields.contactProvider}: ${sponsor.companyName} | ${
              contactFields.contactName ||
              contactFields.contactEmail ||
              contactFields.contactPageUrl
            } | ${contactFields.contactMatchType}`
          );

          return {
            ...sponsor,
            website: sponsor.website || resolvedWebsite || null,
            ...contactFields,
            contactSources: (contactFields.contactSources || []).slice(0, 3),
            unverifiedFlags: [...new Set(nextFlags)],
            hasUnverifiedInfo: nextFlags.length > 0,
          };
        } catch (error) {
          console.error(
            `Contact lookup skipped for ${sponsor.companyName}:`,
            error.message
          );
          const nextFlags = [
            ...(sponsor.unverifiedFlags || []),
            "Contact lookup could not be completed.",
          ];

          return {
            ...sponsor,
            contactName: null,
            contactEmail: null,
            contactPosition: null,
            contactDepartment: null,
            verificationStatus: null,
            contactMatchType: null,
            contactPageUrl: null,
            contactSources: [],
            contactProvider: null,
            unverifiedFlags: [...new Set(nextFlags)],
            hasUnverifiedInfo: nextFlags.length > 0,
          };
        }
      })
    );

    sponsorsWithContacts.push(...batchResults);
  }

  return {
    finalSponsors: sponsorsWithContacts,
  };
}




// Shared state used by all nodes in our agent
const SponsorState = Annotation.Root({
  event: Annotation(),

  searchQueries: Annotation({
    reducer: (current, update) => update,
    default: () => []
  }),

  searchResults: Annotation({
    reducer: (current, update) => update,
    default: () => []
  }),

  analyzedSponsors: Annotation({
    reducer: (current, update) => update,
    default: () => []
  }),

  finalSponsors: Annotation({
    reducer: (current, update) => update,
    default: () => []
  })
});


// Build the complete SponsorScout AI workflow
const sponsorWorkflow = new StateGraph(SponsorState)
  .addNode("planSearches", planSearches)
  .addNode("researchSponsors", researchSponsors)
  .addNode("analyzeSponsors", analyzeSponsors)
  .addNode("rankSponsors", rankSponsors)
  .addNode("findSponsorContacts", findSponsorContacts)

  // Define the execution order
  .addEdge(START, "planSearches")
.addEdge("planSearches", "researchSponsors")
.addEdge("researchSponsors", "analyzeSponsors")
.addEdge("analyzeSponsors", "rankSponsors")
.addEdge("rankSponsors", "findSponsorContacts")
.addEdge("findSponsorContacts", END)

// Compile the workflow
const sponsorGraph = sponsorWorkflow.compile();

// Function to re-verify a single sponsor's evidence and research sources
async function verifySponsorEvidence(companyName, website = null) {
  if (!companyName || typeof companyName !== "string" || !companyName.trim()) {
    throw new Error("Company name is required for verification.");
  }

  const trimmedName = companyName.trim();
  const checkedAt = new Date().toISOString();

  const queries = [
    `"${trimmedName}" sponsorship OR partnership OR "event support" OR CSR`,
    `"${trimmedName}" official website products services community`,
  ];

  const allResults = [];
  const seenUrls = new Set();
  for (const query of queries) {
    try {
      const results = await searchSponsors(query);
      for (const item of results || []) {
        if (!item?.url || seenUrls.has(item.url)) continue;
        seenUrls.add(item.url);
        allResults.push({
          title: item.title || "",
          url: item.url,
          content: (item.content || "").slice(0, 1200),
        });
      }
    } catch (error) {
      console.warn(
        `Verification search query failed for ${trimmedName}:`,
        error.message
      );
    }
  }

  if (allResults.length === 0) {
    return {
      companyName: trimmedName,
      verificationLevel: "unverified",
      verificationSummary:
        "Evidence could not be verified because no supporting research sources were found.",
      sponsorshipBasis:
        "Potential sponsorship fit based on industry and services",
      evidenceItems: [],
      confirmedPastSponsorships: [],
      verifiedInvolvement: [],
      verifiedFacts: [],
      unverifiedFlags: [
        "No supporting research sources could be retrieved to verify sponsorship history or company details.",
      ],
      sources: [],
      website: website || null,
      websiteVerified: false,
      lastCheckedAt: checkedAt,
    };
  }

  const prompt = `
You are a strict sponsor evidence verification analyst.
Verify sponsorship history, partnerships, event support, CSR activities, and general company facts for "${trimmedName}" using ONLY the supplied search results.

SEARCH RESULTS:
${JSON.stringify(allResults)}

RULES:
1. NEVER invent sponsorship history, company details, or URLs.
2. Separate confirmed sponsorship/partnership/event/CSR evidence (category: "confirmed_sponsorship") from general company facts (category: "general_company_info").
3. Every item in evidenceItems MUST cite an exact URL from SEARCH RESULTS in sourceUrl.
4. If no previous sponsorship, partnership, event support, or CSR activity is explicitly supported, do NOT invent any; state that in unverifiedNotes.
5. Return ONLY valid JSON matching this object structure (no markdown fences):
{
  "companyName": "${trimmedName}",
  "industry": "Industry or Unknown",
  "reason": "Brief verified fit summary",
  "sponsorshipBasis": "Potential sponsorship fit based on industry and services",
  "confirmedPastSponsorships": [],
  "verifiedInvolvement": [],
  "evidenceItems": [],
  "potentialSupport": [],
  "relevanceScore": 50,
  "evidence": "Summary of what was found in the sources",
  "verifiedFacts": [],
  "unverifiedNotes": [],
  "sourceUrls": [],
  "officialWebsite": ${website ? JSON.stringify(website) : "null"}
}
`;

  const response = await analyzeWithGemini(prompt);
  const parsed = parseGeminiJson(response, "object");

  return buildVerifiedSponsorRecord(parsed, allResults, checkedAt);
}

// Function to run the complete agent
async function discoverSponsors(event) {
  const result = await sponsorGraph.invoke({
    event: event
  });

  return result.finalSponsors;
}

module.exports = {
  SponsorState,
  planSearches,
  researchSponsors,
  analyzeSponsors,
  rankSponsors,
  findSponsorContacts,
  lookupSponsorContactWithFallback,
  buildVerifiedSponsorRecord,
  verifySponsorEvidence,
  sponsorGraph,
  discoverSponsors
};

