const { createClient } = require("@supabase/supabase-js");

function createUserSupabaseClient(authHeader) {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_ANON_KEY) {
    throw new Error("Supabase environment variables are missing.");
  }

  return createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_ANON_KEY,
    {
      global: {
        headers: {
          Authorization: authHeader,
        },
      },
    }
  );
}

function validateMeetingEligibility(sponsor, actorUserId, isAdmin) {
  if (!sponsor) {
    return { ok: false, status: 404, message: "Sponsor not found." };
  }

  if (!sponsor.assigned_employee_id) {
    return {
      ok: false,
      status: 403,
      message: "Sponsor must be assigned to an employee before scheduling a meeting.",
    };
  }

  if (!isAdmin && sponsor.assigned_employee_id !== actorUserId) {
    return {
      ok: false,
      status: 403,
      message: "Only the assigned employee or an Admin can schedule meetings for this sponsor.",
    };
  }

  if (String(sponsor.status || "").trim().toLowerCase() !== "interested") {
    return {
      ok: false,
      status: 400,
      message: `Meetings can only be scheduled for sponsors with status "interested" (current status: "${sponsor.status}").`,
    };
  }

  return { ok: true };
}

function validateMeetingInput({
  sponsorId,
  scheduledAt,
  meetingType,
  meetingLocationOrLink,
  agenda,
  agreedFactors,
}) {
  if (!sponsorId) {
    return "Sponsor ID is required.";
  }

  if (!scheduledAt || Number.isNaN(new Date(scheduledAt).getTime())) {
    return "A valid meeting date and time is required.";
  }

  if (meetingType !== "online" && meetingType !== "in_person") {
    return "Meeting type must be 'online' or 'in_person'.";
  }

  if (
    !meetingLocationOrLink ||
    typeof meetingLocationOrLink !== "string" ||
    !meetingLocationOrLink.trim()
  ) {
    return meetingType === "online"
      ? "Online meeting link is required."
      : "Physical meeting location is required.";
  }

  if (!agenda || typeof agenda !== "string" || !agenda.trim()) {
    return "Meeting agenda is required.";
  }

  if (
    agreedFactors !== undefined &&
    agreedFactors !== null &&
    typeof agreedFactors !== "string"
  ) {
    return "Agreed factors must be text.";
  }

  return null;
}

module.exports = {
  createUserSupabaseClient,
  validateMeetingEligibility,
  validateMeetingInput,
};
