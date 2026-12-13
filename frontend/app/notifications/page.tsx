"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "../../lib/supabase";
import {
  NOTIFICATION_TYPE_META,
  NotificationRecord,
  formatNotificationsLoadError,
  resolveNotificationTarget,
  syncUpcomingMeetingReminders,
} from "../../lib/notifications";

export default function NotificationsPage() {
  const router = useRouter();

  const [userId, setUserId] = useState("");
  const [role, setRole] = useState<"admin" | "employee">("employee");
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [sponsorNames, setSponsorNames] = useState<Record<string, string>>({});

  const [readFilter, setReadFilter] = useState<"all" | "unread" | "read">("all");
  const [groupFilter, setGroupFilter] = useState<
    "all" | "claims" | "ownership" | "communication" | "pipeline"
  >("all");

  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const fetchNotificationsPage = useCallback(async () => {
    const { data: authData, error: authError } =
      await supabase.auth.getUser();

    if (authError || !authData.user) {
      router.replace("/login");
      return;
    }

    const uid = authData.user.id;
    setUserId(uid);

    const { data: profileData } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", uid)
      .single();

    if (profileData?.role === "admin" || profileData?.role === "employee") {
      setRole(profileData.role);
    }

    await syncUpcomingMeetingReminders();

    const { data: rows, error: notifError } = await supabase
      .from("notifications")
      .select("*")
      .eq("recipient_user_id", uid)
      .order("created_at", { ascending: false });

    if (notifError) {
      setError(formatNotificationsLoadError(notifError));
      setLoading(false);
      return;
    }

    const loaded = (rows || []) as NotificationRecord[];
    setNotifications(loaded);

    const sponsorIds = [
      ...new Set(
        loaded
          .map((item) => item.related_sponsor_id)
          .filter((id): id is string => Boolean(id))
      ),
    ];

    if (sponsorIds.length > 0) {
      const { data: sponsorRows } = await supabase
        .from("sponsors")
        .select("id, company_name")
        .in("id", sponsorIds);

      const map: Record<string, string> = {};
      for (const s of sponsorRows || []) {
        map[s.id] = s.company_name;
      }
      setSponsorNames(map);
    }

    setLoading(false);
  }, [router]);

  const reloadNotifications = useCallback(async () => {
    setError("");
    setSuccess("");
    setLoading(true);
    await fetchNotificationsPage();
  }, [fetchNotificationsPage]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchNotificationsPage();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchNotificationsPage]);

  const unreadCount = useMemo(
    () => notifications.filter((item) => !item.is_read).length,
    [notifications]
  );

  const filteredNotifications = useMemo(() => {
    return notifications.filter((item) => {
      if (readFilter === "unread" && item.is_read) return false;
      if (readFilter === "read" && !item.is_read) return false;

      if (groupFilter !== "all") {
        const meta = NOTIFICATION_TYPE_META[item.notification_type];
        if (!meta || meta.group !== groupFilter) return false;
      }

      return true;
    });
  }, [notifications, readFilter, groupFilter]);

  async function markOneRead(notificationId: string) {
    if (!userId) return false;
    setBusyId(notificationId);
    setError("");
    setSuccess("");

    const nowIso = new Date().toISOString();
    const { error: updateError } = await supabase
      .from("notifications")
      .update({ is_read: true, read_at: nowIso })
      .eq("id", notificationId)
      .eq("recipient_user_id", userId);

    setBusyId(null);

    if (updateError) {
      setError(updateError.message);
      return false;
    }

    setNotifications((prev) =>
      prev.map((item) =>
        item.id === notificationId
          ? { ...item, is_read: true, read_at: nowIso }
          : item
      )
    );
    return true;
  }

  async function markAllRead() {
    if (!userId || unreadCount === 0) return;
    setMarkingAll(true);
    setError("");
    setSuccess("");

    const nowIso = new Date().toISOString();
    const { error: rpcError } = await supabase.rpc(
      "mark_all_notifications_read"
    );

    if (rpcError) {
      const { error: fallbackError } = await supabase
        .from("notifications")
        .update({ is_read: true, read_at: nowIso })
        .eq("recipient_user_id", userId)
        .eq("is_read", false);

      if (fallbackError) {
        setError(fallbackError.message);
        setMarkingAll(false);
        return;
      }
    }

    setNotifications((prev) =>
      prev.map((item) =>
        item.is_read ? item : { ...item, is_read: true, read_at: nowIso }
      )
    );
    setSuccess("All notifications marked as read.");
    setMarkingAll(false);
  }

  async function openNotification(item: NotificationRecord) {
    if (!item.is_read) {
      const ok = await markOneRead(item.id);
      if (!ok) return;
    }
    router.push(resolveNotificationTarget(item));
  }

  async function logout() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#111] text-white">
        Loading notifications...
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
          <Link href="/pipeline" className="text-white/70 hover:text-[#D65A50]">
            Sponsor Pipeline
          </Link>
          {role === "admin" ? (
            <>
              <Link
                href="/admin/approvals"
                className="text-white/70 hover:text-[#D65A50]"
              >
                Admin Approvals
              </Link>
              <Link
                href="/admin/analytics"
                className="text-white/70 hover:text-[#D65A50]"
              >
                Admin Analytics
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
          <button
            onClick={logout}
            className="rounded-lg border border-white/20 px-4 py-2 hover:bg-white/10"
          >
            Log out
          </button>
        </nav>
      </header>

      <section className="mx-auto max-w-5xl px-6 py-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-widest text-[#E15A50]">
              {role === "admin" ? "ADMIN NOTIFICATIONS" : "EMPLOYEE NOTIFICATIONS"}
            </p>
            <h1 className="mt-2 text-3xl font-bold">Notifications Centre</h1>
            <p className="mt-2 text-sm text-gray-400">
              Real-time alerts for sponsor claims, ownership changes,
              reassignments, communication approvals, status updates, and
              meetings.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void reloadNotifications()}
              className="rounded-lg border border-white/20 px-4 py-2 text-sm hover:border-[#B7352D]"
            >
              Refresh
            </button>
            <button
              type="button"
              disabled={markingAll || unreadCount === 0}
              onClick={() => void markAllRead()}
              className="rounded-lg bg-[#B7352D] px-4 py-2 text-sm font-semibold hover:bg-[#8F2926] disabled:opacity-45"
            >
              {markingAll
                ? "Marking..."
                : `Mark All as Read (${unreadCount})`}
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-6 rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
            {error}
          </div>
        )}

        {success && (
          <div className="mt-6 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-300">
            {success}
          </div>
        )}

        {/* Filters */}
        <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#181818] p-4">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["all", `All (${notifications.length})`],
                ["unread", `Unread (${unreadCount})`],
                ["read", `Read (${notifications.length - unreadCount})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setReadFilter(key)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  readFilter === key
                    ? "bg-[#B7352D] text-white"
                    : "border border-white/15 text-white/70 hover:text-white"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            value={groupFilter}
            onChange={(e) =>
              setGroupFilter(
                e.target.value as
                  | "all"
                  | "claims"
                  | "ownership"
                  | "communication"
                  | "pipeline"
              )
            }
            className="rounded-md border border-white/15 bg-[#111] px-3 py-2 text-xs text-white"
          >
            <option value="all">All Notification Types</option>
            <option value="claims">Claim Requests &amp; Decisions</option>
            <option value="ownership">Ownership &amp; Reassignment</option>
            <option value="communication">Communication Approvals</option>
            <option value="pipeline">Status Changes &amp; Meetings</option>
          </select>
        </div>

        {/* Notifications List */}
        <div className="mt-6 space-y-3">
          {filteredNotifications.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-[#181818] p-10 text-center">
              <h2 className="text-lg font-semibold text-white">
                No notifications found
              </h2>
              <p className="mt-2 text-sm text-gray-400">
                {readFilter === "unread"
                  ? "You have no unread notifications right now."
                  : "Notifications will appear here automatically when sponsor claims, assignments, outreach approvals, or status changes occur."}
              </p>
            </div>
          ) : (
            filteredNotifications.map((item) => {
              const meta = NOTIFICATION_TYPE_META[item.notification_type] || {
                label: "Update",
                badgeClass: "border-white/15 bg-white/5 text-white/70",
              };
              const relatedCompany = item.related_sponsor_id
                ? sponsorNames[item.related_sponsor_id]
                : null;

              return (
                <article
                  key={item.id}
                  className={`rounded-xl border p-5 transition ${
                    item.is_read
                      ? "border-white/10 bg-[#181818] opacity-80"
                      : "border-[#B7352D]/50 bg-[#1C1717]"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2.5">
                        {!item.is_read && (
                          <span className="h-2.5 w-2.5 rounded-full bg-[#E15A50]" />
                        )}
                        <span
                          className={`rounded border px-2.5 py-0.5 text-xs font-medium ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                        {relatedCompany && (
                          <span className="text-xs text-white/60">
                            Sponsor: {relatedCompany}
                          </span>
                        )}
                        <span className="text-xs text-gray-500">
                          {new Date(item.created_at).toLocaleString()}
                        </span>
                      </div>

                      <h3 className="text-base font-semibold text-white">
                        {item.title}
                      </h3>
                      <p className="text-sm text-gray-300">{item.description}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!item.is_read && (
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => void markOneRead(item.id)}
                          className="rounded-md border border-white/20 px-3 py-1.5 text-xs text-white/85 hover:border-[#B7352D] disabled:opacity-50"
                        >
                          {busyId === item.id ? "Saving..." : "Mark as read"}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => void openNotification(item)}
                        className="rounded-md bg-[#B7352D] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#8F2926]"
                      >
                        Open →
                      </button>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </section>
    </main>
  );
}
