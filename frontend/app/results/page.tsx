
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";

type EvidenceItem = {
  claim: string;
  category: "confirmed_sponsorship" | "general_company_info";
  activityType: string;
  sourceUrl: string;
  verificationStatus?: string;
};

type Sponsor = {
  companyName: string;
  industry: string;
  reason: string;
  potentialSupport: string[];
  relevanceScore: number;
  evidence: string;
  sources: string[];
  website?: string;

  // Verification & anti-fabrication metadata
  sponsorshipBasis?: string | null;
  confirmedPastSponsorships?: string[];
  verifiedInvolvement?: string[];
  evidenceItems?: EvidenceItem[];
  verificationLevel?: "verified" | "partially_verified" | "unverified";
  verificationSummary?: string;
  lastCheckedAt?: string;
  verifiedFacts?: string[];
  unverifiedFlags?: string[];
  websiteVerified?: boolean;
  hasUnverifiedInfo?: boolean;

  // Contact discovery information (Hunter or Tavily fallback)
  contactName?: string | null;
  contactEmail?: string | null;
  contactPageUrl?: string | null;
  contactPosition?: string | null;
  contactDepartment?: string | null;
  contactMatchType?: string | null;
  verificationStatus?: string | null;
  contactSources?: string[];
  contactProvider?: string | null;

  rank?: number;
};

type DisplaySponsor = Sponsor & {
  id: number;
};

type DiscoveryMeta = {
  id: string;
  eventName?: string;
  category?: string;
  location?: string;
  createdAt?: string;
};

export default function ResultsPage() {
  const router = useRouter();
  const [sponsors, setSponsors] = useState<DisplaySponsor[]>([]);
  const [discoveryId, setDiscoveryId] = useState<string | null>(null);
  const [discoveryMeta, setDiscoveryMeta] = useState<DiscoveryMeta | null>(null);
  const [shortlist, setShortlist] = useState<number[]>([]);
  const [shortlistingId, setShortlistingId] = useState<number | null>(null);
  const [sortBy, setSortBy] = useState("score");
  const [showShortlisted, setShowShortlisted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [claimingId, setClaimingId] = useState<number | null>(null);
  const [claimedIds, setClaimedIds] = useState<number[]>([]);
  const [evidenceFilter, setEvidenceFilter] = useState<
    Record<number, "all" | "confirmed" | "general">
  >({});
  const [actionMessage, setActionMessage] = useState("");
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    async function loadResultsAndShortlist() {
      setLoading(true);
      setActionError("");

      const urlDiscoveryId = new URLSearchParams(window.location.search).get(
        "discoveryId"
      );
      const activeDiscoveryId =
        urlDiscoveryId ||
        sessionStorage.getItem("discoveryId") ||
        localStorage.getItem("discoveryId");

      if (activeDiscoveryId) {
        setDiscoveryId(activeDiscoveryId);
        sessionStorage.setItem("discoveryId", activeDiscoveryId);
        localStorage.setItem("discoveryId", activeDiscoveryId);
      }

      const { data: authData, error: authError } =
        await supabase.auth.getUser();

      if (activeDiscoveryId && authData.user && !authError) {
        const { data: searchRow, error: searchError } = await supabase
          .from("discovery_searches")
          .select("id, employee_id, event_details, sponsor_results, created_at")
          .eq("id", activeDiscoveryId)
          .single();

        if (searchError || !searchRow) {
          if (urlDiscoveryId) {
            setActionError(
              searchError?.message ||
                "Could not load this discovery report. You may not have access to it."
            );
            setLoading(false);
            return;
          }
        } else {
          const loadedSponsors: Sponsor[] = Array.isArray(
            searchRow.sponsor_results
          )
            ? searchRow.sponsor_results
            : [];

          const mappedSponsors = loadedSponsors.map((sponsor, index) => ({
            ...sponsor,
            id: index + 1,
          }));

          setSponsors(mappedSponsors);

          const eventObj = (searchRow.event_details || {}) as {
            eventName?: string;
            category?: string;
            location?: string;
          };
          setDiscoveryMeta({
            id: searchRow.id,
            eventName: eventObj.eventName,
            category: eventObj.category,
            location: eventObj.location,
            createdAt: searchRow.created_at,
          });

          const serializedSponsors = JSON.stringify(loadedSponsors);
          sessionStorage.setItem("sponsors", serializedSponsors);
          localStorage.setItem("sponsors", serializedSponsors);

          if (searchRow.event_details) {
            const serializedEvent = JSON.stringify(searchRow.event_details);
            sessionStorage.setItem("eventDetails", serializedEvent);
            localStorage.setItem("eventDetails", serializedEvent);
          }

          const { data: shortlistRows, error: shortlistError } = await supabase
            .from("discovery_shortlists")
            .select("company_name")
            .eq("employee_id", authData.user.id)
            .eq("discovery_id", activeDiscoveryId);

          if (shortlistError) {
            setActionError(
              `Saved shortlist could not be loaded: ${shortlistError.message}`
            );
          } else {
            const shortlistedNames = new Set(
              (shortlistRows || []).map((row) =>
                String(row.company_name || "").trim().toLowerCase()
              )
            );
            setShortlist(
              mappedSponsors
                .filter((s) =>
                  shortlistedNames.has(s.companyName.trim().toLowerCase())
                )
                .map((s) => s.id)
            );
          }

          setLoading(false);
          return;
        }
      } else if (urlDiscoveryId && (authError || !authData.user)) {
        setActionError(
          "Please log in to view saved discovery reports and manage shortlists."
        );
        setLoading(false);
        return;
      }

      const savedSponsors =
        sessionStorage.getItem("sponsors") || localStorage.getItem("sponsors");

      if (savedSponsors) {
        try {
          const parsedSponsors: Sponsor[] = JSON.parse(savedSponsors);

          setSponsors(
            parsedSponsors.map((sponsor, index) => ({
              ...sponsor,
              id: index + 1,
            }))
          );
        } catch {
          console.error("Unable to load sponsor results.");
        }
      }

      setLoading(false);
    }

    void loadResultsAndShortlist();
  }, []);

  async function saveAndClaimSponsor(sponsor: DisplaySponsor) {
    setActionMessage("");
    setActionError("");
    setClaimingId(sponsor.id);

    try {
      const { data: authData, error: authError } =
        await supabase.auth.getUser();

      if (authError || !authData.user) {
        localStorage.setItem("sponsors", JSON.stringify(sponsors));
        router.push("/login");
        return;
      }

      const userId = authData.user.id;
      const companyName = sponsor.companyName.trim();

      const { data: existingList } = await supabase
        .from("sponsors")
        .select("id, assigned_employee_id")
        .ilike("company_name", companyName)
        .limit(1);

      let sponsorId = existingList?.[0]?.id;
      const existingOwner = existingList?.[0]?.assigned_employee_id;

      if (existingOwner && existingOwner !== userId) {
        throw new Error(
          `${companyName} is already allocated to another employee and cannot be claimed.`
        );
      }

      if (existingOwner === userId && sponsorId) {
        setActionMessage(
          `${companyName} is already assigned to you. You can generate and submit outreach now.`
        );
        setClaimedIds((prev) =>
          prev.includes(sponsor.id) ? prev : [...prev, sponsor.id]
        );
        return;
      }

      if (!sponsorId) {
        const resolvedLevel =
          sponsor.verificationLevel ||
          ((sponsor.sources || []).length > 0 ? "partially_verified" : "unverified");
        const resolvedCheckedAt =
          sponsor.lastCheckedAt || new Date().toISOString();

        let insertResult = await supabase
          .from("sponsors")
          .insert({
            company_name: companyName,
            category: sponsor.industry || null,
            website: sponsor.website || null,
            contact_name: sponsor.contactName || null,
            contact_email: sponsor.contactEmail || null,
            unverified_flags: sponsor.unverifiedFlags || [],
            verification_level: resolvedLevel,
            verification_summary: sponsor.verificationSummary || null,
            evidence_items: sponsor.evidenceItems || [],
            research_sources: sponsor.sources || [],
            last_checked_at: resolvedCheckedAt,
            status: "not_contacted",
            assigned_employee_id: null,
          })
          .select("id")
          .single();

        if (
          insertResult.error &&
          (insertResult.error.code === "PGRST204" ||
            insertResult.error.message.includes("unverified_flags") ||
            insertResult.error.message.includes("verification_level") ||
            insertResult.error.message.includes("evidence_items"))
        ) {
          insertResult = await supabase
            .from("sponsors")
            .insert({
              company_name: companyName,
              category: sponsor.industry || null,
              website: sponsor.website || null,
              contact_name: sponsor.contactName || null,
              contact_email: sponsor.contactEmail || null,
              status: "not_contacted",
              assigned_employee_id: null,
            })
            .select("id")
            .single();
        }

        if (insertResult.error || !insertResult.data) {
          throw new Error(
            insertResult.error?.message || "Could not save sponsor."
          );
        }

        sponsorId = insertResult.data.id;

        if (sponsor.evidenceItems && sponsor.evidenceItems.length > 0) {
          await supabase.from("sponsor_evidence").insert(
            sponsor.evidenceItems.map((item) => ({
              sponsor_id: sponsorId,
              claim: item.claim,
              category: item.category,
              activity_type: item.activityType || "company_profile",
              source_url: item.sourceUrl,
              verification_status: item.verificationStatus || resolvedLevel,
              checked_at: resolvedCheckedAt,
            }))
          );
        }
      }

      const { error: claimError } = await supabase
        .from("approval_requests")
        .insert({
          sponsor_id: sponsorId,
          requested_by: userId,
          action_type: "sponsor_claim",
          subject: `Ownership request: ${companyName}`,
          message: `I would like to claim ${companyName} as my sponsor.`,
          recipient_email: sponsor.contactEmail || "",
          status: "pending",
        });

      if (claimError && claimError.code !== "23505") {
        throw new Error(claimError.message);
      }

      setClaimedIds((prev) =>
        prev.includes(sponsor.id) ? prev : [...prev, sponsor.id]
      );
      setActionMessage(
        `${companyName} saved with its prefilled contact details and sent for Admin ownership approval.`
      );
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : "Could not save sponsor to workspace."
      );
    } finally {
      setClaimingId(null);
    }
  }

  const sortedSponsors = [...sponsors].sort((a, b) =>
    sortBy === "name"
      ? a.companyName.localeCompare(b.companyName)
      : b.relevanceScore - a.relevanceScore
  );

  const displayedSponsors = sortedSponsors.filter(
    (sponsor) =>
      !showShortlisted || shortlist.includes(sponsor.id)
  );

  async function toggleShortlist(sponsor: DisplaySponsor) {
    setActionError("");
    setActionMessage("");
    setShortlistingId(sponsor.id);

    try {
      const { data: authData, error: authError } =
        await supabase.auth.getUser();

      if (authError || !authData.user) {
        throw new Error(
          "Your session has expired. Please log in again to save shortlists."
        );
      }

      if (!discoveryId) {
        throw new Error(
          "No discovery record ID found for this report. Run a new discovery search or open one from Discovery History."
        );
      }

      const userId = authData.user.id;
      const companyName = sponsor.companyName.trim();
      const isCurrentlyShortlisted = shortlist.includes(sponsor.id);

      if (isCurrentlyShortlisted) {
        const { error: deleteError } = await supabase
          .from("discovery_shortlists")
          .delete()
          .eq("employee_id", userId)
          .eq("discovery_id", discoveryId)
          .ilike("company_name", companyName);

        if (deleteError) {
          throw new Error(deleteError.message);
        }

        setShortlist((current) =>
          current.filter((item) => item !== sponsor.id)
        );
        setActionMessage(`${companyName} removed from your saved shortlist.`);
      } else {
        const { error: insertError } = await supabase
          .from("discovery_shortlists")
          .insert({
            employee_id: userId,
            discovery_id: discoveryId,
            company_name: companyName,
            sponsor_data: sponsor,
          });

        if (insertError && insertError.code !== "23505") {
          throw new Error(insertError.message);
        }

        setShortlist((current) =>
          current.includes(sponsor.id) ? current : [...current, sponsor.id]
        );
        setActionMessage(`${companyName} saved to your shortlist.`);
      }
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : "Failed to update saved shortlist."
      );
    } finally {
      setShortlistingId(null);
    }
  }

  function formatVerificationLabel(sponsor: Sponsor) {
    if (
      sponsor.contactProvider === "Hunter" &&
      sponsor.verificationStatus === "valid"
    ) {
      return "Hunter Verified";
    }
    if (sponsor.verificationStatus === "publicly_listed") {
      return "Publicly listed (Not verified by Hunter)";
    }
    if (sponsor.verificationStatus === "contact_page_only") {
      return "Official contact page (No public email)";
    }
    return sponsor.verificationStatus || "Not found";
  }

  function getVerificationBadge(sponsor: Sponsor) {
    const level =
      sponsor.verificationLevel ||
      ((sponsor.sources || []).length > 0 ? "partially_verified" : "unverified");

    if (level === "verified") {
      return {
        label: "✓ Verified Information",
        className:
          "border-green-500/40 bg-green-500/10 text-green-300",
      };
    }
    if (level === "partially_verified") {
      return {
        label: "◐ Partially Verified Information",
        className:
          "border-amber-500/40 bg-amber-500/10 text-amber-300",
      };
    }
    return {
      label: "⚠ Unverified Information",
      className:
        "border-red-500/40 bg-red-500/10 text-red-300",
    };
  }

  function exportCSV() {
    const header = [
      "Company",
      "Industry",
      "Relevance Score",
      "Research Verification",
      "Last Checked",
      "Sponsorship Basis",
      "Potential Support",
      "Reason",
      "Website",
      "Research Sources",
      "Contact Name",
      "Contact Email",
      "Contact Page",
      "Contact Position",
      "Contact Department",
      "Contact Type",
      "Contact Provider",
      "Email Verification",
    ];

    const rows = sortedSponsors.map((sponsor) => [
      sponsor.companyName,
      sponsor.industry,
      sponsor.relevanceScore,
      getVerificationBadge(sponsor).label.replace(/^[✓◐⚠]\s*/, ""),
      sponsor.lastCheckedAt
        ? new Date(sponsor.lastCheckedAt).toISOString()
        : "",
      sponsor.sponsorshipBasis ||
        "Potential sponsorship fit based on industry and services",
      (sponsor.potentialSupport || []).join(" · "),
      sponsor.reason,
      sponsor.website || "",
      (sponsor.sources || []).join(" | "),
      sponsor.contactName || "",
      sponsor.contactEmail || "",
      sponsor.contactPageUrl || "",
      sponsor.contactPosition || "",
      sponsor.contactDepartment || "",
      sponsor.contactMatchType || "",
      sponsor.contactProvider || "",
      formatVerificationLabel(sponsor),
    ]);

    const csv = [header, ...rows]
      .map((row) =>
        row
          .map((value) => `"${String(value ?? "").replace(/"/g, '""')}"`)
          .join(",")
      )
      .join("\n");

    const blob = new Blob([csv], {
      type: "text/csv;charset=utf-8;",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "sponsorscout-results.csv";
    link.click();

    URL.revokeObjectURL(url);
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-[#111111] p-10 text-center text-white">
        Loading sponsor results...
      </main>
    );
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#111111] text-white">
      {/* Background */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[650px] bg-gradient-to-b from-[#8F2926]/40 via-[#8F2926]/15 to-transparent" />

      {/* Navigation */}
      <nav className="relative flex items-center justify-between border-b border-white/10 px-6 py-5 md:px-16">
        <Link href="/" className="text-xl font-bold">
          Sponsor<span className="text-[#B7352D]">Scout</span>
          <span className="ml-1 text-xs text-white/60">AI</span>
        </Link>

        <div className="flex flex-wrap items-center gap-5">
          <Link
            href="/employee/history"
            className="text-sm text-white/70 transition hover:text-[#D65A50]"
          >
            Discovery History
          </Link>

          <Link
            href="/employee/shortlists"
            className="text-sm text-white/70 transition hover:text-[#D65A50]"
          >
            Saved Shortlists
          </Link>

          <Link
            href="/employee/sponsors"
            className="text-sm text-white/70 transition hover:text-[#D65A50]"
          >
            Employee Workspace
          </Link>

          <Link
            href="/discover"
            className="text-sm text-white/60 transition hover:text-[#D65A50]"
          >
            ← New Search
          </Link>
        </div>
      </nav>

      <section className="relative px-6 py-14 md:px-16">
        <div className="mx-auto max-w-6xl">
          {/* Heading */}
          <p className="text-xs font-semibold tracking-[0.3em] text-[#B7352D]">
            YOUR DISCOVERY REPORT
          </p>

          <div className="mt-4 flex flex-col justify-between gap-6 md:flex-row md:items-end">
            <div>
              <h1 className="text-4xl font-bold md:text-5xl">
                Potential <span className="text-[#B7352D]">Sponsors.</span>
              </h1>

              {discoveryMeta && (
                <p className="mt-3 text-sm text-[#D65A50]">
                  Saved Report
                  {discoveryMeta.eventName
                    ? ` · ${discoveryMeta.eventName}`
                    : ""}
                  {discoveryMeta.category
                    ? ` · ${discoveryMeta.category}`
                    : ""}
                  {discoveryMeta.location
                    ? ` · ${discoveryMeta.location}`
                    : ""}
                  {discoveryMeta.createdAt
                    ? ` · Searched ${new Date(
                        discoveryMeta.createdAt
                      ).toLocaleString()}`
                    : ""}
                </p>
              )}

              <p className="mt-4 max-w-2xl leading-7 text-white/55">
                Explore your potential sponsorship matches, understand why
                they fit, find relevant company contacts and save promising
                companies to your shortlist.
              </p>
            </div>

            <button
              onClick={exportCSV}
              disabled={sponsors.length === 0}
              className="rounded-md border border-[#B7352D]/60 px-5 py-3 text-sm font-semibold transition hover:bg-[#B7352D]/15 disabled:opacity-40"
            >
              ↓ Export CSV
            </button>
          </div>

          {/* Research notice */}
          <div className="mt-9 rounded-md border border-[#B7352D]/40 bg-[#B7352D]/10 px-5 py-4">
            <p className="text-sm leading-6 text-[#E58A82]">
              <strong>Research notice:</strong> These are potential
              sponsorship matches with illustrative match scores, not confirmed
              sponsorship offers or company interest. Contacts are marked
              Hunter Verified only when Hunter returns a valid verification
              status; Tavily fallback contacts are publicly listed and not
              verified by Hunter.
            </p>
          </div>

          {actionMessage && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-green-500/30 bg-green-500/10 px-5 py-4 text-sm text-green-300">
              <span>{actionMessage}</span>
              <Link
                href="/employee/sponsors"
                className="font-semibold underline hover:text-white"
              >
                Open Employee Workspace →
              </Link>
            </div>
          )}

          {actionError && (
            <div className="mt-4 rounded-md border border-red-500/30 bg-red-500/10 px-5 py-4 text-sm text-red-300">
              {actionError}
            </div>
          )}

          {/* Summary */}
          <div className="mt-8 grid gap-4 sm:grid-cols-3">
            <div className="rounded-lg border border-white/10 bg-[#181818] p-6">
              <p className="text-sm text-white/45">Potential Companies</p>
              <p className="mt-3 text-3xl font-bold">
                {sponsors.length}
              </p>
            </div>

            <div className="rounded-lg border border-white/10 bg-[#181818] p-6">
              <p className="text-sm text-white/45">Saved to Shortlist</p>
              <p className="mt-3 text-3xl font-bold text-[#D65A50]">
                {shortlist.length}
              </p>
            </div>

            <div className="rounded-lg border border-white/10 bg-[#181818] p-6">
              <p className="text-sm text-white/45">Highest Match Score</p>
              <p className="mt-3 text-3xl font-bold">
                {sponsors.length > 0
                  ? Math.max(...sponsors.map((s) => s.relevanceScore))
                  : 0}
                /100
              </p>
            </div>
          </div>

          {/* Sorting */}
          <div className="mt-12 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <h2 className="text-2xl font-semibold">
              Top {sponsors.length} Matches
            </h2>

            <div className="flex flex-wrap items-center gap-3">
              <label htmlFor="sort" className="text-sm text-white/50">
                Sort by
              </label>

              <button
                onClick={() => setShowShortlisted(!showShortlisted)}
                className="rounded-lg border border-[#B7352D] px-4 py-2 text-sm text-white hover:bg-[#B7352D]"
              >
                {showShortlisted
                  ? "View All Sponsors"
                  : `View Shortlisted (${shortlist.length})`}
              </button>

              <select
                id="sort"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="rounded-md border border-white/15 bg-[#181818] px-4 py-2.5 text-sm text-white outline-none focus:border-[#B7352D]"
              >
                <option value="score">Relevance Score</option>
                <option value="name">Company Name</option>
              </select>
            </div>
          </div>

          {/* Sponsor cards */}
          <div className="mt-6 space-y-4">
            {displayedSponsors.length === 0 && (
              <div className="rounded-lg border border-white/10 bg-[#181818] p-8 text-center">
                <p className="text-white/60">
                  {showShortlisted
                    ? "You haven't shortlisted any sponsors yet."
                    : "No sponsor results found. Start a new discovery search."}
                </p>
              </div>
            )}

            {displayedSponsors.map((sponsor, index) => {
              const verificationBadge = getVerificationBadge(sponsor);
              const allEvidenceItems = sponsor.evidenceItems || [];
              const confirmedItems = allEvidenceItems.filter(
                (item) => item.category === "confirmed_sponsorship"
              );
              const generalItems = allEvidenceItems.filter(
                (item) => item.category === "general_company_info"
              );
              const activeFilter = evidenceFilter[sponsor.id] || "all";

              return (
              <article
                key={sponsor.id}
                className="rounded-lg border border-white/10 bg-[#181818] p-6 transition hover:border-[#B7352D]/60 md:p-7"
              >
                {/* Company heading */}
                <div className="flex flex-col justify-between gap-5 md:flex-row">
                  <div className="flex gap-4">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-[#B7352D]/40 bg-[#B7352D]/10 text-lg font-bold text-[#D65A50]">
                      {index + 1}
                    </div>

                    <div>
                      <h3 className="text-xl font-semibold">
                        {sponsor.companyName}
                      </h3>

                      <p className="mt-1 text-sm text-white/45">
                        {sponsor.industry}
                      </p>

                      {sponsor.website && (
                        <a
                          href={
                            sponsor.website.startsWith("http")
                              ? sponsor.website
                              : `https://${sponsor.website}`
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-2 inline-block text-sm text-[#D65A50] underline"
                        >
                          Company Website
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="md:text-right">
                    <p className="text-2xl font-bold text-white">
                      {sponsor.relevanceScore}
                      <span className="text-sm text-white/40">/100</span>
                    </p>

                    <p className="mt-1 text-xs text-white/40">
                      Illustrative match score
                    </p>

                    <div className="mt-2 flex flex-col items-start gap-1 md:items-end">
                      <span
                        className={`rounded-full border px-3 py-0.5 text-xs font-medium ${verificationBadge.className}`}
                      >
                        {verificationBadge.label}
                      </span>

                      <span className="text-xs text-white/45">
                        Last checked:{" "}
                        {sponsor.lastCheckedAt
                          ? new Date(sponsor.lastCheckedAt).toLocaleString()
                          : "Current session"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Match information */}
                <div className="mt-6 border-t border-white/10 pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold tracking-wider text-white">
                      WHY THIS COMPANY MAY FIT
                    </p>

                    {sponsor.sponsorshipBasis && (
                      <span
                        className={`rounded-full border px-3 py-0.5 text-xs ${
                          sponsor.sponsorshipBasis ===
                          "Confirmed past sponsorship activity"
                            ? "border-green-500/40 bg-green-500/10 text-green-300"
                            : sponsor.sponsorshipBasis ===
                              "Verified event or community involvement"
                            ? "border-blue-500/40 bg-blue-500/10 text-blue-300"
                            : "border-white/15 bg-white/5 text-white/70"
                        }`}
                      >
                        {sponsor.sponsorshipBasis}
                      </span>
                    )}
                  </div>

                  <p className="mt-2 text-sm leading-6 text-white/65">
                    {sponsor.reason}
                  </p>

                  <p className="mt-4 text-sm text-white/50">
                    <span className="text-white/75">Potential support:</span>{" "}
                    {(sponsor.potentialSupport || []).join(" · ") || "Not specified"}
                  </p>

                  {sponsor.verificationSummary && (
                    <p className="mt-3 rounded-md border border-white/10 bg-[#111111] px-3 py-2 text-xs text-white/75">
                      {sponsor.verificationSummary}
                    </p>
                  )}

                  {/* Evidence & Source Distinction Panel */}
                  <div className="mt-4 rounded-lg border border-white/10 bg-[#111111] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold tracking-wider text-white">
                        SUPPORTING EVIDENCE &amp; SOURCES
                      </p>

                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            ["all", "All Evidence"],
                            [
                              "confirmed",
                              `Confirmed Sponsorship (${confirmedItems.length})`,
                            ],
                            [
                              "general",
                              `General Company Info (${generalItems.length})`,
                            ],
                          ] as const
                        ).map(([value, label]) => (
                          <button
                            key={value}
                            type="button"
                            onClick={() =>
                              setEvidenceFilter((prev) => ({
                                ...prev,
                                [sponsor.id]: value,
                              }))
                            }
                            className={`rounded-md px-2.5 py-1 text-xs transition ${
                              activeFilter === value
                                ? "bg-[#B7352D] text-white"
                                : "border border-white/15 text-white/60 hover:text-white"
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {(activeFilter === "all" ||
                      activeFilter === "confirmed") && (
                      <div className="mt-4">
                        <p className="text-xs font-semibold text-green-400">
                          CONFIRMED SPONSORSHIP / PARTNERSHIP / CSR EVIDENCE
                        </p>

                        {confirmedItems.length > 0 ? (
                          <ul className="mt-2 space-y-2">
                            {confirmedItems.map((item, idx) => (
                              <li
                                key={idx}
                                className="rounded border border-green-500/20 bg-green-500/5 p-2.5 text-xs text-white/85"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="rounded bg-green-500/15 px-2 py-0.5 text-[11px] font-medium capitalize text-green-300">
                                    {item.activityType.replaceAll("_", " ")}
                                  </span>
                                  <a
                                    href={item.sourceUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#D65A50] underline"
                                  >
                                    Verify Source ↗
                                  </a>
                                </div>
                                <p className="mt-1.5 leading-5">{item.claim}</p>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-2 rounded border border-amber-500/20 bg-amber-500/5 p-2.5 text-xs text-amber-200/85">
                            No confirmed evidence of previous sponsorships,
                            partnerships, event support, or CSR activities could
                            be verified from the retrieved sources.
                          </p>
                        )}
                      </div>
                    )}

                    {(activeFilter === "all" || activeFilter === "general") && (
                      <div className="mt-4">
                        <p className="text-xs font-semibold text-blue-300">
                          GENERAL COMPANY INFORMATION
                        </p>

                        {generalItems.length > 0 ? (
                          <ul className="mt-2 space-y-2">
                            {generalItems.map((item, idx) => (
                              <li
                                key={idx}
                                className="rounded border border-blue-500/20 bg-blue-500/5 p-2.5 text-xs text-white/80"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="rounded bg-blue-500/15 px-2 py-0.5 text-[11px] font-medium text-blue-300">
                                    General company info
                                  </span>
                                  <a
                                    href={item.sourceUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#D65A50] underline"
                                  >
                                    Source ↗
                                  </a>
                                </div>
                                <p className="mt-1.5 leading-5">{item.claim}</p>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-2 text-xs text-white/45">
                            No separate general company profile items recorded.
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {sponsor.confirmedPastSponsorships &&
                    sponsor.confirmedPastSponsorships.length > 0 && (
                      <div className="mt-4 rounded-md border border-green-500/25 bg-green-500/5 p-3">
                        <p className="text-xs font-semibold text-green-400">
                          CONFIRMED PAST SPONSORSHIP ACTIVITY
                        </p>
                        <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-white/75">
                          {sponsor.confirmedPastSponsorships.map((item, idx) => (
                            <li key={idx}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                  {sponsor.verifiedInvolvement &&
                    sponsor.verifiedInvolvement.length > 0 && (
                      <div className="mt-4 rounded-md border border-blue-500/25 bg-blue-500/5 p-3">
                        <p className="text-xs font-semibold text-blue-300">
                          VERIFIED EVENT OR COMMUNITY INVOLVEMENT
                        </p>
                        <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-white/75">
                          {sponsor.verifiedInvolvement.map((item, idx) => (
                            <li key={idx}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                  {sponsor.verifiedFacts && sponsor.verifiedFacts.length > 0 && (
                    <div className="mt-4 rounded-md border border-green-500/20 bg-green-500/5 p-3">
                      <p className="text-xs font-semibold text-green-400">
                        VERIFIED RESEARCH FACTS
                      </p>
                      <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-white/75">
                        {sponsor.verifiedFacts.map((fact, idx) => (
                          <li key={idx}>{fact}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {((sponsor.unverifiedFlags &&
                    sponsor.unverifiedFlags.length > 0) ||
                    sponsor.websiteVerified === false) && (
                    <div className="mt-4 rounded-md border border-amber-500/30 bg-amber-500/10 p-3">
                      <p className="text-xs font-semibold text-amber-300">
                        UNVERIFIED / INFERRED INFORMATION FLAGGED
                      </p>
                      <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-amber-200/85">
                        {(sponsor.unverifiedFlags &&
                        sponsor.unverifiedFlags.length > 0
                          ? sponsor.unverifiedFlags
                          : [
                              "Some details (such as website or sponsorship options) are unverified and must not be presented as confirmed fact.",
                            ]
                        ).map((flag, idx) => (
                          <li key={idx}>{flag}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                {/* Contact discovery information (Hunter or Tavily fallback) */}
                <div className="mt-6 rounded-lg border border-white/10 bg-[#111111] p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs font-semibold tracking-wider text-white">
                      CONTACT INFORMATION
                    </p>

                    {sponsor.contactProvider ? (
                      <span className="rounded-full border border-white/15 px-3 py-1 text-xs text-white/70">
                        Provider: {sponsor.contactProvider}
                      </span>
                    ) : (
                      <span className="rounded-full border border-white/10 px-3 py-1 text-xs text-white/45">
                        Unavailable
                      </span>
                    )}
                  </div>

                  {sponsor.contactEmail || sponsor.contactPageUrl ? (
                    <div className="mt-4 space-y-3">
                      {sponsor.contactName && (
                        <p className="text-sm text-white/80">
                          <span className="text-white/45">Name:</span>{" "}
                          {sponsor.contactName}
                        </p>
                      )}

                      {sponsor.contactEmail && (
                        <p className="text-sm text-white/80">
                          <span className="text-white/45">Email:</span>{" "}
                          <a
                            href={`mailto:${sponsor.contactEmail}`}
                            className="break-all text-[#D65A50] underline"
                          >
                            {sponsor.contactEmail}
                          </a>
                        </p>
                      )}

                      {sponsor.contactPageUrl && (
                        <p className="text-sm text-white/80">
                          <span className="text-white/45">Public contact page:</span>{" "}
                          <a
                            href={sponsor.contactPageUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="break-all text-[#D65A50] underline"
                          >
                            {sponsor.contactPageUrl}
                          </a>
                        </p>
                      )}

                      {sponsor.contactPosition && (
                        <p className="text-sm text-white/80">
                          <span className="text-white/45">Position:</span>{" "}
                          {sponsor.contactPosition}
                        </p>
                      )}

                      {sponsor.contactDepartment && (
                        <p className="text-sm text-white/80">
                          <span className="text-white/45">Department:</span>{" "}
                          {sponsor.contactDepartment}
                        </p>
                      )}

                      {sponsor.contactMatchType && (
                        <p className="text-sm text-white/80">
                          <span className="text-white/45">Contact type:</span>{" "}
                          <span
                            className={
                              sponsor.contactMatchType === "Sponsorship / Partnerships"
                                ? "font-medium text-green-400"
                                : sponsor.contactMatchType === "Marketing / Business Development"
                                ? "font-medium text-blue-400"
                                : sponsor.contactMatchType === "Publicly Listed Business Contact"
                                ? "font-medium text-amber-300"
                                : "font-medium text-yellow-400"
                            }
                          >
                            {sponsor.contactMatchType}
                          </span>
                        </p>
                      )}

                      <p className="text-sm">
                        <span className="text-white/45">Verification status:</span>{" "}
                        {sponsor.contactProvider === "Hunter" &&
                        sponsor.verificationStatus === "valid" ? (
                          <span className="font-medium text-green-400">
                            ✓ Hunter Verified
                          </span>
                        ) : sponsor.verificationStatus === "publicly_listed" ? (
                          <span className="text-yellow-400">
                            Publicly listed (Not verified by Hunter)
                          </span>
                        ) : sponsor.verificationStatus === "contact_page_only" ? (
                          <span className="text-blue-300">
                            Official contact page (No public email published)
                          </span>
                        ) : (
                          <span className="text-yellow-400">
                            Unverified
                          </span>
                        )}
                      </p>

                      {sponsor.contactSources &&
                        sponsor.contactSources.length > 0 && (
                          <div className="pt-2">
                            <p className="mb-2 text-xs text-white/45">
                              Contact sources
                            </p>

                            <div className="flex flex-wrap gap-3">
                              {sponsor.contactSources
                                .slice(0, 3)
                                .map((source, i) => (
                                  <a
                                    key={i}
                                    href={source}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-xs text-[#D65A50] underline"
                                  >
                                    Source {i + 1}
                                  </a>
                                ))}
                            </div>
                          </div>
                        )}
                    </div>
                  ) : (
                    <p className="mt-4 text-sm leading-6 text-white/45">
                      No suitable contact was found by Hunter or Tavily for this
                      company. You can still research the company and shortlist it.
                    </p>
                  )}
                </div>

                {/* Research sources */}
                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <div className="flex flex-wrap gap-3">
                    {(sponsor.sources || []).map((source, sourceIndex) => (
                      <a
                        key={sourceIndex}
                        href={source}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm text-[#D65A50] underline"
                      >
                        Research Source {sourceIndex + 1}
                      </a>
                    ))}
                  </div>

                  <button
                    onClick={() => toggleShortlist(sponsor)}
                    disabled={shortlistingId === sponsor.id}
                    className={`rounded-md px-4 py-2.5 text-sm font-semibold transition disabled:opacity-60 ${
                      shortlist.includes(sponsor.id)
                        ? "bg-[#B7352D] text-white"
                        : "border border-[#B7352D]/50 text-white hover:bg-[#B7352D]/15"
                    }`}
                  >
                    {shortlistingId === sponsor.id
                      ? "Saving..."
                      : shortlist.includes(sponsor.id)
                      ? "✓ Shortlisted"
                      : "+ Add to Shortlist"}
                  </button>

                  <button
                    onClick={() => saveAndClaimSponsor(sponsor)}
                    disabled={
                      claimingId === sponsor.id ||
                      claimedIds.includes(sponsor.id)
                    }
                    className="rounded-md bg-[#B7352D] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#8F2926] disabled:opacity-60"
                  >
                    {claimedIds.includes(sponsor.id)
                      ? "✓ Ownership Requested"
                      : claimingId === sponsor.id
                      ? "Saving..."
                      : "Save & Request Ownership"}
                  </button>
                </div>
              </article>
              );
            })}
          </div>

          {/* Bottom actions */}
          <div className="mt-12 rounded-lg border border-[#B7352D]/40 bg-[#8F2926]/10 p-8 text-center">
            <h2 className="text-2xl font-bold">
              Want to find more matches?
            </h2>

            <p className="mt-3 text-sm text-white/55">
              Start another discovery search with different event requirements.
            </p>

            <Link
              href="/discover"
              className="mt-6 inline-block rounded-md bg-[#B7352D] px-7 py-3 text-sm font-semibold transition hover:bg-[#8F2926]"
            >
              Start New Search →
            </Link>
          </div>
        </div>
      </section>

      <footer className="relative border-t border-white/10 px-6 py-7 text-center text-xs text-white/40">
        © 2026 SponsorScout AI. Discover smarter. Connect better.
      </footer>
    </main>
  );
}
