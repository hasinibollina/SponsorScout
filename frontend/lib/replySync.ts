import { API_URL } from "./api";
import { supabase } from "./supabase";

export type AutoSyncedReplyUpdate = {
  sponsorId: string;
  companyName: string;
  status: string;
  stageLabel: string;
  summary: string;
  repliedAt: string;
};

export type ReplySyncResult = {
  success: boolean;
  syncedCount: number;
  checkedEmails: number;
  updatedSponsors: AutoSyncedReplyUpdate[];
  skippedReason?: string;
};

/**
 * Triggers automatic Gmail IMAP inbox inspection + Gemini reply classification
 * on the backend for the currently authenticated user.
 */
export async function syncSponsorRepliesFromBackend(): Promise<ReplySyncResult | null> {
  try {
    const { data: sessionData, error: sessionError } =
      await supabase.auth.getSession();
    const token = sessionData.session?.access_token;

    if (sessionError || !token) {
      return null;
    }

    const response = await fetch(`${API_URL}/api/outreach/sync-replies`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
    });

    const data = await response.json();
    if (!response.ok || !data?.success) {
      return null;
    }

    return data as ReplySyncResult;
  } catch {
    return null;
  }
}

export function extractOutreachStageLabel(
  responseNotes?: string | null,
  followupCount?: number | null
): string | null {
  if (typeof responseNotes === "string") {
    const match = responseNotes.match(
      /after\s+(Initial Email|Follow-up #1|Follow-up #2)/i
    );
    if (match?.[1]) {
      return match[1];
    }
  }

  const count = Number(followupCount ?? 0);
  if (count >= 2) return "Follow-up #2";
  if (count === 1) return "Follow-up #1";
  return null;
}
