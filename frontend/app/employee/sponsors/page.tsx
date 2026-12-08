
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../../../lib/supabase";

type Sponsor = {
  id: string;
  company_name: string;
  category: string | null;
  website: string | null;
  status: string;
};

type Claim = {
  sponsor_id: string;
  status: string;
};

export default function EmployeeSponsorsPage() {
  const router = useRouter();

  const [sponsors, setSponsors] = useState<Sponsor[]>([]);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [userId, setUserId] = useState("");
  const [company, setCompany] = useState("");
  const [category, setCategory] = useState("");
  const [website, setWebsite] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function loadData() {
    setError("");

    const { data: auth } = await supabase.auth.getUser();

    if (!auth.user) {
      router.replace("/login");
      return;
    }

    setUserId(auth.user.id);

    const { data: sponsorData, error: sponsorError } = await supabase
      .from("sponsors")
      .select("id, company_name, category, website, status")
      .is("assigned_employee_id", null)
      .order("company_name");

    if (sponsorError) {
      setError(sponsorError.message);
      setLoading(false);
      return;
    }

    const { data: claimData, error: claimError } = await supabase
      .from("approval_requests")
      .select("sponsor_id, status")
      .eq("requested_by", auth.user.id)
      .eq("action_type", "sponsor_claim");

    if (claimError) {
      setError(claimError.message);
    }

    setSponsors(sponsorData || []);
    setClaims(claimData || []);
    setLoading(false);
  }

  useEffect(() => {
    loadData();
  }, []);

  async function addSponsor(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");
    setSaving(true);

    const { data, error: insertError } = await supabase
      .from("sponsors")
      .insert({
        company_name: company.trim(),
        category: category.trim() || null,
        website: website.trim() || null,
        status: "not_contacted",
        assigned_employee_id: null,
      })
      .select("id")
      .single();

    if (insertError) {
      setError(
        insertError.code === "23505"
          ? "This company already exists. Find it in the available sponsors list."
          : insertError.message
      );
      setSaving(false);
      return;
    }

    const { error: claimError } = await supabase
      .from("approval_requests")
      .insert({
        sponsor_id: data.id,
        requested_by: userId,
        action_type: "sponsor_claim",
        subject: `Ownership request: ${company.trim()}`,
        message: `I would like to claim ${company.trim()} as my sponsor.`,
        recipient_email: "",
        status: "pending",
      });

    if (claimError) {
      setError(
        "Company was added, but the ownership request failed: " +
        claimError.message
      );
      setSaving(false);
      await loadData();
      return;
    }

    setSuccess("Company added and ownership request sent to Admin!");
    setCompany("");
    setCategory("");
    setWebsite("");
    await loadData();
    setSaving(false);
  }

  async function claimSponsor(sponsor: Sponsor) {
    setError("");
    setSuccess("");
    setSaving(true);

    const { error: claimError } = await supabase
      .from("approval_requests")
      .insert({
        sponsor_id: sponsor.id,
        requested_by: userId,
        action_type: "sponsor_claim",
        subject: `Ownership request: ${sponsor.company_name}`,
        message: `I would like to claim ${sponsor.company_name} as my sponsor.`,
        recipient_email: "",
        status: "pending",
      });

    if (claimError) {
      setError(
        claimError.code === "23505"
          ? "Someone has already requested this sponsor. Please refresh."
          : claimError.message
      );
    } else {
      setSuccess(
        `Ownership request for ${sponsor.company_name} sent to Admin!`
      );
    }

    await loadData();
    setSaving(false);
  }

  const filteredSponsors = sponsors.filter((sponsor) =>
    sponsor.company_name.toLowerCase().includes(search.toLowerCase())
  );

  if (loading) {
    return (
      <main className="min-h-screen bg-[#111] p-10 text-white">
        Loading sponsors...
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#111] px-5 py-10 text-white md:px-12">
      <div className="mx-auto max-w-5xl">
        <header className="mb-10">
          <p className="text-xs font-semibold tracking-widest text-[#D65A50]">
            EMPLOYEE WORKSPACE
          </p>
          <h1 className="mt-2 text-3xl font-bold">Sponsor Discovery</h1>
          <p className="mt-2 text-sm text-white/50">
            Find companies and request ownership. Admin approval is required.
          </p>
          <button
            onClick={() => router.push("/dashboard")}
            className="mt-4 text-sm text-[#D65A50] hover:underline"
          >
            ← Back to Dashboard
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

        <section className="mb-8 rounded-lg border border-white/10 bg-[#181818] p-6">
          <h2 className="mb-5 text-xl font-semibold">
            Add a new sponsor
          </h2>

          <form onSubmit={addSponsor} className="space-y-4">
            <input
              required
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder="Company name"
              className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
            />
            <input
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Industry / category"
              className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
            />
            <input
              type="url"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              placeholder="Company website (optional)"
              className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
            />
            <button
              disabled={saving}
              className="rounded-md bg-[#B7352D] px-6 py-3 text-sm font-semibold disabled:opacity-50"
            >
              {saving ? "Submitting..." : "Add Company & Request Ownership"}
            </button>
          </form>
          <p className="mt-3 text-xs text-white/40">
            Adding a company does not give you ownership. Admin must approve
            your request.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="mb-4 text-xl font-semibold">
            Available sponsors
          </h2>

          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search companies..."
            className="mb-5 w-full rounded-md border border-white/15 bg-[#181818] p-3 text-white"
          />

          {filteredSponsors.length === 0 ? (
            <p className="rounded-lg border border-white/10 p-6 text-sm text-white/50">
              No available sponsors found.
            </p>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {filteredSponsors.map((sponsor) => {
                const existingClaim = claims.find(
                  (claim) => claim.sponsor_id === sponsor.id
                );

                return (
                  <article
                    key={sponsor.id}
                    className="rounded-lg border border-white/10 bg-[#181818] p-5"
                  >
                    <h3 className="text-lg font-semibold">
                      {sponsor.company_name}
                    </h3>
                    <p className="mt-2 text-sm text-white/50">
                      {sponsor.category || "Category not specified"}
                    </p>
                    {sponsor.website && (
                      <p className="mt-2 break-all text-sm text-[#D65A50]">
                        {sponsor.website}
                      </p>
                    )}

                    {existingClaim ? (
                      <p className="mt-5 text-sm text-yellow-400">
                        Your request: {existingClaim.status}
                      </p>
                    ) : (
                      <button
                        disabled={saving}
                        onClick={() => claimSponsor(sponsor)}
                        className="mt-5 rounded-md border border-[#B7352D] px-4 py-2 text-sm hover:bg-[#B7352D] disabled:opacity-50"
                      >
                        Request Ownership
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
