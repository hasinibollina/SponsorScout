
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

type ResearchSource = {
  title?: string;
  url?: string;
};

type SavedEventDetails = {
  eventName?: string;
  description?: string;
  eventDescription?: string;
  category?: string;
  location?: string;
  eventLocation?: string;
  audienceType?: string;
  audienceSize?: string | number;
  sponsorshipNeeds?: string[] | string;
  budget?: string | number;
};

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

export default function EmployeeSubmitPage() {
  const router = useRouter();

  const [userId, setUserId] = useState("");
  const [sponsors, setSponsors] = useState<Sponsor[]>([]);
  const [requests, setRequests] = useState<Request[]>([]);
  const [selectedSponsor, setSelectedSponsor] = useState("");
  const [recipient, setRecipient] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");

  const [eventName, setEventName] = useState("");
  const [eventDescription, setEventDescription] = useState("");
  const [eventCategory, setEventCategory] = useState("");
  const [eventLocation, setEventLocation] = useState("");
  const [audienceType, setAudienceType] = useState("");
  const [audienceSize, setAudienceSize] = useState("");
  const [sponsorshipNeeds, setSponsorshipNeeds] = useState("");
  const [budget, setBudget] = useState("");

  const [researchSources, setResearchSources] =
    useState<ResearchSource[]>([]);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Load the event details saved on the Discover page.
  useEffect(() => {
    try {
      const savedDetails = sessionStorage.getItem("eventDetails");

      if (!savedDetails) {
        return;
      }

      const details: SavedEventDetails = JSON.parse(savedDetails);

      setEventName(details.eventName || "");
      setEventDescription(
        details.description || details.eventDescription || ""
      );
      setEventCategory(details.category || "");
      setEventLocation(
        details.location || details.eventLocation || ""
      );
      setAudienceType(details.audienceType || "");
      setAudienceSize(
        details.audienceSize !== undefined
          ? String(details.audienceSize)
          : ""
      );

      setSponsorshipNeeds(
        Array.isArray(details.sponsorshipNeeds)
          ? details.sponsorshipNeeds.join(", ")
          : details.sponsorshipNeeds || ""
      );

      setBudget(
        details.budget !== undefined
          ? String(details.budget)
          : ""
      );
    } catch (err) {
      console.error("Could not load saved event details:", err);
    }
  }, []);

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

    const { data: sponsorData, error: sponsorError } =
      await supabase
        .from("sponsors")
        .select(
          "id, company_name, contact_name, contact_email, category, status"
        )
        .eq("assigned_employee_id", user.id)
        .order("company_name");

    if (sponsorError) {
      setError(sponsorError.message);
      setLoading(false);
      return;
    }

    setSponsors(sponsorData || []);

    const { data: requestData, error: requestError } =
      await supabase
        .from("approval_requests")
        .select(
          "id, action_type, subject, recipient_email, status, created_at"
        )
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
    setMessage("");
    setResearchSources([]);

    const sponsor = sponsors.find(
      (item) => item.id === sponsorId
    );

    if (sponsor) {
      // Automatically fill the saved contact email.
      setRecipient(sponsor.contact_email || "");

      setSubject(
        `Sponsorship Opportunity with ${sponsor.company_name}`
      );
    } else {
      setRecipient("");
      setSubject("");
    }
  }

  async function generateEmail() {
    setError("");
    setSuccess("");
    setResearchSources([]);

    const sponsor = sponsors.find(
      (item) => item.id === selectedSponsor
    );

    if (!sponsor) {
      setError("Please select an assigned sponsor first.");
      return;
    }

    if (!eventName.trim() || !eventDescription.trim()) {
      setError(
        "Please provide the event name and description before generating the email."
      );
      return;
    }

    setGenerating(true);

    try {
      const needs = sponsorshipNeeds
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);

      const response = await fetch(
        `${API_URL}/api/outreach/generate`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            companyName: sponsor.company_name,
            companyCategory: sponsor.category,
            contactName: sponsor.contact_name,

            eventName,
            eventDescription,
            eventCategory,
            eventLocation,
            audienceType,
            audienceSize,
            sponsorshipNeeds: needs,
            budget,

            // Also provide the backend's standard event field names.
            description: eventDescription,
            category: eventCategory,
            location: eventLocation,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.message || "Email generation failed."
        );
      }

      setMessage(data.message || "");
      setResearchSources(data.research || []);

      setSuccess(
        "AI email generated! Review and edit it before submitting."
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong while generating the email."
      );
    } finally {
      setGenerating(false);
    }
  }

  async function submitDraft(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();
    setError("");
    setSuccess("");

    if (
      !selectedSponsor ||
      !recipient.trim() ||
      !subject.trim() ||
      !message.trim()
    ) {
      setError("Please complete all required fields.");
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

    setSuccess(
      "Your draft has been submitted to the Admin for approval."
    );

    setSelectedSponsor("");
    setRecipient("");
    setSubject("");
    setMessage("");
    setResearchSources([]);

    await loadData();
    setSubmitting(false);
  }

  async function logout() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  const pageStyle =
    "rounded-lg border border-white/10 bg-[#181818] p-5";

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
            <h1 className="mt-2 text-3xl font-bold">
              Sponsor Outreach
            </h1>
            <p className="mt-2 text-sm text-white/50">
              Research sponsors and generate personalized outreach drafts.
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
          <h2 className="mb-5 text-xl font-semibold">
            Create outreach draft
          </h2>

          {sponsors.length === 0 ? (
            <p className="text-sm leading-7 text-white/60">
              No sponsors have been assigned to you yet.
            </p>
          ) : (
            <form onSubmit={submitDraft} className="space-y-5">
              <div>
                <label className="mb-2 block text-sm text-white/70">
                  Assigned sponsor
                </label>

                <select
                  value={selectedSponsor}
                  onChange={(event) =>
                    handleSponsorChange(event.target.value)
                  }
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

              <div className="border-t border-white/10 pt-5">
                <h3 className="mb-4 font-semibold">
                  Event details for AI personalization
                </h3>

                <p className="mb-4 text-xs text-white/40">
                  These details are automatically loaded from your Discover form.
                  You can edit them if needed.
                </p>

                <div className="space-y-4">
                  <input
                    value={eventName}
                    onChange={(e) => setEventName(e.target.value)}
                    placeholder="Event name"
                    className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                  />

                  <textarea
                    value={eventDescription}
                    onChange={(e) =>
                      setEventDescription(e.target.value)
                    }
                    rows={3}
                    placeholder="Describe your event"
                    className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                  />

                  <input
                    value={eventCategory}
                    onChange={(e) =>
                      setEventCategory(e.target.value)
                    }
                    placeholder="Event category"
                    className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                  />

                  <input
                    value={eventLocation}
                    onChange={(e) =>
                      setEventLocation(e.target.value)
                    }
                    placeholder="Event location"
                    className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                  />

                  <input
                    value={audienceType}
                    onChange={(e) =>
                      setAudienceType(e.target.value)
                    }
                    placeholder="Audience type"
                    className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                  />

                  <input
                    value={audienceSize}
                    onChange={(e) =>
                      setAudienceSize(e.target.value)
                    }
                    placeholder="Expected audience size"
                    className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                  />

                  <input
                    value={sponsorshipNeeds}
                    onChange={(e) =>
                      setSponsorshipNeeds(e.target.value)
                    }
                    placeholder="Sponsorship needs"
                    className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                  />

                  <input
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                    placeholder="Event budget"
                    className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                  />
                </div>
              </div>

              <div>
                <button
                  type="button"
                  onClick={generateEmail}
                  disabled={generating || !selectedSponsor}
                  className="rounded-md border border-[#B7352D] px-6 py-3 text-sm font-semibold hover:bg-[#B7352D] disabled:opacity-50"
                >
                  {generating
                    ? "Researching and generating..."
                    : "✨ Generate Email with AI"}
                </button>

                <p className="mt-2 text-xs text-white/40">
                  Tavily researches the company. Gemini uses that
                  research and your event details to write the email.
                </p>
              </div>

              {researchSources.length > 0 && (
                <div className="rounded-md border border-white/10 bg-[#111] p-4">
                  <h3 className="mb-3 font-semibold">
                    Research sources
                  </h3>

                  <ul className="space-y-2">
                    {researchSources.map((source, index) => (
                      <li key={`${source.url}-${index}`}>
                        {source.url ? (
                          <a
                            href={source.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-sm text-[#D65A50] hover:underline"
                          >
                            {source.title || source.url}
                          </a>
                        ) : (
                          <span className="text-sm text-white/60">
                            {source.title || "Research result"}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div>
                <label className="mb-2 block text-sm text-white/70">
                  Recipient email
                </label>

                <input
                  type="email"
                  value={recipient}
                  onChange={(e) => setRecipient(e.target.value)}
                  required
                  className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                  placeholder="sponsor@company.com"
                />

                {!recipient && selectedSponsor && (
                  <p className="mt-2 text-xs text-yellow-400">
                    No contact email is saved for this sponsor. Enter a verified
                    contact email before submitting.
                  </p>
                )}
              </div>

              <div>
                <label className="mb-2 block text-sm text-white/70">
                  Email subject
                </label>

                <input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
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
                  onChange={(e) => setMessage(e.target.value)}
                  required
                  rows={10}
                  className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                  placeholder="Click Generate Email with AI to create your personalized draft..."
                />
              </div>

              <button
                type="submit"
                disabled={submitting || generating}
                className="rounded-md bg-[#B7352D] px-6 py-3 text-sm font-semibold hover:bg-[#8F2926] disabled:opacity-50"
              >
                {submitting
                  ? "Submitting..."
                  : "Submit for Admin Approval"}
              </button>

              <p className="text-xs text-white/40">
                You can edit the generated email before submitting.
                Submitting only sends a draft to Admin. No email is sent.
              </p>
            </form>
          )}
        </section>

        <section className={pageStyle}>
          <h2 className="mb-5 text-xl font-semibold">
            My approval requests
          </h2>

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
                    <h3 className="font-semibold">
                      {request.subject}
                    </h3>

                    <span className="text-sm capitalize text-[#D65A50]">
                      {request.status}
                    </span>
                  </div>

                  <p className="mt-2 text-sm text-white/50">
                    To: {request.recipient_email}
                  </p>

                  <p className="mt-1 text-xs text-white/40">
                    {new Date(
                      request.created_at
                    ).toLocaleString()}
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
