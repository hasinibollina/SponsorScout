
"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import NotificationsBell from "../../components/NotificationsBell";
import {
  CampaignVolumeTable,
  DealFunnelPanel,
  GrowthTrendChart,
  IndustryConversionTable,
  OutreachMeetingsChart,
} from "../../components/AdminAnalyticsPanels";
import {
  AdminApprovalRow,
  AdminEmailRow,
  AdminMeetingRow,
  AdminProfileRow,
  AdminSearchRow,
  AdminSponsorRow,
  buildCampaignVolumeRows,
  buildDealFunnel,
  buildGrowthSeries,
  buildIndustryBreakdown,
  buildOperationsSeries,
  mergeSentEmailsWithApprovals,
} from "../../lib/adminAnalytics";
import { supabase } from "../../lib/supabase";

type Profile = {
  full_name: string | null;
  role: "admin" | "employee";
};

export default function DashboardPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [adminProfiles, setAdminProfiles] = useState<AdminProfileRow[]>([]);
  const [adminSponsors, setAdminSponsors] = useState<AdminSponsorRow[]>([]);
  const [adminSearches, setAdminSearches] = useState<AdminSearchRow[]>([]);
  const [adminEmails, setAdminEmails] = useState<AdminEmailRow[]>([]);
  const [adminApprovals, setAdminApprovals] = useState<AdminApprovalRow[]>([]);
  const [adminMeetings, setAdminMeetings] = useState<AdminMeetingRow[]>([]);
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);
  const [clientNowMs, setClientNowMs] = useState(0);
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

      const loadedProfile = data as Profile;
      setProfile(loadedProfile);
      setClientNowMs(Date.now());

      if (loadedProfile.role === "admin") {
        const [
          profilesRes,
          sponsorsRes,
          approvalsRes,
          searchesRes,
          emailsRes,
          meetingsRes,
        ] = await Promise.all([
          supabase
            .from("profiles")
            .select("id, full_name, role, created_at")
            .order("full_name"),
          supabase
            .from("sponsors")
            .select(
              "id, company_name, category, status, assigned_employee_id, has_pending_claim, responded_at, created_at, updated_at"
            )
            .order("updated_at", { ascending: false }),
          supabase
            .from("approval_requests")
            .select(
              "id, sponsor_id, requested_by, action_type, status, created_at, reviewed_at"
            ),
          supabase
            .from("discovery_searches")
            .select("id, employee_id, event_details, sponsor_results, created_at")
            .order("created_at", { ascending: false }),
          supabase
            .from("email_history")
            .select("id, sponsor_id, approval_id, direction, sent_at")
            .order("sent_at", { ascending: false }),
          supabase
            .from("meetings")
            .select("id, sponsor_id, employee_id, status, scheduled_at, created_at")
            .order("scheduled_at", { ascending: false }),
        ]);

        if (!profilesRes.error && profilesRes.data) {
          setAdminProfiles(profilesRes.data as AdminProfileRow[]);
        }
        if (!sponsorsRes.error && sponsorsRes.data) {
          setAdminSponsors(sponsorsRes.data as AdminSponsorRow[]);
        }
        if (!approvalsRes.error && approvalsRes.data) {
          const allApprovals = approvalsRes.data as AdminApprovalRow[];
          setAdminApprovals(allApprovals);
          setPendingApprovalsCount(
            allApprovals.filter((a) => a.status === "pending").length
          );
        }
        if (!searchesRes.error && searchesRes.data) {
          setAdminSearches(searchesRes.data as AdminSearchRow[]);
        }
        if (!emailsRes.error && emailsRes.data) {
          setAdminEmails(emailsRes.data as AdminEmailRow[]);
        }
        if (!meetingsRes.error && meetingsRes.data) {
          setAdminMeetings(meetingsRes.data as AdminMeetingRow[]);
        }
      }

      setLoading(false);
    }

    const timer = setTimeout(() => {
      void loadDashboard();
    }, 0);
    return () => clearTimeout(timer);
  }, [router]);

  const adminProfileMap = useMemo(() => {
    const map: Record<string, { full_name: string | null }> = {};
    for (const p of adminProfiles) {
      map[p.id] = { full_name: p.full_name };
    }
    return map;
  }, [adminProfiles]);

  const growthSeries = useMemo(
    () => buildGrowthSeries(adminProfiles, adminSponsors, clientNowMs),
    [adminProfiles, adminSponsors, clientNowMs]
  );

  const effectiveSentEmails = useMemo(
    () => mergeSentEmailsWithApprovals(adminEmails, adminApprovals),
    [adminEmails, adminApprovals]
  );

  const operationsSeries = useMemo(
    () => buildOperationsSeries(effectiveSentEmails, adminMeetings, clientNowMs),
    [effectiveSentEmails, adminMeetings, clientNowMs]
  );

  const dealFunnel = useMemo(
    () => buildDealFunnel(adminSponsors),
    [adminSponsors]
  );

  const industryRows = useMemo(
    () => buildIndustryBreakdown(adminSponsors),
    [adminSponsors]
  );

  const campaignVolumeRows = useMemo(
    () => buildCampaignVolumeRows(adminSearches, adminSponsors, adminProfileMap),
    [adminSearches, adminSponsors, adminProfileMap]
  );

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

        {profile?.role === "admin" && (
          <div className="mt-10 space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-xs font-semibold tracking-widest text-[#E15A50]">
                    PLATFORM ADMINISTRATION
                  </p>
                  <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    LIVE ANALYTICS
                  </span>
                </div>
                <h3 className="mt-1 text-2xl font-bold text-white">
                  Admin Analytics Overview
                </h3>
                <p className="mt-1 text-xs text-gray-400">
                  Real-time sponsorship funnel, outreach telemetry, industry
                  reply rates, and discovery campaigns.
                </p>
              </div>

              <Link
                href="/admin/analytics"
                className="rounded-lg border border-[#B7352D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B7352D]"
              >
                Open Full Admin Console →
              </Link>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-white/10 bg-[#181818] p-4">
                <p className="text-xs text-gray-400">Saved Sponsors</p>
                <p className="mt-1.5 text-2xl font-bold text-white">
                  {adminSponsors.length}
                </p>
                <p className="mt-1 text-[11px] text-gray-500">
                  Across {adminSearches.length} discovery searches
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-[#181818] p-4">
                <p className="text-xs text-gray-400">Pending Approvals</p>
                <p className="mt-1.5 text-2xl font-bold text-amber-300">
                  {pendingApprovalsCount}
                </p>
                <p className="mt-1 text-[11px] text-gray-500">
                  Claims &amp; outreach awaiting review
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-[#181818] p-4">
                <p className="text-xs text-gray-400">Emails Sent</p>
                <p className="mt-1.5 text-2xl font-bold text-sky-300">
                  {effectiveSentEmails.length}
                </p>
                <p className="mt-1 text-[11px] text-gray-500">
                  {adminMeetings.length} meetings tracked
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-[#181818] p-4">
                <p className="text-xs text-gray-400">Interested Sponsors</p>
                <p className="mt-1.5 text-2xl font-bold text-emerald-300">
                  {
                    adminSponsors.filter(
                      (s) =>
                        s.status === "interested" ||
                        s.status === "meeting_scheduled" ||
                        s.status === "ready_to_sponsor" ||
                        s.status === "successfully_closed"
                    ).length
                  }
                </p>
                <p className="mt-1 text-[11px] text-gray-500">
                  Positive pipeline progression
                </p>
              </div>
            </div>

            <GrowthTrendChart data={growthSeries} />

            <div className="grid gap-6 lg:grid-cols-2">
              <OutreachMeetingsChart data={operationsSeries} />
              <DealFunnelPanel steps={dealFunnel} />
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <IndustryConversionTable rows={industryRows} />
              <CampaignVolumeTable rows={campaignVolumeRows} />
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
