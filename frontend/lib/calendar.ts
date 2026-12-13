export type MeetingStatus = "upcoming" | "completed" | "cancelled";
export type MeetingType = "online" | "in_person";
export type CalendarView = "month" | "week" | "day";

export type MeetingRecord = {
  id: string;
  sponsor_id: string;
  employee_id: string;
  scheduled_at: string;
  meeting_type: MeetingType;
  meeting_location_or_link: string;
  agenda: string;
  agreed_factors: string | null;
  status: MeetingStatus;
  discussion_notes: string | null;
  outcome: string | null;
  needs_review: boolean;
  review_reason: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type CalendarSponsor = {
  id: string;
  company_name: string;
  category: string | null;
  status: string;
  assigned_employee_id: string | null;
  contact_name: string | null;
  contact_email: string | null;
  response_notes?: string | null;
  followup_count?: number | null;
};

export const MEETING_STATUS_STYLES: Record<
  MeetingStatus,
  { label: string; pillClass: string; dotClass: string; cardAccent: string }
> = {
  upcoming: {
    label: "Upcoming",
    pillClass: "border-sky-400/40 bg-sky-500/15 text-sky-300",
    dotClass: "bg-sky-400",
    cardAccent: "border-l-2 border-l-sky-400",
  },
  completed: {
    label: "Completed",
    pillClass: "border-emerald-400/40 bg-emerald-500/15 text-emerald-300",
    dotClass: "bg-emerald-400",
    cardAccent: "border-l-2 border-l-emerald-400",
  },
  cancelled: {
    label: "Cancelled",
    pillClass: "border-red-400/40 bg-red-500/15 text-red-300 line-through",
    dotClass: "bg-red-400",
    cardAccent: "border-l-2 border-l-red-400 opacity-75",
  },
};

export function isEligibleForMeeting(sponsor: {
  status: string;
  assigned_employee_id?: string | null;
}): boolean {
  return (
    (sponsor.status || "").trim().toLowerCase() === "interested" &&
    Boolean(sponsor.assigned_employee_id)
  );
}

export function toLocalDateKey(input: Date | string): string {
  const d = typeof input === "string" ? new Date(input) : input;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function toLocalDateTimeInputValue(isoString: string): string {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return "";
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const hours = String(d.getHours()).padStart(2, "0");
  const minutes = String(d.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

export function getMonthCalendarDays(
  anchorDate: Date
): Array<{ date: Date; key: string; inCurrentMonth: boolean }> {
  const year = anchorDate.getFullYear();
  const month = anchorDate.getMonth();
  const firstOfMonth = new Date(year, month, 1);
  const startDayOfWeek = firstOfMonth.getDay();
  const gridStart = new Date(year, month, 1 - startDayOfWeek);

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const totalCells = startDayOfWeek + daysInMonth > 35 ? 42 : 35;

  const days: Array<{ date: Date; key: string; inCurrentMonth: boolean }> = [];
  for (let i = 0; i < totalCells; i++) {
    const date = new Date(
      gridStart.getFullYear(),
      gridStart.getMonth(),
      gridStart.getDate() + i
    );
    days.push({
      date,
      key: toLocalDateKey(date),
      inCurrentMonth: date.getMonth() === month,
    });
  }
  return days;
}

export function getWeekCalendarDays(
  anchorDate: Date
): Array<{ date: Date; key: string }> {
  const start = new Date(
    anchorDate.getFullYear(),
    anchorDate.getMonth(),
    anchorDate.getDate() - anchorDate.getDay()
  );

  return Array.from({ length: 7 }, (_, idx) => {
    const date = new Date(
      start.getFullYear(),
      start.getMonth(),
      start.getDate() + idx
    );
    return { date, key: toLocalDateKey(date) };
  });
}

export function formatCalendarHeader(
  view: CalendarView,
  anchorDate: Date
): string {
  if (view === "month") {
    return anchorDate.toLocaleDateString(undefined, {
      month: "long",
      year: "numeric",
    });
  }

  if (view === "week") {
    const days = getWeekCalendarDays(anchorDate);
    const first = days[0].date;
    const last = days[6].date;
    const firstStr = first.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
    const lastStr = last.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    return `${firstStr} – ${lastStr}`;
  }

  return anchorDate.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

export function shiftAnchorDate(
  view: CalendarView,
  anchorDate: Date,
  direction: -1 | 1
): Date {
  if (view === "month") {
    return new Date(
      anchorDate.getFullYear(),
      anchorDate.getMonth() + direction,
      1
    );
  }
  if (view === "week") {
    return new Date(
      anchorDate.getFullYear(),
      anchorDate.getMonth(),
      anchorDate.getDate() + direction * 7
    );
  }
  return new Date(
    anchorDate.getFullYear(),
    anchorDate.getMonth(),
    anchorDate.getDate() + direction
  );
}
