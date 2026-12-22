import { supabase } from "./supabase";

export type NotificationType =
  | "sponsor_claim_requested"
  | "sponsor_claim_approved"
  | "sponsor_claim_rejected"
  | "sponsor_reassigned"
  | "sponsor_ownership_changed"
  | "communication_requested"
  | "communication_approved"
  | "communication_rejected"
  | "sponsor_status_changed"
 | "upcoming_meeting"
| "follow_up_reminder";

export type NotificationRecord = {
  id: string;
  recipient_user_id: string;
  title: string;
  description: string;
  notification_type: NotificationType | string;
  related_sponsor_id: string | null;
  related_approval_id: string | null;
  target_url: string | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
};

export const NOTIFICATION_TYPE_META: Record<
  string,
  { label: string; badgeClass: string; group: "claims" | "ownership" | "communication" | "pipeline" }
> = {
  sponsor_claim_requested: {
    label: "Claim Request",
    badgeClass: "border-amber-500/40 bg-amber-500/15 text-amber-300",
    group: "claims",
  },
  sponsor_claim_approved: {
    label: "Claim Approved",
    badgeClass: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
    group: "claims",
  },
  sponsor_claim_rejected: {
    label: "Claim Rejected",
    badgeClass: "border-red-500/40 bg-red-500/15 text-red-300",
    group: "claims",
  },
  sponsor_reassigned: {
    label: "Reassigned",
    badgeClass: "border-purple-500/40 bg-purple-500/15 text-purple-300",
    group: "ownership",
  },
  sponsor_ownership_changed: {
    label: "Ownership",
    badgeClass: "border-purple-400/40 bg-purple-400/15 text-purple-200",
    group: "ownership",
  },
  communication_requested: {
    label: "Draft Pending",
    badgeClass: "border-sky-500/40 bg-sky-500/15 text-sky-300",
    group: "communication",
  },
  communication_approved: {
    label: "Email Approved",
    badgeClass: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
    group: "communication",
  },
  communication_rejected: {
    label: "Email Rejected",
    badgeClass: "border-red-500/40 bg-red-500/15 text-red-300",
    group: "communication",
  },
  sponsor_status_changed: {
    label: "Status Update",
    badgeClass: "border-blue-400/40 bg-blue-400/15 text-blue-300",
    group: "pipeline",
  },
  upcoming_meeting: {
    label: "Upcoming Meeting",
    badgeClass: "border-teal-400/40 bg-teal-400/15 text-teal-300",
    group: "pipeline",
  },
  follow_up_reminder: {
  label: "Follow-up Reminder",
  badgeClass: "border-amber-400/40 bg-amber-400/15 text-amber-300",
  group: "pipeline",
},
};

export function resolveNotificationTarget(item: NotificationRecord): string {
  if (item.target_url && item.target_url.startsWith("/")) {
    return item.target_url;
  }

  switch (item.notification_type) {
    case "sponsor_claim_requested":
    case "communication_requested":
      return "/admin/approvals";
    case "sponsor_claim_approved":
    case "sponsor_claim_rejected":
    case "sponsor_reassigned":
    case "sponsor_ownership_changed":
      return "/employee/sponsors";
    case "communication_approved":
    case "communication_rejected":
      return item.related_sponsor_id
        ? `/employee/submit?sponsorId=${item.related_sponsor_id}`
        : "/employee/submit";
    case "sponsor_status_changed":
      return "/pipeline";
    case "follow_up_reminder":
      return "/pipeline";
    case "upcoming_meeting":
      return "/calendar";
    default:
      return "/dashboard";
  }
}

export function formatNotificationsLoadError(error: {
  code?: string | null;
  message?: string | null;
}): string {
  const msg = error.message || "Failed to load notifications.";
  if (
    error.code === "PGRST205" ||
    msg.toLowerCase().includes("schema cache") ||
    msg.toLowerCase().includes("public.notifications")
  ) {
    return "Supabase table 'public.notifications' is missing from the schema cache. Run supabase/migrations/202612100006_notifications_centre.sql in Supabase SQL Editor and refresh.";
  }
  return msg;
}
export async function syncUpcomingMeetingReminders(): Promise<void> {
  await Promise.allSettled([
    supabase.rpc("sync_activity_notifications"),
    supabase.rpc("sync_upcoming_meeting_reminders"),
    supabase.rpc("sync_follow_up_reminders"),
  ]);
}
