"use client";

import { useState } from "react";
import { API_URL } from "../lib/api";
import { syncUpcomingMeetingReminders } from "../lib/notifications";
import { supabase } from "../lib/supabase";
import {
  CalendarSponsor,
  MeetingType,
  isEligibleForMeeting,
} from "../lib/calendar";

export default function ScheduleMeetingModal({
  open,
  sponsors,
  initialSponsorId = "",
  defaultDateKey,
  employeeNameMap = {},
  onClose,
  onScheduled,
}: {
  open: boolean;
  sponsors: CalendarSponsor[];
  initialSponsorId?: string;
  defaultDateKey?: string;
  employeeNameMap?: Record<string, string>;
  onClose: () => void;
  onScheduled: () => Promise<void> | void;
}) {
  const eligibleSponsors = sponsors.filter(isEligibleForMeeting);

  const initialSponsor =
    (initialSponsorId
      ? eligibleSponsors.find((s) => s.id === initialSponsorId)
      : eligibleSponsors[0]) || null;

  const [sponsorId, setSponsorId] = useState(() => initialSponsor?.id || "");
  const [scheduledAt, setScheduledAt] = useState(() =>
    defaultDateKey ? `${defaultDateKey}T10:00` : ""
  );
  const [meetingType, setMeetingType] = useState<MeetingType>("online");
  const [locationOrLink, setLocationOrLink] = useState("");
  const [agenda, setAgenda] = useState("");
  const [agreedFactors, setAgreedFactors] = useState(
    () => initialSponsor?.response_notes || ""
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  if (!open) return null;

  const selectedSponsor =
    eligibleSponsors.find((s) => s.id === sponsorId) || null;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");

    if (!selectedSponsor || !isEligibleForMeeting(selectedSponsor)) {
      setError(
        'Meetings can only be scheduled for assigned sponsors whose status is "interested".'
      );
      return;
    }

    if (!scheduledAt || Number.isNaN(new Date(scheduledAt).getTime())) {
      setError("Please select a valid date and time.");
      return;
    }

    if (!locationOrLink.trim() || !agenda.trim() || !agreedFactors.trim()) {
      setError(
        "Please fill in the meeting link/location, agreed sponsor factors, and agenda."
      );
      return;
    }

    setSaving(true);

    try {
      const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession();

      if (sessionError || !sessionData.session) {
        throw new Error("Your session has expired. Please log in again.");
      }

      const accessToken = sessionData.session.access_token;
      const userId = sessionData.session.user.id;
      const isoScheduledAt = new Date(scheduledAt).toISOString();

      // Enforce via backend API first when reachable; fallback directly to Supabase RLS + DB trigger
      let savedViaBackend = false;
      try {
        const res = await fetch(`${API_URL}/api/meetings`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            sponsorId: selectedSponsor.id,
            scheduledAt: isoScheduledAt,
            meetingType,
            meetingLocationOrLink: locationOrLink.trim(),
            agenda: agenda.trim(),
            agreedFactors: agreedFactors.trim(),
          }),
        });

        const payload = await res.json();
        if (!res.ok || !payload.success) {
          throw new Error(payload.message || "Could not schedule meeting.");
        }
        savedViaBackend = true;
      } catch (backendErr) {
        if (
          backendErr instanceof Error &&
          !backendErr.message.includes("Failed to fetch") &&
          !backendErr.message.includes("NetworkError")
        ) {
          throw backendErr;
        }
      }

      if (!savedViaBackend) {
        const { error: insertError } = await supabase.from("meetings").insert({
          sponsor_id: selectedSponsor.id,
          employee_id: selectedSponsor.assigned_employee_id,
          scheduled_at: isoScheduledAt,
          meeting_type: meetingType,
          meeting_location_or_link: locationOrLink.trim(),
          agenda: agenda.trim(),
          agreed_factors: agreedFactors.trim(),
          status: "upcoming",
          created_by: userId,
        });

        if (insertError) {
          throw new Error(insertError.message);
        }
      }

      // Advance sponsor from 'interested' to 'meeting_scheduled' and clear pending follow-up schedule
      const { error: stageRpcError } = await supabase.rpc(
        "update_sponsor_pipeline_stage",
        {
          p_sponsor_id: selectedSponsor.id,
          p_new_status: "meeting_scheduled",
          p_notes: agreedFactors.trim() || null,
        }
      );

      if (stageRpcError) {
        await supabase
          .from("sponsors")
          .update({
            status: "meeting_scheduled",
            next_followup_at: null,
          })
          .eq("id", selectedSponsor.id);
      } else {
        await supabase
          .from("sponsors")
          .update({ next_followup_at: null })
          .eq("id", selectedSponsor.id);
      }

      await syncUpcomingMeetingReminders();

      await onScheduled();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to schedule meeting."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-white/15 bg-[#181818]/95 p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <p className="text-xs font-semibold tracking-widest text-[#E15A50]">
              MEETING SCHEDULER
            </p>
            <h2 className="mt-1 text-xl font-bold text-white">
              Schedule Sponsor Meeting
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-white/15 px-3 py-1 text-xs text-white/75 hover:border-[#B7352D]"
          >
            Close
          </button>
        </div>

        {eligibleSponsors.length === 0 ? (
          <div className="mt-6 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
            No eligible sponsors available. A meeting can only be scheduled when
            an assigned sponsor&apos;s outreach status is{" "}
            <span className="font-semibold">Interested</span>.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            {error && (
              <p className="rounded-md border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
                {error}
              </p>
            )}

            <div>
              <label className="mb-1.5 block text-xs text-white/70">
                Interested Sponsor *
              </label>
              <select
                required
                value={sponsorId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSponsorId(nextId);
                  const nextSponsor = eligibleSponsors.find(
                    (s) => s.id === nextId
                  );
                  if (nextSponsor?.response_notes && !agreedFactors.trim()) {
                    setAgreedFactors(nextSponsor.response_notes);
                  }
                }}
                disabled={Boolean(initialSponsorId)}
                className="w-full rounded-md border border-white/15 bg-[#111] p-2.5 text-sm text-white disabled:opacity-80"
              >
                {eligibleSponsors.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.company_name}
                    {s.category ? ` (${s.category})` : ""}
                  </option>
                ))}
              </select>
            </div>

            {selectedSponsor && (
              <div className="space-y-1 rounded-md border border-white/10 bg-[#111] px-3 py-2 text-xs text-white/70">
                <div>
                  Assigned employee:{" "}
                  <span className="font-semibold text-white">
                    {employeeNameMap[selectedSponsor.assigned_employee_id || ""] ||
                      selectedSponsor.assigned_employee_id}
                  </span>{" "}
                  · Status:{" "}
                  <span className="font-semibold text-emerald-300">
                    Interested
                  </span>
                  {typeof selectedSponsor.followup_count === "number" && (
                    <span className="text-white/50">
                      {" "}
                      (Follow-ups: {selectedSponsor.followup_count}/2)
                    </span>
                  )}
                </div>
                {defaultDateKey && (
                  <p className="text-[11px] text-[#E15A50]">
                    Marking date on calendar: {defaultDateKey}
                  </p>
                )}
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs text-white/70">
                Date &amp; Time *
              </label>
              <input
                type="datetime-local"
                required
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                className="w-full rounded-md border border-white/15 bg-[#111] p-2.5 text-sm text-white"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs text-white/70">
                Meeting Type *
              </label>
              <div className="grid grid-cols-2 gap-3">
                {(
                  [
                    ["online", "Online (Video Call)"],
                    ["in_person", "In-Person"],
                  ] as const
                ).map(([typeKey, label]) => (
                  <button
                    key={typeKey}
                    type="button"
                    onClick={() => setMeetingType(typeKey)}
                    className={`rounded-md border py-2.5 text-xs font-semibold transition ${
                      meetingType === typeKey
                        ? "border-[#B7352D] bg-[#B7352D]/20 text-white"
                        : "border-white/15 bg-[#111] text-white/65 hover:border-white/30"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs text-white/70">
                {meetingType === "online"
                  ? "Meeting Link *"
                  : "Physical Location *"}
              </label>
              <input
                required
                value={locationOrLink}
                onChange={(e) => setLocationOrLink(e.target.value)}
                placeholder={
                  meetingType === "online"
                    ? "https://meet.google.com/abc-defg-hij"
                    : "e.g. Conference Room B, Tech Park, Bengaluru"
                }
                className="w-full rounded-md border border-white/15 bg-[#111] p-2.5 text-sm text-white"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs text-white/70">
                Agreed Sponsor Factors / Commitments *
              </label>
              <textarea
                required
                rows={3}
                value={agreedFactors}
                onChange={(e) => setAgreedFactors(e.target.value)}
                placeholder="Record all terms the sponsor agreed upon (e.g. sponsorship tier/amount, deliverables, logo/booth rights, payment timeline)..."
                className="w-full rounded-md border border-white/15 bg-[#111] p-2.5 text-sm text-white"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs text-white/70">
                Agenda *
              </label>
              <textarea
                required
                rows={2}
                value={agenda}
                onChange={(e) => setAgenda(e.target.value)}
                placeholder="Topics to cover: finalizing deliverables, MoU, event logistics..."
                className="w-full rounded-md border border-white/15 bg-[#111] p-2.5 text-sm text-white"
              />
            </div>

            <div className="flex justify-end gap-3 border-t border-white/10 pt-4">
              <button
                type="button"
                onClick={onClose}
                className="rounded-md border border-white/20 px-4 py-2 text-xs text-white/80 hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-md bg-[#B7352D] px-5 py-2 text-xs font-semibold text-white transition hover:bg-[#8F2926] disabled:opacity-50"
              >
                {saving ? "Scheduling..." : "Confirm Meeting"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
