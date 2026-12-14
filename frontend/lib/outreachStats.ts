import { supabase } from "./supabase";

export type DailyOutreachStats = {
  sent_today: number;
  daily_min_target: number;
  daily_max_limit: number;
  remaining_today: number;
};

const OUTREACH_ACTION_TYPES = [
  "initial_email",
  "follow_up",
  "follow_up_1",
  "follow_up_2",
];

export async function fetchDailyOutreachStats(): Promise<DailyOutreachStats> {
  const dailyMin = 20;
  const dailyMax = 40;

  const { data: statsData, error: statsError } = await supabase.rpc(
    "get_daily_outgoing_email_stats"
  );

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayIso = todayStart.toISOString();

  const [historyRes, approvedRes] = await Promise.all([
    supabase
      .from("email_history")
      .select("id, approval_id")
      .eq("direction", "sent")
      .gte("sent_at", todayIso),
    supabase
      .from("approval_requests")
      .select("id")
      .eq("status", "approved")
      .in("action_type", OUTREACH_ACTION_TYPES)
      .gte("reviewed_at", todayIso),
  ]);

  const historyRows = historyRes.data || [];
  const approvedRows = approvedRes.data || [];
  const recordedApprovalIds = new Set(
    historyRows
      .map((row) => row.approval_id)
      .filter((id): id is string => Boolean(id))
  );

  const unrecordedApproved = approvedRows.filter(
    (row) => !recordedApprovalIds.has(row.id)
  ).length;
  const fallbackSentToday = historyRows.length + unrecordedApproved;

  if (!statsError && statsData && typeof statsData === "object") {
    const rpcStats = statsData as Partial<DailyOutreachStats>;
    const sentToday = Math.max(rpcStats.sent_today ?? 0, fallbackSentToday);
    const limit = rpcStats.daily_max_limit ?? dailyMax;
    return {
      sent_today: sentToday,
      daily_min_target: rpcStats.daily_min_target ?? dailyMin,
      daily_max_limit: limit,
      remaining_today: Math.max(limit - sentToday, 0),
    };
  }

  return {
    sent_today: fallbackSentToday,
    daily_min_target: dailyMin,
    daily_max_limit: dailyMax,
    remaining_today: Math.max(dailyMax - fallbackSentToday, 0),
  };
}
