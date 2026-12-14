"use client";

import { useState } from "react";
import {
  ActivitySeriesPoint,
  CampaignVolumeRow,
  DealFunnelStep,
  GrowthSeriesPoint,
  IndustryConversionRow,
} from "../lib/adminAnalytics";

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
