"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import NotificationsBell from "../../../components/NotificationsBell";
import ScheduleMeetingModal from "../../../components/ScheduleMeetingModal";
import { API_URL } from "../../../lib/api";
import { CalendarSponsor } from "../../../lib/calendar";
import { syncUpcomingMeetingReminders } from "../../../lib/notifications";
import {
  extractOutreachStageLabel,
  syncSponsorRepliesFromBackend,
} from "../../../lib/replySync";
import { supabase } from "../../../lib/supabase";

type EvidenceItem = {
  claim: string;
  category: "confirmed_sponsorship" | "general_company_info";
  activityType: string;
  sourceUrl: string;
  verificationStatus?: string;
};

type Sponsor = {
  id: string;
  company_name: string;
  category: string | null;
  website: string | null;
  contact_name: string | null;
  contact_email: string | null;
  status: string;
  assigned_employee_id?: string | null;
  followup_count?: number | null;
  initial_email_sent_at?: string | null;
  response_notes?: string | null;
  responded_at?: string | null;
  verification_level?: "verified" | "partially_verified" | "unverified" | null;
  verification_summary?: string | null;
  evidence_items?: EvidenceItem[] | null;
  research_sources?: string[] | null;
  last_checked_at?: string | null;
};

type Claim = {
  sponsor_id: string;
  status: string;
};

type DiscoveredSponsor = {
  companyName: string;
  industry?: string;
  website?: string | null;
  contactName?: string | null;
  contactEmail?: string | null;
  contactPosition?: string | null;
  contactMatchType?: string | null;
  verificationStatus?: string | null;
  verificationLevel?: "verified" | "partially_verified" | "unverified";
  verificationSummary?: string;
  evidenceItems?: EvidenceItem[];
  sources?: string[];
  lastCheckedAt?: string;
};

export default function EmployeeSponsorsPage() {
  const router = useRouter();

  const [sponsors, setSponsors] = useState<Sponsor[]>([]);
  const [assignedSponsors, setAssignedSponsors] = useState<Sponsor[]>([]);
  const [discoveredSponsors, setDiscoveredSponsors] = useState<
    DiscoveredSponsor[]
  >([]);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [userId, setUserId] = useState("");

  const [company, setCompany] = useState("");
  const [category, setCategory] = useState("");
  const [website, setWebsite] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");

  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [syncingReplies, setSyncingReplies] = useState(false);
  const [scheduleModalSponsorId, setScheduleModalSponsorId] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const hasAutoSyncedRef = useRef(false);

  async function applyAutoReplySync(uid: string) {
    setSyncingReplies(true);
    const syncResult = await syncSponsorRepliesFromBackend();
    setSyncingReplies(false);

    if (syncResult && syncResult.updatedSponsors.length > 0) {
      await syncUpcomingMeetingReminders();
      const { data: refreshedAssigned } = await supabase
        .from("sponsors")
        .select("*")
        .eq("assigned_employee_id", uid)
        .order("company_name");

      if (refreshedAssigned) {
        setAssignedSponsors(refreshedAssigned);
      }

      const summaryText = syncResult.updatedSponsors
        .map(
          (u) =>
            `${u.companyName} → ${u.status.replaceAll("_", " ")} (after ${u.stageLabel})`
        )
        .join(" · ");
      setSuccess(`Auto-synced email replies: ${summaryText}`);

      const interestedMatch = syncResult.updatedSponsors.find(
        (u) => u.status === "interested"
      );
      if (interestedMatch) {
        setScheduleModalSponsorId(interestedMatch.sponsorId);
      }
    }

    return syncResult;
  }

  const fetchInitialData = useCallback(async () => {
    const { data: auth, error: authError } =
      await supabase.auth.getUser();

    if (authError || !auth.user) {
      router.replace("/login");
      return;
    }

    setUserId(auth.user.id);

    const { data: sponsorData, error: sponsorError } = await supabase
      .from("sponsors")
      .select("*")
      .is("assigned_employee_id", null)
      .order("company_name");

    if (sponsorError) {
      setError(sponsorError.message);
      setLoading(false);
      return;
    }

    const { data: assignedData, error: assignedError } = await supabase
      .from("sponsors")
      .select("*")
      .eq("assigned_employee_id", auth.user.id)
      .order("company_name");

    if (assignedError) {
      setError(assignedError.message);
    }

    const { data: claimData, error: claimError } = await supabase
      .from("approval_requests")
      .select("sponsor_id, status")
      .eq("requested_by", auth.user.id)
      .eq("action_type", "sponsor_claim");

    if (claimError) {
      setError(claimError.message);
    }

    setSponsors(sponsorData || []);
    setAssignedSponsors(assignedData || []);
    setClaims(claimData || []);
    setLoading(false);

    if (!hasAutoSyncedRef.current && (assignedData || []).length > 0) {
      hasAutoSyncedRef.current = true;
      void applyAutoReplySync(auth.user.id);
    }
  }, [router]);

  const loadData = useCallback(async () => {
    setError("");
    await fetchInitialData();
  }, [fetchInitialData]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchInitialData();

      try {
        const saved = sessionStorage.getItem("sponsors");
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            setDiscoveredSponsors(parsed);
          }
        }
      } catch {
        // Ignore invalid cached discovery data
      }
    }, 0);

    return () => clearTimeout(timer);
  }, [fetchInitialData]);

  async function lookupContactWithHunter(
    companyNameValue: string,
    websiteValue?: string | null
  ) {
    const response = await fetch(`${API_URL}/api/contacts/lookup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        companyName: companyNameValue,
        website: websiteValue || null,
      }),
    });

    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error(data.message || "Hunter contact lookup failed.");
    }

    return data.contact as {
      contactName?: string | null;
      contactEmail?: string | null;
      contactPosition?: string | null;
      website?: string | null;
    } | null;
  }

  async function autoFillNewSponsorContact() {
    setError("");
    setSuccess("");

    if (!company.trim()) {
      setError("Enter a company name first to look up contact details.");
      return;
    }

    setLookingUp(true);
    try {
      const contact = await lookupContactWithHunter(
        company.trim(),
        website.trim() || null
      );

      if (!contact || !contact.contactEmail) {
        setError(
          "No Hunter contact found for this company yet. You can still enter one manually."
        );
        return;
      }

      if (contact.contactName) setContactName(contact.contactName);
      if (contact.contactEmail) setContactEmail(contact.contactEmail);
      if (!website.trim() && contact.website) setWebsite(contact.website);

      setSuccess(
        `Prefilled contact from Hunter: ${contact.contactName || contact.contactEmail} (${contact.contactEmail})`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not look up contact."
      );
    } finally {
      setLookingUp(false);
    }
  }

  async function importDiscoveredSponsor(item: DiscoveredSponsor) {
    setError("");
    setSuccess("");
    setSaving(true);

    try {
      const companyName = item.companyName.trim();
      const { data: existing } = await supabase
        .from("sponsors")
        .select("id, assigned_employee_id")
        .ilike("company_name", companyName)
        .limit(1);

      let sponsorId = existing?.[0]?.id;
      const existingOwner = existing?.[0]?.assigned_employee_id;

      if (existingOwner && existingOwner !== userId) {
        throw new Error(
          `${companyName} is already allocated to another employee and cannot be claimed.`
        );
      }

      if (existingOwner === userId) {
        setSuccess(`${companyName} is already assigned to you.`);
        await loadData();
        return;
      }

      if (!sponsorId) {
        const resolvedLevel =
          item.verificationLevel ||
          ((item.sources || []).length > 0 ? "partially_verified" : "unverified");
        const resolvedCheckedAt =
          item.lastCheckedAt || new Date().toISOString();

        const cleanContactEmail =
          item.contactEmail &&
          !/^(support|help|admin|noreply|no-reply)@/i.test(
            item.contactEmail.trim()
          )
            ? item.contactEmail.trim()
            : null;

        let insertResult = await supabase
          .from("sponsors")
          .insert({
            company_name: companyName,
            category: item.industry || null,
            website: item.website || null,
            contact_name: item.contactName || null,
            contact_email: cleanContactEmail,
            verification_level: resolvedLevel,
            verification_summary: item.verificationSummary || null,
            evidence_items: item.evidenceItems || [],
            research_sources: item.sources || [],
            last_checked_at: resolvedCheckedAt,
            status: "not_contacted",
            assigned_employee_id: null,
          })
          .select("id")
          .single();

        if (
          insertResult.error &&
          (insertResult.error.code === "PGRST204" ||
            insertResult.error.message.includes("verification_level") ||
            insertResult.error.message.includes("evidence_items"))
        ) {
          insertResult = await supabase
            .from("sponsors")
            .insert({
              company_name: companyName,
              category: item.industry || null,
              website: item.website || null,
              contact_name: item.contactName || null,
              contact_email: item.contactEmail || null,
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

        if (item.evidenceItems && item.evidenceItems.length > 0) {
          await supabase.from("sponsor_evidence").insert(
            item.evidenceItems.map((ev) => ({
              sponsor_id: sponsorId,
              claim: ev.claim,
              category: ev.category,
              activity_type: ev.activityType || "company_profile",
              source_url: ev.sourceUrl,
              verification_status: ev.verificationStatus || resolvedLevel,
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
          recipient_email: item.contactEmail || "",
          status: "pending",
        });

      if (claimError) {
        throw new Error(
          claimError.code === "23505"
            ? "You already requested ownership for this company."
            : claimError.message
        );
      }

      setSuccess(
        `${companyName} saved with prefilled Hunter contact and ownership request sent to Admin!`
      );
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save sponsor."
      );
    } finally {
      setSaving(false);
    }
  }

  async function addSponsor(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");
    setSaving(true);

    let finalWebsite = website.trim() || null;
    let finalContactName = contactName.trim() || null;
    let finalContactEmail = contactEmail.trim() || null;

    if (!finalContactEmail && company.trim()) {
      try {
        const lookedUp = await lookupContactWithHunter(
          company.trim(),
          finalWebsite
        );
        if (lookedUp) {
          finalContactName = finalContactName || lookedUp.contactName || null;
          finalContactEmail =
            finalContactEmail || lookedUp.contactEmail || null;
          finalWebsite = finalWebsite || lookedUp.website || null;
        }
      } catch {
        // Non-fatal: still allow adding sponsor if Hunter lookup fails
      }
    }

    const { data, error: insertError } = await supabase
      .from("sponsors")
      .insert({
        company_name: company.trim(),
        category: category.trim() || null,
        website: finalWebsite,
        contact_name: finalContactName,
        contact_email: finalContactEmail,
        status: "not_contacted",
        assigned_employee_id: null,
      })
      .select("id")
      .single();

    if (insertError) {
      setError(
        insertError.code === "23505"
          ? "This company already exists. Find it in the available sponsors list."
          : insertError.message
      );
      setSaving(false);
      return;
    }

    const { error: claimError } = await supabase
      .from("approval_requests")
      .insert({
        sponsor_id: data.id,
        requested_by: userId,
        action_type: "sponsor_claim",
        subject: `Ownership request: ${company.trim()}`,
        message: `I would like to claim ${company.trim()} as my sponsor.`,
        recipient_email: finalContactEmail || "",
        status: "pending",
      });

    if (claimError) {
      setError(
        "Company was added, but the ownership request failed: " +
          claimError.message
      );
      setSaving(false);
      await loadData();
      return;
    }

    setSuccess(
      finalContactEmail
        ? `Company added with contact (${finalContactEmail}) and ownership request sent to Admin!`
        : "Company added and ownership request sent to Admin!"
    );

    setCompany("");
    setCategory("");
    setWebsite("");
    setContactName("");
    setContactEmail("");

    await loadData();
    setSaving(false);
  }

  async function updateContactDetails(
    sponsorId: string,
    name: string,
    email: string
  ) {
    setError("");
    setSuccess("");

    if (!email.trim()) {
      setError("Please enter a contact email.");
      return;
    }

    setSaving(true);

    const { error: updateError } = await supabase
      .from("sponsors")
      .update({
        contact_name: name.trim() || null,
        contact_email: email.trim(),
      })
      .eq("id", sponsorId)
      .eq("assigned_employee_id", userId);

    if (updateError) {
      setError(updateError.message);
    } else {
      setSuccess("Sponsor contact details updated successfully!");
      await loadData();
    }

    setSaving(false);
  }

  async function saveSponsorResponse(
    sponsorId: string,
    responseStatus: string,
    responseNotes: string
  ) {
    setError("");
    setSuccess("");
    setSaving(true);

    const { error: rpcError } = await supabase.rpc("record_sponsor_response", {
      p_sponsor_id: sponsorId,
      p_response_status: responseStatus,
      p_response_notes: responseNotes.trim() || null,
    });

    if (rpcError) {
      // Fallback if migration RPC is not yet applied
      const { error: fallbackError } = await supabase
        .from("sponsors")
        .update({
          status:
            responseStatus === "ready_to_sponsor"
              ? "interested"
              : responseStatus,
        })
        .eq("id", sponsorId)
        .eq("assigned_employee_id", userId);

      if (fallbackError) {
        setError(fallbackError.message);
      } else {
        if (["interested", "ready_to_sponsor", "declined"].includes(responseStatus)) {
          await supabase
            .from("sponsors")
            .update({ next_followup_at: null })
            .eq("id", sponsorId)
            .eq("assigned_employee_id", userId);
        }
        await syncUpcomingMeetingReminders();
        setSuccess("Sponsor response status saved!");
        await loadData();
      }
    } else {
      if (["interested", "ready_to_sponsor", "declined"].includes(responseStatus)) {
        await supabase
          .from("sponsors")
          .update({ next_followup_at: null })
          .eq("id", sponsorId)
          .eq("assigned_employee_id", userId);
      }
      await syncUpcomingMeetingReminders();
      setSuccess("Sponsor response & notes recorded in database!");
      await loadData();
    }

    setSaving(false);
  }

  async function reverifySponsorEvidence(sponsor: Sponsor) {
    setError("");
    setSuccess("");
    setSaving(true);

    try {
      const response = await fetch(`${API_URL}/api/sponsors/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyName: sponsor.company_name,
          website: sponsor.website || null,
        }),
      });

      const data = await response.json();
      if (!response.ok || !data.success || !data.verification) {
        throw new Error(
          data.message || "Could not verify sponsor evidence."
        );
      }

      const v = data.verification as {
        verificationLevel: "verified" | "partially_verified" | "unverified";
        verificationSummary: string;
        evidenceItems: EvidenceItem[];
        sources: string[];
        website?: string | null;
        lastCheckedAt: string;
      };

      const { error: updateError } = await supabase
        .from("sponsors")
        .update({
          website: sponsor.website || v.website || null,
          verification_level: v.verificationLevel,
          verification_summary: v.verificationSummary,
          evidence_items: v.evidenceItems || [],
          research_sources: v.sources || [],
          last_checked_at: v.lastCheckedAt,
        })
        .eq("id", sponsor.id)
        .eq("assigned_employee_id", userId);

      if (updateError) {
        throw new Error(updateError.message);
      }

      await supabase
        .from("sponsor_evidence")
        .delete()
        .eq("sponsor_id", sponsor.id);

      if (v.evidenceItems && v.evidenceItems.length > 0) {
        await supabase.from("sponsor_evidence").insert(
          v.evidenceItems.map((ev) => ({
            sponsor_id: sponsor.id,
            claim: ev.claim,
            category: ev.category,
            activity_type: ev.activityType || "company_profile",
            source_url: ev.sourceUrl,
            verification_status: ev.verificationStatus || v.verificationLevel,
            checked_at: v.lastCheckedAt,
          }))
        );
      }

      setSuccess(
        `Evidence re-verified for ${sponsor.company_name}: ${v.verificationLevel.replaceAll("_", " ")}.`
      );
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to re-verify sponsor evidence."
      );
    } finally {
      setSaving(false);
    }
  }

  async function claimSponsor(sponsor: Sponsor) {
    setError("");
    setSuccess("");
    setSaving(true);

    const { error: claimError } = await supabase
      .from("approval_requests")
      .insert({
        sponsor_id: sponsor.id,
        requested_by: userId,
        action_type: "sponsor_claim",
        subject: `Ownership request: ${sponsor.company_name}`,
        message: `I would like to claim ${sponsor.company_name} as my sponsor.`,
        recipient_email: "",
        status: "pending",
      });

    if (claimError) {
      setError(
        claimError.code === "23505"
          ? "Someone has already requested this sponsor. Please refresh."
          : claimError.message
      );
    } else {
      setSuccess(
        `Ownership request for ${sponsor.company_name} sent to Admin!`
      );
    }

    await loadData();
    setSaving(false);
  }

  const filteredSponsors = sponsors.filter((sponsor) =>
    sponsor.company_name.toLowerCase().includes(search.toLowerCase())
  );

  const knownCompanyNames = new Set(
    [...sponsors, ...assignedSponsors].map((item) =>
      item.company_name.trim().toLowerCase()
    )
  );

  const newDiscoveredSponsors = discoveredSponsors.filter(
    (item) =>
      item.companyName &&
      !knownCompanyNames.has(item.companyName.trim().toLowerCase())
  );

  if (loading) {
    return (
      <main className="min-h-screen bg-[#111] p-10 text-white">
        Loading sponsors...
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#111] px-5 py-10 text-white md:px-12">
      <div className="mx-auto max-w-5xl">
        <header className="mb-10 flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-widest text-[#D65A50]">
              EMPLOYEE WORKSPACE
            </p>

            <h1 className="mt-2 text-3xl font-bold">
              Sponsor Discovery
            </h1>

            <p className="mt-2 text-sm text-white/50">
              Find companies and request ownership. Admin approval is required.
            </p>

            <div className="mt-4 flex flex-wrap gap-5">
              <button
                onClick={() => router.push("/dashboard")}
                className="text-sm text-[#D65A50] hover:underline"
              >
                ← Back to Dashboard
              </button>

              <button
                onClick={() => router.push("/pipeline")}
                className="text-sm text-white/80 hover:text-[#D65A50] hover:underline"
              >
                Sponsor Pipeline →
              </button>

              <button
                onClick={() => router.push("/calendar")}
                className="text-sm text-white/80 hover:text-[#D65A50] hover:underline"
              >
                Meeting Calendar →
              </button>

              <button
                onClick={() => router.push("/employee/submit")}
                className="text-sm text-white/80 hover:text-[#D65A50] hover:underline"
              >
                Go to Outreach &amp; Email Generator →
              </button>

              <button
                type="button"
                disabled={syncingReplies}
                onClick={async () => {
                  if (!userId) return;
                  setError("");
                  const res = await applyAutoReplySync(userId);
                  if (res && res.syncedCount === 0) {
                    setSuccess(
                      `Checked ${res.checkedEmails} recent inbox emails — no new sponsor replies yet.`
                    );
                  }
                }}
                className="text-sm font-medium text-emerald-300 hover:underline disabled:opacity-50"
              >
                {syncingReplies ? "Checking Replies..." : "↻ Sync Email Replies"}
              </button>
            </div>
          </div>

          <NotificationsBell />
        </header>

        {error && (
          <p className="mb-5 rounded-md border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
            {error}
          </p>
        )}

        {success && (
          <p className="mb-5 rounded-md border border-green-500/30 bg-green-500/10 p-4 text-sm text-green-300">
            {success}
          </p>
        )}

        {newDiscoveredSponsors.length > 0 && (
          <section className="mb-8 rounded-lg border border-[#B7352D]/40 bg-[#181818] p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold">
                  Recent Discovery Results
                </h2>
                <p className="mt-1 text-sm text-white/50">
                  Companies from your current session&apos;s AI search. Save and
                  request ownership in one click.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  sessionStorage.removeItem("sponsors");
                  setDiscoveredSponsors([]);
                }}
                className="rounded-md border border-white/15 px-3 py-1.5 text-xs text-white/70 hover:border-[#B7352D] hover:text-white"
              >
                Clear List
              </button>
            </div>

            <div className="mt-5 grid gap-4 md:grid-cols-2">
              {newDiscoveredSponsors.map((item) => {
                const cleanEmail =
                  item.contactEmail &&
                  !/^(support|help|admin|noreply|no-reply)@/i.test(
                    item.contactEmail.trim()
                  )
                    ? item.contactEmail
                    : null;

                return (
                  <article
                    key={item.companyName}
                    className="rounded-lg border border-white/10 bg-[#111] p-4"
                  >
                    <h3 className="text-base font-semibold">
                      {item.companyName}
                    </h3>
                    <p className="mt-1 text-xs text-white/50">
                      {item.industry || "Category not specified"}
                    </p>
                    {item.website && (
                      <p className="mt-1 break-all text-xs text-[#D65A50]">
                        {item.website}
                      </p>
                    )}

                    <div className="mt-3 space-y-1 text-xs text-white/75">
                      <p>
                        <span className="text-white/45">Profile:</span>{" "}
                        <span
                          className={
                            item.verificationLevel === "verified"
                              ? "text-green-300"
                              : item.verificationLevel === "partially_verified"
                              ? "text-blue-300"
                              : "text-white/70"
                          }
                        >
                          {item.verificationLevel === "verified"
                            ? "Verified Sponsorship Evidence"
                            : item.verificationLevel === "partially_verified"
                            ? "Source-Backed Profile"
                            : "General Fit Match"}
                        </span>
                        {item.lastCheckedAt
                          ? ` · Checked ${new Date(
                              item.lastCheckedAt
                            ).toLocaleDateString()}`
                          : ""}
                      </p>
                      <p>
                        <span className="text-white/45">Contact:</span>{" "}
                        {item.contactName || "Not listed"}
                        {item.contactPosition ? ` (${item.contactPosition})` : ""}
                      </p>
                      <p>
                        <span className="text-white/45">Email:</span>{" "}
                        {cleanEmail || "Will auto-lookup if available"}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => importDiscoveredSponsor(item)}
                      className="mt-4 rounded-md bg-[#B7352D] px-4 py-2 text-xs font-semibold hover:bg-[#8F2926] disabled:opacity-50"
                    >
                      {saving ? "Saving..." : "Save & Request Ownership"}
                    </button>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        <section className="mb-8 rounded-lg border border-white/10 bg-[#181818] p-6">
          <h2 className="mb-5 text-xl font-semibold">
            Add a new sponsor
          </h2>

          <form onSubmit={addSponsor} className="space-y-4">
            <input
              required
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder="Company name"
              className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
            />

            <input
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Industry / category"
              className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
            />

            <input
              type="url"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              placeholder="Company website (optional)"
              className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
            />

            <input
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              placeholder="Contact person's name (optional)"
              className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
            />

            <input
              type="email"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              placeholder="Sponsor contact email (leave blank to auto-fill via Hunter)"
              className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
            />

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={lookingUp || saving}
                onClick={autoFillNewSponsorContact}
                className="rounded-md border border-[#B7352D] px-5 py-3 text-sm font-semibold hover:bg-[#B7352D]/20 disabled:opacity-50"
              >
                {lookingUp
                  ? "Searching Hunter..."
                  : "Auto-fill Contact via Hunter"}
              </button>

              <button
                disabled={saving || lookingUp}
                className="rounded-md bg-[#B7352D] px-6 py-3 text-sm font-semibold disabled:opacity-50"
              >
                {saving ? "Submitting..." : "Add Company & Request Ownership"}
              </button>
            </div>
          </form>

          <p className="mt-3 text-xs text-white/40">
            Adding a company does not give you ownership. Admin must approve
            your request. Hunter will automatically prefill contact details
            if left blank.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="mb-4 text-xl font-semibold">
            My Assigned Sponsors
          </h2>

          {assignedSponsors.length === 0 ? (
            <p className="rounded-lg border border-white/10 p-6 text-sm text-white/50">
              No sponsors assigned to you yet.
            </p>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {assignedSponsors.map((sponsor) => (
                <AssignedSponsorCard
                  key={sponsor.id}
                  sponsor={sponsor}
                  saving={saving}
                  onSave={updateContactDetails}
                  onSaveResponse={saveSponsorResponse}
                  onReverify={reverifySponsorEvidence}
                  onLookupHunter={lookupContactWithHunter}
                  onPrepareOutreach={() =>
                    router.push(`/employee/submit?sponsorId=${sponsor.id}`)
                  }
                  onScheduleMeeting={() =>
                    setScheduleModalSponsorId(sponsor.id)
                  }
                />
              ))}
            </div>
          )}
        </section>

        <ScheduleMeetingModal
          key={scheduleModalSponsorId || "closed"}
          open={Boolean(scheduleModalSponsorId)}
          sponsors={assignedSponsors.map(
            (s): CalendarSponsor => ({
              id: s.id,
              company_name: s.company_name,
              category: s.category,
              status: s.status,
              assigned_employee_id: s.assigned_employee_id ?? userId,
              contact_name: s.contact_name,
              contact_email: s.contact_email,
              response_notes: s.response_notes,
              followup_count: s.followup_count,
            })
          )}
          initialSponsorId={scheduleModalSponsorId}
          onClose={() => setScheduleModalSponsorId("")}
          onScheduled={async () => {
            setSuccess(
              "Meeting arranged! Sponsor moved to Meeting Scheduled and notification sent."
            );
            await loadData();
          }}
        />

        <section className="mb-8">
          <h2 className="mb-4 text-xl font-semibold">
            Available sponsors
          </h2>

          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search companies..."
            className="mb-5 w-full rounded-md border border-white/15 bg-[#181818] p-3 text-white"
          />

          {filteredSponsors.length === 0 ? (
            <p className="rounded-lg border border-white/10 p-6 text-sm text-white/50">
              No available sponsors found.
            </p>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {filteredSponsors.map((sponsor) => {
                const existingClaim = claims.find(
                  (claim) => claim.sponsor_id === sponsor.id
                );

                return (
                  <article
                    key={sponsor.id}
                    className="rounded-lg border border-white/10 bg-[#181818] p-5"
                  >
                    <h3 className="text-lg font-semibold">
                      {sponsor.company_name}
                    </h3>

                    <p className="mt-2 text-sm text-white/50">
                      {sponsor.category || "Category not specified"}
                    </p>

                    {sponsor.website && (
                      <p className="mt-2 break-all text-sm text-[#D65A50]">
                        {sponsor.website}
                      </p>
                    )}

                    {(sponsor.contact_name || sponsor.contact_email) && (
                      <p className="mt-2 text-xs text-white/60">
                        Contact:{" "}
                        {[sponsor.contact_name, sponsor.contact_email]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    )}

                    <p className="mt-2 text-xs text-white/55">
                      Profile:{" "}
                      <span
                        className={
                          sponsor.verification_level === "verified"
                            ? "text-green-300"
                            : sponsor.verification_level === "partially_verified"
                            ? "text-blue-300"
                            : "text-white/70"
                        }
                      >
                        {sponsor.verification_level === "verified"
                          ? "Verified Sponsorship Evidence"
                          : sponsor.verification_level === "partially_verified"
                          ? "Source-Backed Profile"
                          : "General Fit Match"}
                      </span>
                      {sponsor.last_checked_at
                        ? ` · Checked ${new Date(
                            sponsor.last_checked_at
                          ).toLocaleDateString()}`
                        : ""}
                    </p>

                    {existingClaim ? (
                      <p className="mt-5 text-sm text-yellow-400">
                        Your request: {existingClaim.status}
                      </p>
                    ) : (
                      <button
                        disabled={saving}
                        onClick={() => claimSponsor(sponsor)}
                        className="mt-5 rounded-md border border-[#B7352D] px-4 py-2 text-sm hover:bg-[#B7352D] disabled:opacity-50"
                      >
                        Request Ownership
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

function AssignedSponsorCard({
  sponsor,
  saving,
  onSave,
  onSaveResponse,
  onReverify,
  onLookupHunter,
  onPrepareOutreach,
  onScheduleMeeting,
}: {
  sponsor: Sponsor;
  saving: boolean;
  onSave: (id: string, name: string, email: string) => Promise<void>;
  onSaveResponse: (
    id: string,
    status: string,
    notes: string
  ) => Promise<void>;
  onReverify: (sponsor: Sponsor) => Promise<void>;
  onLookupHunter: (
    companyName: string,
    website?: string | null
  ) => Promise<{
    contactName?: string | null;
    contactEmail?: string | null;
    website?: string | null;
  } | null>;
  onPrepareOutreach: () => void;
  onScheduleMeeting: () => void;
}) {
  const [name, setName] = useState(sponsor.contact_name || "");
  const [email, setEmail] = useState(sponsor.contact_email || "");
  const [responseStatus, setResponseStatus] = useState(
    sponsor.status || "not_contacted"
  );
  const [responseNotes, setResponseNotes] = useState(
    sponsor.response_notes || ""
  );
  const [evidenceView, setEvidenceView] = useState<
    "all" | "confirmed" | "general"
  >("all");
  const [fetchingHunter, setFetchingHunter] = useState(false);
  const [cardNotice, setCardNotice] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setName(sponsor.contact_name || "");
      setEmail(sponsor.contact_email || "");
      setResponseStatus(sponsor.status || "not_contacted");
      setResponseNotes(sponsor.response_notes || "");
    }, 0);
    return () => clearTimeout(timer);
  }, [
    sponsor.contact_name,
    sponsor.contact_email,
    sponsor.status,
    sponsor.response_notes,
  ]);

  async function handleAutoFill() {
    setFetchingHunter(true);
    setCardNotice("");

    try {
      const contact = await onLookupHunter(
        sponsor.company_name,
        sponsor.website
      );

      if (!contact || !contact.contactEmail) {
        setCardNotice("No contact found in Hunter.");
        return;
      }

      const nextName = contact.contactName || name;
      const nextEmail = contact.contactEmail;
      setName(nextName);
      setEmail(nextEmail);
      await onSave(sponsor.id, nextName, nextEmail);
      setCardNotice("Prefilled & saved from Hunter!");
    } catch {
      setCardNotice("Hunter lookup failed.");
    } finally {
      setFetchingHunter(false);
    }
  }

  return (
    <article className="rounded-lg border border-green-500/30 bg-[#181818] p-5">
      <h3 className="text-lg font-semibold">
        {sponsor.company_name}
      </h3>

      <p className="mt-2 text-sm text-white/50">
        {sponsor.category || "Category not specified"}
      </p>

      {sponsor.website && (
        <p className="mt-2 break-all text-sm text-[#D65A50]">
          {sponsor.website}
        </p>
      )}

      <p className="mt-3 text-sm text-green-400">
        Assigned to you exclusively
      </p>

      <div className="mt-2 flex flex-wrap gap-3 text-xs text-white/60">
        <span>Status: {sponsor.status.replaceAll("_", " ")}</span>
        <span>Follow-ups: {sponsor.followup_count ?? 0} / 2</span>
        {(() => {
          const stageLabel = extractOutreachStageLabel(
            sponsor.response_notes,
            sponsor.followup_count
          );
          return stageLabel &&
            ["interested", "ready_to_sponsor", "declined", "meeting_scheduled"].includes(
              sponsor.status
            ) ? (
            <span className="text-emerald-300">
              Replied after: {stageLabel}
            </span>
          ) : null;
        })()}
      </div>

      {sponsor.status === "interested" && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3">
          <p className="text-xs font-medium text-emerald-200">
            Sponsor is Interested! Select a date to arrange the meeting.
          </p>
          <button
            type="button"
            onClick={onScheduleMeeting}
            className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            Select Meeting Date →
          </button>
        </div>
      )}

      {/* Verification & Evidence Tracking Section */}
      <div className="mt-4 space-y-2 rounded-md border border-white/10 bg-[#111] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
              sponsor.verification_level === "verified"
                ? "border-green-500/40 bg-green-500/10 text-green-300"
                : sponsor.verification_level === "partially_verified"
                ? "border-blue-500/40 bg-blue-500/10 text-blue-300"
                : "border-white/20 bg-white/5 text-white/75"
            }`}
          >
            {sponsor.verification_level === "verified"
              ? "✓ Verified Sponsorship Evidence"
              : sponsor.verification_level === "partially_verified"
              ? "◐ Source-Backed Profile"
              : "○ General Fit Match"}
          </span>

          <button
            type="button"
            disabled={saving}
            onClick={() => onReverify(sponsor)}
            className="rounded border border-white/20 px-2.5 py-1 text-xs text-white/80 hover:border-[#B7352D] disabled:opacity-50"
          >
            {saving ? "Checking..." : "Re-verify Evidence"}
          </button>
        </div>

        <p className="text-[11px] text-white/45">
          Last checked:{" "}
          {sponsor.last_checked_at
            ? new Date(sponsor.last_checked_at).toLocaleString()
            : "Not yet verified"}
        </p>

        {sponsor.verification_summary &&
          !/unverified|partially verified/i.test(
            sponsor.verification_summary
          ) && (
            <p className="text-xs text-white/70">
              {sponsor.verification_summary}
            </p>
          )}

        <div className="flex flex-wrap gap-1.5 pt-1">
          {(
            [
              ["all", "All"],
              ["confirmed", "Confirmed Sponsorship"],
              ["general", "General Info"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setEvidenceView(key)}
              className={`rounded px-2 py-0.5 text-[11px] ${
                evidenceView === key
                  ? "bg-[#B7352D] text-white"
                  : "border border-white/15 text-white/60"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {(() => {
          const items = sponsor.evidence_items || [];
          const filtered = items.filter((ev) =>
            evidenceView === "all"
              ? true
              : evidenceView === "confirmed"
              ? ev.category === "confirmed_sponsorship"
              : ev.category === "general_company_info"
          );

          if (filtered.length === 0) {
            return (
              <p className="text-xs text-white/55">
                {evidenceView === "confirmed"
                  ? "No past sponsorship records found in retrieved sources."
                  : "No evidence items recorded yet. Click Re-verify Evidence to check sources."}
              </p>
            );
          }

          return (
            <ul className="space-y-1.5 pt-1">
              {filtered.map((ev, idx) => (
                <li
                  key={idx}
                  className="rounded border border-white/10 bg-[#181818] p-2 text-xs text-white/80"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={
                        ev.category === "confirmed_sponsorship"
                          ? "font-medium text-green-300"
                          : "font-medium text-blue-300"
                      }
                    >
                      {ev.category === "confirmed_sponsorship"
                        ? `Confirmed (${ev.activityType.replaceAll("_", " ")})`
                        : "General Company Info"}
                    </span>
                    {ev.sourceUrl && (
                      <a
                        href={ev.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#D65A50] underline"
                      >
                        Source ↗
                      </a>
                    )}
                  </div>
                  <p className="mt-1">{ev.claim}</p>
                </li>
              ))}
            </ul>
          );
        })()}
      </div>

      <div className="mt-5 space-y-3 border-t border-white/10 pt-4">
        <p className="text-sm font-semibold">
          Sponsor contact details
        </p>

        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Contact person's name"
          className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-sm text-white"
        />

        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Contact email"
          className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-sm text-white"
        />

        {cardNotice && (
          <p className="text-xs text-[#D65A50]">{cardNotice}</p>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={saving || fetchingHunter}
            onClick={handleAutoFill}
            className="rounded-md border border-white/20 px-4 py-2 text-sm hover:border-[#B7352D] disabled:opacity-50"
          >
            {fetchingHunter ? "Finding..." : "Auto-fill via Hunter"}
          </button>

          <button
            type="button"
            disabled={saving || fetchingHunter}
            onClick={() => onSave(sponsor.id, name, email)}
            className="rounded-md border border-[#B7352D] px-4 py-2 text-sm hover:bg-[#B7352D] disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save Contact Details"}
          </button>

          <button
            type="button"
            onClick={onPrepareOutreach}
            className="rounded-md bg-[#B7352D] px-4 py-2 text-sm font-semibold hover:bg-[#8F2926]"
          >
            Prepare Outreach →
          </button>

          {sponsor.status === "interested" && (
            <button
              type="button"
              onClick={onScheduleMeeting}
              className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-sm font-semibold text-emerald-300 hover:bg-emerald-500/20"
            >
              Schedule Meeting
            </button>
          )}
        </div>
      </div>

      <details className="mt-5 border-t border-white/10 pt-4">
        <summary className="cursor-pointer text-xs font-semibold text-white/70 hover:text-white">
          Auto-synced from email replies · Manual override (phone / off-platform)
        </summary>

        <div className="mt-3 space-y-3">
          <select
            value={responseStatus}
            onChange={(e) => setResponseStatus(e.target.value)}
            className="w-full rounded-md border border-white/15 bg-[#111] p-2.5 text-sm text-white"
          >
            <option value="not_contacted">Not Contacted</option>
            <option value="contacted">Contacted (Awaiting Reply)</option>
            <option value="follow_up">Follow-up Needed</option>
            <option value="interested">Interested</option>
            <option value="ready_to_sponsor">Ready to Sponsor</option>
            <option value="declined">Declined</option>
          </select>

          <textarea
            value={responseNotes}
            onChange={(e) => setResponseNotes(e.target.value)}
            rows={2}
            placeholder="Record sponsor reply, commitment details, or reason for declining..."
            className="w-full rounded-md border border-white/15 bg-[#111] p-2.5 text-sm text-white"
          />

          <button
            type="button"
            disabled={saving}
            onClick={() =>
              onSaveResponse(sponsor.id, responseStatus, responseNotes)
            }
            className="rounded-md border border-emerald-500/50 px-4 py-2 text-sm text-emerald-300 hover:bg-emerald-500/15 disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save Manual Update"}
          </button>
        </div>
      </details>
    </article>
  );
}