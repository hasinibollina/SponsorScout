"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import NotificationsBell from "../../components/NotificationsBell";
import ScheduleMeetingModal from "../../components/ScheduleMeetingModal";
import { CalendarSponsor } from "../../lib/calendar";
import { syncUpcomingMeetingReminders } from "../../lib/notifications";
import { syncSponsorRepliesFromBackend } from "../../lib/replySync";
import { supabase } from "../../lib/supabase";
import {
  PIPELINE_STAGES,
  PipelineStageKey,
  STATUS_LABELS,
  getAllowedNextStatuses,
  mapSponsorToPipelineStage,
} from "../../lib/pipeline";

type Profile = {
  id: string;
  full_name: string | null;
  role: "admin" | "employee";
};

type SponsorRow = {
  id: string;
  company_name: string;
  category: string | null;
  website: string | null;
  contact_name: string | null;
  contact_email: string | null;
  status: string;
  assigned_employee_id: string | null;
  has_pending_claim?: boolean | null;
  response_notes?: string | null;
  last_contacted_at?: string | null;
  responded_at?: string | null;
  next_followup_at?: string | null;
  created_at: string;
  updated_at: string;
};

type ApprovalRow = {
  id: string;
  sponsor_id: string;
  requested_by: string;
  action_type: string;
  status: string;
  created_at: string;
};

type DiscoverySearchRow = {
  id: string;
  employee_id: string;
  event_details: { eventName?: string } | null;
  sponsor_results: Array<{
    companyName?: string;
    industry?: string;
  }>;
  created_at: string;
};

type ShortlistRow = {
  id: string;
  employee_id: string;
  discovery_id: string;
  company_name: string;
  sponsor_data: { industry?: string } | null;
  created_at: string;
};

type AuditLogRow = {
  id: string;
  actor_id: string | null;
  sponsor_id: string | null;
  action: string;
  details: Record<string, unknown> | null;
  created_at: string;
};

type AssignmentRow = {
  id: string;
  sponsor_id: string;
  previous_employee_id?: string | null;
  employee_id: string;
  assigned_by: string | null;
  reason?: string | null;
  assigned_at: string;
};

type PipelineCard = {
  key: string;
  sponsorId: string | null;
  companyName: string;
  industry: string;
  stage: PipelineStageKey;
  rawStatus: string;
  assignedEmployeeId: string | null;
  ownerLabel: string;
  latestActivity: string;
  latestTimestamp: string;
  notes?: string | null;
  nextFollowupAt?: string | null;
  canUpdateStage: boolean;
  sourceKind: "sponsor" | "shortlist" | "discovery";
  discoveryId?: string;
};

export default function SponsorPipelinePage() {
  const router = useRouter();

  const [currentUserId, setCurrentUserId] = useState("");
  const [role, setRole] = useState<"admin" | "employee">("employee");
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [sponsors, setSponsors] = useState<SponsorRow[]>([]);
  const [pendingClaims, setPendingClaims] = useState<ApprovalRow[]>([]);
  const [searches, setSearches] = useState<DiscoverySearchRow[]>([]);
  const [shortlists, setShortlists] = useState<ShortlistRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [assignments, setAssignments] = useState<AssignmentRow[]>([]);

  const [employeeFilter, setEmployeeFilter] = useState("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [stageTarget, setStageTarget] = useState<Record<string, string>>({});
  const [stageNote, setStageNote] = useState<Record<string, string>>({});
  const [followupDate, setFollowupDate] = useState<Record<string, string>>({});
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [historyCard, setHistoryCard] = useState<PipelineCard | null>(null);
  const [syncingReplies, setSyncingReplies] = useState(false);
  const [scheduleModalSponsorId, setScheduleModalSponsorId] = useState("");
  const hasAutoSyncedRef = useRef(false);

  const [loading, setLoading] = useState(true);
  const [currentTime, setCurrentTime] = useState<number | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setCurrentTime(Date.now());
    }, 0);
    return () => clearTimeout(timer);
  }, []);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const fetchPipelineData = useCallback(async () => {
    const { data: authData, error: authError } =
      await supabase.auth.getUser();

    if (authError || !authData.user) {
      router.replace("/login");
      return;
    }

    const uid = authData.user.id;
    setCurrentUserId(uid);

    const { data: myProfile, error: profileErr } = await supabase
      .from("profiles")
      .select("id, full_name, role")
      .eq("id", uid)
      .single();

    if (profileErr || !myProfile) {
      setError(profileErr?.message || "Could not load user profile.");
      setLoading(false);
      return;
    }

    const userRole = myProfile.role as "admin" | "employee";
    setRole(userRole);

    const [
      profilesRes,
      sponsorsRes,
      claimsRes,
      searchesRes,
      shortlistsRes,
      assignmentsRes,
      auditRes,
    ] = await Promise.all([
      supabase.from("profiles").select("id, full_name, role").order("full_name"),
      supabase.from("sponsors").select("*").order("updated_at", { ascending: false }),
      supabase
        .from("approval_requests")
        .select("id, sponsor_id, requested_by, action_type, status, created_at")
        .eq("action_type", "sponsor_claim")
        .eq("status", "pending"),
      supabase
        .from("discovery_searches")
        .select("id, employee_id, event_details, sponsor_results, created_at")
        .order("created_at", { ascending: false })
        .limit(30),
      supabase
        .from("discovery_shortlists")
        .select("id, employee_id, discovery_id, company_name, sponsor_data, created_at")
        .order("created_at", { ascending: false }),
      supabase
        .from("sponsor_assignments")
        .select("*")
        .order("assigned_at", { ascending: false }),
      userRole === "admin"
        ? supabase
            .from("audit_logs")
            .select("id, actor_id, sponsor_id, action, details, created_at")
            .order("created_at", { ascending: false })
            .limit(100)
        : Promise.resolve({ data: [], error: null }),
    ]);

    if (sponsorsRes.error) {
      setError(sponsorsRes.error.message);
      setLoading(false);
      return;
    }

    setProfiles((profilesRes.data || [myProfile]) as Profile[]);
    setSponsors((sponsorsRes.data || []) as SponsorRow[]);
    setPendingClaims((claimsRes.data || []) as ApprovalRow[]);
    if (!searchesRes.error && searchesRes.data) {
      setSearches(searchesRes.data as DiscoverySearchRow[]);
    }
    if (!shortlistsRes.error && shortlistsRes.data) {
      setShortlists(shortlistsRes.data as ShortlistRow[]);
    }
    if (!assignmentsRes.error && assignmentsRes.data) {
      setAssignments(assignmentsRes.data as AssignmentRow[]);
    }
    if (!auditRes.error && auditRes.data) {
      setAuditLogs(auditRes.data as AuditLogRow[]);
    }

    setLoading(false);
  }, [router]);

  const handleSyncReplies = useCallback(
    async (silent = false) => {
      setSyncingReplies(true);
      const syncRes = await syncSponsorRepliesFromBackend();
      setSyncingReplies(false);

      if (syncRes && syncRes.updatedSponsors.length > 0) {
        await syncUpcomingMeetingReminders();
        const summary = syncRes.updatedSponsors
          .map(
            (u) =>
              `${u.companyName} → ${u.status.replaceAll("_", " ")} (after ${u.stageLabel})`
          )
          .join(" · ");
        setSuccess(`Auto-synced email replies: ${summary}`);
        await fetchPipelineData();

        const interestedMatch = syncRes.updatedSponsors.find(
          (u) => u.status === "interested"
        );
        if (interestedMatch) {
          setScheduleModalSponsorId(interestedMatch.sponsorId);
        }
      } else if (!silent && syncRes) {
        setSuccess(
          `Checked ${syncRes.checkedEmails} recent inbox emails — no new sponsor replies yet.`
        );
      }
    },
    [fetchPipelineData]
  );

  useEffect(() => {
    if (!hasAutoSyncedRef.current && sponsors.length > 0) {
      hasAutoSyncedRef.current = true;
      const timer = setTimeout(() => {
        void handleSyncReplies(true);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [sponsors.length, handleSyncReplies]);

  const loadPipeline = useCallback(async () => {
    setError("");
    setLoading(true);
    await fetchPipelineData();
  }, [fetchPipelineData]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchPipelineData();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchPipelineData]);

  const profileNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of profiles) {
      map[p.id] = p.full_name || p.id.slice(0, 8);
    }
    return map;
  }, [profiles]);

  const latestAuditBySponsor = useMemo(() => {
    const map: Record<string, AuditLogRow> = {};
    for (const log of auditLogs) {
      if (log.sponsor_id && !map[log.sponsor_id]) {
        map[log.sponsor_id] = log;
      }
    }
    return map;
  }, [auditLogs]);

  const pendingClaimBySponsor = useMemo(() => {
    const map: Record<string, ApprovalRow> = {};
    for (const c of pendingClaims) {
      map[c.sponsor_id] = c;
    }
    return map;
  }, [pendingClaims]);

  const pipelineCards = useMemo(() => {
    const cards: PipelineCard[] = [];
    const seenCompanyNames = new Set<string>();

    // 1. All saved sponsor records (mapped cleanly to pipeline stages)
    for (const sponsor of sponsors) {
      const normalizedName = sponsor.company_name.trim().toLowerCase();
      seenCompanyNames.add(normalizedName);

      const pendingClaim = pendingClaimBySponsor[sponsor.id];
      const stage = mapSponsorToPipelineStage({
        ...sponsor,
        has_pending_claim:
          Boolean(sponsor.has_pending_claim) || Boolean(pendingClaim),
      });

      const latestAudit = latestAuditBySponsor[sponsor.id];
      const latestActivity = latestAudit
        ? `${latestAudit.action.replaceAll("_", " ")}`
        : sponsor.responded_at
        ? `Sponsor response: ${STATUS_LABELS[sponsor.status] || sponsor.status}`
        : sponsor.last_contacted_at
        ? "Outreach email sent"
        : pendingClaim
        ? "Ownership claim pending Admin review"
        : `Status: ${STATUS_LABELS[sponsor.status] || sponsor.status}`;

      const latestTimestamp =
        latestAudit?.created_at ||
        sponsor.responded_at ||
        sponsor.last_contacted_at ||
        sponsor.updated_at ||
        sponsor.created_at;

      const ownerId =
        sponsor.assigned_employee_id || pendingClaim?.requested_by || null;
      const ownerLabel = sponsor.assigned_employee_id
        ? profileNameMap[sponsor.assigned_employee_id] ||
          sponsor.assigned_employee_id.slice(0, 8)
        : pendingClaim
        ? `Requested by ${
            profileNameMap[pendingClaim.requested_by] ||
            pendingClaim.requested_by.slice(0, 8)
          }`
        : "Unassigned";

      const isOwner = sponsor.assigned_employee_id === currentUserId;
      const canUpdateStage =
        Boolean(sponsor.assigned_employee_id) &&
        (role === "admin" || isOwner);

      cards.push({
        key: `sponsor-${sponsor.id}`,
        sponsorId: sponsor.id,
        companyName: sponsor.company_name,
        industry: sponsor.category || "Industry not specified",
        stage,
        rawStatus: sponsor.status,
        assignedEmployeeId: ownerId,
        ownerLabel,
        latestActivity,
        latestTimestamp,
        notes: sponsor.response_notes,
        nextFollowupAt: sponsor.next_followup_at,
        canUpdateStage,
        sourceKind: "sponsor",
      });
    }

    // 2. Shortlisted sponsors from discovery_shortlists not yet saved into sponsors table
    for (const item of shortlists) {
      const normalized = item.company_name.trim().toLowerCase();
      if (seenCompanyNames.has(normalized)) continue;
      seenCompanyNames.add(normalized);

      cards.push({
        key: `shortlist-${item.id}`,
        sponsorId: null,
        companyName: item.company_name,
        industry: item.sponsor_data?.industry || "Industry not specified",
        stage: "shortlisted",
        rawStatus: "shortlisted",
        assignedEmployeeId: item.employee_id,
        ownerLabel: `Shortlisted by ${
          profileNameMap[item.employee_id] || item.employee_id.slice(0, 8)
        }`,
        latestActivity: "Saved to shortlist",
        latestTimestamp: item.created_at,
        canUpdateStage: false,
        sourceKind: "shortlist",
        discoveryId: item.discovery_id,
      });
    }

    // 3. Discovered sponsors from discovery_searches not yet shortlisted or saved
    for (const search of searches) {
      const results = Array.isArray(search.sponsor_results)
        ? search.sponsor_results
        : [];
      for (const res of results) {
        const name = (res?.companyName || "").trim();
        if (!name) continue;
        const normalized = name.toLowerCase();
        if (seenCompanyNames.has(normalized)) continue;
        seenCompanyNames.add(normalized);

        cards.push({
          key: `discovery-${search.id}-${normalized}`,
          sponsorId: null,
          companyName: name,
          industry: res?.industry || "Industry not specified",
          stage: "discovered",
          rawStatus: "not_contacted",
          assignedEmployeeId: search.employee_id,
          ownerLabel: `Discovered by ${
            profileNameMap[search.employee_id] ||
            search.employee_id.slice(0, 8)
          }`,
          latestActivity: search.event_details?.eventName
            ? `Matched for ${search.event_details.eventName}`
            : "AI Discovery match",
          latestTimestamp: search.created_at,
          canUpdateStage: false,
          sourceKind: "discovery",
          discoveryId: search.id,
        });
      }
    }

    return cards;
  }, [
    sponsors,
    shortlists,
    searches,
    pendingClaimBySponsor,
    latestAuditBySponsor,
    profileNameMap,
    currentUserId,
    role,
  ]);

  const filteredCards = useMemo(() => {
    return pipelineCards.filter((card) => {
      if (
        searchTerm.trim() &&
        !`${card.companyName} ${card.industry}`
          .toLowerCase()
          .includes(searchTerm.trim().toLowerCase())
      ) {
        return false;
      }

      if (employeeFilter === "unassigned") {
        if (card.assignedEmployeeId && card.sourceKind === "sponsor") {
          return false;
        }
      } else if (employeeFilter !== "all") {
        if (card.assignedEmployeeId !== employeeFilter) {
          return false;
        }
      }

      return true;
    });
  }, [pipelineCards, searchTerm, employeeFilter]);
  const followupGroups = useMemo(() => {
  if (currentTime === null) {
    return { overdue: [], dueToday: [], upcoming: [] };
  }

  const now = new Date(currentTime);
  const startOfTomorrow = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1
  );

  const scheduled = filteredCards.filter(
    (card) =>
      card.sponsorId &&
      card.nextFollowupAt &&
      !Number.isNaN(new Date(card.nextFollowupAt).getTime()) &&
      (role === "admin" || card.assignedEmployeeId === currentUserId)
  );

  const overdue = scheduled.filter(
    (card) => new Date(card.nextFollowupAt!).getTime() < currentTime
  );

  const dueToday = scheduled.filter((card) => {
    const date = new Date(card.nextFollowupAt!);
    return date.getTime() >= currentTime && date < startOfTomorrow;
  });

  const upcoming = scheduled.filter(
    (card) =>
      new Date(card.nextFollowupAt!).getTime() >= startOfTomorrow.getTime()
  );

  return { overdue, dueToday, upcoming };
}, [filteredCards, role, currentUserId, currentTime]);
  async function handleStageUpdate(card: PipelineCard) {
    if (!card.sponsorId) return;

    const nextStatus = stageTarget[card.sponsorId];
    if (!nextStatus) {
      setError("Select a valid target stage before updating.");
      return;
    }

    setUpdatingId(card.sponsorId);
    setError("");
    setSuccess("");

    const { error: rpcError } = await supabase.rpc(
      "update_sponsor_pipeline_stage",
      {
        p_sponsor_id: card.sponsorId,
        p_new_status: nextStatus,
        p_notes: stageNote[card.sponsorId]?.trim() || null,
      }
    );

    setUpdatingId(null);

    if (rpcError) {
      setError(rpcError.message);
      return;
    }

    if (
      [
        "interested",
        "meeting_scheduled",
        "negotiation",
        "ready_to_sponsor",
        "successfully_closed",
        "declined",
      ].includes(nextStatus)
    ) {
      await supabase
        .from("sponsors")
        .update({ next_followup_at: null })
        .eq("id", card.sponsorId);
    }

    await syncUpcomingMeetingReminders();

    setSuccess(
      `${card.companyName} moved to ${STATUS_LABELS[nextStatus] || nextStatus} and logged to audit trail.`
    );
    setStageTarget((prev) => ({ ...prev, [card.sponsorId!]: "" }));
    setStageNote((prev) => ({ ...prev, [card.sponsorId!]: "" }));
    await loadPipeline();
  }
  async function handleFollowupSave(card: PipelineCard) {
    if (!card.sponsorId) return;

    const selectedDate = followupDate[card.sponsorId] ?? "";

    if (selectedDate && Number.isNaN(new Date(selectedDate).getTime())) {
      setError("Please choose a valid follow-up date and time.");
      return;
    }

    setUpdatingId(card.sponsorId);
    setError("");
    setSuccess("");

    try {
      const { error: updateError } = await supabase
        .from("sponsors")
        .update({
          next_followup_at: selectedDate
            ? new Date(selectedDate).toISOString()
            : null,
        })
        .eq("id", card.sponsorId);

      if (updateError) throw updateError;

      await syncUpcomingMeetingReminders();

      setSuccess(
        selectedDate
          ? `Follow-up scheduled for ${card.companyName}.`
          : `Follow-up cleared for ${card.companyName}.`
      );
      await loadPipeline();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save follow-up.");
    } finally {
      setUpdatingId(null);
    }
  }

  async function logout() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  const employees = profiles.filter((p) => p.role === "employee");

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#111] text-white">
        Loading Sponsor Pipeline...
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#111] text-white">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 px-6 py-5 md:px-12">
        <Link href="/dashboard" className="text-2xl font-bold">
          Sponsor<span className="text-[#B7352D]">Scout</span>
        </Link>

        <nav className="flex flex-wrap items-center gap-4 text-sm">
          <Link href="/dashboard" className="text-white/70 hover:text-[#D65A50]">
            Dashboard
          </Link>
          {role === "admin" ? (
            <>
              <Link
                href="/admin/analytics"
                className="text-white/70 hover:text-[#D65A50]"
              >
                Admin Analytics
              </Link>
              <Link
                href="/admin/approvals"
                className="text-white/70 hover:text-[#D65A50]"
              >
                Admin Approvals
              </Link>
            </>
          ) : (
            <>
              <Link
                href="/employee/sponsors"
                className="text-white/70 hover:text-[#D65A50]"
              >
                My Sponsors
              </Link>
              <Link
                href="/employee/submit"
                className="text-white/70 hover:text-[#D65A50]"
              >
                Outreach
              </Link>
            </>
          )}
          <Link
            href="/calendar"
            className="text-white/70 hover:text-[#D65A50]"
          >
            Calendar
          </Link>
          <NotificationsBell />
          <button
            onClick={logout}
            className="rounded-lg border border-white/20 px-4 py-2 hover:bg-white/10"
          >
            Log out
          </button>
        </nav>
      </header>

      <section className="mx-auto max-w-[1600px] px-6 py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-widest text-[#E15A50]">
              {role === "admin" ? "ADMIN PIPELINE OVERSIGHT" : "EMPLOYEE PIPELINE"}
            </p>
            <h1 className="mt-2 text-3xl font-bold">
              Sponsor Pipeline Management
            </h1>
            <p className="mt-2 text-sm text-gray-400">
              {role === "admin"
                ? "Oversee every sponsor across all 10 pipeline stages with full audit history."
                : "Track your discovered, claimed, and assigned sponsors through permitted outreach and deal stages."}
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={syncingReplies}
              onClick={() => void handleSyncReplies(false)}
              className="rounded-lg border border-emerald-500/40 px-4 py-2 text-sm font-semibold text-emerald-300 hover:bg-emerald-500/15 disabled:opacity-50"
            >
              {syncingReplies ? "Checking Replies..." : "↻ Sync Email Replies"}
            </button>
            <button
              type="button"
              onClick={() => void loadPipeline()}
              className="rounded-lg border border-[#B7352D] px-4 py-2 text-sm font-semibold hover:bg-[#B7352D]"
            >
              Refresh Pipeline
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-5 rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
            {error}
          </div>
        )}

        {success && (
          <div className="mt-5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-300">
            {success}
          </div>
        )}

        {/* Controls */}
        <div className="mt-6 grid gap-4 rounded-xl border border-white/10 bg-[#181818] p-4 md:grid-cols-3">
          <input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filter by sponsor name or industry..."
            className="w-full rounded-md border border-white/15 bg-[#111] p-2.5 text-sm text-white"
          />

          {role === "admin" && (
            <select
              value={employeeFilter}
              onChange={(e) => setEmployeeFilter(e.target.value)}
              className="w-full rounded-md border border-white/15 bg-[#111] p-2.5 text-sm text-white"
            >
              <option value="all">All Employees &amp; Unassigned</option>
              <option value="unassigned">Unassigned Only</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.full_name || emp.id.slice(0, 8)}
                </option>
              ))}
            </select>
          )}

          <div className="flex items-center text-xs text-gray-400">
            Showing {filteredCards.length} sponsors across {PIPELINE_STAGES.length}{" "}
            pipeline stages
          </div>
        </div>
          <section className="mt-8">
  <h2 className="mb-4 text-xl font-semibold text-white">
    Follow-up Overview
  </h2>

  <div className="grid gap-4 md:grid-cols-3">
    {[
      { title: "Overdue", items: followupGroups.overdue },
      { title: "Due Today", items: followupGroups.dueToday },
      { title: "Upcoming", items: followupGroups.upcoming },
    ].map((group) => (
      <div
        key={group.title}
        className="rounded-xl border border-white/10 bg-white/5 p-4"
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-semibold text-white">{group.title}</h3>
          <span className="rounded-full bg-white/10 px-3 py-1 text-sm text-white">
            {group.items.length}
          </span>
        </div>

        {group.items.length === 0 ? (
          <p className="text-sm text-gray-400">
            No follow-ups in this category.
          </p>
        ) : (
          <div className="space-y-3">
            {group.items.slice(0, 5).map((card) => (
              <div
                key={card.key}
                className="rounded-lg bg-black/20 p-3"
              >
                <p className="font-medium text-white">
                  {card.companyName}
                </p>
                <p className="mt-1 text-xs text-gray-400">
                  {new Date(card.nextFollowupAt!).toLocaleString()}
                </p>
                {role === "admin" && (
                  <p className="mt-1 text-xs text-gray-400">
                    Owner: {card.ownerLabel}
                  </p>
                )}
              </div>
            ))}

            {group.items.length > 5 && (
              <p className="text-xs text-gray-400">
                +{group.items.length - 5} more
              </p>
            )}
          </div>
        )}
      </div>
    ))}
  </div>
</section>
        {/* 10-Stage Kanban Pipeline Board */}
        <div className="mt-8 flex gap-4 overflow-x-auto pb-6">
          {PIPELINE_STAGES.map((stage) => {
            const preInterestFollowupStages = new Set<PipelineStageKey>([
              "approved_assigned",
              "contacted",
              "follow_up",
            ]);
            const stageCards = filteredCards.filter((card) => {
              const hasScheduledFollowup =
                Boolean(card.nextFollowupAt) &&
                preInterestFollowupStages.has(card.stage);

              if (stage.key === "follow_up") {
                return card.stage === "follow_up" || hasScheduledFollowup;
              }

              return card.stage === stage.key && !hasScheduledFollowup;
            });

            return (
              <div
                key={stage.key}
                className="flex w-80 shrink-0 flex-col rounded-xl border border-white/10 bg-[#161616]"
              >
                <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: stage.color }}
                    />
                    <h2 className="text-sm font-semibold text-white">
                      {stage.order}. {stage.label}
                    </h2>
                  </div>
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs font-semibold text-white/80">
                    {stageCards.length}
                  </span>
                </div>

                <div className="flex-1 space-y-3 p-3">
                  {stageCards.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-white/10 p-4 text-center text-xs text-gray-500">
                      No sponsors in this stage
                    </p>
                  ) : (
                    stageCards.map((card) => {
                      const nextOptions = card.sponsorId
                        ? getAllowedNextStatuses(
                            card.rawStatus,
                            card.canUpdateStage,
                            role === "admin"
                          )
                        : [];

                      return (
                        <article
                          key={card.key}
                          className="rounded-lg border border-white/10 bg-[#1E1E1E] p-4 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-sm font-semibold text-white">
                              {card.companyName}
                            </h3>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] ${stage.badgeClass}`}
                            >
                              {stage.label}
                            </span>
                          </div>

                          <p className="mt-1 text-gray-400">{card.industry}</p>

                          <p className="mt-2 text-white/80">
                            <span className="text-gray-400">Owner: </span>
                            {card.ownerLabel}
                          </p>

                          <p className="mt-1 text-white/70">
                            <span className="text-gray-400">Activity: </span>
                            {card.latestActivity}
                          </p>
                          {card.nextFollowupAt && (
  <p className="mt-1 text-sm text-amber-400">
    <span className="text-gray-400">Next follow-up: </span>
    {new Date(card.nextFollowupAt).toLocaleString()}
  </p>
)}

                          <p className="mt-1 text-[11px] text-gray-500">
                            Updated:{" "}
                            {new Date(card.latestTimestamp).toLocaleString()}
                          </p>

                          {card.notes && (
                            <p className="mt-2 rounded bg-[#111] p-2 text-[11px] text-gray-300">
                              {card.notes}
                            </p>
                          )}

                          {card.sponsorId && (
                            <div className="mt-3 space-y-2 border-t border-white/10 pt-3">
                              {card.canUpdateStage && nextOptions.length > 0 ? (
                                <>
                                  <select
                                    value={stageTarget[card.sponsorId] || ""}
                                    onChange={(e) =>
                                      setStageTarget((prev) => ({
                                        ...prev,
                                        [card.sponsorId!]: e.target.value,
                                      }))
                                    }
                                    className="w-full rounded border border-white/15 bg-[#111] p-2 text-xs text-white"
                                  >
                                    <option value="">
                                      Move to next stage...
                                    </option>
                                    {nextOptions.map((opt) => (
                                      <option key={opt.value} value={opt.value}>
                                        {opt.label}
                                      </option>
                                    ))}
                                  </select>

                                  <input
                                    value={stageNote[card.sponsorId] || ""}
                                    onChange={(e) =>
                                      setStageNote((prev) => ({
                                        ...prev,
                                        [card.sponsorId!]: e.target.value,
                                      }))
                                    }
                                    placeholder="Stage update note (optional)"
                                    className="w-full rounded border border-white/15 bg-[#111] p-2 text-xs text-white"
                                  />

                                  <button
                                    type="button"
                                    disabled={
                                      updatingId === card.sponsorId ||
                                      !stageTarget[card.sponsorId]
                                    }
                                    onClick={() => void handleStageUpdate(card)}
                                    className="w-full rounded bg-[#B7352D] py-1.5 text-xs font-semibold text-white hover:bg-[#8F2926] disabled:opacity-50"
                                  >
                                    {updatingId === card.sponsorId
                                      ? "Updating..."
                                      : "Update Stage"}
                                  </button>
                                </>
                              ) : (
                                <p className="text-[11px] text-gray-500">
                                  {card.rawStatus === "declined" ||
                                  card.rawStatus === "successfully_closed"
                                    ? "Terminal stage (Admin required to reopen)."
                                    : "Claim & Admin approval required before advancing."}
                                </p>
                              )}
{card.canUpdateStage && (
  <div className="space-y-2 border-t border-white/10 pt-3">
    <label className="block text-gray-300">
      Schedule next follow-up
    </label>

    <input
      type="datetime-local"
      value={
        followupDate[card.sponsorId!] ??
        (card.nextFollowupAt
          ? new Date(
              new Date(card.nextFollowupAt).getTime() -
              new Date(card.nextFollowupAt).getTimezoneOffset() * 60000
            ).toISOString().slice(0, 16)
          : "")
      }
onChange={(event) => {
  console.log("DATE CHANGE FIRED:", event.currentTarget.value);
        const value = event.currentTarget.value;
        setFollowupDate((previous) => ({
          ...previous,
          [card.sponsorId as string]: value,
        }));
      }}
      onInput={(event) => {
        const value = event.currentTarget.value;
        setFollowupDate((previous) => ({
          ...previous,
          [card.sponsorId as string]: value,
        }));
      }}
      className="w-full rounded border border-white/15 bg-[#111] p-2 text-xs text-white"
    />

    <button
      type="button"
      disabled={updatingId === card.sponsorId}
      onClick={() => void handleFollowupSave(card)}
      className="w-full rounded bg-[#B7352D] py-1.5 text-xs font-semibold text-white disabled:opacity-50"
    >
      Save Follow-up
    </button>
    {card.nextFollowupAt && (
  <button
    type="button"
    disabled={updatingId === card.sponsorId}
    onClick={() => {
      setFollowupDate((previous) => ({
        ...previous,
        [card.sponsorId!]: "",
      }));
      void handleFollowupSave({
        ...card,
        nextFollowupAt: null,
      });
    }}
    className="w-full rounded border border-emerald-500/40 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-50"
  >
    Mark as Completed
  </button>
)}
  </div>
)}
                              {card.rawStatus === "interested" && card.canUpdateStage && card.sponsorId && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setScheduleModalSponsorId(card.sponsorId!)
                                  }
                                  className="block w-full rounded border border-emerald-500/40 bg-emerald-500/10 py-1.5 text-center text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20"
                                >
                                  Select Meeting Date →
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setHistoryCard(card)}
                                className="w-full rounded border border-white/15 py-1.5 text-[11px] text-white/80 hover:border-[#B7352D]"
                              >
                                View Sponsor History
                              </button>
                            </div>
                          )}

                          {!card.sponsorId && card.discoveryId && (
                            <div className="mt-3 border-t border-white/10 pt-2">
                              <Link
                                href={`/results?discoveryId=${encodeURIComponent(
                                  card.discoveryId
                                )}`}
                                className="text-[11px] text-[#D65A50] underline"
                              >
                                Open Discovery Report →
                              </Link>
                            </div>
                          )}
                        </article>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Sponsor History Modal */}
        {historyCard && historyCard.sponsorId && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
            <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-white/15 bg-[#181818] p-6">
              <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
                <div>
                  <h3 className="text-xl font-bold text-white">
                    {historyCard.companyName} — History
                  </h3>
                  <p className="mt-1 text-xs text-gray-400">
                    Owner: {historyCard.ownerLabel}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setHistoryCard(null)}
                  className="rounded border border-white/20 px-3 py-1 text-xs text-white/80 hover:bg-white/10"
                >
                  Close
                </button>
              </div>

              <div className="mt-5">
                <h4 className="text-sm font-semibold text-[#E15A50]">
                  Assignment History
                </h4>
                {assignments.filter(
                  (a) => a.sponsor_id === historyCard.sponsorId
                ).length === 0 ? (
                  <p className="mt-2 text-xs text-gray-400">
                    No assignment records found.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {assignments
                      .filter((a) => a.sponsor_id === historyCard.sponsorId)
                      .map((a) => (
                        <li
                          key={a.id}
                          className="rounded border border-white/10 bg-[#111] p-3 text-xs"
                        >
                          <p className="text-white">
                            Assigned to{" "}
                            <span className="font-semibold">
                              {profileNameMap[a.employee_id] || a.employee_id}
                            </span>
                            {a.previous_employee_id
                              ? ` (from ${
                                  profileNameMap[a.previous_employee_id] ||
                                  a.previous_employee_id
                                })`
                              : ""}
                          </p>
                          {a.reason && (
                            <p className="mt-1 text-gray-400">
                              Reason: {a.reason}
                            </p>
                          )}
                          <p className="mt-1 text-[11px] text-gray-500">
                            {new Date(a.assigned_at).toLocaleString()}
                          </p>
                        </li>
                      ))}
                  </ul>
                )}
              </div>

              {role === "admin" && (
                <div className="mt-6">
                  <h4 className="text-sm font-semibold text-[#E15A50]">
                    Audit Trail
                  </h4>
                  {auditLogs.filter(
                    (l) => l.sponsor_id === historyCard.sponsorId
                  ).length === 0 ? (
                    <p className="mt-2 text-xs text-gray-400">
                      No audit logs recorded for this sponsor yet.
                    </p>
                  ) : (
                    <ul className="mt-2 space-y-2">
                      {auditLogs
                        .filter((l) => l.sponsor_id === historyCard.sponsorId)
                        .map((log) => (
                          <li
                            key={log.id}
                            className="rounded border border-white/10 bg-[#111] p-3 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-white">
                                {log.action.replaceAll("_", " ")}
                              </span>
                              <span className="text-[11px] text-gray-500">
                                {new Date(log.created_at).toLocaleString()}
                              </span>
                            </div>
                            <p className="mt-1 text-gray-400">
                              Actor:{" "}
                              {log.actor_id
                                ? profileNameMap[log.actor_id] || log.actor_id
                                : "System"}
                            </p>
                            {log.details && (
                              <pre className="mt-1.5 overflow-x-auto rounded bg-black/40 p-2 text-[11px] text-gray-300">
                                {JSON.stringify(log.details, null, 2)}
                              </pre>
                            )}
                          </li>
                        ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
        <ScheduleMeetingModal
          key={scheduleModalSponsorId || "closed"}
          open={Boolean(scheduleModalSponsorId)}
          sponsors={sponsors.map(
            (s): CalendarSponsor => ({
              id: s.id,
              company_name: s.company_name,
              category: s.category,
              status: s.status,
              assigned_employee_id: s.assigned_employee_id,
              contact_name: s.contact_name,
              contact_email: s.contact_email,
              response_notes: s.response_notes,
              followup_count: Number(
                (s as unknown as { followup_count?: number | null }).followup_count ?? 0
              ),
            })
          )}
          initialSponsorId={scheduleModalSponsorId}
          employeeNameMap={profileNameMap}
          onClose={() => setScheduleModalSponsorId("")}
          onScheduled={async () => {
            setSuccess(
              "Meeting arranged! Sponsor moved to Meeting Scheduled and notification sent."
            );
            await loadPipeline();
          }}
        />
      </section>
    </main>
  );
}
