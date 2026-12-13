"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "../lib/supabase";
import {
  NOTIFICATION_TYPE_META,
  NotificationRecord,
  formatNotificationsLoadError,
  resolveNotificationTarget,
  syncUpcomingMeetingReminders,
} from "../lib/notifications";

export default function NotificationsBell() {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [userId, setUserId] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [unreadTotal, setUnreadTotal] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [error, setError] = useState("");

  const fetchNotifications = useCallback(async () => {
    const { data: authData, error: authError } =
      await supabase.auth.getUser();

    if (authError || !authData.user) {
      setLoading(false);
      return;
    }

    const uid = authData.user.id;
    setUserId(uid);

    await syncUpcomingMeetingReminders();

    const [listRes, countRes] = await Promise.all([
      supabase
        .from("notifications")
        .select("*")
        .eq("recipient_user_id", uid)
        .order("created_at", { ascending: false })
        .limit(25),
      supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("recipient_user_id", uid)
        .eq("is_read", false),
    ]);

    if (listRes.error) {
      setError(formatNotificationsLoadError(listRes.error));
    } else {
      const rows = (listRes.data || []) as NotificationRecord[];
      setError("");
      setNotifications(rows);
      setUnreadTotal(
        typeof countRes.count === "number"
          ? countRes.count
          : rows.filter((item) => !item.is_read).length
      );
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchNotifications();
    }, 0);

    const pollInterval = setInterval(() => {
      void fetchNotifications();
    }, 30000);

    return () => {
      clearTimeout(timer);
      clearInterval(pollInterval);
    };
  }, [fetchNotifications]);

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  const unreadCount = unreadTotal;
  const visibleItems =
    filter === "unread"
      ? notifications.filter((item) => !item.is_read)
      : notifications;

  async function markOneRead(notificationId: string) {
    if (!userId) return false;
    setBusyId(notificationId);
    setError("");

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

    const wasUnread = notifications.some(
      (item) => item.id === notificationId && !item.is_read
    );
    setNotifications((prev) =>
      prev.map((item) =>
        item.id === notificationId
          ? { ...item, is_read: true, read_at: nowIso }
          : item
      )
    );
    if (wasUnread) {
      setUnreadTotal((prev) => Math.max(0, prev - 1));
    }
    return true;
  }

  async function handleMarkAllRead() {
    if (!userId || unreadCount === 0) return;
    setMarkingAll(true);
    setError("");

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
    setUnreadTotal(0);
    setMarkingAll(false);
  }

  async function handleNotificationClick(item: NotificationRecord) {
    if (!item.is_read) {
      await markOneRead(item.id);
    }
    setOpen(false);
    router.push(resolveNotificationTarget(item));
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) {
            void fetchNotifications();
          }
        }}
        aria-label="Notifications"
        className="relative flex items-center gap-2 rounded-lg border border-white/20 px-3 py-2 text-sm text-white/85 transition hover:border-[#B7352D]"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          className="h-4 w-4"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0"
          />
        </svg>
        <span className="hidden sm:inline">Notifications</span>
        {unreadCount > 0 && (
          <span className="rounded-full bg-[#B7352D] px-2 py-0.5 text-[11px] font-bold text-white">
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-2 w-80 overflow-hidden rounded-xl border border-white/15 bg-[#181818] shadow-2xl sm:w-96">
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
            <div>
              <p className="text-sm font-semibold text-white">Notifications</p>
              <p className="text-xs text-white/45">{unreadCount} unread</p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={markingAll || unreadCount === 0}
                onClick={() => void handleMarkAllRead()}
                className="text-xs font-medium text-[#E15A50] hover:underline disabled:opacity-40"
              >
                {markingAll ? "Marking..." : "Mark all read"}
              </button>
            </div>
          </div>

          <div className="flex gap-2 border-b border-white/10 px-4 py-2">
            {(
              [
                ["all", `All (${notifications.length})`],
                ["unread", `Unread (${unreadCount})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-md px-2.5 py-1 text-xs transition ${
                  filter === key
                    ? "bg-[#B7352D] text-white"
                    : "text-white/60 hover:text-white"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {error && (
            <p className="border-b border-red-500/20 bg-red-500/10 px-4 py-2 text-xs text-red-300">
              {error}
            </p>
          )}

          <div className="max-h-96 overflow-y-auto divide-y divide-white/10">
            {loading ? (
              <p className="p-6 text-center text-xs text-white/50">
                Loading notifications...
              </p>
            ) : visibleItems.length === 0 ? (
              <p className="p-6 text-center text-xs text-white/50">
                {filter === "unread"
                  ? "You are all caught up — no unread notifications."
                  : "No notifications yet."}
              </p>
            ) : (
              visibleItems.map((item) => {
                const meta = NOTIFICATION_TYPE_META[item.notification_type] || {
                  label: "Update",
                  badgeClass: "border-white/15 bg-white/5 text-white/70",
                };

                return (
                  <div
                    key={item.id}
                    className={`p-3.5 transition hover:bg-white/5 ${
                      item.is_read ? "opacity-75" : "bg-[#B7352D]/5"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => void handleNotificationClick(item)}
                        className="flex-1 text-left"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          {!item.is_read && (
                            <span className="h-2 w-2 rounded-full bg-[#E15A50]" />
                          )}
                          <span
                            className={`rounded border px-2 py-0.5 text-[10px] font-medium ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                          <span className="text-[11px] text-white/40">
                            {new Date(item.created_at).toLocaleString()}
                          </span>
                        </div>
                        <p className="mt-1.5 text-sm font-semibold text-white">
                          {item.title}
                        </p>
                        <p className="mt-1 text-xs leading-5 text-white/65">
                          {item.description}
                        </p>
                      </button>

                      {!item.is_read && (
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => void markOneRead(item.id)}
                          className="shrink-0 rounded border border-white/15 px-2 py-1 text-[11px] text-white/75 hover:border-[#B7352D] disabled:opacity-50"
                        >
                          {busyId === item.id ? "..." : "Mark read"}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="border-t border-white/10 bg-[#141414] px-4 py-2.5 text-center">
            <Link
              href="/notifications"
              onClick={() => setOpen(false)}
              className="text-xs font-semibold text-[#E15A50] hover:underline"
            >
              Open Full Notifications Centre →
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
