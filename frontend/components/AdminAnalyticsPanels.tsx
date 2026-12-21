"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ActivitySeriesPoint,
  CampaignVolumeRow,
  DealFunnelStep,
  FollowupEffectivenessRow,
  GrowthSeriesPoint,
  IndustryConversionRow,
  MoneyRaisedPoint,
  OngoingDealRow,
  SponsoredCompanyRow,
  formatINR,
} from "../lib/adminAnalytics";
import { DailyOutreachStats } from "../lib/outreachStats";

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const cx = ((prev.x + curr.x) / 2).toFixed(1);
    d += ` C ${cx} ${prev.y.toFixed(1)}, ${cx} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
  }
  return d;
}

export function GrowthTrendChart({ data }: { data: GrowthSeriesPoint[] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 680;
  const height = 210;
  const padX = 36;
  const padTop = 20;
  const padBottom = 34;
  const chartW = width - padX * 2;
  const chartH = height - padTop - padBottom;

  const maxY = Math.max(
    4,
    ...data.map((d) => Math.max(d.sponsorsTotal, d.engagedTotal, d.usersTotal))
  );

  const xAt = (idx: number) =>
    data.length <= 1
      ? padX + chartW / 2
      : padX + (idx / (data.length - 1)) * chartW;
  const yAt = (val: number) => padTop + chartH - (val / maxY) * chartH;

  const sponsorPts = data.map((d, i) => ({
    x: xAt(i),
    y: yAt(d.sponsorsTotal),
  }));
  const engagedPts = data.map((d, i) => ({
    x: xAt(i),
    y: yAt(d.engagedTotal),
  }));

  const sponsorPath = buildSmoothPath(sponsorPts);
  const engagedPath = buildSmoothPath(engagedPts);
  const areaPath =
    sponsorPts.length > 0
      ? `${sponsorPath} L ${sponsorPts[sponsorPts.length - 1].x.toFixed(1)} ${(
          padTop + chartH
        ).toFixed(1)} L ${sponsorPts[0].x.toFixed(1)} ${(padTop + chartH).toFixed(1)} Z`
      : "";

  const activePoint =
    hoverIdx !== null && data[hoverIdx]
      ? data[hoverIdx]
      : data[data.length - 1] || null;

  return (
    <div className="rounded-2xl border border-white/10 bg-[#181818] p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold tracking-widest text-[#E15A50]">
            PLATFORM TRAJECTORY
          </p>
          <h2 className="mt-1 text-lg font-semibold text-white">
            Sponsor &amp; Outreach Growth
          </h2>
          <p className="text-xs text-gray-400">
            Cumulative discovered sponsors vs active outreach progression
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <span className="flex items-center gap-2 text-gray-300">
            <span className="h-2.5 w-2.5 rounded-full bg-[#E15A50]" />
            Total Sponsors ({activePoint?.sponsorsTotal ?? 0})
          </span>
          <span className="flex items-center gap-2 text-gray-300">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
            Engaged Sponsors ({activePoint?.engagedTotal ?? 0})
          </span>
        </div>
      </div>

      <div className="mt-4 w-full overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-52 w-full min-w-[460px]">
          <defs>
            <linearGradient id="ssSponsorArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#E15A50" stopOpacity="0.34" />
              <stop offset="100%" stopColor="#E15A50" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const y = padTop + chartH * (1 - frac);
            const val = Math.round(maxY * frac);
            return (
              <g key={frac}>
                <line
                  x1={padX}
                  x2={width - padX}
                  y1={y}
                  y2={y}
                  stroke="rgba(255,255,255,0.07)"
                  strokeDasharray="3 3"
                />
                <text
                  x={padX - 8}
                  y={y + 3}
                  textAnchor="end"
                  fill="rgba(255,255,255,0.4)"
                  fontSize="10"
                >
                  {val}
                </text>
              </g>
            );
          })}

          {areaPath && <path d={areaPath} fill="url(#ssSponsorArea)" />}
          {sponsorPath && (
            <path
              d={sponsorPath}
              fill="none"
              stroke="#E15A50"
              strokeWidth="2.5"
            />
          )}
          {engagedPath && (
            <path
              d={engagedPath}
              fill="none"
              stroke="#34d399"
              strokeWidth="2.2"
            />
          )}

          {data.map((d, i) => (
            <g
              key={d.label + i}
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
              className="cursor-pointer"
            >
              <circle
                cx={sponsorPts[i].x}
                cy={sponsorPts[i].y}
                r={hoverIdx === i ? 5 : 3.5}
                fill="#E15A50"
                stroke="#181818"
                strokeWidth="1.5"
              />
              <circle
                cx={engagedPts[i].x}
                cy={engagedPts[i].y}
                r={hoverIdx === i ? 5 : 3.5}
                fill="#34d399"
                stroke="#181818"
                strokeWidth="1.5"
              />
              <text
                x={sponsorPts[i].x}
                y={height - 10}
                textAnchor="middle"
                fill="rgba(255,255,255,0.5)"
                fontSize="10"
              >
                {d.label}
              </text>
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}

export function OutreachMeetingsChart({
  data,
}: {
  data: ActivitySeriesPoint[];
}) {
  const width = 460;
  const height = 210;
  const padX = 34;
  const padTop = 20;
  const padBottom = 34;
  const chartW = width - padX * 2;
  const chartH = height - padTop - padBottom;

  const maxY = Math.max(
    4,
    ...data.map((d) => Math.max(d.emailsSent, d.meetingsCount))
  );

  const xAt = (idx: number) =>
    data.length <= 1
      ? padX + chartW / 2
      : padX + (idx / (data.length - 1)) * chartW;
  const yAt = (val: number) => padTop + chartH - (val / maxY) * chartH;

  const emailPts = data.map((d, i) => ({ x: xAt(i), y: yAt(d.emailsSent) }));
  const meetingPts = data.map((d, i) => ({
    x: xAt(i),
    y: yAt(d.meetingsCount),
  }));

  const emailTotal = data.reduce((sum, d) => sum + d.emailsSent, 0);
  const meetingsTotal = data.reduce((sum, d) => sum + d.meetingsCount, 0);

  return (
    <div className="rounded-2xl border border-white/10 bg-[#181818] p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold tracking-widest text-amber-300">
            OUTREACH TELEMETRY
          </p>
          <h2 className="mt-1 text-lg font-semibold text-white">
            Emails Sent &amp; Meetings Arranged
          </h2>
        </div>
        <span className="rounded-full border border-white/10 bg-[#111] px-2.5 py-1 text-[11px] text-gray-300">
          {emailTotal} emails · {meetingsTotal} meetings
        </span>
      </div>

      <div className="mt-4 w-full overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-52 w-full min-w-[340px]">
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const y = padTop + chartH * (1 - frac);
            const val = Math.round(maxY * frac);
            return (
              <g key={frac}>
                <line
                  x1={padX}
                  x2={width - padX}
                  y1={y}
                  y2={y}
                  stroke="rgba(255,255,255,0.07)"
                  strokeDasharray="3 3"
                />
                <text
                  x={padX - 6}
                  y={y + 3}
                  textAnchor="end"
                  fill="rgba(255,255,255,0.4)"
                  fontSize="10"
                >
                  {val}
                </text>
              </g>
            );
          })}

          {emailPts.length > 0 && (
            <path
              d={buildSmoothPath(emailPts)}
              fill="none"
              stroke="#38bdf8"
              strokeWidth="2.4"
            />
          )}
          {meetingPts.length > 0 && (
            <path
              d={buildSmoothPath(meetingPts)}
              fill="none"
              stroke="#fbbf24"
              strokeWidth="2.2"
              strokeDasharray="4 4"
            />
          )}

          {data.map((d, i) => (
            <g key={d.label + i}>
              <circle
                cx={emailPts[i].x}
                cy={emailPts[i].y}
                r="3.5"
                fill="#38bdf8"
              />
              <circle
                cx={meetingPts[i].x}
                cy={meetingPts[i].y}
                r="3.5"
                fill="#fbbf24"
              />
              <text
                x={emailPts[i].x}
                y={height - 10}
                textAnchor="middle"
                fill="rgba(255,255,255,0.5)"
                fontSize="10"
              >
                {d.label}
              </text>
            </g>
          ))}
        </svg>
      </div>

      <div className="mt-2 flex items-center justify-center gap-5 text-xs text-gray-400">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-4 rounded bg-sky-400" /> Emails Sent
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-4 border-t-2 border-dashed border-amber-400" />{" "}
          Meetings Scheduled
        </span>
      </div>
    </div>
  );
}

export function DealFunnelPanel({ steps }: { steps: DealFunnelStep[] }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-[#181818] p-6">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold tracking-widest text-emerald-300">
            PIPELINE EFFICIENCY
          </p>
          <h2 className="mt-1 text-lg font-semibold text-white">
            Sponsorship Deal Funnel
          </h2>
        </div>
        <span className="text-xs text-gray-400">Discovered to Closed</span>
      </div>

      <div className="mt-5 space-y-4">
        {steps.map((step) => {
          const widthPct =
            step.count === 0 ? 0 : Math.max(step.pctOfDiscovered, 5);
          return (
            <div key={step.key}>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-medium text-white/90">{step.label}</span>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-white">
                    {step.count} sponsors
                  </span>
                  <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-gray-300">
                    {step.pctOfDiscovered}%
                  </span>
                </div>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${widthPct}%`,
                    backgroundColor: step.color,
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function IndustryConversionTable({
  rows,
}: {
  rows: IndustryConversionRow[];
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-[#181818] p-6">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-white">
            Industry Reply &amp; Conversion Rates
          </h2>
          <p className="mt-0.5 text-xs text-gray-400">
            Outreach response and positive conversion grouped by sponsor category
          </p>
        </div>
        <span className="text-xs text-gray-400">{rows.length} categories</span>
      </div>

      {rows.length === 0 ? (
        <p className="mt-5 rounded-xl border border-white/10 bg-[#111] p-6 text-center text-sm text-gray-400">
          No sponsor industry data matches the current filters.
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-gray-400">
                <th className="py-2.5 pr-3">Industry</th>
                <th className="py-2.5 px-2 text-right">Sponsors</th>
                <th className="py-2.5 px-2 text-right">Reply Rate</th>
                <th className="py-2.5 pl-2 text-right">Conversion</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {rows.slice(0, 10).map((row) => (
                <tr key={row.industry} className="hover:bg-white/5">
                  <td className="py-2.5 pr-3 font-medium text-white">
                    {row.industry}
                  </td>
                  <td className="py-2.5 px-2 text-right text-gray-300">
                    {row.sponsors}
                  </td>
                  <td className="py-2.5 px-2 text-right text-sky-300">
                    {row.replyRatePct}%
                  </td>
                  <td className="py-2.5 pl-2 text-right font-semibold text-emerald-300">
                    {row.conversionPct}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function MoneyRaisedChart({
  data,
  totalRaised,
  sponsoredCount,
}: {
  data: MoneyRaisedPoint[];
  totalRaised: number;
  sponsoredCount: number;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 560;
  const height = 210;
  const padX = 52;
  const padTop = 20;
  const padBottom = 34;
  const chartW = width - padX * 2;
  const chartH = height - padTop - padBottom;

  const maxAmount = Math.max(1000, ...data.map((d) => d.amount));
  const barSlot = data.length > 0 ? chartW / data.length : chartW;
  const barWidth = Math.min(46, barSlot * 0.54);

  const activeBucket =
    hoverIdx !== null && data[hoverIdx] ? data[hoverIdx] : null;

  return (
    <div className="rounded-2xl border border-white/10 bg-[#181818] p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold tracking-widest text-emerald-300">
            SPONSORSHIP REVENUE
          </p>
          <h2 className="mt-1 text-lg font-semibold text-white">
            Money Raised Over Time Period
          </h2>
          <p className="text-xs text-gray-400">
            {activeBucket
              ? `${activeBucket.label}: ${formatINR(activeBucket.amount)} (${activeBucket.sponsorCount} sponsors)`
              : `${sponsoredCount} confirmed sponsor(s) contributing ${formatINR(totalRaised)}`}
          </p>
        </div>

        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">
          {formatINR(totalRaised)}
        </span>
      </div>

      <div className="mt-4 w-full overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-52 w-full min-w-[360px]">
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const y = padTop + chartH * (1 - frac);
            const val = Math.round(maxAmount * frac);
            const label =
              val >= 100000
                ? `₹${(val / 100000).toFixed(1)}L`
                : val >= 1000
                  ? `₹${Math.round(val / 1000)}k`
                  : `₹${val}`;
            return (
              <g key={frac}>
                <line
                  x1={padX}
                  x2={width - 16}
                  y1={y}
                  y2={y}
                  stroke="rgba(255,255,255,0.07)"
                  strokeDasharray="3 3"
                />
                <text
                  x={padX - 8}
                  y={y + 3}
                  textAnchor="end"
                  fill="rgba(255,255,255,0.45)"
                  fontSize="10"
                >
                  {label}
                </text>
              </g>
            );
          })}

          {data.map((d, i) => {
            const x = padX + i * barSlot + (barSlot - barWidth) / 2;
            const barH =
              d.amount > 0 ? Math.max((d.amount / maxAmount) * chartH, 6) : 3;
            const y = padTop + chartH - barH;
            const isHovered = hoverIdx === i;

            return (
              <g
                key={d.label + i}
                onMouseEnter={() => setHoverIdx(i)}
                onMouseLeave={() => setHoverIdx(null)}
                className="cursor-pointer"
              >
                <rect
                  x={x}
                  y={y}
                  width={barWidth}
                  height={barH}
                  rx="6"
                  fill={
                    d.amount > 0
                      ? isHovered
                        ? "#6ee7b7"
                        : "#10b981"
                      : "rgba(255,255,255,0.12)"
                  }
                />
                {d.sponsorCount > 0 && (
                  <text
                    x={x + barWidth / 2}
                    y={Math.max(y - 6, 12)}
                    textAnchor="middle"
                    fill="#a7f3d0"
                    fontSize="10"
                    fontWeight="600"
                  >
                    {d.sponsorCount}
                  </text>
                )}
                <text
                  x={x + barWidth / 2}
                  y={height - 10}
                  textAnchor="middle"
                  fill="rgba(255,255,255,0.5)"
                  fontSize="10"
                >
                  {d.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export function OutreachCapacityPanel({
  dailyStats,
  followupRows,
  emailsSentInRange,
}: {
  dailyStats: DailyOutreachStats;
  followupRows: FollowupEffectivenessRow[];
  emailsSentInRange: number;
}) {
  const usagePct =
    dailyStats.daily_max_limit > 0
      ? Math.min(
          Math.round((dailyStats.sent_today / dailyStats.daily_max_limit) * 100),
          100
        )
      : 0;

  return (
    <div className="rounded-2xl border border-white/10 bg-[#181818] p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold tracking-widest text-sky-300">
            FOLLOW-UP &amp; SEND CAPACITY
          </p>
          <h2 className="mt-1 text-lg font-semibold text-white">
            Daily Email Limit &amp; Follow-up Impact
          </h2>
        </div>
        <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-[11px] font-semibold text-sky-300">
          {emailsSentInRange} sent in filter
        </span>
      </div>

      {/* Daily limit bar */}
      <div className="mt-5 rounded-xl border border-white/10 bg-[#111] p-4">
        <div className="flex items-center justify-between text-xs">
          <span className="text-gray-300">
            Today&apos;s Outgoing Cap ({dailyStats.daily_min_target}–
            {dailyStats.daily_max_limit}/day)
          </span>
          <span className="font-semibold text-white">
            {dailyStats.sent_today} / {dailyStats.daily_max_limit} sent ·{" "}
            <span className="text-emerald-300">
              {dailyStats.remaining_today} remaining
            </span>
          </span>
        </div>
        <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-sky-400 transition-all duration-500"
            style={{ width: `${usagePct}%` }}
          />
        </div>
      </div>

      {/* Follow-up stage conversion */}
      <div className="mt-5 space-y-3">
        <p className="text-xs font-medium text-gray-400">
          Sponsor Conversion by Follow-up Sequence (Max 2 Follow-ups)
        </p>
        {followupRows.map((row) => (
          <div
            key={row.bucket}
            className="rounded-xl border border-white/10 bg-[#111] px-4 py-3"
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-white">{row.label}</span>
              <span className="text-gray-300">
                {row.positiveCount}/{row.sponsorCount} positive (
                <span className="font-semibold text-emerald-300">
                  {row.conversionPct}%
                </span>
                )
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-emerald-400 transition-all duration-500"
                style={{
                  width: `${
                    row.sponsorCount > 0 ? Math.max(row.conversionPct, 4) : 0
                  }%`,
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SponsoredCompaniesPanel({
  rows,
  totalRaised,
  dateLabel,
  onEditDeal,
  onExportCsv,
}: {
  rows: SponsoredCompanyRow[];
  totalRaised: number;
  dateLabel: string;
  onEditDeal: (sponsorId: string) => void;
  onExportCsv: () => void;
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-[#181818] p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold tracking-widest text-emerald-300">
            SPONSORED COMPANIES LEDGER
          </p>
          <h2 className="mt-1 text-xl font-semibold text-white">
            Companies That Sponsored ({dateLabel})
          </h2>
          <p className="mt-1 text-xs text-gray-400">
            Confirmed sponsors &amp; money raised during the selected time
            period ({rows.length} companies · Total:{" "}
            <span className="font-semibold text-emerald-300">
              {formatINR(totalRaised)}
            </span>
            ).
          </p>
        </div>

        <button
          type="button"
          disabled={rows.length === 0}
          onClick={onExportCsv}
          className="rounded-lg border border-white/20 px-3.5 py-2 text-xs font-semibold text-white hover:border-[#B7352D] disabled:opacity-45"
        >
          Export Sponsored CSV
        </button>
      </div>

      {rows.length === 0 ? (
        <div className="mt-5 rounded-xl border border-white/10 bg-[#111] p-6 text-center text-sm text-gray-400">
          No companies have status Ready to Sponsor or Successfully Closed in
          this time period.
        </div>
      ) : (
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-gray-400">
                <th className="py-2.5 pr-3">Company</th>
                <th className="py-2.5 px-2">Tier &amp; Status</th>
                <th className="py-2.5 px-2 text-right">Money Raised</th>
                <th className="py-2.5 px-2">Sponsored Date</th>
                <th className="py-2.5 px-2">Employee</th>
                <th className="py-2.5 px-2 text-center">Follow-ups</th>
                <th className="py-2.5 pl-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {rows.map((row) => (
                <tr key={row.id} className="hover:bg-white/5">
                  <td className="py-3 pr-3">
                    <p className="font-semibold text-white">{row.companyName}</p>
                    <p className="text-[11px] text-gray-500">{row.industry}</p>
                  </td>
                  <td className="py-3 px-2">
                    <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                      {row.tier}
                    </span>
                    <p className="mt-1 text-[11px] text-gray-400">
                      {row.statusLabel}
                    </p>
                  </td>
                  <td className="py-3 px-2 text-right font-bold text-emerald-300">
                    {row.amount > 0 ? formatINR(row.amount) : "Amount not set"}
                  </td>
                  <td className="py-3 px-2 text-gray-300">
                    {new Date(row.sponsoredAt).toLocaleDateString()}
                  </td>
                  <td className="py-3 px-2 text-gray-300">{row.ownerName}</td>
                  <td className="py-3 px-2 text-center text-gray-300">
                    {row.followupsUsed} / 2
                  </td>
                  <td className="py-3 pl-2 text-right">
                    <button
                      type="button"
                      onClick={() => onEditDeal(row.id)}
                      className="rounded-md border border-[#B7352D]/60 px-2.5 py-1 text-[11px] font-semibold text-[#E15A50] hover:bg-[#B7352D] hover:text-white"
                    >
                      {row.amount > 0 ? "Edit Amount" : "Record Amount"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function OngoingOperationsPanel({
  ongoingDeals,
  pendingApprovalsCount,
  upcomingMeetingsCount,
  onEditDeal,
}: {
  ongoingDeals: OngoingDealRow[];
  pendingApprovalsCount: number;
  upcomingMeetingsCount: number;
  onEditDeal: (sponsorId: string) => void;
}) {
  const [filterTab, setFilterTab] = useState<
    "all" | "outreach" | "interested" | "meetings_negotiation"
  >("all");

  const visibleDeals = ongoingDeals.filter((d) => {
    if (filterTab === "outreach") {
      return d.status === "contacted" || d.status === "follow_up";
    }
    if (filterTab === "interested") {
      return d.status === "interested";
    }
    if (filterTab === "meetings_negotiation") {
      return d.status === "meeting_scheduled" || d.status === "negotiation";
    }
    return true;
  });

  return (
    <div className="rounded-2xl border border-white/10 bg-[#181818] p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold tracking-widest text-amber-300">
            ONGOING WORK &amp; DEAL STATUS
          </p>
          <h2 className="mt-1 text-xl font-semibold text-white">
            Status of Ongoing Sponsorships
          </h2>
          <p className="mt-1 text-xs text-gray-400">
            Live tracking of active outreach, follow-ups, interested sponsors,
            scheduled meetings, and pending approvals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Link
            href="/admin/approvals"
            className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 font-medium text-amber-200 hover:bg-amber-500/20"
          >
            {pendingApprovalsCount} Pending Approval(s) →
          </Link>
          <Link
            href="/calendar"
            className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 font-medium text-sky-200 hover:bg-sky-500/20"
          >
            {upcomingMeetingsCount} Upcoming Meeting(s) →
          </Link>
        </div>
      </div>

      {/* Sub-filters */}
      <div className="mt-5 flex flex-wrap gap-2">
        {(
          [
            ["all", `All Ongoing (${ongoingDeals.length})`],
            [
              "outreach",
              `Outreach & Follow-up (${ongoingDeals.filter((d) => d.status === "contacted" || d.status === "follow_up").length})`,
            ],
            [
              "interested",
              `Interested (${ongoingDeals.filter((d) => d.status === "interested").length})`,
            ],
            [
              "meetings_negotiation",
              `Meetings & Negotiation (${ongoingDeals.filter((d) => d.status === "meeting_scheduled" || d.status === "negotiation").length})`,
            ],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilterTab(key)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              filterTab === key
                ? "bg-[#B7352D] text-white"
                : "border border-white/15 bg-[#111] text-white/70 hover:text-white"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {visibleDeals.length === 0 ? (
        <p className="mt-5 rounded-xl border border-white/10 bg-[#111] p-6 text-center text-sm text-gray-400">
          No ongoing sponsors match this status filter.
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[740px] text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-gray-400">
                <th className="py-2.5 pr-3">Sponsor</th>
                <th className="py-2.5 px-2">Current Status</th>
                <th className="py-2.5 px-2">Owner</th>
                <th className="py-2.5 px-2 text-center">Follow-ups</th>
                <th className="py-2.5 px-2 text-right">Expected Deal</th>
                <th className="py-2.5 px-2">Last Activity</th>
                <th className="py-2.5 pl-2 text-right">Deal Info</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {visibleDeals.slice(0, 15).map((deal) => (
                <tr key={deal.id} className="hover:bg-white/5">
                  <td className="py-3 pr-3">
                    <p className="font-semibold text-white">{deal.companyName}</p>
                    <p className="text-[11px] text-gray-500">{deal.industry}</p>
                  </td>
                  <td className="py-3 px-2">
                    <span className="rounded border border-white/15 bg-[#111] px-2 py-0.5 text-[11px] font-medium text-sky-300">
                      {deal.statusLabel}
                    </span>
                    {deal.hasPendingClaim && (
                      <span className="ml-1.5 rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                        Claim Pending
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-2 text-gray-300">{deal.ownerName}</td>
                  <td className="py-3 px-2 text-center text-gray-300">
                    {deal.followupsUsed} / 2
                  </td>
                  <td className="py-3 px-2 text-right text-gray-200">
                    {deal.expectedAmount > 0
                      ? formatINR(deal.expectedAmount)
                      : "—"}
                  </td>
                  <td className="py-3 px-2 text-gray-400">
                    {new Date(deal.lastActivityAt).toLocaleDateString()}
                  </td>
                  <td className="py-3 pl-2 text-right">
                    <button
                      type="button"
                      onClick={() => onEditDeal(deal.id)}
                      className="rounded-md border border-white/15 px-2.5 py-1 text-[11px] text-white/80 hover:border-[#B7352D]"
                    >
                      Set Value
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function CampaignVolumeTable({
  rows,
}: {
  rows: CampaignVolumeRow[];
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-[#181818] p-6">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-white">
            Top Discovery Campaigns by Volume
          </h2>
          <p className="mt-0.5 text-xs text-gray-400">
            Saved AI discovery runs ranked by matched sponsors and positive outcomes
          </p>
        </div>
        <span className="text-xs text-gray-400">{rows.length} searches</span>
      </div>

      {rows.length === 0 ? (
        <p className="mt-5 rounded-xl border border-white/10 bg-[#111] p-6 text-center text-sm text-gray-400">
          No saved discovery campaigns recorded yet.
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-gray-400">
                <th className="py-2.5 pr-3">Campaign / Event</th>
                <th className="py-2.5 px-2">Owner</th>
                <th className="py-2.5 px-2 text-right">Matched</th>
                <th className="py-2.5 pl-2 text-right">Interested+</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {rows.slice(0, 10).map((row) => (
                <tr key={row.id} className="hover:bg-white/5">
                  <td className="py-2.5 pr-3">
                    <p className="font-medium text-white">{row.campaignName}</p>
                    <p className="text-[11px] text-gray-500">{row.category}</p>
                  </td>
                  <td className="py-2.5 px-2 text-gray-300">{row.ownerName}</td>
                  <td className="py-2.5 px-2 text-right font-semibold text-white">
                    {row.matchedSponsors}
                  </td>
                  <td className="py-2.5 pl-2 text-right font-semibold text-emerald-300">
                    {row.interestedOrClosed}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
