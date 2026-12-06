
"use client";

import Link from "next/link";
import { useState } from "react";

const stages = [
  {
    number: "01",
    title: "Understanding Event Requirements",
    description: "Reviewing your event, audience and sponsorship needs.",
  },
  {
    number: "02",
    title: "Discovering Potential Companies",
    description: "Searching for relevant companies across India.",
  },
  {
    number: "03",
    title: "Analysing Sponsorship Relevance",
    description: "Evaluating company and audience alignment.",
  },
  {
    number: "04",
    title: "Ranking Potential Sponsors",
    description: "Preparing your top 10 sponsorship matches.",
  },
];

export default function ResearchPage() {
  const [cancelled, setCancelled] = useState(false);

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#111111] text-white">
      {/* Background gradient */}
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
          ← Back to Event Details
        </Link>
      </nav>

      {/* Research content */}
      <section className="relative px-6 py-20 md:px-16">
        <div className="mx-auto max-w-3xl">
          <div className="text-center">
            <p className="text-xs font-semibold tracking-[0.3em] text-[#B7352D]">
              AI-POWERED DISCOVERY
            </p>

            <h1 className="mt-5 text-4xl font-bold md:text-5xl">
              Finding Your <span className="text-[#B7352D]">Sponsors.</span>
            </h1>

            <p className="mx-auto mt-5 max-w-xl leading-7 text-white/55">
              Our AI agent will research companies, evaluate their relevance
              and identify the best sponsorship opportunities for your event.
            </p>
          </div>

          {/* Progress card */}
          <div className="mt-14 rounded-lg border border-white/10 bg-[#181818] p-6 md:p-10">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold">Research Progress</p>
                <p className="mt-1 text-xs text-white/40">
                  Research workflow preview
                </p>
              </div>

              <span className="rounded-full border border-[#B7352D]/40 bg-[#B7352D]/10 px-3 py-1.5 text-xs text-[#D65A50]">
                Awaiting backend
              </span>
            </div>

            {/* Progress bar */}
            <div className="mt-7 h-2 overflow-hidden rounded-full bg-white/10">
              <div className="h-full w-0 rounded-full bg-[#B7352D]" />
            </div>

            <p className="mt-3 text-right text-xs text-white/40">
              0% completed
            </p>

            {/* Research stages */}
            <div className="mt-10 space-y-8">
              {stages.map((stage, index) => (
                <div key={stage.number} className="flex gap-5">
                  <div className="flex flex-col items-center">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/15 bg-[#111111] text-sm font-semibold text-white/50">
                      {stage.number}
                    </div>

                    {index !== stages.length - 1 && (
                      <div className="mt-2 h-12 w-px bg-white/10" />
                    )}
                  </div>

                  <div className="pt-1">
                    <h3 className="font-semibold text-white/85">
                      {stage.title}
                    </h3>
                    <p className="mt-2 text-sm leading-6 text-white/45">
                      {stage.description}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            {/* Cancel */}
            <div className="mt-10 border-t border-white/10 pt-7">
              {cancelled ? (
                <div className="text-center">
                  <p className="text-sm text-[#D65A50]">
                    Research preview closed.
                  </p>
                  <Link
                    href="/discover"
                    className="mt-4 inline-block text-sm text-white underline underline-offset-4"
                  >
                    Return to event details
                  </Link>
                </div>
              ) : (
                <button
                  onClick={() => setCancelled(true)}
                  className="w-full rounded-md border border-white/15 px-6 py-3 text-sm font-medium text-white/70 transition hover:border-[#B7352D] hover:text-[#D65A50]"
                >
                  Cancel Research
                </button>
              )}
            </div>
          </div>

          <p className="mt-7 text-center text-xs leading-6 text-white/35">
            Your research results will appear here once the AI backend is connected.
          </p>
        </div>
      </section>

      <footer className="relative border-t border-white/10 px-6 py-7 text-center text-xs text-white/40">
        © 2026 SponsorScout AI. Discover smarter. Connect better.
      </footer>
    </main>
  );
}
