const { tavily } = require("@tavily/core");
const { analyzeWithGemini } = require("./geminiservice");
const {
  extractCompanyDomain,
  isBlockedDomain,
} = require("./hunterservice");

const tavilyClient = tavily({
  apiKey: process.env.TAVILY_API_KEY,
});

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

const IGNORED_EMAIL_DOMAINS = new Set([
  "example.com",
  "example.org",
  "domain.com",
  "email.com",
  "sentry.io",
  "wixpress.com",
  "w3.org",
  "schema.org",
]);

const IGNORED_EMAIL_PREFIXES =
  /^(noreply|no-reply|donotreply|do-not-reply|careers|jobs|hr|recruitment|privacy|legal|abuse|security|unsubscribe|mailer-daemon|postmaster|webmaster|copyright|dmca|support|help|care|customercare|service|orders?|billing|refunds?|returns?|shipping|complaints?|grievance|feedback|ticket|desk|admin|hostmaster)$/i;

const SPONSORSHIP_PRIORITY_PREFIXES =
  /^(partnerships?|sponsorships?|sponsor|alliances|corporate|relations|events?|community|marketing|brand|bd|business|pr|media|press|csr|outreach)$/i;

const GENERIC_EMAIL_PREFIXES =
  /^(info|contact|hello|hi|sales|partnerships?|sponsorships?|sponsor|events?|community|corporate|relations|alliances|marketing|pr|media|press|bd|business|team|office|enquiries|inquiries|outreach|connect|general|csr|brand)$/i;

const FREE_WEBMAIL_DOMAINS = new Set([
  "gmail.com",
  "yahoo.com",
  "outlook.com",
  "hotmail.com",
  "icloud.com",
  "protonmail.com",
  "rediffmail.com",
]);

async function searchSponsors(searchQuery) {
  try {
    const response = await tavilyClient.search(searchQuery, {
      searchDepth: "basic",
      maxResults: 5,
    });

    return response.results;
  } catch (error) {
    console.error("Tavily search failed:", error.message);
    throw error;
  }
}

function getHostname(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

function isSameOrSubdomain(hostname, domain) {
  if (!hostname || !domain) return false;
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

function getCompanyTokens(companyName) {
  return (companyName || "")
    .toLowerCase()
    .replace(
      /\b(private\s+limited|pvt\.?\s*ltd\.?|limited|ltd\.?|inc\.?|llc|llp|corp\.?|corporation|india)\b/gi,
      ""
    )
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3);
}

function isLikelyOfficialUrl(url, companyName, officialDomain) {
  const host = getHostname(url);
  if (!host || isBlockedDomain(host)) {
    return false;
  }

  if (officialDomain) {
    return isSameOrSubdomain(host, officialDomain);
  }

  const tokens = getCompanyTokens(companyName);
  return tokens.some((token) => host.includes(token));
}

function isOfficialContactPageUrl(url, companyName, officialDomain) {
  if (!isLikelyOfficialUrl(url, companyName, officialDomain)) {
    return false;
  }

  try {
    const parsed = new URL(url);
    const pathAndQuery = `${parsed.pathname}${parsed.search}`.toLowerCase();
    return /contact|partner|sponsor|alliances|corporate|community|outreach|reach-us|get-in-touch|press|media|support/.test(
      pathAndQuery
    );
  } catch {
    return false;
  }
}

function scoreTavilyResult(result, companyName, officialDomain) {
  const url = result?.url || "";
  const host = getHostname(url);
  let score = 0;

  if (!host || isBlockedDomain(host)) {
    return -100;
  }

  if (officialDomain && isSameOrSubdomain(host, officialDomain)) {
    score += 60;
  } else if (isLikelyOfficialUrl(url, companyName, officialDomain)) {
    score += 35;
  }

  const text = `${url} ${result.title || ""}`.toLowerCase();
  if (/sponsor|partnership|alliances|corporate.?relations/.test(text)) {
    score += 30;
  }
  if (/contact|reach-us|get-in-touch|marketing|community|events/.test(text)) {
    score += 20;
  }

  return score;
}

function extractCandidateEmails(results, companyName, officialDomain) {
  const candidates = [];
  const seen = new Set();

  for (const result of results) {
    const url = result?.url || "";
    const host = getHostname(url);
    const combinedText = `${result.title || ""} ${result.content || ""}`;
    const matches = combinedText.match(EMAIL_REGEX) || [];

    for (const rawEmail of matches) {
      const email = rawEmail.replace(/[.,;:!?]+$/, "").toLowerCase();
      if (seen.has(email)) continue;

      const [localPart, emailDomain] = email.split("@");
      if (!localPart || !emailDomain) continue;
      if (IGNORED_EMAIL_DOMAINS.has(emailDomain)) continue;
      if (IGNORED_EMAIL_PREFIXES.test(localPart)) continue;
      if (isBlockedDomain(emailDomain)) continue;

      // Reject unrelated third-party/news emails unless published on the company's own official page
      // or matching the company's domain/tokens.
      const matchesOfficialDomain =
        officialDomain && isSameOrSubdomain(emailDomain, officialDomain);
      const publishedOnOfficialPage = isLikelyOfficialUrl(
        url,
        companyName,
        officialDomain
      );
      const emailMatchesCompanyToken = getCompanyTokens(companyName).some(
        (token) => emailDomain.includes(token)
      );

      if (FREE_WEBMAIL_DOMAINS.has(emailDomain) && !publishedOnOfficialPage) {
        continue;
      }

      if (
        !matchesOfficialDomain &&
        !emailMatchesCompanyToken &&
        !publishedOnOfficialPage
      ) {
        continue;
      }

      // If official company domain is known, reject unrelated third-party/obfuscated domains
      // (e.g. random trackers or emails like x9rgd@vkh.ps scraped off a company page)
      if (
        officialDomain &&
        !matchesOfficialDomain &&
        !emailMatchesCompanyToken
      ) {
        continue;
      }

      // Reject suspicious random gibberish local-parts (e.g. "x9rgd") with digits/no vowels
      const looksLikeRandomToken =
        !/[aeiou]/i.test(localPart) &&
        !SPONSORSHIP_PRIORITY_PREFIXES.test(localPart) &&
        localPart.length >= 4 &&
        (/\d/.test(localPart) || localPart.length <= 6);
      if (looksLikeRandomToken) {
        continue;
      }

      seen.add(email);
      candidates.push({
        email,
        sourceUrl: url,
        isOfficialSource: publishedOnOfficialPage,
        matchesOfficialDomain: Boolean(matchesOfficialDomain),
        isGeneric: GENERIC_EMAIL_PREFIXES.test(localPart),
        isPriorityPrefix: SPONSORSHIP_PRIORITY_PREFIXES.test(localPart),
      });
    }
  }

  candidates.sort((a, b) => {
    const scoreA =
      (a.matchesOfficialDomain ? 40 : 0) +
      (a.isOfficialSource ? 25 : 0) +
      (!a.isGeneric ? 20 : 0) +
      (a.isPriorityPrefix ? 35 : 0);
    const scoreB =
      (b.matchesOfficialDomain ? 40 : 0) +
      (b.isOfficialSource ? 25 : 0) +
      (!b.isGeneric ? 20 : 0) +
      (b.isPriorityPrefix ? 35 : 0);
    return scoreB - scoreA;
  });

  return candidates;
}

async function searchContactWithTavily(companyName, website = null) {
  if (!process.env.TAVILY_API_KEY) {
    throw new Error("TAVILY_API_KEY is missing from backend/.env");
  }

  if (!companyName || companyName.trim().length < 2) {
    return null;
  }

  const trimmedName = companyName.trim();
  const officialDomain = extractCompanyDomain(website);

  const queries = [
    `"${trimmedName}" sponsorship contact OR "partnerships team" OR "corporate relations"`,
    `"${trimmedName}" "marketing partnerships" OR "official contact page"`,
  ];

  if (officialDomain) {
    queries.unshift(
      `site:${officialDomain} sponsorship OR partnerships OR "corporate relations" OR contact`
    );
  }

  const rawResults = [];
  let successfulQueries = 0;
  let lastError = null;

  for (const query of queries) {
    try {
      const results = await searchSponsors(query);
      successfulQueries++;
      if (Array.isArray(results)) {
        rawResults.push(...results);
      }
    } catch (error) {
      lastError = error;
      console.warn(
        `Tavily contact query failed for "${trimmedName}" (${query}):`,
        error.message
      );
    }
  }

  if (successfulQueries === 0 && lastError) {
    throw lastError;
  }

  // Deduplicate by URL and prioritize official company pages
  const uniqueByUrl = [];
  const seenUrls = new Set();
  for (const item of rawResults) {
    if (!item?.url || seenUrls.has(item.url)) continue;
    seenUrls.add(item.url);
    uniqueByUrl.push(item);
  }

  const prioritizedResults = uniqueByUrl
    .map((item) => ({
      item,
      score: scoreTavilyResult(item, trimmedName, officialDomain),
    }))
    .filter((entry) => entry.score > -50)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map((entry) => entry.item);

  if (prioritizedResults.length === 0) {
    console.log(`Tavily found no official/relevant contact pages for: ${trimmedName}`);
    return null;
  }

  const candidateEmails = extractCandidateEmails(
    prioritizedResults,
    trimmedName,
    officialDomain
  );

  const candidateContactPages = prioritizedResults
    .map((item) => item.url)
    .filter((url) =>
      isOfficialContactPageUrl(url, trimmedName, officialDomain)
    );

  // If neither a valid public business email nor an official contact page was found, return null.
  if (candidateEmails.length === 0 && candidateContactPages.length === 0) {
    console.log(
      `Tavily found no public business email or official contact page for: ${trimmedName}`
    );
    return null;
  }

  const compactResults = prioritizedResults.map((item) => ({
    title: item.title || "",
    url: item.url,
    content: (item.content || "").slice(0, 1200),
  }));

  let extracted = null;
  try {
    const prompt = `
You are a strict contact research extraction assistant.
Extract ONLY publicly listed business contact details for "${trimmedName}" that are EXPLICITLY supported by the supplied Tavily search results.

OFFICIAL DOMAIN (if known): ${officialDomain || "Unknown"}
VERBATIM EMAILS OBSERVED IN RESULTS: ${JSON.stringify(
      candidateEmails.map((c) => c.email)
    )}
CANDIDATE OFFICIAL CONTACT PAGE URLS: ${JSON.stringify(candidateContactPages)}

SEARCH RESULTS:
${JSON.stringify(compactResults)}

STRICT RULES:
1. NEVER invent or guess an email address or format.
2. contactEmail MUST be copied verbatim from VERBATIM EMAILS OBSERVED IN RESULTS, or null if none is suitable.
3. Do NOT treat a generic/team email (e.g., partnerships@company.com, info@company.com, contact@company.com, marketing@company.com) as a named individual: set isGeneric=true and contactName=null.
4. Only fill contactName, contactPosition, and contactDepartment if an individual person's name and role are explicitly written in the search results for that company.
5. Do NOT use unrelated people's emails or third-party directory/journalist emails.
6. If no suitable email is published, set contactEmail=null and set contactPageUrl to the best official contact/partnerships page URL from CANDIDATE OFFICIAL CONTACT PAGE URLS (if any).
7. sourceUrls MUST contain up to 3 exact URLs from SEARCH RESULTS supporting the extracted info.

Return ONLY valid JSON with no markdown fences:
{
  "found": true,
  "contactName": null,
  "contactPosition": null,
  "contactDepartment": null,
  "contactEmail": null,
  "contactPageUrl": null,
  "isGeneric": true,
  "sourceUrls": []
}
`;

    const response = await analyzeWithGemini(prompt);
    const cleaned = response
      .replace(/```json/gi, "")
      .replace(/```/g, "")
      .trim();
    extracted = JSON.parse(cleaned);
  } catch (error) {
    console.warn(
      `Gemini contact extraction fallback used for ${trimmedName}:`,
      error.message
    );
    extracted = null;
  }

  const validResultUrls = new Set(compactResults.map((r) => r.url));
  const combinedSourceText = compactResults
    .map((r) => `${r.title} ${r.content}`.toLowerCase())
    .join(" ");

  // Programmatically verify extracted email against verbatim observed candidates
  let verifiedEmail = null;
  if (extracted?.contactEmail && typeof extracted.contactEmail === "string") {
    const normalized = extracted.contactEmail.trim().toLowerCase();
    const match = candidateEmails.find((c) => c.email === normalized);
    if (match) {
      verifiedEmail = match;
    }
  }

  if (!verifiedEmail && candidateEmails.length > 0) {
    verifiedEmail = candidateEmails[0];
  }

  // Programmatically verify official contact page URL
  let verifiedContactPageUrl = null;
  if (
    extracted?.contactPageUrl &&
    typeof extracted.contactPageUrl === "string" &&
    validResultUrls.has(extracted.contactPageUrl) &&
    isLikelyOfficialUrl(extracted.contactPageUrl, trimmedName, officialDomain)
  ) {
    verifiedContactPageUrl = extracted.contactPageUrl;
  } else if (candidateContactPages.length > 0) {
    verifiedContactPageUrl = candidateContactPages[0];
  }

  if (!verifiedEmail && !verifiedContactPageUrl) {
    return null;
  }

  let verifiedSources = Array.isArray(extracted?.sourceUrls)
    ? extracted.sourceUrls.filter(
        (url) => typeof url === "string" && validResultUrls.has(url)
      )
    : [];

  if (verifiedEmail?.sourceUrl && !verifiedSources.includes(verifiedEmail.sourceUrl)) {
    verifiedSources.unshift(verifiedEmail.sourceUrl);
  }
  if (
    verifiedContactPageUrl &&
    !verifiedSources.includes(verifiedContactPageUrl)
  ) {
    verifiedSources.push(verifiedContactPageUrl);
  }
  verifiedSources = [...new Set(verifiedSources)].slice(0, 3);

  // Case C2: Official contact page only (no public email published)
  if (!verifiedEmail && verifiedContactPageUrl) {
    return {
      contactName: null,
      contactEmail: null,
      contactPosition: null,
      contactDepartment: null,
      verificationStatus: "contact_page_only",
      contactMatchType: "Official Contact Form / Page",
      contactPageUrl: verifiedContactPageUrl,
      contactSources: verifiedSources,
      contactProvider: "Tavily",
      resolvedWebsite: officialDomain
        ? `https://${officialDomain}`
        : `https://${getHostname(verifiedContactPageUrl)}`,
    };
  }

  const emailLocalPart = verifiedEmail.email.split("@")[0];
  const isGeneric =
    Boolean(extracted?.isGeneric) ||
    GENERIC_EMAIL_PREFIXES.test(emailLocalPart);

  // Verify named person actually appears in the Tavily text (never fabricate names)
  let verifiedName = null;
  if (
    !isGeneric &&
    extracted?.contactName &&
    typeof extracted.contactName === "string"
  ) {
    const candidateName = extracted.contactName.trim();
    if (
      candidateName.length >= 3 &&
      combinedSourceText.includes(candidateName.toLowerCase())
    ) {
      verifiedName = candidateName;
    }
  }

  const verifiedPosition =
    !isGeneric &&
    extracted?.contactPosition &&
    typeof extracted.contactPosition === "string" &&
    combinedSourceText.includes(extracted.contactPosition.trim().toLowerCase())
      ? extracted.contactPosition.trim()
      : null;

  const verifiedDepartment =
    extracted?.contactDepartment &&
    typeof extracted.contactDepartment === "string" &&
    combinedSourceText.includes(
      extracted.contactDepartment.trim().toLowerCase()
    )
      ? extracted.contactDepartment.trim()
      : null;

  // Case C1: Generic company email vs Case B: Publicly listed business contact
  const contactMatchType =
    isGeneric || !verifiedName
      ? "General Company Contact"
      : "Publicly Listed Business Contact";

  return {
    contactName: verifiedName,
    contactEmail: verifiedEmail.email,
    contactPosition: verifiedPosition,
    contactDepartment: verifiedDepartment,
    verificationStatus: "publicly_listed",
    contactMatchType,
    contactPageUrl: verifiedContactPageUrl,
    contactSources: verifiedSources,
    contactProvider: "Tavily",
    resolvedWebsite: officialDomain
      ? `https://${officialDomain}`
      : verifiedEmail.isOfficialSource
      ? `https://${getHostname(verifiedEmail.sourceUrl)}`
      : null,
  };
}

module.exports = {
  searchSponsors,
  searchContactWithTavily,
  extractCandidateEmails,
  isOfficialContactPageUrl,
};
