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
import {
  AdminEmailRow,
  AdminMeetingRow,
  AdminSearchRow,
  AdminSponsorRow,
  buildCampaignVolumeRows,
  buildDealFunnel,
  buildFollowupEffectiveness,
  buildGrowthSeries,
  buildIndustryBreakdown,
  buildMoneyRaisedSeries,
  buildOngoingDealRows,
  buildOperationsSeries,
  buildSponsoredCompanyRows,
  buildSponsoredCsvContent,
  formatINR,
  getEffectiveSponsoredDate,
  isSponsoredDealStatus,
  mergeSentEmailsWithApprovals,
  parseSponsorAmount,
} from "../../../lib/adminAnalytics";
import {
  DailyOutreachStats,
  fetchDailyOutreachStats,
} from "../../../lib/outreachStats";
import {
  CampaignVolumeTable,
  DealFunnelPanel,
  GrowthTrendChart,
  IndustryConversionTable,
  MoneyRaisedChart,
  OngoingOperationsPanel,
  OutreachCapacityPanel,
  OutreachMeetingsChart,
  SponsoredCompaniesPanel,
} from "../../../components/AdminAnalyticsPanels";

type ProfileRow = {
  id: string;
  full_name: string | null;
  role: "admin" | "employee";
  created_at: string;
};

type SponsorRow = AdminSponsorRow;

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

type DiscoverySearchRow = AdminSearchRow;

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

  const [adminName, setAdminName] = useState("Admin");
  const [profiles, setProfiles] = useState<ProfileRow[]>([]);
  const [sponsors, setSponsors] = useState<SponsorRow[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRow[]>([]);
  const [searches, setSearches] = useState<DiscoverySearchRow[]>([]);
  const [shortlists, setShortlists] = useState<ShortlistRow[]>([]);
  const [emails, setEmails] = useState<AdminEmailRow[]>([]);
  const [meetings, setMeetings] = useState<AdminMeetingRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [dailyStats, setDailyStats] = useState<DailyOutreachStats>({
    sent_today: 0,
    daily_min_target: 20,
    daily_max_limit: 40,
    remaining_today: 40,
  });
  const [clientNowMs, setClientNowMs] = useState<number>(0);

  const [editingSponsor, setEditingSponsor] = useState<SponsorRow | null>(null);
  const [dealAmountInput, setDealAmountInput] = useState("");
  const [dealTierInput, setDealTierInput] = useState("Gold");
  const [dealDateInput, setDealDateInput] = useState("");
  const [savingDeal, setSavingDeal] = useState(false);
  const [dealNotice, setDealNotice] = useState("");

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
      .select("full_name, role")
      .eq("id", authData.user.id)
      .single();

    if (profileCheckError || myProfile?.role !== "admin") {
      router.replace("/dashboard");
      return;
    }

    setAdminName(myProfile.full_name || "Admin");

    const [
      profilesRes,
      sponsorsRes,
      approvalsRes,
      auditRes,
      searchesRes,
      shortlistsRes,
      emailsRes,
      meetingsRes,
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
        .select("id, employee_id, event_details, sponsor_results, created_at")
        .order("created_at", { ascending: false }),
      supabase
        .from("discovery_shortlists")
        .select("id, employee_id, discovery_id, company_name, created_at")
        .order("created_at", { ascending: false }),
      supabase
        .from("email_history")
        .select("id, sponsor_id, approval_id, direction, sent_at")
        .order("sent_at", { ascending: false }),
      supabase
        .from("meetings")
        .select("id, sponsor_id, employee_id, status, scheduled_at, created_at")
        .order("scheduled_at", { ascending: false }),
    ]);

    const errors: string[] = [];

    if (profilesRes.error) errors.push(`profiles: ${profilesRes.error.message}`);
    else if (profilesRes.data) setProfiles(profilesRes.data as ProfileRow[]);

    if (sponsorsRes.error) errors.push(`sponsors: ${sponsorsRes.error.message}`);
    else if (sponsorsRes.data) setSponsors(sponsorsRes.data as SponsorRow[]);

    if (approvalsRes.error) errors.push(`approval_requests: ${approvalsRes.error.message}`);
    else if (approvalsRes.data) setApprovals(approvalsRes.data as ApprovalRow[]);

    if (auditRes.error) {
      const msg = auditRes.error.message || "Unable to read audit logs.";
      if (msg.toLowerCase().includes("permission denied for table audit_logs")) {
        errors.push(
          "permission denied for table audit_logs — run supabase/migrations/202612140001_fix_audit_logs_and_analytics_permissions.sql in Supabase SQL Editor and refresh."
        );
      } else {
        errors.push(`audit_logs: ${msg}`);
      }
    } else if (auditRes.data) {
      setAuditLogs(auditRes.data as AuditLogRow[]);
    }

    if (!searchesRes.error && searchesRes.data) {
      setSearches(searchesRes.data as DiscoverySearchRow[]);
    }
    if (!shortlistsRes.error && shortlistsRes.data) {
      setShortlists(shortlistsRes.data as ShortlistRow[]);
    }
    if (!emailsRes.error && emailsRes.data) {
      setEmails(emailsRes.data as AdminEmailRow[]);
    }
    if (!meetingsRes.error && meetingsRes.data) {
      setMeetings(meetingsRes.data as AdminMeetingRow[]);
    }

    if (errors.length > 0) {
      setError(errors.join(" | "));
    }

    const nextDailyStats = await fetchDailyOutreachStats();
    setDailyStats(nextDailyStats);

    setLoading(false);
  }, [router]);

  const loadAnalytics = useCallback(async () => {
    setError("");
    setLoading(true);
    await fetchAnalyticsData();
  }, [fetchAnalyticsData]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setClientNowMs(Date.now());
      void fetchAnalyticsData();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchAnalyticsData]);

  const dateBounds = useMemo(() => {
    const baseMs = clientNowMs > 0 ? clientNowMs : Date.UTC(2026, 0, 1);
    const now = new Date(baseMs);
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
  }, [datePreset, customFrom, customTo, clientNowMs]);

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
      const empMoneyRaised = empSponsors
        .filter((s) => isSponsoredDealStatus(s.status))
        .reduce((sum, s) => sum + parseSponsorAmount(s.sponsorship_amount), 0);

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
        moneyRaised: empMoneyRaised,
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

  const filteredSponsorIds = useMemo(
    () => new Set(filteredSponsors.map((s) => s.id)),
    [filteredSponsors]
  );

  const mergedSentEmails = useMemo(
    () => mergeSentEmailsWithApprovals(emails, approvals),
    [emails, approvals]
  );

  const filteredEmails = useMemo(
    () =>
      mergedSentEmails.filter(
        (e) =>
          isWithinDateRange(e.sent_at) &&
          (employeeFilter === "all" && stageFilter === "all"
            ? true
            : filteredSponsorIds.has(e.sponsor_id))
      ),
    [mergedSentEmails, isWithinDateRange, employeeFilter, stageFilter, filteredSponsorIds]
  );

  const filteredMeetings = useMemo(
    () =>
      meetings.filter(
        (m) =>
          isWithinDateRange(m.scheduled_at) &&
          (employeeFilter === "all" || employeeFilter === "unassigned"
            ? stageFilter === "all" || filteredSponsorIds.has(m.sponsor_id)
            : m.employee_id === employeeFilter &&
              (stageFilter === "all" || filteredSponsorIds.has(m.sponsor_id)))
      ),
    [meetings, isWithinDateRange, employeeFilter, stageFilter, filteredSponsorIds]
  );

  const growthSeries = useMemo(
    () => buildGrowthSeries(profiles, filteredSponsors, clientNowMs),
    [profiles, filteredSponsors, clientNowMs]
  );

  const operationsSeries = useMemo(
    () => buildOperationsSeries(filteredEmails, filteredMeetings, clientNowMs),
    [filteredEmails, filteredMeetings, clientNowMs]
  );

  const dealFunnel = useMemo(
    () => buildDealFunnel(filteredSponsors),
    [filteredSponsors]
  );

  const industryRows = useMemo(
    () => buildIndustryBreakdown(filteredSponsors),
    [filteredSponsors]
  );

  const campaignVolumeRows = useMemo(
    () => buildCampaignVolumeRows(filteredSearches, sponsors, profileMap),
    [filteredSearches, sponsors, profileMap]
  );

  // Sponsors that actually closed / committed within the selected time period
  const sponsoredInPeriod = useMemo(() => {
    return sponsors.filter((sponsor) => {
      if (!isSponsoredDealStatus(sponsor.status)) return false;
      if (!isWithinDateRange(getEffectiveSponsoredDate(sponsor))) return false;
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

  const totalMoneyRaised = useMemo(
    () =>
      sponsoredInPeriod.reduce(
        (sum, s) => sum + parseSponsorAmount(s.sponsorship_amount),
        0
      ),
    [sponsoredInPeriod]
  );

  const avgDealSize = useMemo(
    () =>
      sponsoredInPeriod.length > 0
        ? Math.round(totalMoneyRaised / sponsoredInPeriod.length)
        : 0,
    [totalMoneyRaised, sponsoredInPeriod.length]
  );

  const pipelineExpectedValue = useMemo(
    () =>
      filteredSponsors
        .filter((s) => !isSponsoredDealStatus(s.status) && s.status !== "declined")
        .reduce((sum, s) => sum + parseSponsorAmount(s.sponsorship_amount), 0),
    [filteredSponsors]
  );

  const moneyRaisedSeries = useMemo(
    () => buildMoneyRaisedSeries(sponsoredInPeriod, clientNowMs),
    [sponsoredInPeriod, clientNowMs]
  );

  const sponsoredCompanyRows = useMemo(
    () => buildSponsoredCompanyRows(sponsoredInPeriod, profileMap),
    [sponsoredInPeriod, profileMap]
  );

  const ongoingDealRows = useMemo(
    () =>
      buildOngoingDealRows(
        filteredSponsors,
        pendingClaimSponsorIds,
        profileMap
      ),
    [filteredSponsors, pendingClaimSponsorIds, profileMap]
  );

  const followupEffectiveness = useMemo(
    () => buildFollowupEffectiveness(filteredSponsors),
    [filteredSponsors]
  );

  const pendingApprovalsTotal = useMemo(
    () => approvals.filter((a) => a.status === "pending").length,
    [approvals]
  );

  const upcomingMeetingsTotal = useMemo(
    () => filteredMeetings.filter((m) => m.status === "upcoming").length,
    [filteredMeetings]
  );

  const datePresetLabel = useMemo(() => {
    if (datePreset === "today") return "Today";
    if (datePreset === "7d") return "Last 7 Days";
    if (datePreset === "30d") return "Last 30 Days";
    if (datePreset === "custom") {
      if (customFrom || customTo) {
        return `${customFrom || "Start"} to ${customTo || "Now"}`;
      }
      return "Custom Range";
    }
    return "All Time";
  }, [datePreset, customFrom, customTo]);

  function openEditDealModal(sponsorId: string) {
    const sp = sponsors.find((s) => s.id === sponsorId);
    if (!sp) return;
    setEditingSponsor(sp);
    setDealAmountInput(
      sp.sponsorship_amount !== undefined && sp.sponsorship_amount !== null
        ? String(sp.sponsorship_amount)
        : "0"
    );
    setDealTierInput(sp.sponsorship_tier || "Gold");
    const effective = getEffectiveSponsoredDate(sp);
    setDealDateInput(effective ? effective.slice(0, 10) : "");
    setDealNotice("");
  }

  async function saveDealFinancials(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingSponsor) return;

    const parsedAmount = Number(dealAmountInput);
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
      setDealNotice("Please enter a valid non-negative sponsorship amount.");
      return;
    }

    setSavingDeal(true);
    setDealNotice("");

    const cleanTier = dealTierInput.trim() || null;
    const sponsoredAtIso = dealDateInput
      ? new Date(`${dealDateInput}T12:00:00Z`).toISOString()
      : null;

    const { error: rpcError } = await supabase.rpc(
      "update_sponsor_deal_financials",
      {
        p_sponsor_id: editingSponsor.id,
        p_sponsorship_amount: parsedAmount,
        p_sponsorship_tier: cleanTier,
        p_sponsored_at: sponsoredAtIso,
      }
    );

    if (rpcError) {
      const { error: fallbackError } = await supabase
        .from("sponsors")
        .update({
          sponsorship_amount: parsedAmount,
          sponsorship_tier: cleanTier,
          sponsored_at: sponsoredAtIso,
        })
        .eq("id", editingSponsor.id);

      if (fallbackError) {
        setDealNotice(
          fallbackError.message.includes("sponsorship_amount")
            ? "Run supabase/migrations/202612210001_sponsorship_money_tracking.sql in Supabase SQL Editor first to save sponsorship amounts."
            : fallbackError.message
        );
        setSavingDeal(false);
        return;
      }
    }

    setSavingDeal(false);
    setEditingSponsor(null);
    await loadAnalytics();
  }

  function handleExportSponsoredCsv() {
    const csv = buildSponsoredCsvContent(sponsoredCompanyRows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `sponsored-companies-${datePreset}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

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
    <main className="flex min-h-screen bg-[#111] text-white">
      {/* Admin Console Navigation Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col justify-between border-r border-white/10 bg-[#141414] p-5 lg:flex">
        <div>
          <Link href="/dashboard" className="flex items-center gap-2 text-2xl font-bold">
            <span>
              Sponsor<span className="text-[#B7352D]">Scout</span>
            </span>
          </Link>
          <span className="mt-2 inline-block rounded border border-[#B7352D]/40 bg-[#B7352D]/15 px-2.5 py-0.5 text-[10px] font-semibold tracking-widest text-[#E15A50]">
            ADMIN CONSOLE
          </span>

          <nav className="mt-8 space-y-1.5 text-sm">
            <Link
              href="/dashboard"
              className="flex items-center justify-between rounded-lg px-3.5 py-2.5 text-white/70 transition hover:bg-white/5 hover:text-white"
            >
              <span>Overview</span>
            </Link>
            <Link
              href="/admin/analytics"
              className="flex items-center justify-between rounded-lg border border-[#B7352D]/40 bg-[#B7352D]/15 px-3.5 py-2.5 font-semibold text-white"
            >
              <span>Platform Analytics</span>
              <span className="h-1.5 w-1.5 rounded-full bg-[#E15A50]" />
            </Link>
            <Link
              href="/admin/approvals"
              className="flex items-center justify-between rounded-lg px-3.5 py-2.5 text-white/70 transition hover:bg-white/5 hover:text-white"
            >
              <span>Pending Approvals</span>
              {kpis.pendingClaims > 0 && (
                <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                  {kpis.pendingClaims}
                </span>
              )}
            </Link>
            <Link
              href="/pipeline"
              className="flex items-center justify-between rounded-lg px-3.5 py-2.5 text-white/70 transition hover:bg-white/5 hover:text-white"
            >
              <span>Sponsor Pipeline</span>
            </Link>
            <Link
              href="/calendar"
              className="flex items-center justify-between rounded-lg px-3.5 py-2.5 text-white/70 transition hover:bg-white/5 hover:text-white"
            >
              <span>Meeting Calendar</span>
            </Link>
            <Link
              href="/notifications"
              className="flex items-center justify-between rounded-lg px-3.5 py-2.5 text-white/70 transition hover:bg-white/5 hover:text-white"
            >
              <span>Notifications</span>
            </Link>
            <Link
              href="/discover"
              className="flex items-center justify-between rounded-lg px-3.5 py-2.5 text-white/70 transition hover:bg-white/5 hover:text-white"
            >
              <span>Discover Sponsors</span>
            </Link>
          </nav>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#181818] p-4 text-xs">
          <p className="font-semibold text-white">Control Plane</p>
          <p className="mt-1 text-white/50">
            RLS &amp; Audit Tracking Active
          </p>
          <button
            type="button"
            onClick={logout}
            className="mt-3 w-full rounded-lg border border-white/15 py-1.5 text-xs text-white/80 hover:border-[#B7352D]"
          >
            Log out
          </button>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 bg-[#141414]/80 px-6 py-4 backdrop-blur-md md:px-10">
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/dashboard" className="text-xl font-bold lg:hidden">
              Sponsor<span className="text-[#B7352D]">Scout</span>
            </Link>
            <span className="text-[11px] font-semibold tracking-widest text-white/50">
              PLATFORM ADMINISTRATION
            </span>
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
              LIVE DATABASE
            </span>
          </div>

          <nav className="flex flex-wrap items-center gap-3 text-xs">
            <Link
              href="/dashboard"
              className="rounded-lg border border-white/15 px-3 py-1.5 text-white/80 hover:border-[#B7352D]"
            >
              Workspace View
            </Link>
            <NotificationsBell />
            <div className="flex items-center gap-2 rounded-full border border-white/15 bg-[#181818] px-3 py-1.5">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#B7352D] text-[11px] font-bold">
                {adminName.slice(0, 1).toUpperCase()}
              </span>
              <span className="font-medium text-white">{adminName}</span>
              <span className="rounded bg-[#B7352D]/25 px-1.5 py-0.5 text-[10px] font-semibold text-[#E15A50]">
                ADMIN
              </span>
            </div>
            <button
              onClick={logout}
              className="rounded-lg border border-white/20 px-3 py-1.5 hover:bg-white/10 lg:hidden"
            >
              Log out
            </button>
          </nav>
        </header>

        <section className="mx-auto max-w-7xl px-6 py-8 md:px-10">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-3xl font-bold md:text-4xl">
                Platform Analytics
              </h1>
              <p className="mt-1.5 text-sm text-gray-400">
                Aggregated sponsor growth, outreach telemetry, conversion funnel,
                industry response rates, and campaign performance.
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
            title="Total Money Raised"
            value={formatINR(totalMoneyRaised)}
            subtitle={`${sponsoredInPeriod.length} sponsored · Avg ${formatINR(avgDealSize)}`}
            accent="text-emerald-300"
          />
          <StatCard
            title="Active Pipeline Value"
            value={formatINR(pipelineExpectedValue)}
            subtitle={`${ongoingDealRows.length} ongoing deals`}
            accent="text-amber-300"
          />
          <StatCard
            title="Emails Sent Today"
            value={`${dailyStats.sent_today} / ${dailyStats.daily_max_limit}`}
            subtitle={`${dailyStats.remaining_today} remaining · Target ${dailyStats.daily_min_target}–${dailyStats.daily_max_limit}`}
            accent="text-sky-300"
          />
          <StatCard
            title="Successfully Closed"
            value={kpis.successfullyClosedSponsors}
            subtitle={`Confirmed: ${sponsoredInPeriod.length} · Registered: ${kpis.totalEmployees} staff`}
            accent="text-green-400"
          />
          <StatCard
            title="Discovered Sponsors"
            value={kpis.totalSavedSponsors}
            subtitle={`${kpis.discoveredFromSearches} AI discovery matches`}
          />
          <StatCard
            title="Claimed & Assigned"
            value={kpis.assignedSponsors}
            subtitle={`Pending claims: ${kpis.pendingClaims} (Approved ${kpis.approvedClaims})`}
            accent="text-purple-300"
          />
          <StatCard
            title="Interested Sponsors"
            value={kpis.interestedSponsors}
            subtitle={`Meetings scheduled: ${upcomingMeetingsTotal}`}
            accent="text-emerald-300"
          />
          <StatCard
            title="In Progress / Declined"
            value={`${kpis.inProgressSponsors} / ${kpis.declinedSponsors}`}
            subtitle="Active outreach vs Declined / Lost"
            accent="text-sky-300"
          />
        </div>

        {/* Money Raised, Daily Capacity & Follow-up Impact */}
        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <MoneyRaisedChart
            data={moneyRaisedSeries}
            totalRaised={totalMoneyRaised}
            sponsoredCount={sponsoredInPeriod.length}
          />
          <OutreachCapacityPanel
            dailyStats={dailyStats}
            followupRows={followupEffectiveness}
            emailsSentInRange={filteredEmails.length}
          />
        </div>

        {/* Companies That Sponsored Over Selected Time Period */}
        <div className="mt-8">
          <SponsoredCompaniesPanel
            rows={sponsoredCompanyRows}
            totalRaised={totalMoneyRaised}
            dateLabel={datePresetLabel}
            onEditDeal={openEditDealModal}
            onExportCsv={handleExportSponsoredCsv}
          />
        </div>

        {/* Status of Ongoing Sponsorships */}
        <div className="mt-8">
          <OngoingOperationsPanel
            ongoingDeals={ongoingDealRows}
            pendingApprovalsCount={pendingApprovalsTotal}
            upcomingMeetingsCount={upcomingMeetingsTotal}
            onEditDeal={openEditDealModal}
          />
        </div>

        {/* Growth Trajectory, Outreach Telemetry & Deal Funnel */}
        <div className="mt-8 space-y-6">
          <GrowthTrendChart data={growthSeries} />

          <div className="grid gap-6 lg:grid-cols-2">
            <OutreachMeetingsChart data={operationsSeries} />
            <DealFunnelPanel steps={dealFunnel} />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <IndustryConversionTable rows={industryRows} />
            <CampaignVolumeTable rows={campaignVolumeRows} />
          </div>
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
                    <th className="py-3 px-3 text-right">Money Raised</th>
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
                        <td className="py-3 px-3 text-right font-semibold text-emerald-300">
                          {formatINR(row.moneyRaised)}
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

        {/* Deal Financials Modal */}
        {editingSponsor && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#181818] p-6 shadow-2xl">
              <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
                <div>
                  <p className="text-[11px] font-semibold tracking-widest text-[#E15A50]">
                    SPONSORSHIP FINANCIALS
                  </p>
                  <h2 className="mt-1 text-lg font-bold text-white">
                    {editingSponsor.company_name}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingSponsor(null)}
                  className="rounded-md border border-white/15 px-3 py-1 text-xs text-white/75 hover:border-[#B7352D]"
                >
                  Close
                </button>
              </div>

              <form onSubmit={saveDealFinancials} className="mt-5 space-y-4">
                {dealNotice && (
                  <p className="rounded-md border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
                    {dealNotice}
                  </p>
                )}

                <div>
                  <label className="mb-1.5 block text-xs text-white/70">
                    Sponsorship Amount Raised (INR) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={dealAmountInput}
                    onChange={(e) => setDealAmountInput(e.target.value)}
                    placeholder="e.g. 50000"
                    className="w-full rounded-md border border-white/15 bg-[#111] p-2.5 text-sm text-white"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs text-white/70">
                    Sponsorship Tier
                  </label>
                  <select
                    value={dealTierInput}
                    onChange={(e) => setDealTierInput(e.target.value)}
                    className="w-full rounded-md border border-white/15 bg-[#111] p-2.5 text-sm text-white"
                  >
                    <option value="Title">Title</option>
                    <option value="Platinum">Platinum</option>
                    <option value="Gold">Gold</option>
                    <option value="Silver">Silver</option>
                    <option value="Custom">Custom</option>
                    <option value="In-Kind">In-Kind</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs text-white/70">
                    Sponsored / Committed Date
                  </label>
                  <input
                    type="date"
                    value={dealDateInput}
                    onChange={(e) => setDealDateInput(e.target.value)}
                    className="w-full rounded-md border border-white/15 bg-[#111] p-2.5 text-sm text-white"
                  />
                </div>

                <div className="flex justify-end gap-3 border-t border-white/10 pt-4">
                  <button
                    type="button"
                    onClick={() => setEditingSponsor(null)}
                    className="rounded-md border border-white/20 px-4 py-2 text-xs text-white/80 hover:bg-white/10"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingDeal}
                    className="rounded-md bg-[#B7352D] px-5 py-2 text-xs font-semibold text-white hover:bg-[#8F2926] disabled:opacity-50"
                  >
                    {savingDeal ? "Saving..." : "Save Deal Amount"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </section>
      </div>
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
  value: number | string;
  subtitle: string;
  accent?: string;
}) {
  return (
    <div className="rounded-xl border border-white/10 bg-[#181818] p-5">
      <p className="text-xs font-medium text-gray-400">{title}</p>
      <p className={`mt-2 text-2xl font-bold md:text-3xl ${accent}`}>{value}</p>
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
