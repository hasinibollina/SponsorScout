import { STATUS_LABELS, mapSponsorToPipelineStage } from "./pipeline";

export type AdminProfileRow = {
  id: string;
  full_name: string | null;
  role: "admin" | "employee";
  created_at: string;
};

export type AdminSponsorRow = {
  id: string;
  company_name: string;
  category: string | null;
  status: string;
  assigned_employee_id: string | null;
  has_pending_claim?: boolean | null;
  followup_count?: number | null;
  initial_email_sent_at?: string | null;
  last_contacted_at?: string | null;
  response_notes?: string | null;
  responded_at?: string | null;
  sponsorship_amount?: number | string | null;
  sponsorship_tier?: string | null;
  sponsored_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type AdminApprovalRow = {
  id: string;
  sponsor_id: string;
  requested_by: string;
  action_type: string;
  status: string;
  rejection_reason?: string | null;
  created_at: string;
  reviewed_at: string | null;
};

export type AdminSearchRow = {
  id: string;
  employee_id: string;
  event_details?: Record<string, unknown> | null;
  sponsor_results: unknown[];
  created_at: string;
};

export type AdminShortlistRow = {
  id: string;
  employee_id: string;
  discovery_id: string;
  company_name: string;
  created_at: string;
};

export type AdminEmailRow = {
  id: string;
  sponsor_id: string;
  approval_id?: string | null;
  direction: string;
  sent_at: string | null;
};

export type AdminMeetingRow = {
  id: string;
  sponsor_id: string;
  employee_id: string;
  status: string;
  scheduled_at: string;
  created_at: string;
};

export type AdminAuditRow = {
  id: string;
  actor_id: string | null;
  sponsor_id: string | null;
  action: string;
  details: Record<string, unknown> | null;
  created_at: string;
};

export type GrowthSeriesPoint = {
  label: string;
  sponsorsTotal: number;
  engagedTotal: number;
  usersTotal: number;
};

export type ActivitySeriesPoint = {
  label: string;
  emailsSent: number;
  meetingsCount: number;
};

export type DealFunnelStep = {
  key: string;
  label: string;
  count: number;
  pctOfDiscovered: number;
  color: string;
};

export type IndustryConversionRow = {
  industry: string;
  sponsors: number;
  replyRatePct: number;
  conversionPct: number;
  closedCount: number;
};

export type CampaignVolumeRow = {
  id: string;
  campaignName: string;
  category: string;
  ownerName: string;
  matchedSponsors: number;
  interestedOrClosed: number;
  createdAt: string;
};

const ENGAGED_STATUSES = new Set([
  "contacted",
  "follow_up",
  "interested",
  "meeting_scheduled",
  "negotiation",
  "ready_to_sponsor",
  "successfully_closed",
  "declined",
]);

const REPLIED_STATUSES = new Set([
  "interested",
  "meeting_scheduled",
  "negotiation",
  "ready_to_sponsor",
  "successfully_closed",
  "declined",
]);

const POSITIVE_STATUSES = new Set([
  "interested",
  "meeting_scheduled",
  "negotiation",
  "ready_to_sponsor",
  "successfully_closed",
]);

const COMMITTED_STATUSES = new Set([
  "ready_to_sponsor",
  "successfully_closed",
]);

function formatShortDay(ms: number): string {
  const d = new Date(ms);
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  return `${months[d.getMonth()]} ${d.getDate()}`;
}

function getBucketBounds(
  timestamps: number[],
  nowMs: number,
  bucketCount = 6
): Array<{ start: number; end: number; label: string }> {
  const safeNow = nowMs > 0 ? nowMs : Date.UTC(2026, 0, 1);
  const valid = timestamps.filter((t) => Number.isFinite(t) && t > 0);
  const defaultSpan = 30 * 24 * 60 * 60 * 1000;
  const minTs = valid.length > 0 ? Math.min(...valid) : safeNow - defaultSpan;
  const maxTs = valid.length > 0 ? Math.max(...valid, safeNow) : safeNow;
  const rawSpan = Math.max(maxTs - minTs, 6 * 24 * 60 * 60 * 1000);
  const step = rawSpan / bucketCount;

  return Array.from({ length: bucketCount }, (_, i) => {
    const start = minTs + i * step;
    const end = i === bucketCount - 1 ? maxTs + 1 : minTs + (i + 1) * step;
    return {
      start,
      end,
      label: formatShortDay(end - 1),
    };
  });
}

export function buildGrowthSeries(
  profiles: AdminProfileRow[],
  sponsors: AdminSponsorRow[],
  nowMs: number
): GrowthSeriesPoint[] {
  const allTimes = [
    ...profiles.map((p) => new Date(p.created_at).getTime()),
    ...sponsors.map((s) => new Date(s.created_at).getTime()),
  ];

  const buckets = getBucketBounds(allTimes, nowMs, 6);

  return buckets.map((b) => {
    const sponsorsTotal = sponsors.filter(
      (s) => new Date(s.created_at).getTime() < b.end
    ).length;
    const engagedTotal = sponsors.filter(
      (s) =>
        ENGAGED_STATUSES.has(s.status) &&
        new Date(s.created_at).getTime() < b.end
    ).length;
    const usersTotal = profiles.filter(
      (p) => new Date(p.created_at).getTime() < b.end
    ).length;

    return {
      label: b.label,
      sponsorsTotal,
      engagedTotal,
      usersTotal,
    };
  });
}

const OUTREACH_ACTION_TYPES = new Set([
  "initial_email",
  "follow_up",
  "follow_up_1",
  "follow_up_2",
]);

export function mergeSentEmailsWithApprovals(
  emails: AdminEmailRow[],
  approvals: AdminApprovalRow[]
): AdminEmailRow[] {
  const sentEmails = emails.filter((e) => e.direction === "sent");
  const recordedApprovalIds = new Set(
    sentEmails
      .map((e) => e.approval_id)
      .filter((id): id is string => Boolean(id))
  );

  const syntheticFromApprovals: AdminEmailRow[] = approvals
    .filter(
      (a) =>
        a.status === "approved" &&
        OUTREACH_ACTION_TYPES.has(a.action_type) &&
        !recordedApprovalIds.has(a.id)
    )
    .map((a) => ({
      id: `approval-${a.id}`,
      sponsor_id: a.sponsor_id,
      approval_id: a.id,
      direction: "sent",
      sent_at: a.reviewed_at || a.created_at,
    }));

  return [...sentEmails, ...syntheticFromApprovals];
}

export function buildOperationsSeries(
  emails: AdminEmailRow[],
  meetings: AdminMeetingRow[],
  nowMs: number
): ActivitySeriesPoint[] {
  const sentEmails = emails.filter(
    (e) => e.direction === "sent" && e.sent_at
  );
  const allTimes = [
    ...sentEmails.map((e) => new Date(e.sent_at as string).getTime()),
    ...meetings.map((m) => new Date(m.created_at || m.scheduled_at).getTime()),
  ];

  const buckets = getBucketBounds(allTimes, nowMs, 6);

  return buckets.map((b) => {
    const emailsSent = sentEmails.filter((e) => {
      const ts = new Date(e.sent_at as string).getTime();
      return ts >= b.start && ts < b.end;
    }).length;

    const meetingsCount = meetings.filter((m) => {
      const ts = new Date(m.created_at || m.scheduled_at).getTime();
      return ts >= b.start && ts < b.end;
    }).length;

    return {
      label: b.label,
      emailsSent,
      meetingsCount,
    };
  });
}

export function buildDealFunnel(
  sponsors: AdminSponsorRow[]
): DealFunnelStep[] {
  const discovered = sponsors.length;
  const assigned = sponsors.filter((s) => Boolean(s.assigned_employee_id)).length;
  const contacted = sponsors.filter((s) => ENGAGED_STATUSES.has(s.status)).length;
  const interested = sponsors.filter((s) => POSITIVE_STATUSES.has(s.status)).length;
  const committed = sponsors.filter((s) => COMMITTED_STATUSES.has(s.status)).length;

  const pct = (val: number) =>
    discovered > 0 ? Math.round((val / discovered) * 100) : 0;

  return [
    {
      key: "discovered",
      label: "Discovered",
      count: discovered,
      pctOfDiscovered: discovered > 0 ? 100 : 0,
      color: "#E15A50",
    },
    {
      key: "assigned",
      label: "Assigned / Claimed",
      count: assigned,
      pctOfDiscovered: pct(assigned),
      color: "#a78bfa",
    },
    {
      key: "contacted",
      label: "Contacted / Outreach",
      count: contacted,
      pctOfDiscovered: pct(contacted),
      color: "#38bdf8",
    },
    {
      key: "interested",
      label: "Interested / Meetings",
      count: interested,
      pctOfDiscovered: pct(interested),
      color: "#34d399",
    },
    {
      key: "committed",
      label: "Committed / Closed",
      count: committed,
      pctOfDiscovered: pct(committed),
      color: "#fbbf24",
    },
  ];
}

export function buildIndustryBreakdown(
  sponsors: AdminSponsorRow[]
): IndustryConversionRow[] {
  const groups = new Map<
    string,
    { total: number; contacted: number; replied: number; positive: number; closed: number }
  >();

  for (const s of sponsors) {
    const industry = (s.category || "").trim() || "Uncategorized";
    const entry = groups.get(industry) || {
      total: 0,
      contacted: 0,
      replied: 0,
      positive: 0,
      closed: 0,
    };

    entry.total += 1;
    if (ENGAGED_STATUSES.has(s.status)) entry.contacted += 1;
    if (REPLIED_STATUSES.has(s.status)) entry.replied += 1;
    if (POSITIVE_STATUSES.has(s.status)) entry.positive += 1;
    if (COMMITTED_STATUSES.has(s.status)) entry.closed += 1;

    groups.set(industry, entry);
  }

  return Array.from(groups.entries())
    .map(([industry, g]) => ({
      industry,
      sponsors: g.total,
      replyRatePct:
        g.contacted > 0 ? Math.round((g.replied / g.contacted) * 100) : 0,
      conversionPct:
        g.total > 0 ? Math.round((g.positive / g.total) * 100) : 0,
      closedCount: g.closed,
    }))
    .sort((a, b) => b.sponsors - a.sponsors || b.conversionPct - a.conversionPct);
}

export type MoneyRaisedPoint = {
  label: string;
  amount: number;
  sponsorCount: number;
};

export type SponsoredCompanyRow = {
  id: string;
  companyName: string;
  industry: string;
  status: string;
  statusLabel: string;
  tier: string;
  amount: number;
  sponsoredAt: string;
  ownerId: string | null;
  ownerName: string;
  followupsUsed: number;
  notes: string;
};

export type OngoingDealRow = {
  id: string;
  companyName: string;
  industry: string;
  status: string;
  statusLabel: string;
  stageKey: string;
  ownerName: string;
  hasPendingClaim: boolean;
  followupsUsed: number;
  expectedAmount: number;
  lastActivityAt: string;
};

export type FollowupEffectivenessRow = {
  bucket: string;
  label: string;
  sponsorCount: number;
  positiveCount: number;
  conversionPct: number;
};

export function parseSponsorAmount(
  raw: number | string | null | undefined
): number {
  if (raw === null || raw === undefined || raw === "") return 0;
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

export function formatINR(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(Number.isFinite(amount) ? amount : 0);
}

export function getEffectiveSponsoredDate(sponsor: AdminSponsorRow): string {
  return (
    sponsor.sponsored_at ||
    sponsor.responded_at ||
    sponsor.updated_at ||
    sponsor.created_at
  );
}

export function isSponsoredDealStatus(status: string): boolean {
  return status === "ready_to_sponsor" || status === "successfully_closed";
}

export function buildMoneyRaisedSeries(
  sponsoredSponsors: AdminSponsorRow[],
  nowMs: number
): MoneyRaisedPoint[] {
  const timestamps = sponsoredSponsors.map((s) =>
    new Date(getEffectiveSponsoredDate(s)).getTime()
  );
  const buckets = getBucketBounds(timestamps, nowMs, 6);

  return buckets.map((b) => {
    const matches = sponsoredSponsors.filter((s) => {
      const ts = new Date(getEffectiveSponsoredDate(s)).getTime();
      return ts >= b.start && ts < b.end;
    });

    const amount = matches.reduce(
      (sum, s) => sum + parseSponsorAmount(s.sponsorship_amount),
      0
    );

    return {
      label: b.label,
      amount,
      sponsorCount: matches.length,
    };
  });
}

export function buildSponsoredCompanyRows(
  sponsoredSponsors: AdminSponsorRow[],
  profileMap: Record<string, { full_name: string | null }>
): SponsoredCompanyRow[] {
  return sponsoredSponsors
    .map((s) => {
      const ownerId = s.assigned_employee_id;
      const ownerName = ownerId
        ? profileMap[ownerId]?.full_name || `Employee (${ownerId.slice(0, 6)})`
        : "Unassigned";

      return {
        id: s.id,
        companyName: s.company_name,
        industry: (s.category || "").trim() || "Uncategorized",
        status: s.status,
        statusLabel: STATUS_LABELS[s.status] || s.status.replaceAll("_", " "),
        tier: (s.sponsorship_tier || "").trim() || "Standard",
        amount: parseSponsorAmount(s.sponsorship_amount),
        sponsoredAt: getEffectiveSponsoredDate(s),
        ownerId,
        ownerName,
        followupsUsed: Math.max(Number(s.followup_count ?? 0), 0),
        notes: (s.response_notes || "").trim(),
      };
    })
    .sort(
      (a, b) =>
        new Date(b.sponsoredAt).getTime() - new Date(a.sponsoredAt).getTime()
    );
}

export function buildOngoingDealRows(
  sponsors: AdminSponsorRow[],
  pendingClaimIds: Set<string>,
  profileMap: Record<string, { full_name: string | null }>
): OngoingDealRow[] {
  return sponsors
    .filter((s) => !isSponsoredDealStatus(s.status) && s.status !== "declined")
    .map((s) => {
      const hasPendingClaim =
        Boolean(s.has_pending_claim) || pendingClaimIds.has(s.id);
      const stageKey = mapSponsorToPipelineStage({
        ...s,
        has_pending_claim: hasPendingClaim,
      });
      const ownerName = s.assigned_employee_id
        ? profileMap[s.assigned_employee_id]?.full_name ||
          `Employee (${s.assigned_employee_id.slice(0, 6)})`
        : hasPendingClaim
          ? "Claim Pending"
          : "Unassigned";

      return {
        id: s.id,
        companyName: s.company_name,
        industry: (s.category || "").trim() || "Uncategorized",
        status: s.status,
        statusLabel: STATUS_LABELS[s.status] || s.status.replaceAll("_", " "),
        stageKey,
        ownerName,
        hasPendingClaim,
        followupsUsed: Math.max(Number(s.followup_count ?? 0), 0),
        expectedAmount: parseSponsorAmount(s.sponsorship_amount),
        lastActivityAt:
          s.last_contacted_at || s.responded_at || s.updated_at || s.created_at,
      };
    })
    .sort(
      (a, b) =>
        new Date(b.lastActivityAt).getTime() -
        new Date(a.lastActivityAt).getTime()
    );
}

export function buildFollowupEffectiveness(
  sponsors: AdminSponsorRow[]
): FollowupEffectivenessRow[] {
  const buckets = [
    {
      bucket: "0",
      label: "Initial Email Only (0/2)",
      match: (count: number) => count <= 0,
    },
    {
      bucket: "1",
      label: "After Follow-up #1 (1/2)",
      match: (count: number) => count === 1,
    },
    {
      bucket: "2",
      label: "After Follow-up #2 (2/2)",
      match: (count: number) => count >= 2,
    },
  ];

  return buckets.map((b) => {
    const group = sponsors.filter((s) =>
      b.match(Math.max(Number(s.followup_count ?? 0), 0))
    );
    const positiveCount = group.filter((s) =>
      POSITIVE_STATUSES.has(s.status)
    ).length;

    return {
      bucket: b.bucket,
      label: b.label,
      sponsorCount: group.length,
      positiveCount,
      conversionPct:
        group.length > 0 ? Math.round((positiveCount / group.length) * 100) : 0,
    };
  });
}

export function buildSponsoredCsvContent(rows: SponsoredCompanyRow[]): string {
  const headers = [
    "Company Name",
    "Industry",
    "Status",
    "Sponsorship Tier",
    "Amount Raised (INR)",
    "Sponsored Date",
    "Assigned Employee",
    "Follow-ups Used",
    "Notes",
  ];

  const escape = (val: string | number) =>
    `"${String(val ?? "").replace(/"/g, '""')}"`;

  const lines = [
    headers.map(escape).join(","),
    ...rows.map((r) =>
      [
        r.companyName,
        r.industry,
        r.statusLabel,
        r.tier,
        r.amount,
        r.sponsoredAt,
        r.ownerName,
        `${r.followupsUsed}/2`,
        r.notes,
      ]
        .map(escape)
        .join(",")
    ),
  ];

  return lines.join("\n");
}

export function buildCampaignVolumeRows(
  searches: AdminSearchRow[],
  sponsors: AdminSponsorRow[],
  profileMap: Record<string, { full_name: string | null }>
): CampaignVolumeRow[] {
  const positiveSponsorNames = new Set(
    sponsors
      .filter((s) => POSITIVE_STATUSES.has(s.status))
      .map((s) => s.company_name.trim().toLowerCase())
  );

  return searches
    .map((row) => {
      const details =
        row.event_details && typeof row.event_details === "object"
          ? row.event_details
          : {};
      const rawName =
        typeof details.eventName === "string" && details.eventName.trim()
          ? details.eventName.trim()
          : "Sponsor Discovery Campaign";
      const rawCategory =
        typeof details.category === "string" && details.category.trim()
          ? details.category.trim()
          : "General";
      const results = Array.isArray(row.sponsor_results)
        ? row.sponsor_results
        : [];

      let interestedOrClosed = 0;
      for (const item of results) {
        if (item && typeof item === "object") {
          const rec = item as Record<string, unknown>;
          const company =
            typeof rec.companyName === "string"
              ? rec.companyName
              : typeof rec.company_name === "string"
                ? rec.company_name
                : "";
          if (company && positiveSponsorNames.has(company.trim().toLowerCase())) {
            interestedOrClosed += 1;
          }
        }
      }

      return {
        id: row.id,
        campaignName: rawName,
        category: rawCategory,
        ownerName:
          profileMap[row.employee_id]?.full_name ||
          `Employee (${row.employee_id.slice(0, 6)})`,
        matchedSponsors: results.length,
        interestedOrClosed,
        createdAt: row.created_at,
      };
    })
    .sort(
      (a, b) =>
        b.matchedSponsors - a.matchedSponsors ||
        b.interestedOrClosed - a.interestedOrClosed
    );
}
