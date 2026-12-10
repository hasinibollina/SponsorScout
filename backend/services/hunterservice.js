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

function getContactCategoryAndPriority(contact) {
  const emailPrefix = (contact.value || "").split("@")[0].toLowerCase();
  const department = (contact.department || "").toLowerCase();
  const details = `${contact.position || ""} ${department} ${emailPrefix}`.toLowerCase();

  if (
    /sponsor|sponsorship|partnership|partner|alliances|corporate.?relations|csr|community.?partner/.test(
      details
    )
  ) {
    return { category: "Sponsorship / Partnerships", priority: 4 };
  }

  if (
    /marketing|business.?development|bizdev|community|brand|events|outreach|growth|\bpr\b|public.?relations|communication|devrel|developer.?relations/.test(
      details
    )
  ) {
    return { category: "Marketing / Business Development", priority: 3 };
  }

  if (
    /founder|chief|ceo|cmo|vp|head|director|manager|lead|executive|sales|contact|info|hello|connect|media|press|office|team/.test(
      details
    ) ||
    ["management", "executive", "communication", "sales"].includes(department)
  ) {
    return { category: "Leadership / General", priority: 2 };
  }

  return { category: "Company Contact", priority: 1 };
}

function getVerificationRank(status) {
  if (status === "valid") return 3;
  if (status === "accept_all") return 2;
  return 1;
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
    queries.push({ type: "domain", value: domain });
  }
  queries.push({ type: "company", value: trimmedName });

  const cleanedName = cleanCompanyNameForLookup(trimmedName);
  if (cleanedName && cleanedName.toLowerCase() !== trimmedName.toLowerCase()) {
    queries.push({ type: "company", value: cleanedName });
  }

  let matchedResult = null;
  let usableContacts = [];

  for (const query of queries) {
    const params = new URLSearchParams({ limit: "10" });
    params.set(query.type, query.value);

    try {
      const result = await fetchHunterDomainSearch(params, apiKey);
      const emails = (result?.data?.emails || []).filter(
        (contact) =>
          contact.value && contact.verification?.status !== "invalid"
      );

      if (emails.length > 0) {
        matchedResult = result;
        usableContacts = emails;
        break;
      }
    } catch (error) {
      // If a specific domain or company lookup returns 400/404, try the next fallback query.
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

  if (usableContacts.length === 0) {
    console.log(`No usable contact found in Hunter for: ${companyName}`);
    return null;
  }

  const rankedContacts = usableContacts
    .map((contact) => {
      const { category, priority } = getContactCategoryAndPriority(contact);
      const verificationRank = getVerificationRank(
        contact.verification?.status
      );
      const hasName = contact.first_name || contact.last_name ? 1 : 0;
      const isPersonal = contact.type === "personal" ? 1 : 0;
      const confidence = Number(contact.confidence) || 0;

      return {
        contact,
        category,
        priority,
        verificationRank,
        hasName,
        isPersonal,
        confidence,
      };
    })
    .sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      if (b.verificationRank !== a.verificationRank) {
        return b.verificationRank - a.verificationRank;
      }
      if (b.isPersonal !== a.isPersonal) return b.isPersonal - a.isPersonal;
      if (b.hasName !== a.hasName) return b.hasName - a.hasName;
      return b.confidence - a.confidence;
    });

  const { contact, category } = rankedContacts[0];
  const resolvedDomain = matchedResult?.data?.domain || domain || null;

  return {
    contactName: contact.first_name
      ? `${contact.first_name} ${contact.last_name || ""}`.trim()
      : contact.last_name || null,
    contactEmail: contact.value,
    contactPosition: contact.position || null,
    contactDepartment: contact.department || null,
    verificationStatus: contact.verification?.status || "unknown",
    contactMatchType: category,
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
};
