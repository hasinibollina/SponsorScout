const HUNTER_API_URL = "https://api.hunter.io/v2/domain-search";

const BLOCKED_DOMAINS = new Set([
  "linkedin.com",
  "facebook.com",
  "twitter.com",
  "x.com",
  "instagram.com",
  "youtube.com",
  "wikipedia.org",
  "crunchbase.com",
  "glassdoor.com",
  "ambitionbox.com",
  "zoominfo.com",
  "tracxn.com",
  "yourstory.com",
  "inc42.com",
  "medium.com",
  "substack.com",
  "github.com",
  "reddit.com",
  "quora.com",
  "justdial.com",
  "indiamart.com",
  "forbes.com",
  "techcrunch.com",
  "reuters.com",
  "bloomberg.com",
  "prnewswire.com",
  "economictimes.indiatimes.com",
  "timesofindia.indiatimes.com",
  "livemint.com",
  "business-standard.com",
  "news.google.com",
  "eventbrite.com",
  "meetup.com",
  "devfolio.co",
  "unstop.com",
]);

function isBlockedDomain(hostname) {
  const normalized = hostname.replace(/^www\./, "").toLowerCase();
  for (const blocked of BLOCKED_DOMAINS) {
    if (normalized === blocked || normalized.endsWith(`.${blocked}`)) {
      return true;
    }
  }
  return false;
}

function extractCompanyDomain(website) {
  if (!website || typeof website !== "string") {
    return null;
  }

  try {
    const trimmed = website.trim();
    if (!trimmed) {
      return null;
    }

    const parsed = new URL(
      trimmed.startsWith("http") ? trimmed : `https://${trimmed}`
    );
    const hostname = parsed.hostname.replace(/^www\./, "").toLowerCase();

    if (!hostname.includes(".") || isBlockedDomain(hostname)) {
      return null;
    }

    return hostname;
  } catch {
    return null;
  }
}

function cleanCompanyNameForLookup(companyName) {
  return companyName
    .replace(
      /\b(private\s+limited|pvt\.?\s*ltd\.?|limited|ltd\.?|inc\.?|llc|llp|corp\.?|corporation|india)\b/gi,
      ""
    )
    .replace(/[.,]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchHunterDomainSearch(params, apiKey) {
  const maxAttempts = 2;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const response = await fetch(
      `${HUNTER_API_URL}?${params.toString()}`,
      {
        headers: { "X-API-KEY": apiKey },
      }
    );

    let result = {};
    try {
      result = await response.json();
    } catch {
      result = {};
    }

    if (response.status === 429 && attempt < maxAttempts) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      continue;
    }

    if (!response.ok) {
      const errorMessage =
        result.errors?.[0]?.details ||
        result.errors?.[0]?.message ||
        `Hunter API error: ${response.status}`;

      const error = new Error(errorMessage);
      error.status = response.status;
      throw error;
    }

    return result;
  }

  return null;
}

const IGNORED_HUNTER_PREFIXES =
  /^(noreply|no-reply|donotreply|do-not-reply|support|help|care|customercare|service|orders?|billing|refunds?|returns?|shipping|careers?|jobs|hr|recruitment|privacy|legal|abuse|security|postmaster|webmaster)$/i;

// Strict role/department relevance filter for Hunter contacts.
function getContactCategory(contact) {
  const localPart = String(contact?.value || "").split("@")[0].toLowerCase();
  if (!localPart || IGNORED_HUNTER_PREFIXES.test(localPart)) {
    return null;
  }

  const details = `${contact.position || ""} ${
    contact.department || ""
  }`.toLowerCase();

  if (
    /sponsor|sponsorship|partnership|alliances|corporate relations/.test(details)
  ) {
    return "Sponsorship / Partnerships";
  }

  if (
    /marketing|business development|community|brand|events/.test(details)
  ) {
    return "Marketing / Business Development";
  }

  return null;
}

function pickBestRelevantHunterContact(emails) {
  const validContacts = (emails || []).filter(
    (contact) => contact.value && contact.verification?.status === "valid"
  );

  const relevantContacts = validContacts
    .map((contact) => ({
      contact,
      category: getContactCategory(contact),
    }))
    .filter((item) => item.category !== null);

  if (relevantContacts.length === 0) {
    return null;
  }

  const priority = {
    "Sponsorship / Partnerships": 2,
    "Marketing / Business Development": 1,
  };

  relevantContacts.sort((a, b) => {
    const priDiff = priority[b.category] - priority[a.category];
    if (priDiff !== 0) return priDiff;
    return (Number(b.contact.confidence) || 0) - (Number(a.contact.confidence) || 0);
  });

  return relevantContacts[0];
}

async function searchSponsorContact(companyName, website = null) {
  const apiKey = process.env.HUNTER_API_KEY;

  if (!apiKey) {
    throw new Error("HUNTER_API_KEY is missing from backend/.env");
  }

  if (!companyName || companyName.trim().length < 2) {
    return null;
  }

  const trimmedName = companyName.trim();
  const domain = extractCompanyDomain(website);

  const queries = [];
  if (domain) {
    queries.push({
      type: "domain",
      value: domain,
      department: "marketing,management,executive,communication,sales",
      contactType: "personal",
    });
    queries.push({ type: "domain", value: domain });
  }
  queries.push({ type: "company", value: trimmedName });

  const cleanedName = cleanCompanyNameForLookup(trimmedName);
  if (cleanedName && cleanedName.toLowerCase() !== trimmedName.toLowerCase()) {
    queries.push({ type: "company", value: cleanedName });
  }

  let matchedResult = null;
  let allReturnedEmails = [];
  let chosenMatch = null;

  for (const query of queries) {
    const params = new URLSearchParams({ limit: "10" });
    params.set(query.type, query.value);
    if (query.department) params.set("department", query.department);
    if (query.contactType) params.set("type", query.contactType);

    try {
      const result = await fetchHunterDomainSearch(params, apiKey);
      const emails = result?.data?.emails || [];

      if (emails.length > 0) {
        allReturnedEmails = [...allReturnedEmails, ...emails];
        const candidateMatch = pickBestRelevantHunterContact(emails);
        if (candidateMatch) {
          matchedResult = result;
          chosenMatch = candidateMatch;
          break;
        }
        if (!matchedResult) {
          matchedResult = result;
        }
      }
    } catch (error) {
      if (error.status === 400 || error.status === 404) {
        console.warn(
          `Hunter lookup (${query.type}=${query.value}) returned ${error.status}, trying fallback...`
        );
        continue;
      }

      console.error(
        `Hunter contact search failed for ${companyName}:`,
        error.message
      );
      throw error;
    }
  }

  if (allReturnedEmails.length === 0) {
    console.log(`Hunter returned no emails for: ${companyName}`);
    return null;
  }

  if (!chosenMatch) {
    chosenMatch = pickBestRelevantHunterContact(allReturnedEmails);
  }

  if (!chosenMatch) {
    console.log(
      `No suitable verified sponsorship/marketing contact found in Hunter for: ${companyName}`
    );
    return null;
  }

  const { contact, category } = chosenMatch;
  const resolvedDomain = matchedResult?.data?.domain || domain || null;

  return {
    contactName: contact.first_name
      ? `${contact.first_name} ${contact.last_name || ""}`.trim()
      : contact.last_name || null,
    contactEmail: contact.value,
    contactPosition: contact.position || null,
    contactDepartment: contact.department || null,
    verificationStatus: contact.verification.status,
    contactMatchType: category,
    contactPageUrl: null,
    contactSources: (contact.sources || [])
      .slice(0, 3)
      .map((source) => source.uri)
      .filter(Boolean),
    contactProvider: "Hunter",
    resolvedWebsite: resolvedDomain ? `https://${resolvedDomain}` : null,
  };
}

module.exports = {
  searchSponsorContact,
  extractCompanyDomain,
  isBlockedDomain,
  getContactCategory,
};
