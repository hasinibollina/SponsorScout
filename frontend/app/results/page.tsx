
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
type Sponsor = {
  companyName: string;
  industry: string;
  reason: string;
  potentialSupport: string[];
  relevanceScore: number;
  evidence: string;
  sources: string[];
  rank?: number;
};

type DisplaySponsor = Sponsor & {
  id: number;
};


export default function ResultsPage() {
 const [sponsors, setSponsors] = useState<DisplaySponsor[]>([]);
const [shortlist, setShortlist] = useState<number[]>([]);
const [sortBy, setSortBy] = useState("score");
const [showShortlisted, setShowShortlisted] = useState(false);
const [loading, setLoading] = useState(true);

useEffect(() => {
  const savedSponsors = sessionStorage.getItem("sponsors");

  if (savedSponsors) {
    try {
      const parsedSponsors: Sponsor[] = JSON.parse(savedSponsors);

      setSponsors(
        parsedSponsors.map((sponsor, index) => ({
          ...sponsor,
          id: index + 1,
        }))
      );
    } catch {
      console.error("Unable to load sponsor results.");
    }
  }

  setLoading(false);
}, []);

const sortedSponsors = [...sponsors].sort((a, b) =>
  sortBy === "name"
    ? a.companyName.localeCompare(b.companyName)
    : b.relevanceScore - a.relevanceScore
);
const displayedSponsors = sortedSponsors.filter(
  (sponsor) =>
    !showShortlisted || shortlist.includes(sponsor.id)
);

  function toggleShortlist(id: number) {
    setShortlist((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id]
    );
  }

  function exportCSV() {
    const header = [
      "Company",
      "Industry",
      "Relevance Score",
      "Potential Support",
      "Reason",
      "Website",
    ];

    const rows = sortedSponsors.map((sponsor) => [
      sponsor.companyName,
      sponsor.industry,
      sponsor.relevanceScore,
      sponsor.potentialSupport.join(" · "),
      sponsor.reason,
      sponsor.sources,
    ]);
    const csv = [header, ...rows]
      .map((row) =>
        row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(",")
      )
      .join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "sponsorscout-results.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#111111] text-white">
      {/* Background */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[650px] bg-gradient-to-b from-[#8F2926]/40 via-[#8F2926]/15 to-transparent" />

      {/* Navigation */}
      <nav className="relative flex items-center justify-between border-b border-white/10 px-6 py-5 md:px-16">
        <Link href="/" className="text-xl font-bold">
          Sponsor<span className="text-[#B7352D]">Scout</span>
          <span className="ml-1 text-xs text-white/60">AI</span>
        </Link>

        <Link
          href="/discover"
          className="text-sm text-white/60 transition hover:text-[#D65A50]"
        >
          ← New Search
        </Link>
      </nav>

      <section className="relative px-6 py-14 md:px-16">
        <div className="mx-auto max-w-6xl">
          {/* Heading */}
          <p className="text-xs font-semibold tracking-[0.3em] text-[#B7352D]">
            YOUR DISCOVERY REPORT
          </p>

          <div className="mt-4 flex flex-col justify-between gap-6 md:flex-row md:items-end">
            <div>
              <h1 className="text-4xl font-bold md:text-5xl">
                Potential <span className="text-[#B7352D]">Sponsors.</span>
              </h1>
              <p className="mt-4 max-w-2xl leading-7 text-white/55">
                Explore your potential sponsorship matches, understand why
                they fit and save promising companies to your shortlist.
              </p>
            </div>

            <button
              onClick={exportCSV}
              className="rounded-md border border-[#B7352D]/60 px-5 py-3 text-sm font-semibold transition hover:bg-[#B7352D]/15"
            >
              ↓ Export CSV
            </button>
          </div>

          {/* Demo notice */}
          <div className="mt-9 rounded-md border border-[#B7352D]/40 bg-[#B7352D]/10 px-5 py-4">
            <p className="text-sm text-[#E58A82]">
              <strong>Demo data:</strong> These are illustrative potential
              matches, not verified sponsorship offers or confirmed company
              interest. Live AI research will be connected later.
            </p>
          </div>

          {/* Summary */}
          <div className="mt-8 grid gap-4 sm:grid-cols-3">
            <div className="rounded-lg border border-white/10 bg-[#181818] p-6">
              <p className="text-sm text-white/45">Potential Companies</p>
              <p className="mt-3 text-3xl font-bold">10</p>
            </div>

            <div className="rounded-lg border border-white/10 bg-[#181818] p-6">
              <p className="text-sm text-white/45">Saved to Shortlist</p>
              <p className="mt-3 text-3xl font-bold text-[#D65A50]">
                {shortlist.length}
              </p>
            </div>

            <div className="rounded-lg border border-white/10 bg-[#181818] p-6">
              <p className="text-sm text-white/45">Highest Match Score</p>
              <p className="mt-3 text-3xl font-bold">96/100</p>
            </div>
          </div>

          {/* Sorting */}
          <div className="mt-12 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <h2 className="text-2xl font-semibold">Top 10 Matches</h2>

            <div className="flex items-center gap-3">
              <label htmlFor="sort" className="text-sm text-white/50">
                Sort by
              </label>
              <button
  onClick={() => setShowShortlisted(!showShortlisted)}
  className="rounded-lg border border-[#B7352D] px-4 py-2 text-sm text-white hover:bg-[#B7352D]"
>
  {showShortlisted ? "View All Sponsors" : `View Shortlisted (${shortlist.length})`}
</button>
              <select
                id="sort"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="rounded-md border border-white/15 bg-[#181818] px-4 py-2.5 text-sm text-white outline-none focus:border-[#B7352D]"
              >
                <option value="score">Relevance Score</option>
                <option value="name">Company Name</option>
              </select>
            </div>
          </div>

          {/* Sponsor cards */}
          <div className="mt-6 space-y-4">
            {displayedSponsors.map((sponsor,index) => (
              <article
                key={sponsor.id}
                className="rounded-lg border border-white/10 bg-[#181818] p-6 transition hover:border-[#B7352D]/60 md:p-7"
              >
                <div className="flex flex-col justify-between gap-5 md:flex-row">
                  <div className="flex gap-4">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-[#B7352D]/40 bg-[#B7352D]/10 text-lg font-bold text-[#D65A50]">
                      {index + 1}
                    </div>

                    <div>
                      <h3 className="text-xl font-semibold">
                        {sponsor.companyName}
                      </h3>
                      <p className="mt-1 text-sm text-white/45">
                        {sponsor.industry}
                      </p>
                    </div>
                  </div>

                  <div className="md:text-right">
                    <p className="text-2xl font-bold text-white">
                      {sponsor.relevanceScore}
                      <span className="text-sm text-white/40">/100</span>
                    </p>
                    <p className="mt-1 text-xs text-white/40">
                      Illustrative match score
                    </p>
                  </div>
                </div>

                <div className="mt-6 border-t border-white/10 pt-5">
                  <p className="text-xs font-semibold tracking-wider text-white">
                    WHY THIS COMPANY MAY FIT
                  </p>
                  <p className="mt-2 text-sm leading-6 text-white/65">
                    {sponsor.reason}
                  </p>

                  <p className="mt-4 text-sm text-white/50">
                    <span className="text-white/75">Potential support:</span>{" "}
                    {sponsor.potentialSupport.join(" · ")}
                  </p>
                </div>

                <div className="mt-6 flex flex-wrap items-center gap-3">
                 <div className="flex flex-wrap gap-3">
  {sponsor.sources.map((source, index) => (
    <a
      key={index}
      href={source}
      target="_blank"
      rel="noopener noreferrer"
      className="text-sm text-[#D65A50] underline"
    >
      Research Source {index + 1}
    </a>
  ))}
</div>

                  <button
                    onClick={() => toggleShortlist(sponsor.id)}
                    className={`rounded-md px-4 py-2.5 text-sm font-semibold transition ${
                      shortlist.includes(sponsor.id)
                        ? "bg-[#B7352D] text-white"
                        : "border border-[#B7352D]/50 text-white hover:bg-[#B7352D]/15"
                    }`}
                  >
                    {shortlist.includes(sponsor.id)
                      ? "✓ Shortlisted"
                      : "+ Add to Shortlist"}
                  </button>
                </div>
              </article>
            ))}
          </div>

          {/* Bottom actions */}
          <div className="mt-12 rounded-lg border border-[#B7352D]/40 bg-[#8F2926]/10 p-8 text-center">
            <h2 className="text-2xl font-bold">Want to find more matches?</h2>
            <p className="mt-3 text-sm text-white/55">
              Start another discovery search with different event requirements.
            </p>

            <Link
              href="/discover"
              className="mt-6 inline-block rounded-md bg-[#B7352D] px-7 py-3 text-sm font-semibold transition hover:bg-[#8F2926]"
            >
              Start New Search →
            </Link>
          </div>
        </div>
      </section>

      <footer className="relative border-t border-white/10 px-6 py-7 text-center text-xs text-white/40">
        © 2026 SponsorScout AI. Discover smarter. Connect better.
      </footer>
    </main>
  );
}
