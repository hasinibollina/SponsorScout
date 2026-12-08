"use client";

import { useRef } from "react";
import Link from "next/link";


const features = [
  {
    number: "01",
    title: "Discover",
    description:
      "Find companies that align with your event, audience, and sponsorship requirements.",
  },
  {
    number: "02",
    title: "Analyse",
    description:
      "Let AI evaluate each potential sponsor using company information and research evidence.",
  },
  {
    number: "03",
    title: "Rank",
    description:
      "Get a prioritised list of potential sponsors with relevance scores and reasons.",
  },
];

export default function Home() {
  const engineRef = useRef<HTMLDivElement>(null);

  const handleEngineMouseMove = (
    event: React.MouseEvent<HTMLDivElement>
  ) => {
    const rect = event.currentTarget.getBoundingClientRect();

    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;

    const rotateY = (x - 0.5) * 16;
    const rotateX = (0.5 - y) * 16;

    if (engineRef.current) {
  engineRef.current.style.transform =
    `rotateX(${rotateX}deg) rotateY(${rotateY}deg) scale(1.02)`;

  engineRef.current.style.setProperty("--glow-x", `${x * 100}%`);
  engineRef.current.style.setProperty("--glow-y", `${y * 100}%`);
}
  };

  const resetEngineTilt = () => {
    if (engineRef.current) {
      engineRef.current.style.transform =
        "rotateX(0deg) rotateY(0deg) scale(1)";
    }
  };

  return (
    <main className="min-h-screen bg-[#111111] text-white">
      {/* Navigation */}
      <nav className="flex items-center justify-between border-b border-white/10 px-6 py-5 md:px-16">
        <Link href="/" className="text-xl font-bold tracking-wide">
          Sponsor<span className="text-[#B7352D]">Scout</span>
          <span className="ml-1 text-xs text-white/60">AI</span>
        </Link>

        <div className="hidden items-center gap-9 text-sm text-white/70 md:flex">
          <Link href="/" className="transition hover:text-[#B7352D]">
            Home
          </Link>
          <Link href="#how-it-works" className="transition hover:text-[#B7352D]">
            How It Works
          </Link>
          <Link href="#about" className="transition hover:text-[#B7352D]">
            About
          </Link>
        </div>

        <div className="flex items-center gap-3">
  <Link
    href="/login"
    className="rounded-md border border-white/20 px-5 py-2.5 text-sm font-semibold text-white transition hover:border-[#B7352D] hover:text-[#D65A50]"
  >
    Login
  </Link>

  <Link
    href="/signup"
    className="rounded-md bg-[#B7352D] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#8F2926]"
  >
    Sign Up →
  </Link>
</div>
      </nav>

     
     
      {/* Hero */}
      <section
        id="about"
        className="relative overflow-hidden px-6 py-24 md:px-16 md:py-32"
      >
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-[500px] w-[500px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#8F2926]/10 blur-[130px]" />

        <div className="relative mx-auto grid max-w-7xl items-center gap-16 lg:grid-cols-2">
          {/* Hero text */}
          <div className="relative z-10 text-center lg:text-left">
            <p className="mb-7 text-xs font-semibold tracking-[0.35em] text-[#D65A50]">
              DISCOVER · ANALYSE · CONNECT
            </p>

            <h1 className="text-4xl font-bold leading-tight tracking-tight md:text-6xl">
              Find the Right Sponsors.
              <br />
              <span className="text-[#B7352D]">
                Not Just More Sponsors.
              </span>
            </h1>

            <p className="mx-auto mt-7 max-w-2xl text-base leading-8 text-white/60 md:text-lg lg:mx-0">
              Discover companies that align with your event. Let AI research,
              analyse, and rank potential sponsors so you can focus on building
              meaningful partnerships.
            </p>

            <div className="mt-10 flex flex-col justify-center gap-4 sm:flex-row lg:justify-start">
              <Link
                id="discover"
                href="/discover"
                className="button-3d rounded-md bg-[#B7352D] px-8 py-4 text-sm font-semibold text-white transition hover:bg-[#8F2926]"
              >
                Discover Sponsors →
              </Link>

              <Link
                href="#how-it-works"
                className="button-3d rounded-md border border-white/20 px-8 py-4 text-sm font-semibold text-white transition hover:border-[#B7352D] hover:text-[#D65A50]"
              >
                Explore How It Works
              </Link>
            </div>
          </div>

          {/* 3D Sponsor Discovery Engine */}
  <div
  ref={engineRef}
  onMouseMove={handleEngineMouseMove}
  onMouseLeave={resetEngineTilt}
  className="engine-tilt relative mx-auto flex aspect-square w-full max-w-[510px] items-center justify-center"
>
  <div
  className="pointer-events-none absolute inset-0 z-[1] rounded-full"
  style={{
    background:
      "radial-gradient(circle at var(--glow-x, 50%) var(--glow-y, 50%), rgba(214, 90, 80, 0.16), transparent 45%)",
  }}
/>

            {/* Outer orbit */}
<div className="absolute h-[88%] w-[88%] rounded-full border border-[#B7352D]/20 orbit-one [transform:rotateX(65deg)_rotateZ(-20deg)]" />
            {/* Second orbit */}
            <div className="absolute h-[72%] w-[72%] rounded-full border border-white/10 orbit-two [transform:rotateX(65deg)_rotateZ(35deg)]" />

            {/* Vertical dimensional ring */}
            <div className="absolute h-[76%] w-[76%] rounded-full border border-[#D65A50]/25 orbit-vertical [transform:rotateY(68deg)_rotateZ(25deg)]" />

            {/* Inner glowing ring */}
            <div className="absolute h-[53%] w-[53%] rounded-full border border-[#B7352D]/50  shadow-[0_0_35px_rgba(183,53,45,0.15)] [transform:rotateX(65deg)]" />

            {/* Central discovery core */}
            <div className="relative z-10 flex h-36 w-36 items-center justify-center rounded-full border border-[#D65A50]/60 core-glow bg-gradient-to-br from-[#B7352D]/40 via-[#181818] to-[#111111] shadow-[0_0_70px_rgba(183,53,45,0.3)] [transform:translateZ(55px)] sm:h-44 sm:w-44">
              <div className="text-center">
                <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full border border-[#D65A50]/50 bg-[#B7352D]/20 text-xl text-[#D65A50]">
                  ✦
                </div>
                <p className="text-xs font-bold tracking-[0.25em] text-white">
                  SPONSOR
                </p>
                <p className="mt-1 text-xs tracking-[0.2em] text-[#D65A50]">
                  DISCOVERY
                </p>
              </div>
            </div>

            {/* Industry nodes */}
            <div className="absolute left-[12%] top-[27%] z-20 rounded-xl border border-[#D65A50]/40 float-node bg-[#181818] px-4 py-3 shadow-[0_12px_35px_rgba(0,0,0,0.5)] [transform:translateZ(35px)]">
              <span className="text-xs font-semibold text-white">TECH</span>
            </div>

            <div className="absolute right-[9%] top-[30%] z-20 rounded-xl border border-white/15 float-node bg-[#181818] px-4 py-3 shadow-xl [transform:translateZ(65px)]">
              <span className="text-xs font-semibold text-white">FINANCE</span>
            </div>

            <div className="absolute bottom-[22%] left-[13%] z-20 rounded-xl border border-white/15 float-node bg-[#181818] px-4 py-3 shadow-xl [transform:translateZ(70px)]">
              <span className="text-xs font-semibold text-white">CLOUD</span>
            </div>

            <div className="absolute bottom-[16%] right-[13%] z-20 rounded-xl border border-[#D65A50]/40 float-node bg-[#181818] px-4 py-3 shadow-xl [transform:translateZ(45px)]">
              <span className="text-xs font-semibold text-white">EDTECH</span>
            </div>

            {/* Scanning beam */}
            <div className="pointer-events-none absolute left-[15%] scanner-beam top-1/2 z-10 h-px w-[70%] bg-gradient-to-r from-transparent via-[#D65A50] to-transparent shadow-[0_0_12px_3px_rgba(214,90,80,0.45)]" />

            {/* Small signal points */}
            <div className="absolute left-[25%] top-[49%] signal-pulse h-2 w-2 rounded-full bg-[#D65A50]" />
<div className="absolute right-[24%] top-[52%] signal-pulse-delayed h-2 w-2 rounded-full bg-white" />

            {/* Floating label */}
            <div className="absolute right-0 top-[8%] z-30 rounded-lg border border-[#B7352D]/30 bg-[#181818]/95 px-4 py-3 shadow-xl">
              <p className="text-[10px] tracking-widest text-white/40">
                SYSTEM
              </p>
              <p className="mt-1 text-xs font-semibold text-[#D65A50]">
                SCANNING...
              </p>
            </div>

            <div className="absolute bottom-[4%] left-[3%] z-30 rounded-lg border border-white/10 bg-[#181818]/95 px-4 py-3 shadow-xl">
              <p className="text-[10px] tracking-widest text-white/40">
                INTELLIGENCE
              </p>
              <p className="mt-1 text-xs font-semibold text-white">
                Match detected
              </p>
            </div>
          </div>
        </div>
      </section>



      {/* Features */}
      <section id="how-it-works" className="px-6 py-20 md:px-16">
        <div className="mx-auto max-w-6xl">
          <div className="mb-12 text-center">
            <p className="text-xs font-semibold tracking-[0.3em] text-[#B7352D]">
              THE PROCESS
            </p>
            <h2 className="mt-4 text-3xl font-bold md:text-4xl">
              Smarter Sponsorship Discovery
            </h2>
            <p className="mt-4 text-white/50">
              Three simple steps to find better sponsorship opportunities.
            </p>
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            {features.map((feature) => (
              <div
                key={feature.number}
               className="button-3d rounded-lg border border-white/10 bg-[#181818] p-8 transition hover:border-[#B7352D]/70 hover:shadow-[0_12px_30px_rgba(183,53,45,0.18)]"
              >
                <p className="text-sm font-bold tracking-widest text-[#B7352D]">
                  {feature.number}
                </p>
                <h3 className="mt-6 text-2xl font-semibold">
                  {feature.title}
                </h3>
                <p className="mt-4 text-sm leading-7 text-white/55">
                  {feature.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Bottom CTA */}
      <section className="px-6 pb-24 pt-10 text-center md:px-16">
        <div className="button-3d mx-auto max-w-4xl rounded-lg border border-[#B7352D]/40 bg-[#8F2926]/15 px-6 py-14">
          <h2 className="text-3xl font-bold">
            Your Next Great Sponsor Is Out There.
          </h2>
          <p className="mt-4 text-white/60">
            Let&apos;s find the right match for your event.
          </p>
          <Link
            href="/discover"
            className="mt-8 inline-block rounded-md bg-[#B7352D] px-8 py-3 font-semibold transition hover:bg-[#8F2926]"
          >
            Start Discovering →
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-white/10 px-6 py-7 text-center text-xs text-white/40">
        © 2026 SponsorScout AI. Discover smarter. Connect better.
      </footer>
    </main>
  );
}