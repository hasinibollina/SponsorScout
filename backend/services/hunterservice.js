const HUNTER_API_URL = "https://api.hunter.io/v2/domain-search";
const CACHE_TTL_MS = 30 * 60 * 1000;
const QUOTA_COOLDOWN_MS = 5 * 60 * 1000;

const hunterResultCache = new Map();
let hunterQuotaExhaustedUntil = 0;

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

const IGNORED_HUNTER_PREFIXES =
  /^(noreply|no-reply|donotreply|do-not-reply|support|help|care|customercare|service|orders?|billing|refunds?|returns?|shipping|complaints?|grievance|feedback|careers?|jobs|hr|recruitment|privacy|legal|abuse|security|postmaster|webmaster|hostmaster|admin)$/i;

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

function isHunterQuotaExhausted() {
  return Date.now() < hunterQuotaExhaustedUntil;
}

async function fetchHunterDomainSearch(params, apiKey) {
  if (isHunterQuotaExhausted()) {
    const err = new Error(
      "Hunter API monthly search quota exhausted; using Tavily fallback."
    );
    err.status = 429;
    err.isQuotaExhausted = true;
    throw err;
  }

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

    if (response.status === 429) {
      const errId = String(result.errors?.[0]?.id || "").toLowerCase();
      const errDetails = String(result.errors?.[0]?.details || "").toLowerCase();
      const isPlanLimit =
        errId === "too_many_requests" ||
        errDetails.includes("billing") ||
        errDetails.includes("plan") ||
        errDetails.includes("limit for the number of searches");

      if (isPlanLimit) {
        hunterQuotaExhaustedUntil = Date.now() + QUOTA_COOLDOWN_MS;
        const quotaErr = new Error(
          result.errors?.[0]?.details ||
            "Hunter API search limit reached for the current billing period."
        );
        quotaErr.status = 429;
        quotaErr.isQuotaExhausted = true;
        throw quotaErr;
      }

      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 1200));
        continue;
      }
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

/**
 * Classifies a Hunter contact by outreach role/department relevance while
 * rejecting customer-support, operational, and unrelated addresses.
 */
function getContactCategory(contact) {
  const localPart = String(contact?.value || "").split("@")[0].toLowerCase();
  if (!localPart || IGNORED_HUNTER_PREFIXES.test(localPart)) {
    return null;
  }

  const department = String(contact.department || "").toLowerCase();
  const position = String(contact.position || "").toLowerCase();
  const details = `${position} ${department}`;

  if (
    /sponsor|sponsorship|partnership|alliances|corporate relations/.test(details)
  ) {
    return "Sponsorship / Partnerships";
  }

  if (
    /marketing|business development|community|brand|events|csr|public relations|\bpr\b|communications/.test(
      details
    ) ||
    department === "marketing" ||
    department === "communication"
  ) {
    return "Marketing / Business Development";
  }

  const isPersonal = Boolean(contact.first_name || contact.last_name);
  const confidence = Number(contact.confidence) || 0;
  if (
    isPersonal &&
    confidence >= 70 &&
    /founder|co-founder|chief executive|\bceo\b|\bcmo\b|\bcro\b|vp|vice president|director|head of/.test(
      position
    ) &&
    ["management", "executive", "communication", "marketing", "sales"].includes(
      department || "executive"
    )
  ) {
    return "Executive / Leadership";
  }

  return null;
}

function getVerificationRank(status) {
  if (status === "valid") return 2;
  if (status === "accept_all") return 1;
  return 0;
}

function pickBestRelevantHunterContact(emails) {
  const usable = (emails || []).filter((contact) => {
    if (!contact?.value) return false;
    const status = contact.verification?.status;
    if (status === "invalid" || status === "disposable" || status === "webmail") {
      return false;
    }
    const confidence = Number(contact.confidence) || 0;
    // Accept Hunter 'valid' contacts directly, or high-confidence personal 'accept_all' domains
    if (status === "valid") return true;
    return (
      status === "accept_all" &&
      confidence >= 85 &&
      Boolean(contact.first_name || contact.last_name)
    );
  });

  const relevant = usable
    .map((contact) => ({
      contact,
      category: getContactCategory(contact),
      verificationRank: getVerificationRank(contact.verification?.status),
    }))
    .filter((item) => item.category !== null);

  if (relevant.length === 0) {
    return null;
  }

  const priority = {
    "Sponsorship / Partnerships": 3,
    "Marketing / Business Development": 2,
    "Executive / Leadership": 1,
  };

  relevant.sort((a, b) => {
    const priDiff = priority[b.category] - priority[a.category];
    if (priDiff !== 0) return priDiff;
    if (b.verificationRank !== a.verificationRank) {
      return b.verificationRank - a.verificationRank;
    }
    return (Number(b.contact.confidence) || 0) - (Number(a.contact.confidence) || 0);
  });

  return relevant[0];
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
  const cacheKey = domain || `company:${trimmedName.toLowerCase()}`;

  const cachedEntry = hunterResultCache.get(cacheKey);
  if (cachedEntry && Date.now() - cachedEntry.timestamp < CACHE_TTL_MS) {
    return cachedEntry.value;
  }

  // Conserve Hunter billing credits: make at most 1 domain query when domain is known,
  // or fall back to clean company name only when no domain is available.
  const queries = [];
  if (domain) {
    queries.push({ type: "domain", value: domain });
  } else {
    const cleanedName = cleanCompanyNameForLookup(trimmedName);
    queries.push({
      type: "company",
      value: cleanedName && cleanedName.length >= 2 ? cleanedName : trimmedName,
    });
  }

  let matchedResult = null;
  let allReturnedEmails = [];

  for (const query of queries) {
    const params = new URLSearchParams({ limit: "10" });
    params.set(query.type, query.value);

    try {
      const result = await fetchHunterDomainSearch(params, apiKey);
      const emails = result?.data?.emails || [];

      if (emails.length > 0) {
        matchedResult = result;
        allReturnedEmails = emails;
        break;
      }
    } catch (error) {
      if (error.status === 400 || error.status === 404) {
        console.warn(
          `Hunter lookup (${query.type}=${query.value}) returned ${error.status}.`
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
    hunterResultCache.set(cacheKey, { value: null, timestamp: Date.now() });
    return null;
  }

  const chosenMatch = pickBestRelevantHunterContact(allReturnedEmails);
  if (!chosenMatch) {
    console.log(
      `No suitable verified sponsorship/marketing contact found in Hunter for: ${companyName}`
    );
    hunterResultCache.set(cacheKey, { value: null, timestamp: Date.now() });
    return null;
  }

  const { contact, category } = chosenMatch;
  const resolvedDomain = matchedResult?.data?.domain || domain || null;

  const formatted = {
    contactName: contact.first_name
      ? `${contact.first_name} ${contact.last_name || ""}`.trim()
      : contact.last_name || null,
    contactEmail: contact.value,
    contactPosition: contact.position || null,
    contactDepartment: contact.department || null,
    verificationStatus: contact.verification?.status || "unknown",
    contactMatchType: category,
    contactPageUrl: null,
    contactSources: (contact.sources || [])
      .slice(0, 3)
      .map((source) => source.uri)
      .filter(Boolean),
    contactProvider: "Hunter",
    resolvedWebsite: resolvedDomain ? `https://${resolvedDomain}` : null,
  };

  hunterResultCache.set(cacheKey, { value: formatted, timestamp: Date.now() });
  return formatted;
}

module.exports = {
  searchSponsorContact,
  extractCompanyDomain,
  isBlockedDomain,
  getContactCategory,
  isHunterQuotaExhausted,
};
