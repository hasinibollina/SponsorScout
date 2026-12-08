
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../../../lib/supabase";

type Sponsor = {
  id: string;
  company_name: string;
  contact_name: string | null;
  contact_email: string | null;
  category: string | null;
  status: string;
};

type Request = {
  id: string;
  action_type: string;
  subject: string;
  recipient_email: string;
  status: string;
  created_at: string;
};

export default function EmployeeSubmitPage() {
  const router = useRouter();

  const [userId, setUserId] = useState("");
  const [sponsors, setSponsors] = useState<Sponsor[]>([]);
  const [requests, setRequests] = useState<Request[]>([]);
  const [selectedSponsor, setSelectedSponsor] = useState("");
  const [recipient, setRecipient] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function loadData() {
    setLoading(true);
    setError("");

    const { data: authData, error: authError } =
      await supabase.auth.getUser();

    if (authError || !authData.user) {
      router.replace("/login");
      return;
    }

    const user = authData.user;
    setUserId(user.id);

    const { data: sponsorData, error: sponsorError } = await supabase
      .from("sponsors")
      .select("id, company_name, contact_name, contact_email, category, status")
      .eq("assigned_employee_id", user.id)
      .order("company_name");

    if (sponsorError) {
      setError(sponsorError.message);
      setLoading(false);
      return;
    }

    setSponsors(sponsorData || []);

    const { data: requestData, error: requestError } = await supabase
      .from("approval_requests")
      .select("id, action_type, subject, recipient_email, status, created_at")
      .eq("requested_by", user.id)
      .order("created_at", { ascending: false });

    if (requestError) {
      setError(requestError.message);
    } else {
      setRequests(requestData || []);
    }

    setLoading(false);
  }

  useEffect(() => {
    loadData();
  }, []);

  function handleSponsorChange(sponsorId: string) {
    setSelectedSponsor(sponsorId);

    const sponsor = sponsors.find((item) => item.id === sponsorId);

    if (sponsor) {
      setRecipient(sponsor.contact_email || "");
      setSubject(`Sponsorship Opportunity with ${sponsor.company_name}`);
    }
  }

  async function submitDraft(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");

    if (!selectedSponsor || !recipient.trim() || !subject.trim() || !message.trim()) {
      setError("Please complete all fields.");
      return;
    }

    setSubmitting(true);

    const { error: insertError } = await supabase
      .from("approval_requests")
      .insert({
        sponsor_id: selectedSponsor,
        requested_by: userId,
        action_type: "initial_email",
        recipient_email: recipient.trim(),
        subject: subject.trim(),
        message: message.trim(),
        status: "pending",
      });

    if (insertError) {
      setError(insertError.message);
      setSubmitting(false);
      return;
    }

    setSuccess("Your draft has been submitted to the Admin for approval.");
    setSelectedSponsor("");
    setRecipient("");
    setSubject("");
    setMessage("");

    await loadData();
    setSubmitting(false);
  }

  async function logout() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  const pageStyle = "rounded-lg border border-white/10 bg-[#181818] p-5";

  if (loading) {
    return (
      <main className="min-h-screen bg-[#111] p-10 text-white">
        Loading employee workspace...
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#111] px-5 py-10 text-white md:px-12">
      <div className="mx-auto max-w-5xl">
        <header className="mb-10 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-widest text-[#D65A50]">
              EMPLOYEE WORKSPACE
            </p>
            <h1 className="mt-2 text-3xl font-bold">Sponsor Outreach</h1>
            <p className="mt-2 text-sm text-white/50">
              Prepare drafts and send them to Admin for approval.
            </p>
          </div>
          <button
            onClick={logout}
            className="rounded-md border border-white/20 px-4 py-2 text-sm hover:border-[#B7352D]"
          >
            Log out
          </button>
        </header>

        {error && (
          <p className="mb-5 rounded-md border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
            {error}
          </p>
        )}

        {success && (
          <p className="mb-5 rounded-md border border-green-500/30 bg-green-500/10 p-4 text-sm text-green-300">
            {success}
          </p>
        )}

        <section className={`${pageStyle} mb-8`}>
          <h2 className="mb-5 text-xl font-semibold">Create outreach draft</h2>

          {sponsors.length === 0 ? (
            <p className="text-sm leading-7 text-white/60">
              No sponsors have been assigned to you yet. Ask your Admin to
              create and assign a sponsor before preparing an outreach draft.
            </p>
          ) : (
            <form onSubmit={submitDraft} className="space-y-5">
              <div>
                <label className="mb-2 block text-sm text-white/70">
                  Assigned sponsor
                </label>
                <select
                  value={selectedSponsor}
                  onChange={(event) => handleSponsorChange(event.target.value)}
                  required
                  className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                >
                  <option value="">Choose a sponsor</option>
                  {sponsors.map((sponsor) => (
                    <option key={sponsor.id} value={sponsor.id}>
                      {sponsor.company_name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-2 block text-sm text-white/70">
                  Recipient email
                </label>
                <input
                  type="email"
                  value={recipient}
                  onChange={(event) => setRecipient(event.target.value)}
                  required
                  className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                  placeholder="sponsor@company.com"
                />
              </div>

              <div>
                <label className="mb-2 block text-sm text-white/70">
                  Email subject
                </label>
                <input
                  value={subject}
                  onChange={(event) => setSubject(event.target.value)}
                  required
                  className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                  placeholder="Sponsorship opportunity"
                />
              </div>

              <div>
                <label className="mb-2 block text-sm text-white/70">
                  Email message
                </label>
                <textarea
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  required
                  rows={8}
                  className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                  placeholder="Write your personalized sponsorship email..."
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="rounded-md bg-[#B7352D] px-6 py-3 text-sm font-semibold hover:bg-[#8F2926] disabled:opacity-50"
              >
                {submitting ? "Submitting..." : "Submit for Admin Approval"}
              </button>

              <p className="text-xs text-white/40">
                This only submits a draft. No email will be sent from this page.
              </p>
            </form>
          )}
        </section>

        <section className={pageStyle}>
          <h2 className="mb-5 text-xl font-semibold">My approval requests</h2>

          {requests.length === 0 ? (
            <p className="text-sm text-white/50">
              You haven't submitted any drafts yet.
            </p>
          ) : (
            <div className="space-y-4">
              {requests.map((request) => (
                <div
                  key={request.id}
                  className="rounded-md border border-white/10 p-4"
                >
                  <div className="flex flex-wrap justify-between gap-3">
                    <h3 className="font-semibold">{request.subject}</h3>
                    <span className="text-sm capitalize text-[#D65A50]">
                      {request.status}
                    </span>
                  </div>
                  <p className="mt-2 text-sm text-white/50">
                    To: {request.recipient_email}
                  </p>
                  <p className="mt-1 text-xs text-white/40">
                    {new Date(request.created_at).toLocaleString()}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
