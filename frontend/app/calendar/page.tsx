"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import NotificationsBell from "../../components/NotificationsBell";
import ScheduleMeetingModal from "../../components/ScheduleMeetingModal";
import { supabase } from "../../lib/supabase";
import {
  CalendarSponsor,
  CalendarView,
  MEETING_STATUS_STYLES,
  MeetingRecord,
  MeetingStatus,
  MeetingType,
  formatCalendarHeader,
  getMonthCalendarDays,
  getWeekCalendarDays,
  isEligibleForMeeting,
  shiftAnchorDate,
  toLocalDateKey,
  toLocalDateTimeInputValue,
} from "../../lib/calendar";

type ProfileRow = {
  id: string;
  full_name: string | null;
  role: "admin" | "employee";
};

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

// Deterministic initial anchor prevents Next.js 16 prerender/hydration errors with new Date()
const INITIAL_ANCHOR_DATE = new Date(Date.UTC(2026, 0, 1, 12, 0, 0));

export default function SponsorCalendarPage() {
  const router = useRouter();
  const hasAutoOpenedQuerySponsorRef = useRef(false);

  const [role, setRole] = useState<"admin" | "employee">("employee");
  const [profiles, setProfiles] = useState<ProfileRow[]>([]);
  const [sponsors, setSponsors] = useState<CalendarSponsor[]>([]);
  const [meetings, setMeetings] = useState<MeetingRecord[]>([]);

  const [view, setView] = useState<CalendarView>("month");
  const [anchorDate, setAnchorDate] = useState<Date>(INITIAL_ANCHOR_DATE);
  const [selectedDateKey, setSelectedDateKey] = useState<string>("");
  const [todayKey, setTodayKey] = useState<string>("");
  const [baselineMs, setBaselineMs] = useState<number>(0);
  const [employeeFilter, setEmployeeFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleInitialSponsorId, setScheduleInitialSponsorId] = useState("");
  const [activeMeeting, setActiveMeeting] = useState<MeetingRecord | null>(null);

  // Management modal editable fields
  const [editScheduledAt, setEditScheduledAt] = useState("");
  const [editType, setEditType] = useState<MeetingType>("online");
  const [editLocationOrLink, setEditLocationOrLink] = useState("");
  const [editAgenda, setEditAgenda] = useState("");
  const [editAgreedFactors, setEditAgreedFactors] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editOutcome, setEditOutcome] = useState("");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const fetchCalendarData = useCallback(async () => {
    const { data: authData, error: authError } =
      await supabase.auth.getUser();

    if (authError || !authData.user) {
      router.replace("/login");
      return;
    }

    const uid = authData.user.id;

    const { data: myProfile, error: profileError } = await supabase
      .from("profiles")
      .select("id, full_name, role")
      .eq("id", uid)
      .single();

    if (profileError || !myProfile) {
      setError(profileError?.message || "Could not load user profile.");
      setLoading(false);
      return;
    }

    const userRole = myProfile.role as "admin" | "employee";
    setRole(userRole);

    const [profilesRes, sponsorsRes, meetingsRes] = await Promise.all([
      supabase.from("profiles").select("id, full_name, role").order("full_name"),
      userRole === "admin"
        ? supabase
          .from("sponsors")
          .select(
            "id, company_name, category, status, assigned_employee_id, contact_name, contact_email, response_notes, followup_count"
          )
          .order("company_name")
        : supabase
          .from("sponsors")
          .select(
            "id, company_name, category, status, assigned_employee_id, contact_name, contact_email, response_notes, followup_count"
          )
          .eq("assigned_employee_id", uid)
          .order("company_name"),
      supabase
        .from("meetings")
        .select("*")
        .order("scheduled_at", { ascending: true }),
    ]);

    if (sponsorsRes.error) {
      setError(sponsorsRes.error.message);
      setLoading(false);
      return;
    }

    const loadedSponsors = (sponsorsRes.data || []) as CalendarSponsor[];
    setProfiles((profilesRes.data || [myProfile]) as ProfileRow[]);
    setSponsors(loadedSponsors);

    if (meetingsRes.error) {
      setMeetings([]);
      const msg = meetingsRes.error.message || "";
      if (
        meetingsRes.error.code === "PGRST205" ||
        msg.toLowerCase().includes("schema cache") ||
        msg.toLowerCase().includes("public.meetings")
      ) {
        setError(
          "Supabase table 'public.meetings' is not in the schema cache yet. Run supabase/migrations/202612110001_sponsor_meeting_calendar.sql in your Supabase SQL Editor (including NOTIFY pgrst, 'reload schema';) and refresh."
        );
      } else {
        setError(msg);
      }
      setLoading(false);
      return;
    }

    setMeetings((meetingsRes.data || []) as MeetingRecord[]);

    if (!hasAutoOpenedQuerySponsorRef.current) {
      hasAutoOpenedQuerySponsorRef.current = true;
      const requestedSponsorId = new URLSearchParams(
        window.location.search
      ).get("sponsorId");
      if (
        requestedSponsorId &&
        loadedSponsors.some(
          (s) => s.id === requestedSponsorId && isEligibleForMeeting(s)
        )
      ) {
        setScheduleInitialSponsorId(requestedSponsorId);
        setScheduleOpen(true);
      }
    }

    setLoading(false);
  }, [router]);

  const reloadCalendar = useCallback(async () => {
    setError("");
    await fetchCalendarData();
  }, [fetchCalendarData]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const now = new Date();
      setAnchorDate(now);
      setSelectedDateKey(toLocalDateKey(now));
      setTodayKey(toLocalDateKey(now));
      setBaselineMs(now.getTime());
      void fetchCalendarData();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchCalendarData]);

  const employeeNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of profiles) {
      map[p.id] = p.full_name || p.id.slice(0, 8);
    }
    return map;
  }, [profiles]);

  const sponsorMap = useMemo(() => {
    const map: Record<string, CalendarSponsor> = {};
    for (const s of sponsors) {
      map[s.id] = s;
    }
    return map;
  }, [sponsors]);

  const eligibleSponsors = useMemo(
    () => sponsors.filter(isEligibleForMeeting),
    [sponsors]
  );

  const filteredMeetings = useMemo(() => {
    return meetings.filter((meeting) => {
      if (
        role === "admin" &&
        employeeFilter !== "all" &&
        meeting.employee_id !== employeeFilter
      ) {
        return false;
      }
      if (statusFilter === "needs_review") {
        return meeting.needs_review;
      }
      if (statusFilter !== "all" && meeting.status !== statusFilter) {
        return false;
      }
      return true;
    });
  }, [meetings, role, employeeFilter, statusFilter]);

  const meetingsByDateKey = useMemo(() => {
    const map: Record<string, MeetingRecord[]> = {};
    for (const m of filteredMeetings) {
      const key = toLocalDateKey(m.scheduled_at);
      if (!map[key]) map[key] = [];
      map[key].push(m);
    }
    return map;
  }, [filteredMeetings]);

  const upcomingMeetings = useMemo(() => {
    if (baselineMs === 0) return [];
    const cutoffMs = baselineMs - 60 * 60 * 1000;
    return filteredMeetings.filter(
      (m) =>
        m.status === "upcoming" &&
        new Date(m.scheduled_at).getTime() >= cutoffMs
    );
  }, [filteredMeetings, baselineMs]);

  const reminderMeetings = useMemo(() => {
    if (baselineMs === 0) return [];
    const windowEndMs = baselineMs + 48 * 60 * 60 * 1000;
    return upcomingMeetings.filter(
      (m) => new Date(m.scheduled_at).getTime() <= windowEndMs
    );
  }, [upcomingMeetings, baselineMs]);

  const flaggedReviewMeetings = useMemo(
    () => filteredMeetings.filter((m) => m.needs_review),
    [filteredMeetings]
  );

  const monthDays = useMemo(
    () => getMonthCalendarDays(anchorDate),
    [anchorDate]
  );
  const weekDays = useMemo(
    () => getWeekCalendarDays(anchorDate),
    [anchorDate]
  );

  function openMeetingDetails(meeting: MeetingRecord) {
    setActiveMeeting(meeting);
    setEditScheduledAt(toLocalDateTimeInputValue(meeting.scheduled_at));
    setEditType(meeting.meeting_type);
    setEditLocationOrLink(meeting.meeting_location_or_link);
    setEditAgenda(meeting.agenda);
    setEditAgreedFactors(meeting.agreed_factors || "");
    setEditNotes(meeting.discussion_notes || "");
    setEditOutcome(meeting.outcome || "");
    setError("");
    setSuccess("");
  }

  async function saveMeetingChanges(
    patch: {
      status?: MeetingStatus;
      needsReview?: boolean;
      reviewReason?: string | null;
      reschedule?: boolean;
    } = {}
  ) {
    if (!activeMeeting) return;
    setSaving(true);
    setError("");
    setSuccess("");

    try {
      const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession();

      if (sessionError || !sessionData.session) {
        throw new Error("Your session has expired. Please log in again.");
      }

      const payload: Record<string, unknown> = {
        meetingType: editType,
        meetingLocationOrLink: editLocationOrLink.trim(),
        agenda: editAgenda.trim(),
        agreedFactors: editAgreedFactors.trim() || null,
        discussionNotes: editNotes.trim() || null,
        outcome: editOutcome.trim() || null,
      };

      if (patch.reschedule || editScheduledAt) {
        if (!editScheduledAt || Number.isNaN(new Date(editScheduledAt).getTime())) {
          throw new Error("Please enter a valid date and time.");
        }
        payload.scheduledAt = new Date(editScheduledAt).toISOString();
      }

      if (patch.status) {
        payload.status = patch.status;
      }
      if (patch.needsReview !== undefined) {
        payload.needsReview = patch.needsReview;
        payload.reviewReason = patch.reviewReason ?? null;
      }

      let updatedViaBackend = false;
      try {
        const res = await fetch(`${API_URL}/api/meetings/${activeMeeting.id}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${sessionData.session.access_token}`,
          },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.message || "Could not update meeting.");
        }
        updatedViaBackend = true;
      } catch (backendErr) {
        if (
          backendErr instanceof Error &&
          !backendErr.message.includes("Failed to fetch") &&
          !backendErr.message.includes("NetworkError")
        ) {
          throw backendErr;
        }
      }

      if (!updatedViaBackend) {
        const dbPatch: Record<string, unknown> = {
          meeting_type: editType,
          meeting_location_or_link: editLocationOrLink.trim(),
          agenda: editAgenda.trim(),
          agreed_factors: editAgreedFactors.trim() || null,
          discussion_notes: editNotes.trim() || null,
          outcome: editOutcome.trim() || null,
        };
        if (payload.scheduledAt) dbPatch.scheduled_at = payload.scheduledAt;
        if (patch.status) dbPatch.status = patch.status;
        if (patch.needsReview !== undefined) {
          dbPatch.needs_review = patch.needsReview;
          dbPatch.review_reason = patch.reviewReason ?? null;
        }

        const { error: updateError } = await supabase
          .from("meetings")
          .update(dbPatch)
          .eq("id", activeMeeting.id);

        if (updateError) {
          throw new Error(updateError.message);
        }
      }

      setSuccess(
        patch.status === "completed"
          ? "Meeting marked as completed."
          : patch.status === "cancelled"
            ? "Meeting cancelled."
            : "Meeting details updated."
      );
      setActiveMeeting(null);
      await reloadCalendar();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update meeting."
      );
    } finally {
      setSaving(false);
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
        Loading Sponsor Meeting Calendar...
      </main>
    );
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#111] text-white">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[500px] bg-gradient-to-b from-[#8F2926]/25 via-[#8F2926]/10 to-transparent" />

      <header className="relative flex flex-wrap items-center justify-between gap-4 border-b border-white/10 bg-[#111]/80 px-6 py-5 backdrop-blur-md md:px-12">
        <Link href="/dashboard" className="text-2xl font-bold">
          Sponsor<span className="text-[#B7352D]">Scout</span>
        </Link>

        <nav className="flex flex-wrap items-center gap-4 text-sm">
          <Link href="/dashboard" className="text-white/70 hover:text-[#D65A50]">
            Dashboard
          </Link>
          <Link href="/pipeline" className="text-white/70 hover:text-[#D65A50]">
            Pipeline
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
            <Link
              href="/employee/sponsors"
              className="text-white/70 hover:text-[#D65A50]"
            >
              My Sponsors
            </Link>
          )}
          <NotificationsBell />
          <button
            onClick={logout}
            className="rounded-lg border border-white/20 px-4 py-2 hover:bg-white/10"
          >
            Log out
          </button>
        </nav>
      </header>

      <section className="relative mx-auto max-w-[1500px] px-6 py-10">
        {/* Top Hero & Schedule Action */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-widest text-[#E15A50]">
              {role === "admin" ? "ADMIN MEETING OVERSIGHT" : "SPONSOR MEETINGS"}
            </p>
            <h1 className="mt-2 text-3xl font-bold md:text-4xl">
              Sponsor Meeting Calendar
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={eligibleSponsors.length === 0}
              onClick={() => {
                setScheduleInitialSponsorId("");
                setScheduleOpen(true);
              }}
              className="rounded-xl bg-[#B7352D] px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#B7352D]/25 transition hover:-translate-y-0.5 hover:bg-[#8F2926] disabled:cursor-not-allowed disabled:opacity-45"
            >
              + Schedule Meeting
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
            {error}
          </div>
        )}

        {success && (
          <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-300">
            {success}
          </div>
        )}

        {/* Upcoming 48h Meeting Reminders Banner */}
        {reminderMeetings.length > 0 && (
          <div className="mt-6 rounded-xl border border-sky-400/40 bg-sky-500/10 p-4 backdrop-blur-md">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-sky-300">
                Meeting Reminder: {reminderMeetings.length} upcoming meeting(s) within 48 hours
              </p>
              <Link
                href="/notifications"
                className="text-xs font-medium text-sky-200 underline hover:text-white"
              >
                View Reminders in Notifications →
              </Link>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {reminderMeetings.slice(0, 4).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => openMeetingDetails(m)}
                  className="rounded-lg border border-sky-400/30 bg-[#121212]/80 px-3 py-1.5 text-left text-xs text-white/85 transition hover:border-sky-300"
                >
                  <span className="font-semibold text-sky-300">
                    {sponsorMap[m.sponsor_id]?.company_name || "Sponsor"}
                  </span>{" "}
                  ·{" "}
                  {new Date(m.scheduled_at).toLocaleString([], {
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Flagged for Review Banner */}
        {flaggedReviewMeetings.length > 0 && (
          <div className="mt-6 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 backdrop-blur-md">
            <p className="text-sm font-semibold text-amber-300">
              ⚠ {flaggedReviewMeetings.length} Scheduled Meeting(s) Flagged for
              Review
            </p>
            <p className="mt-1 text-xs text-amber-200/85">
              One or more sponsors changed status to Declined after a meeting
              was scheduled. Click any flagged meeting to review, cancel, or add
              notes.
            </p>
          </div>
        )}

        {/* Main Grid: Calendar + Upcoming Sidebar */}
        <div className="mt-8 grid gap-6 lg:grid-cols-4">
          {/* Calendar Panel */}
          <div className="rounded-2xl border border-white/15 bg-[#181818]/80 p-5 shadow-xl backdrop-blur-md lg:col-span-3">
            {/* Calendar Controls */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setAnchorDate((prev) => shiftAnchorDate(view, prev, -1))
                  }
                  className="rounded-lg border border-white/15 bg-[#111]/70 px-3 py-1.5 text-xs font-medium text-white/80 transition hover:border-[#B7352D]"
                >
                  ← Prev
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const today = new Date();
                    setAnchorDate(today);
                    setSelectedDateKey(toLocalDateKey(today));
                  }}
                  className="rounded-lg border border-[#B7352D]/60 bg-[#B7352D]/15 px-3 py-1.5 text-xs font-semibold text-[#E15A50] transition hover:bg-[#B7352D] hover:text-white"
                >
                  Today
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setAnchorDate((prev) => shiftAnchorDate(view, prev, 1))
                  }
                  className="rounded-lg border border-white/15 bg-[#111]/70 px-3 py-1.5 text-xs font-medium text-white/80 transition hover:border-[#B7352D]"
                >
                  Next →
                </button>

                <h2 className="ml-2 text-lg font-bold text-white">
                  {formatCalendarHeader(view, anchorDate)}
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {role === "admin" && (
                  <select
                    value={employeeFilter}
                    onChange={(e) => setEmployeeFilter(e.target.value)}
                    className="rounded-lg border border-white/15 bg-[#111] px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="all">All Employees</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.full_name || emp.id.slice(0, 8)}
                      </option>
                    ))}
                  </select>
                )}

                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#111] px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="all">All Statuses</option>
                  <option value="upcoming">Upcoming</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                  <option value="needs_review">Flagged for Review</option>
                </select>

                <div className="flex rounded-lg border border-white/15 bg-[#111] p-0.5">
                  {(["month", "week", "day"] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setView(v)}
                      className={`rounded-md px-3 py-1 text-xs font-semibold capitalize transition ${view === v
                        ? "bg-[#B7352D] text-white"
                        : "text-white/60 hover:text-white"
                        }`}
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* MONTH VIEW */}
            {view === "month" && (
              <div className="mt-4">
                <div className="grid grid-cols-7 gap-2 text-center text-xs font-semibold text-white/50">
                  {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
                    (day) => (
                      <div key={day} className="py-2">
                        {day}
                      </div>
                    )
                  )}
                </div>

                <div className="grid grid-cols-7 gap-2">
                  {monthDays.map(({ date, key, inCurrentMonth }) => {
                    const dayMeetings = meetingsByDateKey[key] || [];
                    const isToday = key === todayKey;
                    const isSelected = key === selectedDateKey;

                    return (
                      <div
                        key={key}
                        onClick={() => {
                          setSelectedDateKey(key);
                          setAnchorDate(date);
                          setScheduleInitialSponsorId("");
                          setScheduleOpen(true);
                        }}
                        title="Click date to arrange a meeting with an Interested sponsor"
                        className={`min-h-[112px] cursor-pointer rounded-xl border p-2 transition duration-200 hover:border-[#B7352D]/60 ${isToday
                          ? "border-[#B7352D] bg-[#B7352D]/10"
                          : isSelected
                            ? "border-white/35 bg-white/5"
                            : inCurrentMonth
                              ? "border-white/10 bg-[#121212]/90"
                              : "border-white/5 bg-[#0d0d0d]/60 opacity-45"
                          }`}
                      >
                        <div className="flex items-center justify-between">
                          <span
                            className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${isToday
                              ? "bg-[#B7352D] text-white"
                              : "text-white/80"
                              }`}
                          >
                            {date.getDate()}
                          </span>
                          {dayMeetings.some((m) => m.status === "upcoming") ? (
                            <span className="rounded bg-[#B7352D]/20 px-1.5 py-0.5 text-[10px] font-medium text-[#E15A50]">
                              {dayMeetings.length} arranged
                            </span>
                          ) : dayMeetings.length > 0 ? (
                            <span className="text-[10px] text-white/45">
                              {dayMeetings.length}
                            </span>
                          ) : null}
                        </div>

                        <div className="mt-1.5 space-y-1">
                          {dayMeetings.slice(0, 3).map((m) => {
                            const style = MEETING_STATUS_STYLES[m.status];
                            const spName =
                              sponsorMap[m.sponsor_id]?.company_name || "Sponsor";
                            return (
                              <button
                                key={m.id}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openMeetingDetails(m);
                                }}
                                className={`flex w-full items-center gap-1.5 truncate rounded px-1.5 py-1 text-left text-[11px] transition hover:brightness-125 ${style.pillClass}`}
                              >
                                <span
                                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${style.dotClass}`}
                                />
                                <span className="truncate font-medium">
                                  {new Date(m.scheduled_at).toLocaleTimeString(
                                    [],
                                    { hour: "2-digit", minute: "2-digit" }
                                  )}{" "}
                                  {spName}
                                </span>
                                {m.needs_review && (
                                  <span className="ml-auto text-[10px] text-amber-300">
                                    ⚠
                                  </span>
                                )}
                              </button>
                            );
                          })}
                          {dayMeetings.length > 3 && (
                            <p className="text-[10px] text-white/50">
                              +{dayMeetings.length - 3} more
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* WEEK VIEW */}
            {view === "week" && (
              <div className="mt-4 grid gap-3 md:grid-cols-7">
                {weekDays.map(({ date, key }) => {
                  const dayMeetings = meetingsByDateKey[key] || [];
                  const isToday = key === todayKey;

                  return (
                    <div
                      key={key}
                      onClick={() => {
                        setSelectedDateKey(key);
                        setAnchorDate(date);
                        setScheduleInitialSponsorId("");
                        setScheduleOpen(true);
                      }}
                      title="Click date to arrange a meeting with an Interested sponsor"
                      className={`flex min-h-[260px] cursor-pointer flex-col rounded-xl border p-3 transition hover:border-[#B7352D]/60 ${isToday
                        ? "border-[#B7352D] bg-[#B7352D]/10"
                        : "border-white/10 bg-[#121212]/90"
                        }`}
                    >
                      <div className="border-b border-white/10 pb-2 text-center">
                        <p className="text-xs text-white/50">
                          {date.toLocaleDateString(undefined, {
                            weekday: "short",
                          })}
                        </p>
                        <p
                          className={`mt-1 inline-flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold ${isToday ? "bg-[#B7352D] text-white" : "text-white"
                            }`}
                        >
                          {date.getDate()}
                        </p>
                      </div>

                      <div className="mt-3 flex-1 space-y-2">
                        {dayMeetings.length === 0 ? (
                          <p className="pt-6 text-center text-[11px] text-white/30">
                            No meetings
                          </p>
                        ) : (
                          dayMeetings.map((m) => {
                            const style = MEETING_STATUS_STYLES[m.status];
                            const spName =
                              sponsorMap[m.sponsor_id]?.company_name || "Sponsor";
                            return (
                              <button
                                key={m.id}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openMeetingDetails(m);
                                }}
                                className={`w-full rounded-lg border border-white/10 bg-[#1B1B1B] p-2.5 text-left transition hover:-translate-y-0.5 hover:border-[#B7352D]/60 ${style.cardAccent}`}
                              >
                                <p className="text-[11px] font-semibold text-white">
                                  {new Date(m.scheduled_at).toLocaleTimeString(
                                    [],
                                    { hour: "2-digit", minute: "2-digit" }
                                  )}
                                </p>
                                <p className="mt-0.5 truncate text-xs font-semibold text-[#E15A50]">
                                  {spName}
                                </p>
                                <p className="mt-0.5 text-[10px] text-white/55">
                                  {m.meeting_type === "online"
                                    ? "Online"
                                    : "In-Person"}
                                  {m.needs_review ? " · ⚠ Review" : ""}
                                </p>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* DAY VIEW */}
            {view === "day" && (
              <div className="mt-4 space-y-3">
                {(() => {
                  const key = toLocalDateKey(anchorDate);
                  const dayMeetings = meetingsByDateKey[key] || [];
                  if (dayMeetings.length === 0) {
                    return (
                      <div className="rounded-xl border border-dashed border-white/15 bg-[#121212] p-10 text-center">
                        <p className="text-sm text-white/60">
                          No meetings scheduled for{" "}
                          {anchorDate.toLocaleDateString()}.
                        </p>
                        {eligibleSponsors.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setScheduleInitialSponsorId("");
                              setScheduleOpen(true);
                            }}
                            className="mt-4 rounded-lg bg-[#B7352D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8F2926]"
                          >
                            + Schedule on This Day
                          </button>
                        )}
                      </div>
                    );
                  }

                  return dayMeetings.map((m) => {
                    const style = MEETING_STATUS_STYLES[m.status];
                    const sp = sponsorMap[m.sponsor_id];
                    return (
                      <div
                        key={m.id}
                        onClick={() => openMeetingDetails(m)}
                        className={`cursor-pointer rounded-xl border border-white/10 bg-[#141414] p-5 transition hover:border-[#B7352D]/60 ${style.cardAccent}`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${style.pillClass}`}
                              >
                                {style.label}
                              </span>
                              <span className="rounded-full border border-white/15 px-2.5 py-0.5 text-xs text-white/70">
                                {m.meeting_type === "online"
                                  ? "Online"
                                  : "In-Person"}
                              </span>
                              {m.needs_review && (
                                <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-xs text-amber-300">
                                  ⚠ Flagged for Review
                                </span>
                              )}
                            </div>
                            <h3 className="mt-2 text-lg font-semibold text-white">
                              {sp?.company_name || "Sponsor"}
                            </h3>
                          </div>

                          <p className="text-sm font-semibold text-[#E15A50]">
                            {new Date(m.scheduled_at).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </p>
                        </div>

                        <p className="mt-2 text-xs text-white/70">
                          <span className="text-white/45">Agenda:</span>{" "}
                          {m.agenda}
                        </p>
                        {m.agreed_factors && (
                          <p className="mt-1 text-xs text-emerald-300/90">
                            <span className="text-white/45">Agreed Factors:</span>{" "}
                            {m.agreed_factors}
                          </p>
                        )}
                        <p className="mt-1 text-xs text-white/60">
                          <span className="text-white/45">
                            {m.meeting_type === "online" ? "Link:" : "Location:"}
                          </span>{" "}
                          {m.meeting_location_or_link}
                        </p>
                        <p className="mt-1 text-xs text-white/50">
                          Employee:{" "}
                          {employeeNameMap[m.employee_id] || m.employee_id}
                        </p>
                      </div>
                    );
                  });
                })()}
              </div>
            )}
          </div>

          {/* Upcoming Meetings & Status Sidebar */}
          <aside className="space-y-6">
            {/* Quick Legend & Counts */}
            <div className="rounded-2xl border border-white/15 bg-[#181818]/80 p-5 backdrop-blur-md">
              <h3 className="text-sm font-semibold text-white">
                Meeting Status Overview
              </h3>
              <div className="mt-3 space-y-2 text-xs">
                {(["upcoming", "completed", "cancelled"] as const).map(
                  (st) => {
                    const count = filteredMeetings.filter(
                      (m) => m.status === st
                    ).length;
                    const style = MEETING_STATUS_STYLES[st];
                    return (
                      <div
                        key={st}
                        className="flex items-center justify-between"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className={`h-2.5 w-2.5 rounded-full ${style.dotClass}`}
                          />
                          <span className="text-white/75">{style.label}</span>
                        </div>
                        <span className="font-semibold text-white">
                          {count}
                        </span>
                      </div>
                    );
                  }
                )}
              </div>
            </div>

            {/* Upcoming Meetings Panel */}
            <div className="rounded-2xl border border-white/15 bg-[#181818]/80 p-5 backdrop-blur-md">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">
                  Upcoming Meetings
                </h3>
                <span className="rounded-full bg-[#B7352D]/20 px-2.5 py-0.5 text-xs font-semibold text-[#E15A50]">
                  {upcomingMeetings.length}
                </span>
              </div>

              {upcomingMeetings.length === 0 ? (
                <p className="mt-4 text-xs text-white/45">
                  No upcoming meetings scheduled.
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {upcomingMeetings.slice(0, 8).map((m) => {
                    const sp = sponsorMap[m.sponsor_id];
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => openMeetingDetails(m)}
                        className="w-full rounded-xl border border-white/10 bg-[#121212] p-3 text-left transition hover:-translate-y-0.5 hover:border-[#B7352D]/60"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-xs font-semibold text-white">
                            {sp?.company_name || "Sponsor"}
                          </p>
                          {m.needs_review && (
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                              Review
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[11px] text-[#E15A50]">
                          {new Date(m.scheduled_at).toLocaleString([], {
                            month: "short",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                        <p className="mt-1 truncate text-[11px] text-white/55">
                          {m.meeting_type === "online" ? "Online" : "In-Person"} ·{" "}
                          {m.agenda}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Interested Sponsors Ready to Schedule */}
            <div className="rounded-2xl border border-white/15 bg-[#181818]/80 p-5 backdrop-blur-md">
              <h3 className="text-sm font-semibold text-white">
                Interested Sponsors ({eligibleSponsors.length})
              </h3>
              <p className="mt-1 text-[11px] text-white/45">
                Eligible for scheduling meetings
              </p>

              {eligibleSponsors.length === 0 ? (
                <p className="mt-3 text-xs text-white/45">
                  No sponsors currently have status Interested.
                </p>
              ) : (
                <div className="mt-3 space-y-2">
                  {eligibleSponsors.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#121212] px-3 py-2 text-xs"
                    >
                      <span className="truncate text-white/85">
                        {s.company_name}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setScheduleInitialSponsorId(s.id);
                          setScheduleOpen(true);
                        }}
                        className="shrink-0 rounded bg-[#B7352D]/20 px-2 py-1 text-[11px] font-semibold text-[#E15A50] hover:bg-[#B7352D] hover:text-white"
                      >
                        Schedule
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>

        {/* Schedule Meeting Modal */}
        <ScheduleMeetingModal
          key={`${scheduleOpen}-${scheduleInitialSponsorId}-${selectedDateKey || todayKey}`}
          open={scheduleOpen}
          sponsors={sponsors}
          initialSponsorId={scheduleInitialSponsorId}
          defaultDateKey={selectedDateKey || todayKey}
          employeeNameMap={employeeNameMap}
          onClose={() => {
            setScheduleOpen(false);
            setScheduleInitialSponsorId("");
          }}
          onScheduled={async () => {
            setSuccess("Meeting scheduled successfully!");
            await reloadCalendar();
          }}
        />

        {/* Meeting Details & Management Modal */}
        {activeMeeting && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-white/15 bg-[#181818]/95 p-6 shadow-2xl">
              <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${MEETING_STATUS_STYLES[activeMeeting.status].pillClass
                        }`}
                    >
                      {MEETING_STATUS_STYLES[activeMeeting.status].label}
                    </span>
                    {activeMeeting.needs_review && (
                      <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-xs text-amber-300">
                        ⚠ Flagged for Review
                      </span>
                    )}
                  </div>
                  <h2 className="mt-2 text-xl font-bold text-white">
                    {sponsorMap[activeMeeting.sponsor_id]?.company_name ||
                      "Sponsor Meeting"}
                  </h2>
                  <p className="mt-1 text-xs text-white/55">
                    Assigned employee:{" "}
                    {employeeNameMap[activeMeeting.employee_id] ||
                      activeMeeting.employee_id}{" "}
                    · Sponsor status:{" "}
                    <span className="capitalize text-white">
                      {(
                        sponsorMap[activeMeeting.sponsor_id]?.status || "unknown"
                      ).replaceAll("_", " ")}
                    </span>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveMeeting(null)}
                  className="rounded-md border border-white/20 px-3 py-1 text-xs text-white/80 hover:border-[#B7352D]"
                >
                  Close
                </button>
              </div>

              {activeMeeting.needs_review && (
                <div className="mt-4 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
                  <p className="font-semibold text-amber-300">
                    Review Required
                  </p>
                  <p className="mt-1">
                    {activeMeeting.review_reason ||
                      "Sponsor status changed to declined after this meeting was scheduled."}
                  </p>
                </div>
              )}

              <div className="mt-5 space-y-4">
                <div>
                  <label className="mb-1 block text-xs text-white/65">
                    Date &amp; Time (Reschedule)
                  </label>
                  <input
                    type="datetime-local"
                    value={editScheduledAt}
                    onChange={(e) => setEditScheduledAt(e.target.value)}
                    className="w-full rounded-md border border-white/15 bg-[#111] p-2.5 text-sm text-white"
                  />
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs text-white/65">
                      Meeting Type
                    </label>
                    <select
                      value={editType}
                      onChange={(e) =>
                        setEditType(e.target.value as MeetingType)
                      }
                      className="w-full rounded-md border border-white/15 bg-[#111] p-2.5 text-sm text-white"
                    >
                      <option value="online">Online</option>
                      <option value="in_person">In-Person</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-white/65">
                      {editType === "online" ? "Meeting Link" : "Location"}
                    </label>
                    <input
                      value={editLocationOrLink}
                      onChange={(e) => setEditLocationOrLink(e.target.value)}
                      className="w-full rounded-md border border-white/15 bg-[#111] p-2.5 text-sm text-white"
                    />
                  </div>
                </div>

                {editType === "online" &&
                  editLocationOrLink.trim().startsWith("http") && (
                    <a
                      href={editLocationOrLink.trim()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block text-xs text-[#D65A50] underline"
                    >
                      Open Meeting Link ↗
                    </a>
                  )}

                <div>
                  <label className="mb-1 block text-xs text-white/65">
                    Agreed Sponsor Factors / Commitments
                  </label>
                  <textarea
                    rows={3}
                    value={editAgreedFactors}
                    onChange={(e) => setEditAgreedFactors(e.target.value)}
                    placeholder="Terms, tier, deliverables, budget, or timeline agreed upon by sponsor..."
                    className="w-full rounded-md border border-white/15 bg-[#111] p-2.5 text-sm text-white"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs text-white/65">
                    Agenda
                  </label>
                  <textarea
                    rows={2}
                    value={editAgenda}
                    onChange={(e) => setEditAgenda(e.target.value)}
                    className="w-full rounded-md border border-white/15 bg-[#111] p-2.5 text-sm text-white"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs text-white/65">
                    Discussion Notes
                  </label>
                  <textarea
                    rows={3}
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    placeholder="Capture key discussion points, sponsor questions, or next steps..."
                    className="w-full rounded-md border border-white/15 bg-[#111] p-2.5 text-sm text-white"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs text-white/65">
                    Meeting Outcome
                  </label>
                  <input
                    value={editOutcome}
                    onChange={(e) => setEditOutcome(e.target.value)}
                    placeholder="e.g. Agreed to review Platinum tier proposal by Friday"
                    className="w-full rounded-md border border-white/15 bg-[#111] p-2.5 text-sm text-white"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-4">
                  <div className="flex flex-wrap gap-2">
                    {activeMeeting.status === "upcoming" && (
                      <>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() =>
                            void saveMeetingChanges({
                              status: "completed",
                              needsReview: false,
                              reviewReason: null,
                            })
                          }
                          className="rounded-md bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-600 disabled:opacity-50"
                        >
                          Mark Completed
                        </button>

                        <button
                          type="button"
                          disabled={saving}
                          onClick={() =>
                            void saveMeetingChanges({
                              status: "cancelled",
                              needsReview: false,
                              reviewReason: null,
                            })
                          }
                          className="rounded-md border border-red-500/50 px-3.5 py-2 text-xs font-semibold text-red-300 hover:bg-red-500/15 disabled:opacity-50"
                        >
                          Cancel Meeting
                        </button>
                      </>
                    )}

                    {activeMeeting.needs_review && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          void saveMeetingChanges({
                            needsReview: false,
                            reviewReason: null,
                          })
                        }
                        className="rounded-md border border-amber-500/50 px-3 py-2 text-xs text-amber-200 hover:bg-amber-500/15 disabled:opacity-50"
                      >
                        Resolve Review Flag
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void saveMeetingChanges({ reschedule: true })}
                    className="rounded-md bg-[#B7352D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8F2926] disabled:opacity-50"
                  >
                    {saving ? "Saving..." : "Save / Reschedule"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
