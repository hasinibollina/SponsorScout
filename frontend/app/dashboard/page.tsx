
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import NotificationsBell from "../../components/NotificationsBell";
import { supabase } from "../../lib/supabase";

type Profile = {
  full_name: string | null;
  role: "admin" | "employee";
};

export default function DashboardPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    async function loadDashboard() {
      const { data: authData, error: authError } =
        await supabase.auth.getUser();

      if (authError || !authData.user) {
        router.replace("/login");
        return;
      }

      const { data, error: profileError } = await supabase
        .from("profiles")
        .select("full_name, role")
        .eq("id", authData.user.id)
        .single();

      if (profileError || !data) {
  console.error("Profile loading error:", profileError);

  setError(
    profileError
      ? `Profile error: ${profileError.message} (Code: ${profileError.code})`
      : "Profile data was not found."
  );

  setLoading(false);
  return;
}

      setProfile(data as Profile);
      setLoading(false);
    }

    loadDashboard();
  }, [router]);

  async function handleLogout() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-[#111] text-white flex items-center justify-center">
        Loading your dashboard...
      </main>
    );
  }

  if (error) {
    return (
      <main className="min-h-screen bg-[#111] text-white flex flex-col items-center justify-center gap-4 p-6">
        <p className="text-red-400">{error}</p>
        <button onClick={handleLogout} className="text-[#E15A50]">
          Log out
        </button>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#111] text-white">
      <header className="border-b border-white/10 px-8 py-5 flex items-center justify-between">
        <h1 className="text-2xl font-bold">
          Sponsor<span className="text-[#B7352D]">Scout</span>
        </h1>
        <div className="flex items-center gap-3">
          <NotificationsBell />
          <button
            onClick={handleLogout}
            className="rounded-lg border border-white/20 px-4 py-2 text-sm hover:bg-white/10"
          >
            Log out
          </button>
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-6 py-12">
        <p className="text-sm text-gray-400">YOUR WORKSPACE</p>
        <h2 className="mt-2 text-3xl font-bold">
          Welcome, {profile?.full_name || "User"}!
        </h2>
        <p className="mt-3 text-gray-400">
          You are logged in as{" "}
          <span className="font-semibold text-[#E15A50]">
            {profile?.role}
          </span>
          .
        </p>

        <div className="mt-10 rounded-xl border border-white/10 bg-[#191919] p-6">
          <h3 className="text-xl font-semibold">
            {profile?.role === "admin" ? "Admin Dashboard" : "Employee Dashboard"}
          </h3>
          <p className="mt-2 text-sm text-gray-400">
            {profile?.role === "admin"
              ? "Manage sponsor ownership claims and outgoing communication approvals."
              : "Discover sponsors, claim companies with prefilled contacts, and submit AI-generated outreach drafts for approval."}
          </p>

          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/discover"
              className="rounded-lg bg-[#B7352D] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#8F2926]"
            >
              Discover Sponsors →
            </Link>

            {profile?.role === "admin" ? (
              <>
                <Link
                  href="/admin/analytics"
                  className="rounded-lg border border-white/20 px-5 py-2.5 text-sm font-semibold text-white hover:border-[#B7352D]"
                >
                  Admin Analytics
                </Link>
                <Link
                  href="/pipeline"
                  className="rounded-lg border border-white/20 px-5 py-2.5 text-sm font-semibold text-white hover:border-[#B7352D]"
                >
                  Sponsor Pipeline
                </Link>
                <Link
                  href="/admin/approvals"
                  className="rounded-lg border border-white/20 px-5 py-2.5 text-sm font-semibold text-white hover:border-[#B7352D]"
                >
                  Pending Approvals
                </Link>
              </>
            ) : (
              <>
                <Link
                  href="/employee/sponsors"
                  className="rounded-lg border border-white/20 px-5 py-2.5 text-sm font-semibold text-white hover:border-[#B7352D]"
                >
                  My Sponsors &amp; Claims
                </Link>
                <Link
                  href="/pipeline"
                  className="rounded-lg border border-white/20 px-5 py-2.5 text-sm font-semibold text-white hover:border-[#B7352D]"
                >
                  Sponsor Pipeline
                </Link>
                <Link
                  href="/employee/submit"
                  className="rounded-lg border border-white/20 px-5 py-2.5 text-sm font-semibold text-white hover:border-[#B7352D]"
                >
                  Outreach &amp; Email Generator
                </Link>
              </>
            )}

            <Link
              href="/calendar"
              className="rounded-lg border border-white/20 px-5 py-2.5 text-sm font-semibold text-white hover:border-[#B7352D]"
            >
              Meeting Calendar
            </Link>
            <Link
              href="/notifications"
              className="rounded-lg border border-white/20 px-5 py-2.5 text-sm font-semibold text-white hover:border-[#B7352D]"
            >
              Notifications Centre
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
