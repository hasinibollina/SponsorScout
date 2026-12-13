"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import NotificationsBell from "../../../components/NotificationsBell";
import { supabase } from "../../../lib/supabase";
import {
  PIPELINE_STAGES,
  PipelineStageKey,
  isClosedWonStatus,
  isInProgressStatus,
  mapSponsorToPipelineStage,
} from "../../../lib/pipeline";

type ProfileRow = {
  id: string;
  full_name: string | null;
  role: "admin" | "employee";
  created_at: string;
};

type SponsorRow = {
  id: string;
  company_name: string;
  category: string | null;
  status: string;
  assigned_employee_id: string | null;
  has_pending_claim?: boolean | null;
  created_at: string;
  updated_at: string;
};

type ApprovalRow = {
  id: string;
  sponsor_id: string;
  requested_by: string;
  action_type: string;
  status: string;
  rejection_reason?: string | null;
  created_at: string;
  reviewed_at: string | null;
};

type DiscoverySearchRow = {
  id: string;
  employee_id: string;
  sponsor_results: unknown[];
  created_at: string;
};

type ShortlistRow = {
  id: string;
  employee_id: string;
  discovery_id: string;
  company_name: string;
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

type DatePreset = "all" | "today" | "7d" | "30d" | "custom";

export default function AdminAnalyticsPage() {
  const router = useRouter();

  const [profiles, setProfiles] = useState<ProfileRow[]>([]);
  const [sponsors, setSponsors] = useState<SponsorRow[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRow[]>([]);
  const [searches, setSearches] = useState<DiscoverySearchRow[]>([]);
  const [shortlists, setShortlists] = useState<ShortlistRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);

  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [employeeFilter, setEmployeeFilter] = useState<string>("all");
  const [stageFilter, setStageFilter] = useState<string>("all");
  const [hoveredStage, setHoveredStage] = useState<PipelineStageKey | null>(
    null
  );

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchAnalyticsData = useCallback(async () => {
    const { data: authData, error: authError } =
      await supabase.auth.getUser();

    if (authError || !authData.user) {
      router.replace("/login");
      return;
    }

    const { data: myProfile, error: profileCheckError } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", authData.user.id)
      .single();

    if (profileCheckError || myProfile?.role !== "admin") {
      router.replace("/dashboard");
      return;
    }

    const [
      profilesRes,
      sponsorsRes,
      approvalsRes,
      auditRes,
      searchesRes,
      shortlistsRes,
    ] = await Promise.all([
      supabase
        .from("profiles")
        .select("id, full_name, role, created_at")
        .order("full_name"),
      supabase
        .from("sponsors")
        .select("*")
        .order("updated_at", { ascending: false }),
      supabase
        .from("approval_requests")
        .select(
          "id, sponsor_id, requested_by, action_type, status, created_at, reviewed_at"
        )
        .order("created_at", { ascending: false }),
      supabase
        .from("audit_logs")
        .select("id, actor_id, sponsor_id, action, details, created_at")
        .order("created_at", { ascending: false })
        .limit(40),
      supabase
        .from("discovery_searches")
        .select("id, employee_id, sponsor_results, created_at")
        .order("created_at", { ascending: false }),
      supabase
        .from("discovery_shortlists")
        .select("id, employee_id, discovery_id, company_name, created_at")
        .order("created_at", { ascending: false }),
    ]);

    const errors = [
      profilesRes.error,
      sponsorsRes.error,
      approvalsRes.error,
      auditRes.error,
    ].filter(Boolean);

    if (errors.length > 0) {
      setError(errors[0]!.message);
      setLoading(false);
      return;
    }

    setProfiles((profilesRes.data || []) as ProfileRow[]);
    setSponsors((sponsorsRes.data || []) as SponsorRow[]);
    setApprovals((approvalsRes.data || []) as ApprovalRow[]);
    setAuditLogs((auditRes.data || []) as AuditLogRow[]);

    if (!searchesRes.error && searchesRes.data) {
      setSearches(searchesRes.data as DiscoverySearchRow[]);
    }
    if (!shortlistsRes.error && shortlistsRes.data) {
      setShortlists(shortlistsRes.data as ShortlistRow[]);
    }

    setLoading(false);
  }, [router]);

  const loadAnalytics = useCallback(async () => {
    setError("");
    setLoading(true);
    await fetchAnalyticsData();
  }, [fetchAnalyticsData]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchAnalyticsData();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchAnalyticsData]);

  const dateBounds = useMemo(() => {
    const now = new Date();
    let start: Date | null = null;
    let end: Date | null = null;

    if (datePreset === "today") {
      start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    } else if (datePreset === "7d") {
      start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    } else if (datePreset === "30d") {
      start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    } else if (datePreset === "custom") {
      if (customFrom) start = new Date(`${customFrom}T00:00:00`);
      if (customTo) end = new Date(`${customTo}T23:59:59.999`);
    }

    return { start, end };
  }, [datePreset, customFrom, customTo]);

  const isWithinDateRange = useCallback(
    (isoDate: string | null | undefined) => {
      if (!isoDate) return true;
      const d = new Date(isoDate);
      if (Number.isNaN(d.getTime())) return true;
      if (dateBounds.start && d < dateBounds.start) return false;
      if (dateBounds.end && d > dateBounds.end) return false;
      return true;
    },
    [dateBounds]
  );

  const profileMap = useMemo(() => {
    const map: Record<string, ProfileRow> = {};
    for (const p of profiles) {
      map[p.id] = p;
    }
    return map;
  }, [profiles]);

  const sponsorMap = useMemo(() => {
    const map: Record<string, SponsorRow> = {};
    for (const s of sponsors) {
      map[s.id] = s;
    }
    return map;
  }, [sponsors]);

  const pendingClaimSponsorIds = useMemo(() => {
    return new Set(
      approvals
        .filter((a) => a.action_type === "sponsor_claim" && a.status === "pending")
        .map((a) => a.sponsor_id)
    );
  }, [approvals]);

  const employees = useMemo(
    () => profiles.filter((p) => p.role === "employee"),
    [profiles]
  );

  const filteredSponsors = useMemo(() => {
    return sponsors.filter((sponsor) => {
      if (!isWithinDateRange(sponsor.created_at)) return false;

      if (employeeFilter === "unassigned" && sponsor.assigned_employee_id) {
        return false;
      }
      if (
        employeeFilter !== "all" &&
        employeeFilter !== "unassigned" &&
        sponsor.assigned_employee_id !== employeeFilter
      ) {
        return false;
      }

      if (stageFilter !== "all") {
        const stage = mapSponsorToPipelineStage({
          ...sponsor,
          has_pending_claim:
            Boolean(sponsor.has_pending_claim) ||
            pendingClaimSponsorIds.has(sponsor.id),
        });
        if (stage !== stageFilter) return false;
      }

      return true;
    });
  }, [
    sponsors,
    isWithinDateRange,
    employeeFilter,
    stageFilter,
    pendingClaimSponsorIds,
  ]);

  const filteredClaimApprovals = useMemo(() => {
    return approvals.filter((req) => {
      if (req.action_type !== "sponsor_claim") return false;
      if (!isWithinDateRange(req.created_at)) return false;
      if (
        employeeFilter !== "all" &&
        employeeFilter !== "unassigned" &&
        req.requested_by !== employeeFilter
      ) {
        return false;
      }
      return true;
    });
  }, [approvals, isWithinDateRange, employeeFilter]);

  const filteredSearches = useMemo(() => {
    return searches.filter((s) => {
      if (!isWithinDateRange(s.created_at)) return false;
      if (
        employeeFilter !== "all" &&
        employeeFilter !== "unassigned" &&
        s.employee_id !== employeeFilter
      ) {
        return false;
      }
      return true;
    });
  }, [searches, isWithinDateRange, employeeFilter]);

  const filteredShortlists = useMemo(() => {
    return shortlists.filter((s) => {
      if (!isWithinDateRange(s.created_at)) return false;
      if (
        employeeFilter !== "all" &&
        employeeFilter !== "unassigned" &&
        s.employee_id !== employeeFilter
      ) {
        return false;
      }
      return true;
    });
  }, [shortlists, isWithinDateRange, employeeFilter]);

  const filteredAuditLogs = useMemo(() => {
    return auditLogs.filter((log) => {
      if (!isWithinDateRange(log.created_at)) return false;
      if (
        employeeFilter !== "all" &&
        employeeFilter !== "unassigned" &&
        log.actor_id !== employeeFilter &&
        sponsorMap[log.sponsor_id || ""]?.assigned_employee_id !== employeeFilter
      ) {
        return false;
      }
      return true;
    });
  }, [auditLogs, isWithinDateRange, employeeFilter, sponsorMap]);

  // Core KPI metrics computed strictly from real Supabase records
  const kpis = useMemo(() => {
    const totalEmployees = employees.length;
    const discoveredFromSearches = filteredSearches.reduce(
      (sum, row) =>
        sum + (Array.isArray(row.sponsor_results) ? row.sponsor_results.length : 0),
      0
    );
    const totalSavedSponsors = filteredSponsors.length;
    const assignedSponsors = filteredSponsors.filter(
      (s) => Boolean(s.assigned_employee_id)
    ).length;

    const pendingClaims = filteredClaimApprovals.filter(
      (a) => a.status === "pending"
    ).length;
    const approvedClaims = filteredClaimApprovals.filter(
      (a) => a.status === "approved"
    ).length;
    const rejectedClaims = filteredClaimApprovals.filter(
      (a) => a.status === "rejected"
    ).length;

    const interestedSponsors = filteredSponsors.filter(
      (s) => s.status === "interested"
    ).length;
    const declinedSponsors = filteredSponsors.filter(
      (s) => s.status === "declined"
    ).length;
    const inProgressSponsors = filteredSponsors.filter((s) =>
      isInProgressStatus(s.status)
    ).length;
    const successfullyClosedSponsors = filteredSponsors.filter((s) =>
      isClosedWonStatus(s.status)
    ).length;

    return {
      totalEmployees,
      discoveredFromSearches,
      totalSavedSponsors,
      assignedSponsors,
      pendingClaims,
      approvedClaims,
      rejectedClaims,
      interestedSponsors,
      declinedSponsors,
      inProgressSponsors,
      successfullyClosedSponsors,
    };
  }, [employees, filteredSearches, filteredSponsors, filteredClaimApprovals]);

  // Stage distribution counts across all 10 pipeline stages
  const stageDistribution = useMemo(() => {
    const counts: Record<PipelineStageKey, number> = {
      discovered: 0,
      shortlisted: 0,
      claim_requested: 0,
      approved_assigned: 0,
      contacted: 0,
      interested: 0,
      meeting_scheduled: 0,
      negotiation: 0,
      successfully_closed: 0,
      declined_lost: 0,
    };

    const savedCompanyNames = new Set(
      filteredSponsors.map((s) => s.company_name.trim().toLowerCase())
    );

    for (const sponsor of filteredSponsors) {
      const stage = mapSponsorToPipelineStage({
        ...sponsor,
        has_pending_claim:
          Boolean(sponsor.has_pending_claim) ||
          pendingClaimSponsorIds.has(sponsor.id),
      });
      counts[stage] += 1;
    }

    // Include shortlisted items from discovery_shortlists not yet promoted to sponsors table
    if (stageFilter === "all" || stageFilter === "shortlisted") {
      const uniqueShortlistKeys = new Set<string>();
      for (const item of filteredShortlists) {
        const normalized = item.company_name.trim().toLowerCase();
        if (!savedCompanyNames.has(normalized) && !uniqueShortlistKeys.has(normalized)) {
          uniqueShortlistKeys.add(normalized);
          counts.shortlisted += 1;
        }
      }
    }

    return PIPELINE_STAGES.map((stage) => ({
      ...stage,
      count: counts[stage.key],
    }));
  }, [filteredSponsors, filteredShortlists, pendingClaimSponsorIds, stageFilter]);

  const maxStageCount = Math.max(
    1,
    ...stageDistribution.map((item) => item.count)
  );

  // Employee-wise assignment statistics
  const employeeStats = useMemo(() => {
    const targetEmployees =
      employeeFilter !== "all" && employeeFilter !== "unassigned"
        ? employees.filter((e) => e.id === employeeFilter)
        : employees;

    return targetEmployees.map((emp) => {
      const empSponsors = filteredSponsors.filter(
        (s) => s.assigned_employee_id === emp.id
      );
      const empPendingClaims = filteredClaimApprovals.filter(
        (a) => a.requested_by === emp.id && a.status === "pending"
      ).length;
      const empSearches = filteredSearches.filter(
        (s) => s.employee_id === emp.id
      ).length;
      const empInProgress = empSponsors.filter((s) =>
        isInProgressStatus(s.status)
      ).length;
      const empInterested = empSponsors.filter(
        (s) => s.status === "interested"
      ).length;
      const empClosed = empSponsors.filter((s) =>
        isClosedWonStatus(s.status)
      ).length;
      const empDeclined = empSponsors.filter(
        (s) => s.status === "declined"
      ).length;

      return {
        id: emp.id,
        name: emp.full_name || `Employee (${emp.id.slice(0, 8)})`,
        searches: empSearches,
        assigned: empSponsors.length,
        pendingClaims: empPendingClaims,
        inProgress: empInProgress,
        interested: empInterested,
        closed: empClosed,
        declined: empDeclined,
      };
    });
  }, [
    employees,
    employeeFilter,
    filteredSponsors,
    filteredClaimApprovals,
    filteredSearches,
  ]);

  const totalClaims =
    kpis.approvedClaims + kpis.rejectedClaims + kpis.pendingClaims;

  async function logout() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#111] text-white">
        Loading Admin analytics...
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
          <Link
            href="/admin/approvals"
            className="text-white/70 hover:text-[#D65A50]"
          >
            Admin Approvals
          </Link>
          <Link href="/pipeline" className="text-white/70 hover:text-[#D65A50]">
            Sponsor Pipeline
          </Link>
          <Link href="/calendar" className="text-white/70 hover:text-[#D65A50]">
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

      <section className="mx-auto max-w-7xl px-6 py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-widest text-[#E15A50]">
              ADMIN ANALYTICS
            </p>
            <h1 className="mt-2 text-3xl font-bold md:text-4xl">
              Sponsorship Performance &amp; Operations
            </h1>
            <p className="mt-2 text-sm text-gray-400">
              Live database analytics across employees, sponsor discovery,
              claims, pipeline progression, and audit activity.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadAnalytics()}
            className="rounded-lg border border-[#B7352D] px-4 py-2 text-sm font-semibold hover:bg-[#B7352D]"
          >
            Refresh Data
          </button>
        </div>

        {error && (
          <div className="mt-6 rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
            {error}
          </div>
        )}

        {/* Filters */}
        <div className="mt-8 grid gap-4 rounded-xl border border-white/10 bg-[#181818] p-5 md:grid-cols-4">
          <div>
            <label className="mb-1.5 block text-xs text-gray-400">
              Date Range
            </label>
            <select
              value={datePreset}
              onChange={(e) => setDatePreset(e.target.value as DatePreset)}
              className="w-full rounded-md border border-white/15 bg-[#111] p-2.5 text-sm text-white"
            >
              <option value="all">All Time</option>
              <option value="today">Today</option>
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
              <option value="custom">Custom Range</option>
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs text-gray-400">
              Employee Filter
            </label>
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
          </div>

          <div>
            <label className="mb-1.5 block text-xs text-gray-400">
              Pipeline Stage / Status Filter
            </label>
            <select
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value)}
              className="w-full rounded-md border border-white/15 bg-[#111] p-2.5 text-sm text-white"
            >
              <option value="all">All Pipeline Stages</option>
              {PIPELINE_STAGES.map((stage) => (
                <option key={stage.key} value={stage.key}>
                  {stage.order}. {stage.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={() => {
                setDatePreset("all");
                setCustomFrom("");
                setCustomTo("");
                setEmployeeFilter("all");
                setStageFilter("all");
              }}
              className="w-full rounded-md border border-white/15 px-4 py-2.5 text-sm text-white/80 hover:border-[#B7352D]"
            >
              Reset Filters
            </button>
          </div>

          {datePreset === "custom" && (
            <div className="grid gap-3 md:col-span-4 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-gray-400">From</label>
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="w-full rounded-md border border-white/15 bg-[#111] p-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-gray-400">To</label>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="w-full rounded-md border border-white/15 bg-[#111] p-2 text-sm text-white"
                />
              </div>
            </div>
          )}
        </div>

        {/* KPI Cards */}
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            title="Registered Employees"
            value={kpis.totalEmployees}
            subtitle="Active employee accounts"
          />
          <StatCard
            title="Discovered Sponsors"
            value={kpis.totalSavedSponsors}
            subtitle={`${kpis.discoveredFromSearches} AI discovery matches`}
          />
          <StatCard
            title="Claimed & Assigned"
            value={kpis.assignedSponsors}
            subtitle="Exclusively owned sponsors"
            accent="text-purple-300"
          />
          <StatCard
            title="Pending Claim Requests"
            value={kpis.pendingClaims}
            subtitle={`Approved: ${kpis.approvedClaims} · Rejected: ${kpis.rejectedClaims}`}
            accent="text-amber-300"
          />
          <StatCard
            title="Interested Sponsors"
            value={kpis.interestedSponsors}
            subtitle="Marked interested"
            accent="text-emerald-300"
          />
          <StatCard
            title="Declined Sponsors"
            value={kpis.declinedSponsors}
            subtitle="Declined / Lost"
            accent="text-red-300"
          />
          <StatCard
            title="In Progress"
            value={kpis.inProgressSponsors}
            subtitle="Contacted, Interested, Meeting, Negotiation"
            accent="text-sky-300"
          />
          <StatCard
            title="Successfully Closed"
            value={kpis.successfullyClosedSponsors}
            subtitle="Confirmed sponsorship deals"
            accent="text-green-400"
          />
        </div>

        {/* Charts Section */}
        <div className="mt-10 grid gap-6 lg:grid-cols-3">
          {/* Interactive Pipeline Stage Distribution Bar Chart */}
          <div className="rounded-xl border border-white/10 bg-[#181818] p-6 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold">
                  Pipeline Stage Distribution
                </h2>
                <p className="text-xs text-gray-400">
                  Click any stage bar to filter the dashboard by stage
                </p>
              </div>
              {hoveredStage && (
                <span className="rounded-full border border-white/15 bg-[#111] px-3 py-1 text-xs text-white/80">
                  {
                    stageDistribution.find((s) => s.key === hoveredStage)
                      ?.label
                  }
                  :{" "}
                  {
                    stageDistribution.find((s) => s.key === hoveredStage)
                      ?.count
                  }
                </span>
              )}
            </div>

            <div className="mt-6 space-y-3">
              {stageDistribution.map((stage) => {
                const widthPct =
                  stage.count === 0
                    ? 0
                    : Math.max((stage.count / maxStageCount) * 100, 4);
                const isSelected = stageFilter === stage.key;

                return (
                  <button
                    key={stage.key}
                    type="button"
                    onMouseEnter={() => setHoveredStage(stage.key)}
                    onMouseLeave={() => setHoveredStage(null)}
                    onClick={() =>
                      setStageFilter((prev) =>
                        prev === stage.key ? "all" : stage.key
                      )
                    }
                    className={`block w-full rounded-md p-1.5 text-left transition ${
                      isSelected ? "bg-white/10" : "hover:bg-white/5"
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="text-white/85">
                        {stage.order}. {stage.label}
                      </span>
                      <span className="font-semibold text-white">
                        {stage.count}
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${widthPct}%`,
                          backgroundColor: stage.color,
                        }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Claim Request Breakdown SVG Chart */}
          <div className="rounded-xl border border-white/10 bg-[#181818] p-6">
            <h2 className="text-lg font-semibold">Claim Request Outcomes</h2>
            <p className="text-xs text-gray-400">
              Approved vs Rejected vs Pending claims
            </p>

            {totalClaims === 0 ? (
              <p className="mt-8 rounded-lg border border-white/10 bg-[#111] p-6 text-center text-sm text-gray-400">
                No sponsor claim requests match the selected filters.
              </p>
            ) : (
              <div className="mt-6 flex flex-col items-center">
                <ClaimDonutChart
                  approved={kpis.approvedClaims}
                  rejected={kpis.rejectedClaims}
                  pending={kpis.pendingClaims}
                />

                <div className="mt-6 w-full space-y-2.5 text-sm">
                  <LegendRow
                    color="#10b981"
                    label="Approved Claims"
                    value={kpis.approvedClaims}
                    total={totalClaims}
                  />
                  <LegendRow
                    color="#ef4444"
                    label="Rejected Claims"
                    value={kpis.rejectedClaims}
                    total={totalClaims}
                  />
                  <LegendRow
                    color="#fbbf24"
                    label="Pending Claims"
                    value={kpis.pendingClaims}
                    total={totalClaims}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Employee-wise Assignment Statistics */}
        <div className="mt-10 rounded-xl border border-white/10 bg-[#181818] p-6">
          <h2 className="text-xl font-semibold">
            Employee-wise Sponsor Assignment Statistics
          </h2>
          <p className="mt-1 text-xs text-gray-400">
            Breakdown of assigned sponsors, discovery activity, pipeline progress,
            and closures per employee.
          </p>

          {employeeStats.length === 0 ? (
            <p className="mt-5 rounded-lg border border-white/10 bg-[#111] p-6 text-center text-sm text-gray-400">
              No registered employees found.
            </p>
          ) : (
            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-xs text-gray-400">
                    <th className="py-3 pr-4">Employee</th>
                    <th className="py-3 px-3">Searches</th>
                    <th className="py-3 px-3">Assigned</th>
                    <th className="py-3 px-3">Pending Claims</th>
                    <th className="py-3 px-3">In Progress</th>
                    <th className="py-3 px-3">Interested</th>
                    <th className="py-3 px-3">Closed</th>
                    <th className="py-3 px-3">Declined</th>
                    <th className="py-3 pl-3">Close Rate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {employeeStats.map((row) => {
                    const rate =
                      row.assigned > 0
                        ? Math.round((row.closed / row.assigned) * 100)
                        : 0;
                    return (
                      <tr key={row.id} className="hover:bg-white/5">
                        <td className="py-3 pr-4 font-medium text-white">
                          {row.name}
                        </td>
                        <td className="py-3 px-3 text-gray-300">
                          {row.searches}
                        </td>
                        <td className="py-3 px-3 font-semibold text-purple-300">
                          {row.assigned}
                        </td>
                        <td className="py-3 px-3 text-amber-300">
                          {row.pendingClaims}
                        </td>
                        <td className="py-3 px-3 text-sky-300">
                          {row.inProgress}
                        </td>
                        <td className="py-3 px-3 text-emerald-300">
                          {row.interested}
                        </td>
                        <td className="py-3 px-3 font-semibold text-green-400">
                          {row.closed}
                        </td>
                        <td className="py-3 px-3 text-red-300">
                          {row.declined}
                        </td>
                        <td className="py-3 pl-3 text-gray-300">{rate}%</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Recent System Activity from audit_logs */}
        <div className="mt-10 rounded-xl border border-white/10 bg-[#181818] p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xl font-semibold">Recent System Activity</h2>
              <p className="mt-1 text-xs text-gray-400">
                Latest events recorded in the audit_logs table.
              </p>
            </div>
            <Link
              href="/pipeline"
              className="text-xs font-semibold text-[#E15A50] hover:underline"
            >
              Open Pipeline Board →
            </Link>
          </div>

          {filteredAuditLogs.length === 0 ? (
            <p className="mt-5 rounded-lg border border-white/10 bg-[#111] p-6 text-center text-sm text-gray-400">
              No audit log activity matches the selected filters.
            </p>
          ) : (
            <div className="mt-5 space-y-3">
              {filteredAuditLogs.slice(0, 15).map((log) => {
                const actorName = log.actor_id
                  ? profileMap[log.actor_id]?.full_name ||
                    log.actor_id.slice(0, 8)
                  : "System";
                const sponsorName = log.sponsor_id
                  ? sponsorMap[log.sponsor_id]?.company_name ||
                    log.sponsor_id.slice(0, 8)
                  : "N/A";

                return (
                  <div
                    key={log.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#111] p-4 text-sm"
                  >
                    <div>
                      <span className="rounded bg-[#B7352D]/20 px-2 py-0.5 text-xs font-semibold text-[#E15A50]">
                        {log.action.replaceAll("_", " ")}
                      </span>
                      <span className="ml-2 font-medium text-white">
                        {sponsorName}
                      </span>
                      <span className="ml-2 text-xs text-gray-400">
                        by {actorName}
                      </span>
                      {log.details &&
                        typeof log.details === "object" &&
                        "new_stage" in log.details && (
                          <span className="ml-2 text-xs text-emerald-300">
                            ({String(log.details.previous_stage || "")} →{" "}
                            {String(log.details.new_stage || "")})
                          </span>
                        )}
                    </div>
                    <span className="text-xs text-gray-500">
                      {new Date(log.created_at).toLocaleString()}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

function StatCard({
  title,
  value,
  subtitle,
  accent = "text-white",
}: {
  title: string;
  value: number;
  subtitle: string;
  accent?: string;
}) {
  return (
    <div className="rounded-xl border border-white/10 bg-[#181818] p-5">
      <p className="text-xs font-medium text-gray-400">{title}</p>
      <p className={`mt-2 text-3xl font-bold ${accent}`}>{value}</p>
      <p className="mt-1.5 text-xs text-gray-500">{subtitle}</p>
    </div>
  );
}

function LegendRow({
  color,
  label,
  value,
  total,
}: {
  color: string;
  label: string;
  value: number;
  total: number;
}) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-2">
        <span
          className="h-3 w-3 rounded-full"
          style={{ backgroundColor: color }}
        />
        <span className="text-gray-300">{label}</span>
      </div>
      <span className="font-semibold text-white">
        {value} ({pct}%)
      </span>
    </div>
  );
}

function ClaimDonutChart({
  approved,
  rejected,
  pending,
}: {
  approved: number;
  rejected: number;
  pending: number;
}) {
  const total = approved + rejected + pending;
  const radius = 54;
  const circumference = 2 * Math.PI * radius;

  const approvedLen = total > 0 ? (approved / total) * circumference : 0;
  const rejectedLen = total > 0 ? (rejected / total) * circumference : 0;
  const pendingLen = total > 0 ? (pending / total) * circumference : 0;

  return (
    <div className="relative flex h-40 w-40 items-center justify-center">
      <svg className="h-full w-full -rotate-90" viewBox="0 0 140 140">
        <circle
          cx="70"
          cy="70"
          r={radius}
          fill="transparent"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth="18"
        />
        {approvedLen > 0 && (
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="transparent"
            stroke="#10b981"
            strokeWidth="18"
            strokeDasharray={`${approvedLen} ${circumference}`}
            strokeDashoffset={0}
          />
        )}
        {rejectedLen > 0 && (
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="transparent"
            stroke="#ef4444"
            strokeWidth="18"
            strokeDasharray={`${rejectedLen} ${circumference}`}
            strokeDashoffset={-approvedLen}
          />
        )}
        {pendingLen > 0 && (
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="transparent"
            stroke="#fbbf24"
            strokeWidth="18"
            strokeDasharray={`${pendingLen} ${circumference}`}
            strokeDashoffset={-(approvedLen + rejectedLen)}
          />
        )}
      </svg>
      <div className="absolute text-center">
        <p className="text-2xl font-bold text-white">{total}</p>
        <p className="text-[11px] text-gray-400">Total Claims</p>
      </div>
    </div>
  );
}
