
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { API_URL } from "../../lib/api";
import { supabase } from "../../lib/supabase";

export default function DiscoverPage() {
  const router = useRouter();
  const [form, setForm] = useState({
    eventName: "",
    description: "",
    category: "",
    location: "",
    audienceSize: "",
    audienceType: "",
    budget: "",
  });

  const [needs, setNeeds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      const { data, error: authErr } = await supabase.auth.getUser();
      if (!active) return;
      if (authErr || !data.user) {
        router.replace("/login");
        return;
      }
      setCheckingAuth(false);
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [router]);

  const sponsorshipOptions = [
    "Cash Sponsorship",
    "Cloud Credits",
    "Merchandise",
    "Equipment",
  ];

  function updateField(
    e: React.ChangeEvent<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >
  ) {
    setForm({ ...form, [e.target.name]: e.target.value });
  }

  function toggleNeed(option: string) {
    setNeeds((current) =>
      current.includes(option)
        ? current.filter((item) => item !== option)
        : [...current, option]
    );
  }

  

async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
  e.preventDefault();

  setLoading(true);
  setError("");

  const eventDetails = {
    ...form,
    audienceSize: Number(form.audienceSize),
    sponsorshipNeeds: needs,
  };

  try {
    // Verify the employee is authenticated before running an AI discovery search.
    const { data: preAuthData, error: preAuthError } =
      await supabase.auth.getUser();

    if (preAuthError || !preAuthData.user) {
      throw new Error(
        "Your session is not active. Please log in before running sponsor discovery."
      );
    }

    const response = await fetch(
      `${API_URL}/api/sponsors/discover`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(eventDetails),
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.message || "Something went wrong.");
    }

    if (!Array.isArray(data.sponsors)) {
      throw new Error("No sponsor results were received.");
    }

    // Re-check auth before writing to Supabase in case the token expired mid-search.
    const { data: authData, error: authError } =
      await supabase.auth.getUser();

    if (authError || !authData.user) {
      throw new Error(
        "Authentication expired while researching. Please log in and try again."
      );
    }

    // Save this discovery permanently in Supabase.
    const { data: savedDiscovery, error: saveError } = await supabase
      .from("discovery_searches")
      .insert({
        employee_id: authData.user.id,
        event_details: eventDetails,
        sponsor_results: data.sponsors,
      })
      .select("id")
      .single();

    if (saveError || !savedDiscovery) {
      throw new Error(
        saveError?.message || "Could not save discovery history."
      );
    }

    // Save results and the new discovery ID for the Results page.
    const serializedSponsors = JSON.stringify(data.sponsors);
    sessionStorage.setItem("sponsors", serializedSponsors);
    localStorage.setItem("sponsors", serializedSponsors);

    sessionStorage.setItem("discoveryId", savedDiscovery.id);
    localStorage.setItem("discoveryId", savedDiscovery.id);

    // Save event details for the outreach email generator.
    const serializedEventDetails = JSON.stringify(eventDetails);
    sessionStorage.setItem("eventDetails", serializedEventDetails);
    localStorage.setItem("eventDetails", serializedEventDetails);

    router.push(
      `/results?discoveryId=${encodeURIComponent(savedDiscovery.id)}`
    );

  } catch (err) {
    setError(
      err instanceof Error
        ? err.message
        : "Unable to connect to the backend."
    );
  } finally {
    setLoading(false);
  }
}



  const inputStyle =
    "mt-2 w-full rounded-md border border-white/15 bg-[#181818] px-4 py-3 text-sm text-white outline-none transition placeholder:text-white/30 focus:border-[#B7352D]";

  const labelStyle = "text-sm font-medium text-white/80";

  if (checkingAuth) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#111111] text-white">
        Checking authentication...
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#111111] text-white">
      {/* Navigation */}
      <nav className="flex items-center justify-between border-b border-white/10 px-6 py-5 md:px-16">
        <Link href="/" className="text-xl font-bold">
          Sponsor<span className="text-[#B7352D]">Scout</span>
          <span className="ml-1 text-xs text-white/60">AI</span>
        </Link>

        <div className="flex flex-wrap items-center gap-5">
          <Link
            href="/employee/history"
            className="text-sm text-white/70 transition hover:text-[#D65A50]"
          >
            Discovery History
          </Link>

          <Link
            href="/employee/shortlists"
            className="text-sm text-white/70 transition hover:text-[#D65A50]"
          >
            Saved Shortlists
          </Link>

          <Link
            href="/dashboard"
            className="text-sm text-white/60 transition hover:text-[#D65A50]"
          >
            ← Dashboard
          </Link>
        </div>
      </nav>

     <section className="relative isolate overflow-hidden px-6 py-14 md:px-16">
  <div className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[750px] bg-gradient-to-b from-[#8F2926]/40 via-[#8F2926]/15 to-transparent" />
        <div className="mx-auto max-w-3xl">
          <p className="text-xs font-semibold tracking-[0.3em] text-[#B7352D]">
            LET&apos;S GET STARTED
          </p>

          <h1 className="mt-4 text-4xl font-bold md:text-5xl">
            Tell Us About Your <span className="text-[#B7352D]">Event.</span>
          </h1>

          <p className="mt-5 leading-7 text-white/55">
            Share a few details about your event. Our AI agent will use this
            information to discover companies that are the right sponsorship fit.
          </p>

          <form
            onSubmit={handleSubmit}
            className="mt-10 space-y-8 rounded-lg border border-white/10 bg-[#181818] p-6 md:p-10"
          >
            {/* Event information */}
            <div>
              <h2 className="text-xl font-semibold">Event Information</h2>
              <p className="mt-1 text-sm text-white/40">
                Basic information about the event.
              </p>
            </div>

            <div>
              <label className={labelStyle}>Event Name *</label>
              <input
                required
                name="eventName"
                value={form.eventName}
                onChange={updateField}
                placeholder="e.g. TechFest 2026"
                className={inputStyle}
              />
            </div>

            <div>
              <label className={labelStyle}>Event Description *</label>
              <textarea
                required
                name="description"
                value={form.description}
                onChange={updateField}
                rows={4}
                placeholder="Describe your event, its purpose, activities and goals..."
                className={inputStyle}
              />
            </div>

            <div className="grid gap-6 md:grid-cols-2">
              <div>
                <label className={labelStyle}>Event Category *</label>
                <select
                  required
                  name="category"
                  value={form.category}
                  onChange={updateField}
                  className={inputStyle}
                >
                  <option value="">Select category</option>
                  <option>Technology</option>
                  <option>Education</option>
                  <option>Entrepreneurship</option>
                  <option>Sports</option>
                  <option>Cultural</option>
                  <option>Social Impact</option>
                  <option>Other</option>
                </select>
              </div>

              <div>
                <label className={labelStyle}>Event Location *</label>
                <input
                  required
                  name="location"
                  value={form.location}
                  onChange={updateField}
                  placeholder="e.g. Surat, Gujarat"
                  className={inputStyle}
                />
              </div>
            </div>

            {/* Audience */}
            <div className="border-t border-white/10 pt-8">
              <h2 className="text-xl font-semibold">Your Audience</h2>
              <p className="mt-1 text-sm text-white/40">
                Help us understand who will attend.
              </p>
            </div>

            <div className="grid gap-6 md:grid-cols-2">
              <div>
                <label className={labelStyle}>Expected Audience Size *</label>
                <input
                  required
                  type="number"
                  min="1"
                  name="audienceSize"
                  value={form.audienceSize}
                  onChange={updateField}
                  placeholder="e.g. 500"
                  className={inputStyle}
                />
              </div>

              <div>
                <label className={labelStyle}>Audience Type *</label>
                <select
                  required
                  name="audienceType"
                  value={form.audienceType}
                  onChange={updateField}
                  className={inputStyle}
                >
                  <option value="">Select audience</option>
                  <option>College Students</option>
                  <option>Working Professionals</option>
                  <option>Entrepreneurs</option>
                  <option>School Students</option>
                  <option>General Public</option>
                  <option>Mixed Audience</option>
                </select>
              </div>
            </div>

            {/* Sponsorship requirements */}
            <div className="border-t border-white/10 pt-8">
              <h2 className="text-xl font-semibold">
                Sponsorship Requirements
              </h2>
              <p className="mt-1 text-sm text-white/40">
                What kind of support are you looking for? Select all that apply.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {sponsorshipOptions.map((option) => (
                <label
                  key={option}
                  className={`flex cursor-pointer items-center gap-3 rounded-md border p-4 transition ${
                    needs.includes(option)
                      ? "border-[#B7352D] bg-[#B7352D]/10"
                      : "border-white/10 bg-[#111111] hover:border-white/30"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={needs.includes(option)}
                    onChange={() => toggleNeed(option)}
                    className="accent-[#B7352D]"
                  />
                  <span className="text-sm">{option}</span>
                </label>
              ))}
            </div>

            <div>
              <label className={labelStyle}>
                Estimated Sponsorship Budget (Optional)
              </label>
              <input
                name="budget"
                value={form.budget}
                onChange={updateField}
                placeholder="e.g. ₹1,00,000"
                className={inputStyle}
              />
              <p className="mt-2 text-xs text-white/35">
                You can leave this blank if you do not have a fixed budget.
              </p>
            </div>

            {/* Submit */}
            <div className="border-t border-white/10 pt-8">
           <button
  type="submit"
  disabled={loading}
  className="w-full rounded-md bg-[#B7352D] px-8 py-4 text-sm font-semibold transition hover:bg-[#8F2926] disabled:cursor-not-allowed disabled:opacity-60"
>
  {loading ? "Sending Event Details..." : "Find My Sponsors →"}
</button>
{error && (
  <p className="mt-3 text-center text-sm text-red-400">
    {error}
  </p>
)}

              <p className="mt-4 text-center text-xs text-white/35">
                AI-powered sponsor discovery · Research · Analysis · Ranking
              </p>
            </div>
          </form>
        </div>
      </section>

      <footer className="border-t border-white/10 px-6 py-7 text-center text-xs text-white/40">
        © 2026 SponsorScout AI. Discover smarter. Connect better.
      </footer>
    </main>
  );
}
