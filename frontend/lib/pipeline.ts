export type PipelineStageKey =
  | "discovered"
  | "shortlisted"
  | "claim_requested"
  | "approved_assigned"
  | "contacted"
  | "follow_up"
  | "interested"
  | "meeting_scheduled"
  | "negotiation"
  | "successfully_closed"
  | "declined_lost";

export type PipelineStageMeta = {
  key: PipelineStageKey;
  label: string;
  order: number;
  color: string;
  badgeClass: string;
};

export const PIPELINE_STAGES: PipelineStageMeta[] = [
  {
    key: "discovered",
    label: "Discovered",
    order: 1,
    color: "#94a3b8",
    badgeClass: "border-slate-400/30 bg-slate-500/10 text-slate-300",
  },
  {
    key: "shortlisted",
    label: "Shortlisted",
    order: 2,
    color: "#60a5fa",
    badgeClass: "border-blue-400/30 bg-blue-500/10 text-blue-300",
  },
  {
    key: "claim_requested",
    label: "Claim Requested",
    order: 3,
    color: "#fbbf24",
    badgeClass: "border-amber-400/30 bg-amber-500/10 text-amber-300",
  },
  {
    key: "approved_assigned",
    label: "Approved / Assigned",
    order: 4,
    color: "#a78bfa",
    badgeClass: "border-purple-400/30 bg-purple-500/10 text-purple-300",
  },
  {
    key: "contacted",
    label: "Contacted",
    order: 5,
    color: "#38bdf8",
    badgeClass: "border-sky-400/30 bg-sky-500/10 text-sky-300",
  },
  {
  key: "follow_up",
  label: "Follow-up",
  order: 6,
  color: "#fbbf24",
  badgeClass: "border-amber-400/30 bg-amber-500/10 text-amber-300",
},
  {
    key: "interested",
    label: "Interested",
    order: 7,
    color: "#34d399",
    badgeClass: "border-emerald-400/30 bg-emerald-500/10 text-emerald-300",
  },
  {
    key: "meeting_scheduled",
    label: "Meeting Scheduled",
    order: 8,
    color: "#2dd4bf",
    badgeClass: "border-teal-400/30 bg-teal-500/10 text-teal-300",
  },
  {
    key: "negotiation",
    label: "Negotiation",
    order: 9,
    color: "#f59e0b",
    badgeClass: "border-orange-400/30 bg-orange-500/10 text-orange-300",
  },
  {
    key: "successfully_closed",
    label: "Successfully Closed",
    order: 10,
    color: "#10b981",
    badgeClass: "border-green-500/40 bg-green-500/15 text-green-300",
  },
  {
    key: "declined_lost",
    label: "Declined / Lost",
    order: 11,
    color: "#ef4444",
    badgeClass: "border-red-500/40 bg-red-500/15 text-red-300",
  },
];

export const STATUS_LABELS: Record<string, string> = {
  not_contacted: "Not Contacted",
  shortlisted: "Shortlisted",
  contacted: "Contacted",
  follow_up: "Follow-up",
  interested: "Interested",
  meeting_scheduled: "Meeting Scheduled",
  negotiation: "Negotiation",
  ready_to_sponsor: "Ready to Sponsor",
  successfully_closed: "Successfully Closed",
  declined: "Declined / Lost",
};

export function mapSponsorToPipelineStage(sponsor: {
  status: string;
  assigned_employee_id?: string | null;
  has_pending_claim?: boolean | null;
}): PipelineStageKey {
  if (!sponsor.assigned_employee_id) {
    if (sponsor.has_pending_claim) return "claim_requested";
    if (sponsor.status === "shortlisted") return "shortlisted";
    if (sponsor.status === "declined") return "declined_lost";
    return "discovered";
  }

  switch (sponsor.status) {
    case "not_contacted":
    case "shortlisted":
      return "approved_assigned";
    case "contacted":
      return "contacted";
    case "follow_up":
      return "follow_up";
    case "interested":
      return "interested";
    case "meeting_scheduled":
      return "meeting_scheduled";
    case "negotiation":
      return "negotiation";
    case "ready_to_sponsor":
    case "successfully_closed":
      return "successfully_closed";
    case "declined":
      return "declined_lost";
    default:
      return "approved_assigned";
  }
}

export function getAllowedNextStatuses(
  currentStatus: string,
  isAssigned: boolean,
  isAdmin: boolean
): Array<{ value: string; label: string }> {
  if (!isAssigned) {
    return [];
  }

  let targets: string[] = [];

  switch (currentStatus) {
    case "not_contacted":
    case "shortlisted":
      targets = ["contacted", "declined"];
      break;
    case "contacted":
      targets = ["follow_up", "interested", "meeting_scheduled", "declined"];
      break;
    case "follow_up":
      targets = ["contacted", "interested", "meeting_scheduled", "declined"];
      break;
    case "interested":
      targets = [
        "meeting_scheduled",
        "negotiation",
        "successfully_closed",
        "declined",
        "contacted",
      ];
      break;
    case "meeting_scheduled":
      targets = ["negotiation", "interested", "successfully_closed", "declined"];
      break;
    case "negotiation":
      targets = ["successfully_closed", "meeting_scheduled", "declined"];
      break;
    case "ready_to_sponsor":
      targets = ["successfully_closed", "negotiation", "declined"];
      break;
    case "successfully_closed":
      targets = isAdmin ? ["negotiation", "interested"] : [];
      break;
    case "declined":
      targets = isAdmin ? ["contacted", "interested", "not_contacted"] : [];
      break;
    default:
      targets = [];
  }

  return targets.map((value) => ({
    value,
    label: STATUS_LABELS[value] || value,
  }));
}

export function isInProgressStatus(status: string): boolean {
  return [
    "contacted",
    "follow_up",
    "interested",
    "meeting_scheduled",
    "negotiation",
  ].includes(status);
}

export function isClosedWonStatus(status: string): boolean {
  return status === "successfully_closed" || status === "ready_to_sponsor";
}
