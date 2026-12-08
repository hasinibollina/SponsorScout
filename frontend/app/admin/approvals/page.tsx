
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
  created_at: string;
};

export default function AdminApprovalsPage() {
  const router = useRouter();
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState<string | null>(null);
  const [error, setError] = useState("");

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
      setApprovals((data || []) as Approval[]);
    }

    setLoading(false);
  }, [router]);

  useEffect(() => {
    loadApprovals();
  }, [loadApprovals]);

  async function reviewRequest(
    approvalId: string,
    decision: "approved" | "rejected"
  ) {
    setProcessing(approvalId);
    setError("");

    const { data: authData } = await supabase.auth.getUser();

    if (!authData.user) {
      router.replace("/login");
      return;
    }

    const { error: updateError } = await supabase
      .from("approval_requests")
      .update({
        status: decision,
        reviewed_by: authData.user.id,
        reviewed_at: new Date().toISOString(),
      })
      .eq("id", approvalId)
      .eq("status", "pending");

    setProcessing(null);

    if (updateError) {
      setError(updateError.message);
      return;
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
      <header className="border-b border-white/10 px-8 py-5 flex items-center justify-between">
        <Link href="/dashboard" className="text-2xl font-bold">
          Sponsor<span className="text-[#B7352D]">Scout</span>
        </Link>

        <button
          onClick={logout}
          className="rounded-lg border border-white/20 px-4 py-2 text-sm hover:bg-white/10"
        >
          Log out
        </button>
      </header>

      <section className="mx-auto max-w-5xl px-6 py-12">
        <p className="text-sm text-[#E15A50] font-semibold">
          ADMIN WORKSPACE
        </p>

        <h1 className="mt-2 text-3xl font-bold">
          Outreach Approvals
        </h1>

        <p className="mt-3 text-gray-400">
          Review employee-submitted communication drafts before any
          external communication is sent.
        </p>

        {error && (
          <div className="mt-6 rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
            {error}
          </div>
        )}

        <div className="mt-10 flex items-center justify-between">
          <h2 className="text-xl font-semibold">Pending requests</h2>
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
              New employee-submitted drafts will appear here.
            </p>
          </div>
        ) : (
          <div className="mt-6 space-y-5">
            {approvals.map((approval) => (
              <article
                key={approval.id}
                className="rounded-xl border border-white/10 bg-[#191919] p-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-sm font-semibold text-[#E15A50]">
                    {approval.action_type.replaceAll("_", " ").toUpperCase()}
                  </span>
                  <span className="text-xs text-gray-500">
                    {new Date(approval.created_at).toLocaleString()}
                  </span>
                </div>

                <div className="mt-5 space-y-3 text-sm">
                  <p>
                    <span className="text-gray-400">Recipient: </span>
                    {approval.recipient_email || "Not specified"}
                  </p>

                  <p>
                    <span className="text-gray-400">Subject: </span>
                    {approval.subject || "No subject"}
                  </p>

                  <p>
                    <span className="text-gray-400">Sponsor ID: </span>
                    {approval.sponsor_id}
                  </p>

                  <p>
                    <span className="text-gray-400">Requested by: </span>
                    {approval.requested_by}
                  </p>
                </div>

                <div className="mt-5 rounded-lg bg-[#101010] p-4">
                  <p className="mb-2 text-xs font-semibold text-gray-400">
                    MESSAGE DRAFT
                  </p>
                  <p className="whitespace-pre-wrap text-sm leading-6 text-gray-200">
                    {approval.message || "No message provided."}
                  </p>
                </div>

                <div className="mt-6 flex flex-wrap gap-3">
                  <button
                    disabled={processing === approval.id}
                    onClick={() => reviewRequest(approval.id, "approved")}
                    className="rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-semibold hover:bg-emerald-600 disabled:opacity-50"
                  >
                    {processing === approval.id ? "Processing..." : "Approve"}
                  </button>

                  <button
                    disabled={processing === approval.id}
                    onClick={() => reviewRequest(approval.id, "rejected")}
                    className="rounded-lg border border-red-500/50 px-5 py-2.5 text-sm font-semibold text-red-400 hover:bg-red-500/10 disabled:opacity-50"
                  >
                    Reject
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
