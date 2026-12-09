
const HUNTER_API_URL = "https://api.hunter.io/v2/domain-search";

async function searchSponsorContact(companyName, website = null) {
  const apiKey = process.env.HUNTER_API_KEY;

  if (!apiKey) {
    throw new Error("HUNTER_API_KEY is missing from backend/.env");
  }

  if (!companyName || companyName.trim().length < 3) {
    return null;
  }

  try {
    const params = new URLSearchParams({
      limit: "10",
    });

    if (website) {
      const domain = new URL(
        website.startsWith("http") ? website : `https://${website}`
      ).hostname.replace(/^www\./, "");

      params.set("domain", domain);
    } else {
      params.set("company", companyName.trim());
    }

    const response = await fetch(
      `${HUNTER_API_URL}?${params.toString()}`,
      {
        headers: {
          "X-API-KEY": apiKey,
        },
      }
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(
        result.errors?.[0]?.details ||
        result.errors?.[0]?.message ||
        `Hunter API error: ${response.status}`
      );
    }

    const emails = result.data?.emails || [];

    // Only use contacts Hunter marks as valid.
    const validContacts = emails.filter(
      (contact) =>
        contact.value &&
        contact.verification?.status === "valid"
    );

    if (validContacts.length === 0) {
      return null;
    }

    // Prefer partnership, sponsorship and marketing contacts.
    const keywords = [
      "partnership",
      "sponsor",
      "marketing",
      "business development",
      "corporate",
      "alliance",
    ];

    validContacts.sort((a, b) => {
      function score(contact) {
        const details = [
          contact.position || "",
          contact.department || "",
          contact.value || "",
        ].join(" ").toLowerCase();

        return keywords.reduce(
          (total, keyword) =>
            total + (details.includes(keyword) ? 1 : 0),
          0
        );
      }

      return score(b) - score(a);
    });

    const contact = validContacts[0];

    return {
      contactName: contact.first_name
        ? `${contact.first_name} ${contact.last_name || ""}`.trim()
        : contact.last_name || null,
      contactEmail: contact.value,
      contactPosition: contact.position || null,
      contactDepartment: contact.department || null,
      verificationStatus: contact.verification.status,
      contactSources: (contact.sources || []).map(
        (source) => source.uri
      ).filter(Boolean),
      contactProvider: "Hunter",
    };

  } catch (error) {
    console.error(
      `Hunter contact search failed for ${companyName}:`,
      error.message
    );

    throw error;
  }
}

module.exports = { searchSponsorContact };
