
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import NotificationsBell from "../../../components/NotificationsBell";
import {
  DailyOutreachStats,
  fetchDailyOutreachStats,
} from "../../../lib/outreachStats";
import { supabase } from "../../../lib/supabase";

type Approval = {
  id: string;
  sponsor_id: string;
  requested_by: string;
  action_type: string;
  subject: string | null;
  message: string | null;
  recipient_email: string | null;
  status: string;
  followup_number?: number | null;
  unverified_flags?: string[] | null;
  created_at: string;
};

type SponsorInfo = {
  id: string;
  company_name: string;
  contact_name: string | null;
  contact_email: string | null;
  status: string;
  assigned_employee_id: string | null;
  followup_count?: number | null;
  response_notes?: string | null;
  responded_at?: string | null;
};

type DailyStats = DailyOutreachStats;

export default function AdminApprovalsPage() {
  const router = useRouter();

  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [trackedSponsors, setTrackedSponsors] = useState<SponsorInfo[]>([]);
  const [sponsorMap, setSponsorMap] = useState<Record<string, SponsorInfo>>({});
  const [profileMap, setProfileMap] = useState<Record<string, string>>({});
  const [dailyStats, setDailyStats] = useState<DailyStats>({
    sent_today: 0,
    daily_min_target: 20,
    daily_max_limit: 40,
    remaining_today: 40,
  });
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadApprovals = useCallback(async () => {
    setError("");

    const { data: authData, error: authError } =
      await supabase.auth.getUser();

    if (authError || !authData.user) {
      router.replace("/login");
      return;
    }

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", authData.user.id)
      .single();

    if (profileError || profile?.role !== "admin") {
      router.replace("/dashboard");
      return;
    }

    const { data, error: approvalError } = await supabase
      .from("approval_requests")
      .select("*")
      .eq("status", "pending")
      .order("created_at", { ascending: false });

    if (approvalError) {
      setError(approvalError.message);
    } else {
      const pending = (data || []) as Approval[];
      setApprovals(pending);

      const { data: allSponsorRows } = await supabase
        .from("sponsors")
        .select("*")
        .order("updated_at", { ascending: false });

      const sponsorsList = (allSponsorRows || []) as SponsorInfo[];
      setTrackedSponsors(sponsorsList);

      const nextSponsorMap: Record<string, SponsorInfo> = {};
      for (const row of sponsorsList) {
        nextSponsorMap[row.id] = row;
      }
      setSponsorMap(nextSponsorMap);

      const profileIds = [
        ...new Set([
          ...pending.map((item) => item.requested_by),
          ...sponsorsList
            .map((item) => item.assigned_employee_id)
            .filter((id): id is string => Boolean(id)),
        ]),
      ];

      if (profileIds.length > 0) {
        const { data: profileRows } = await supabase
          .from("profiles")
          .select("id, full_name")
          .in("id", profileIds);

        const nextProfileMap: Record<string, string> = {};
        for (const row of profileRows || []) {
          if (row.full_name) {
            nextProfileMap[row.id] = row.full_name;
          }
        }
        setProfileMap(nextProfileMap);
      }

      const nextStats = await fetchDailyOutreachStats();
      setDailyStats(nextStats);
    }

    setLoading(false);
  }, [router]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadApprovals();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadApprovals]);

  async function reviewRequest(
    approvalId: string,
    decision: "approved" | "rejected"
  ) {
    setProcessing(approvalId);
    setError("");
    setSuccess("");

    const approval = approvals.find(
      (item) => item.id === approvalId
    );

    if (!approval) {
      setProcessing(null);
      setError("Approval request not found.");
      return;
    }

    const { data: authData, error: authError } =
      await supabase.auth.getUser();

    if (authError || !authData.user) {
      setProcessing(null);
      router.replace("/login");
      return;
    }

    let updateError = null;

    if (approval.action_type === "sponsor_claim") {
      // Securely approve/reject and assign the sponsor exclusively.
      const { error } = await supabase.rpc(
        "review_sponsor_claim",
        {
          p_approval_id: approvalId,
          p_decision: decision,
        }
      );

      updateError = error;
    } else {
      if (
        decision === "approved" &&
        dailyStats.sent_today >= dailyStats.daily_max_limit
      ) {
        setProcessing(null);
        setError(
          `Daily outgoing email limit (${dailyStats.daily_max_limit}/day) reached. Approve remaining drafts tomorrow.`
        );
        return;
      }

      const { data: rpcData, error: rpcError } = await supabase.rpc(
        "review_outreach_email",
        {
          p_approval_id: approvalId,
          p_decision: decision,
          p_daily_limit: 40,
        }
      );

      if (
        rpcError &&
        (rpcError.code === "PGRST202" ||
          rpcError.message.includes("review_outreach_email"))
      ) {
        // Fallback if migration RPC is not yet applied
        const nowIso = new Date().toISOString();
        const { error } = await supabase
          .from("approval_requests")
          .update({
            status: decision,
            reviewed_by: authData.user.id,
            reviewed_at: nowIso,
          })
          .eq("id", approvalId)
          .eq("status", "pending");

        updateError = error;

        if (!error && decision === "approved") {
          const isFollowUp =
            approval.action_type === "follow_up" ||
            approval.action_type === "follow_up_1" ||
            approval.action_type === "follow_up_2";
          const currentSponsor = sponsorMap[approval.sponsor_id];

          await supabase.from("email_history").insert({
            sponsor_id: approval.sponsor_id,
            approval_id: approval.id,
            sender_id: approval.requested_by,
            recipient_email: approval.recipient_email,
            subject: approval.subject,
            message: approval.message,
            direction: "sent",
            sent_at: nowIso,
          });

          if (currentSponsor) {
            const keepStatus =
              currentSponsor.status === "interested" ||
              currentSponsor.status === "ready_to_sponsor" ||
              currentSponsor.status === "declined";
            await supabase
              .from("sponsors")
              .update({
                status: keepStatus
                  ? currentSponsor.status
                  : isFollowUp
                    ? "follow_up"
                    : "contacted",
                last_contacted_at: nowIso,
              })
              .eq("id", approval.sponsor_id);
          }

          setDailyStats((prev) => {
            const nextSent = prev.sent_today + 1;
            return {
              ...prev,
              sent_today: nextSent,
              remaining_today: Math.max(prev.daily_max_limit - nextSent, 0),
            };
          });
        }
      } else {
        updateError = rpcError;
        if (
          !rpcError &&
          decision === "approved" &&
          rpcData &&
          typeof rpcData === "object" &&
          "sent_today" in rpcData
        ) {
          const sentToday = Number(
            (rpcData as { sent_today?: number }).sent_today
          );
          if (Number.isFinite(sentToday)) {
            setDailyStats((prev) => ({
              ...prev,
              sent_today: sentToday,
              remaining_today: Math.max(prev.daily_max_limit - sentToday, 0),
            }));
          }
        }
      }
    }

    setProcessing(null);

    if (updateError) {
      setError(updateError.message);
      return;
    }

    if (approval.action_type === "sponsor_claim") {
      setSuccess(
        decision === "approved"
          ? "Sponsor claim approved. The sponsor is now exclusively assigned to the requesting employee."
          : "Sponsor claim rejected."
      );
    } else {
      setSuccess(
        decision === "approved"
          ? "Communication draft approved and logged in email history."
          : "Communication draft rejected."
      );
    }

    await loadApprovals();
  }

  async function logout() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-[#111] text-white flex items-center justify-center">
        Loading approval requests...
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#111] text-white">
      <header className="border-b border-white/10 px-8 py-5 flex flex-wrap items-center justify-between gap-4">
        <Link href="/dashboard" className="text-2xl font-bold">
          Sponsor<span className="text-[#B7352D]">Scout</span>
        </Link>

        <div className="flex flex-wrap items-center gap-4 text-sm">
          <Link
            href="/admin/analytics"
            className="text-white/75 hover:text-[#E15A50]"
          >
            Admin Analytics
          </Link>
          <Link
            href="/pipeline"
            className="text-white/75 hover:text-[#E15A50]"
          >
            Sponsor Pipeline
          </Link>
          <Link
            href="/calendar"
            className="text-white/75 hover:text-[#E15A50]"
          >
            Calendar
          </Link>
          <NotificationsBell />
          <button
            onClick={logout}
            className="rounded-lg border border-white/20 px-4 py-2 text-sm hover:bg-white/10"
          >
            Log out
          </button>
        </div>
      </header>

      <section className="mx-auto max-w-5xl px-6 py-12">
        <p className="text-sm text-[#E15A50] font-semibold">
          ADMIN WORKSPACE
        </p>

        <h1 className="mt-2 text-3xl font-bold">
          Admin Approvals
        </h1>

        <p className="mt-3 text-gray-400">
          Review employee sponsor claims and communication drafts
          before any external communication is sent.
        </p>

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

        <div className="mt-8 rounded-xl border border-white/10 bg-[#191919] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-gray-400">
                DAILY OUTGOING EMAIL VOLUME (20–40/DAY LIMIT)
              </p>
              <p className="mt-1 text-lg font-semibold">
                {dailyStats.sent_today} / {dailyStats.daily_max_limit} sent today
              </p>
            </div>

            <span
              className={`rounded-full px-3 py-1 text-xs font-medium ${
                dailyStats.sent_today >= dailyStats.daily_max_limit
                  ? "bg-red-500/20 text-red-300"
                  : "bg-emerald-500/20 text-emerald-300"
              }`}
            >
              {dailyStats.remaining_today} remaining today
            </span>
          </div>

          <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-[#B7352D]"
              style={{
                width: `${Math.min(
                  (dailyStats.sent_today / dailyStats.daily_max_limit) * 100,
                  100
                )}%`,
              }}
            />
          </div>
        </div>

        <div className="mt-10 flex items-center justify-between">
          <h2 className="text-xl font-semibold">
            Pending requests
          </h2>

          <span className="rounded-full bg-[#B7352D]/20 px-3 py-1 text-sm text-red-300">
            {approvals.length} pending
          </span>
        </div>

        {approvals.length === 0 ? (
          <div className="mt-6 rounded-xl border border-white/10 bg-[#191919] p-8 text-center">
            <h3 className="text-lg font-semibold">
              No pending approvals
            </h3>

            <p className="mt-2 text-sm text-gray-400">
              New employee requests will appear here.
            </p>
          </div>
        ) : (
          <div className="mt-6 space-y-5">
            {approvals.map((approval) => {
              const isClaim =
                approval.action_type === "sponsor_claim";

              return (
                <article
                  key={approval.id}
                  className="rounded-xl border border-white/10 bg-[#191919] p-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-sm font-semibold text-[#E15A50]">
                      {isClaim
                        ? "SPONSOR OWNERSHIP REQUEST"
                        : approval.action_type.startsWith("follow_up")
                        ? `FOLLOW-UP #${approval.followup_number || (sponsorMap[approval.sponsor_id]?.followup_count ?? 0) + 1} OF 2`
                        : approval.action_type
                            .replaceAll("_", " ")
                            .toUpperCase()}
                    </span>

                    <span className="text-xs text-gray-500">
                      {new Date(
                        approval.created_at
                      ).toLocaleString()}
                    </span>
                  </div>

                  {isClaim && (
                    <div className="mt-4 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3">
                      <p className="text-sm text-amber-300">
                        An employee wants to take ownership of
                        this sponsor. Approving assigns it
                        exclusively to that employee.
                      </p>
                    </div>
                  )}

                  <div className="mt-5 space-y-3 text-sm">
                    <p>
                      <span className="text-gray-400">
                        Request type:{" "}
                      </span>
                      {isClaim
                        ? "Sponsor claim"
                        : "Communication draft"}
                    </p>

                    {!isClaim && (
                      <>
                        <p>
                          <span className="text-gray-400">
                            Recipient:{" "}
                          </span>
                          {approval.recipient_email ||
                            "Not specified"}
                        </p>

                        <p>
                          <span className="text-gray-400">
                            Subject:{" "}
                          </span>
                          {approval.subject || "No subject"}
                        </p>
                      </>
                    )}

                    <p>
                      <span className="text-gray-400">
                        Sponsor:{" "}
                      </span>
                      {sponsorMap[approval.sponsor_id]?.company_name ||
                        approval.sponsor_id}
                    </p>

                    {sponsorMap[approval.sponsor_id]?.contact_name && (
                      <p>
                        <span className="text-gray-400">
                          Sponsor contact:{" "}
                        </span>
                        {sponsorMap[approval.sponsor_id].contact_name}
                        {sponsorMap[approval.sponsor_id].contact_email
                          ? ` (${sponsorMap[approval.sponsor_id].contact_email})`
                          : ""}
                      </p>
                    )}

                    <p>
                      <span className="text-gray-400">
                        Requested by:{" "}
                      </span>
                      {profileMap[approval.requested_by] ||
                        approval.requested_by}
                    </p>
                  </div>

                  {approval.unverified_flags &&
                    approval.unverified_flags.length > 0 && (
                      <div className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
                        <p className="text-xs font-semibold text-amber-300">
                          UNVERIFIED INFORMATION FLAGGED
                        </p>
                        <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-amber-200/85">
                          {approval.unverified_flags.map((flag, idx) => (
                            <li key={idx}>{flag}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                  {approval.message && (
                    <div className="mt-5 rounded-lg bg-[#101010] p-4">
                      <p className="mb-2 text-xs font-semibold text-gray-400">
                        {isClaim
                          ? "REQUEST DETAILS"
                          : "MESSAGE DRAFT"}
                      </p>

                      <p className="whitespace-pre-wrap text-sm leading-6 text-gray-200">
                        {approval.message}
                      </p>
                    </div>
                  )}

                  <div className="mt-6 flex flex-wrap gap-3">
                    <button
                      disabled={
                        processing === approval.id ||
                        (!isClaim &&
                          dailyStats.sent_today >= dailyStats.daily_max_limit)
                      }
                      onClick={() =>
                        reviewRequest(approval.id, "approved")
                      }
                      className="rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-semibold hover:bg-emerald-600 disabled:opacity-50"
                    >
                      {processing === approval.id
                        ? "Processing..."
                        : isClaim
                        ? "Approve Ownership"
                        : "Approve & Send"}
                    </button>

                    <button
                      disabled={processing === approval.id}
                      onClick={() =>
                        reviewRequest(approval.id, "rejected")
                      }
                      className="rounded-lg border border-red-500/50 px-5 py-2.5 text-sm font-semibold text-red-400 hover:bg-red-500/10 disabled:opacity-50"
                    >
                      Reject
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        <div className="mt-14">
          <h2 className="text-xl font-semibold">
            Sponsor Allocation &amp; Response Tracker
          </h2>
          <p className="mt-1 text-sm text-gray-400">
            Track exclusive employee ownership, follow-ups used (max 2), and
            each sponsor&apos;s response status stored in the database.
          </p>

          {trackedSponsors.length === 0 ? (
            <p className="mt-4 rounded-xl border border-white/10 bg-[#191919] p-6 text-sm text-gray-400">
              No sponsors tracked yet.
            </p>
          ) : (
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {trackedSponsors.map((sponsor) => (
                <div
                  key={sponsor.id}
                  className="rounded-xl border border-white/10 bg-[#191919] p-5 text-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-semibold text-white">
                      {sponsor.company_name}
                    </h3>
                    <span className="rounded-full border border-white/15 px-2.5 py-0.5 text-xs capitalize text-[#E15A50]">
                      {sponsor.status.replaceAll("_", " ")}
                    </span>
                  </div>

                  <p className="mt-2 text-xs text-gray-400">
                    Assigned to:{" "}
                    {sponsor.assigned_employee_id
                      ? profileMap[sponsor.assigned_employee_id] ||
                        sponsor.assigned_employee_id
                      : "Unassigned"}
                  </p>

                  <p className="mt-1 text-xs text-gray-400">
                    Follow-ups sent: {sponsor.followup_count ?? 0} / 2
                  </p>

                  {sponsor.response_notes && (
                    <p className="mt-2 rounded bg-[#101010] p-2.5 text-xs text-gray-300">
                      Response note: {sponsor.response_notes}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
