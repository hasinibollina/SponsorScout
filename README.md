# SponsorScout AI — Event Sponsorship Discovery, Outreach Governance & Pipeline Management

**Live Site:** https://sponsor-scout-nine.vercel.app/  
**Domain:** AI Agentic Workflows (LangGraph), Full-Stack Web Engineering & Relational Database Governance

SponsorScout AI is a full-stack sponsorship discovery, contact intelligence, outreach approval, and deal pipeline platform built with **Next.js 16**, **Node.js**, **Express 5**, **LangGraph**, **Gemini**, **Tavily**, **Hunter.io**, and **Supabase (PostgreSQL + Auth + RLS)**. Employees discover and verify matching sponsors, claim exclusive ownership, generate grounded outreach drafts, track automated reply responses and follow-ups, and schedule meetings with interested sponsors — while Admins approve claims and external emails, reassign sponsors, audit activity, and monitor live platform analytics.

---

## 1. Overview & Problem Solved

Managing event sponsorships across spreadsheets and disconnected email threads often leads to duplicate employee outreach to the same company, fabricated or unverified pitch claims, customer-support inbox mistakes (`support@...`), exceeded email volumes, lost follow-up schedules, and missing visibility for organizers.

SponsorScout AI solves these gaps across the LangGraph backend, Express API, and PostgreSQL RLS/triggers:

- **Source-Backed AI Discovery (`LangGraph` + `Tavily` + `Gemini`):** Plans targeted web searches, extracts source-supported sponsor profiles, classifies sponsorship evidence (`Confirmed Past Sponsorship Activity` vs. `General Company Info`), and blocks ungrounded claims or malformed JSON failures (`parseGeminiJson` recovery).
- **Tiered Contact Intelligence (`Hunter` First, `Tavily` Fallback):** Queries Hunter Domain Search first (`1` credit max per company with 30-min cache and 5-min `429` billing-limit cooldown) for verified Sponsorship/Partnerships, Marketing/BD, or Leadership contacts. Falls back automatically to Tavily official-page contact extraction while strictly excluding customer-support, admin, no-reply, and off-domain/gibberish emails.
- **Exclusive Ownership & Admin Governance:** Database constraints and triggers (`enforce_sponsor_exclusivity_and_limits`, `prevent_sponsor_reassignment`) guarantee only one employee owns a sponsor at any time (`sponsor_claim` approval required), with Admin-only reassignment (`reassign_sponsor`) and full assignment/audit trails.
- **Outreach Limits & Multi-Transport Dispatch:** Enforces at most **2 follow-ups per sponsor** (`MAX_FOLLOWUPS_PER_SPONSOR = 2`) and a **20–40 emails/day** capacity cap (`40/day` hard limit). Approved drafts dispatch via **Resend** (custom domain) or **Gmail SMTP (`nodemailer`)**.
- **Automated Reply Sync & Meeting Scheduling:** Inspects recent Gmail inbox replies via **IMAP (`imapflow` + `mailparser`)**, uses Gemini to classify sponsor intent (`interested`, `ready_to_sponsor`, `declined`, `follow_up`), auto-records which outreach stage triggered the reply (`Initial Email`, `Follow-up #1`, `Follow-up #2`), and enforces **`interested`-only meeting scheduling** directly inside PostgreSQL (`enforce_meeting_eligibility_and_ownership`).

---

## 2. Tech Stack & Hosting

| Layer | Technology | Hosted On |
| :--- | :--- | :--- |
| **Database & Security** | PostgreSQL (PL/pgSQL triggers, RPCs, constraints, Row-Level Security) | **Supabase** |
| **Authentication** | Supabase Auth (Email + Password, email confirmation, JWT) | **Supabase** |
| **AI & Backend API** | Node.js, Express 5, LangGraph (`@langchain/langgraph`), Gemini (`@google/genai`), Tavily (`@tavily/core`), Hunter API | **Render** |
| **Email & Reply Sync** | Resend (`resend`), Gmail SMTP (`nodemailer`), Gmail IMAP (`imapflow`, `mailparser`) | **Render** |
| **Frontend** | Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS 4, `@supabase/supabase-js` | **Vercel** |

---

## 3. Features by Role

### Public (Unauthenticated)
- View the SponsorScout AI landing page (`/`), workflow overview, and Sign Up (`/signup`) / Login (`/login`) pages.
- Sponsor discovery (`/discover`) is gated behind authentication and automatically redirects unauthenticated visitors to `/login`.

### Employees
- **AI Sponsor Discovery (`/discover`, `/research`, `/results`):** Enter event details to run the 5-node LangGraph workflow (`planSearches → researchSponsors → analyzeSponsors → rankSponsors → findSponsorContacts`), inspect evidence badges and source URLs, save searches to Supabase (`discovery_searches`), shortlist matches (`discovery_shortlists`), export CSV reports, and submit ownership claims.
- **Sponsor Workspace (`/employee/sponsors`):** Browse unassigned sponsors, add companies, request ownership, auto-fill contacts via Hunter/Tavily, re-verify evidence on demand, track automated email reply statuses, and schedule meetings immediately when a sponsor becomes `interested`.
- **AI Outreach Studio (`/employee/submit`):** Auto-loads event details and prefilled contacts, generates initial and follow-up (`1/2`, `2/2`) drafts via Tavily + Gemini, submits drafts for Admin approval, syncs incoming email replies, and opens the meeting scheduler when `interested`.
- **Sponsor Pipeline (`/pipeline`):** Track sponsors across 11 Kanban stages (`Discovered` → `Follow-up` → `Interested` → `Meeting Scheduled` → `Negotiation` → `Successfully Closed` / `Declined / Lost`), manage `Overdue` / `Due Today` / `Upcoming` follow-up reminders, and arrange meetings.
- **Meeting Calendar & Notifications (`/calendar`, `/notifications`):** Month/Week/Day glassmorphism calendar for scheduling, rescheduling, completing, and cancelling meetings with `interested` sponsors (storing agreed sponsorship factors and flagging declined sponsors for review), paired with real-time in-app notifications (`NotificationsBell` + `/notifications`).

### Admins
- **Admin Approvals (`/admin/approvals`):** Review pending sponsor ownership claims (`review_sponsor_claim`) and outreach drafts (`initial_email`, `follow_up`), monitor today's outgoing count against the `20–40/day` limit, and dispatch approved emails via Resend or Gmail SMTP.
- **Platform Analytics (`/admin/analytics`):** Live KPIs, date/employee/stage filters, **Companies Sponsored Over Time** chart, **Sponsored Companies Ledger** (sponsorship tier / in-kind contribution tracking + CSV export + edit modal via `update_sponsor_deal_details`), **Status of Ongoing Sponsorships** tracker, **Daily Email Limit & Follow-up Impact (`0/2`, `1/2`, `2/2`)**, Growth & Operations SVG charts, Deal Funnel, Industry Conversion & Campaign Volume tables, Employee Assignment stats, and `audit_logs` activity feed.
- **Full Pipeline & Reassignment Oversight:** View all employees' discovery activity, meetings, notifications, audit logs, and reassign sponsors (`reassign_sponsor`).

> Roles are stored in `public.profiles`. New signups default to `employee` via the `handle_new_user()` trigger; an Admin is promoted by updating their `role` to `'admin'` in Supabase.

---

## 4. Project Structure

```text
sponsorscout-ai/
├── backend/
│   ├── agent/
│   │   └── sponsorgraph.js        5-node LangGraph workflow, JSON recovery & evidence builder
│   ├── services/
│   │   ├── emailservice.js        Dual outreach transport (Resend custom domain + Gmail SMTP)
│   │   ├── geminiservice.js       Gemini 3.5 Flash Lite analysis client with retry handling
│   │   ├── hunterservice.js       Hunter domain lookup, role filter, 30m cache & 429 cooldown
│   │   ├── meetingservice.js      User-scoped Supabase client & meeting eligibility checks
│   │   ├── replysyncservice.js    Gmail IMAP inbox sync + Gemini reply & stage classifier
│   │   └── tavilyservice.js       Tavily sponsor research & filtered public contact extraction
│   ├── server.js                  Express 5 API endpoints
│   ├── supabase.js                Backend Supabase anon client setup
│   └── package.json               Node.js backend dependencies
├── frontend/
│   ├── app/
│   │   ├── page.tsx               Landing page (Login / Sign Up entry)
│   │   ├── login/page.tsx         Supabase user authentication
│   │   ├── signup/page.tsx        Account registration with email confirmation
│   │   ├── dashboard/page.tsx     Role-aware Employee / Admin workspace dashboard
│   │   ├── discover/page.tsx      Authenticated event form triggering AI sponsor discovery
│   │   ├── research/page.tsx      Discovery progress & workflow stages view
│   │   ├── results/page.tsx       Ranked matches, evidence panels, contacts, shortlist & CSV
│   │   ├── employee/
│   │   │   ├── sponsors/page.tsx  Sponsor claiming, assigned cards, reply sync & scheduling
│   │   │   └── submit/page.tsx    AI outreach generator, follow-up limits & draft submission
│   │   ├── admin/
│   │   │   ├── approvals/page.tsx Claim & email approval queue + Resend/Gmail dispatch
│   │   │   └── analytics/page.tsx Admin analytics, sponsored ledger, ongoing deals & audit logs
│   │   ├── pipeline/page.tsx      11-stage Kanban board & follow-up scheduler
│   │   ├── calendar/page.tsx      Month / Week / Day Sponsor Meeting Calendar
│   │   └── notifications/page.tsx Persistent Notifications Centre & filters
│   ├── components/
│   │   ├── AdminAnalyticsPanels.tsx  SVG charts, capacity bar, sponsored & ongoing tables
│   │   ├── NotificationsBell.tsx     Navbar unread counter, dropdown & sync trigger
│   │   └── ScheduleMeetingModal.tsx  Interested-only meeting booking & stage progression
│   ├── lib/
│   │   ├── adminAnalytics.ts      Analytics aggregation, series builders & CSV helpers
│   │   ├── api.ts                 Centralized Render/localhost backend URL resolver
│   │   ├── calendar.ts            Calendar date grids, status styles & eligibility checks
│   │   ├── notifications.ts       Notification types, target routing & reminder sync RPCs
│   │   ├── outreachStats.ts       Daily outgoing email stats helper (20–40/day limit)
│   │   ├── pipeline.ts            Pipeline stage metadata & transition rules
│   │   ├── replySync.ts           Backend reply-sync client & follow-up stage parser
│   │   └── supabase.ts            Lazy-initialized browser Supabase client
│   └── vercel.json                Vercel Next.js configuration (.next output directory)
└── supabase/
    └── migrations/                Ordered SQL migrations (tables, triggers, RPCs & RLS)
```

---

## 5. Database Design & Integrity Safeguards

**Main Tables:** `public.profiles`, `public.sponsors`, `public.sponsor_assignments`, `public.approval_requests`, `public.email_history`, `public.audit_logs`, `public.sponsor_evidence`, `public.discovery_searches`, `public.discovery_shortlists`, `public.notifications`, `public.meetings`.

- **Auth & Row-Level Security:** `public.profiles`, `public.sponsors`, `public.approval_requests`, `public.discovery_searches`, `public.discovery_shortlists`, `public.notifications`, `public.meetings`, and `public.audit_logs` enforce strict RLS via `auth.uid()` and `public.is_admin()`. Anonymous (`anon`) access is revoked; `audit_logs` read access is strictly restricted to Admins.
- **Exclusive Ownership & Reassignment:** `unique_sponsor_company` prevents duplicate companies, `enforce_sponsor_exclusivity_and_limits()` blocks overlapping claims or >2 follow-ups, `prevent_sponsor_reassignment()` blocks non-Admin ownership edits, and `review_sponsor_claim()` / `reassign_sponsor()` update assignments atomically.
- **Atomic Outreach Limits & Stage Transitions:** `review_outreach_email()`, `record_sponsor_response()`, `update_sponsor_pipeline_stage()`, and `update_sponsor_deal_details()` enforce allowed status transitions, daily sending caps (`40/day`), and `audit_logs` recording.
- **Meeting Eligibility & Declined Flagging:** `enforce_meeting_eligibility_and_ownership()` blocks creating meetings unless `sponsors.status = 'interested'` and the actor owns the sponsor (or is Admin); `flag_meetings_on_sponsor_decline()` flags upcoming meetings with `needs_review = true` instead of deleting them if a sponsor later declines.
- **Automated Notification Triggers & Sync RPCs:** Database triggers (`notify_on_approval_requests`, `notify_on_sponsor_changes`, `audit_and_notify_meetings`) plus RPCs (`sync_activity_notifications`, `sync_upcoming_meeting_reminders`, `sync_follow_up_reminders`) generate deduplicated in-app alerts and reminders.

**Supabase Migration Execution Order (SQL Editor):**
1. `202612070001_initial_schema.sql`
2. `202612100001_outreach_rules_and_tracking.sql`
3. `202612100002_ownership_and_reassignment.sql`
4. `202612100003_verification_and_evidence_tracking.sql`
5. `202612100004_discovery_history_and_shortlists.sql`
6. `202612100005_analytics_and_pipeline.sql`
7. `202612100006_notifications_centre.sql`
8. `202612110001_sponsor_meeting_calendar.sql`
9. `202612140001_fix_audit_logs_and_analytics_permissions.sql`
10. `202612150001_sponsor_followup_scheduling.sql`
11. `202612210001_sponsorship_period_tracking.sql`
12. `202612220001_follow_up_reminder_notifications.sql` *(run after `202612100006` so `notifications_notification_type_check` includes `follow_up_reminder`)*

---

## 6. API Overview

| Area | Endpoints |
| :--- | :--- |
| **Health & Diagnostics** | `GET /`, `GET /api/health`, `GET /api/test-search`, `GET /api/test-gemini`, `POST /api/test-agent` |
| **Sponsor Discovery & Evidence** | `POST /api/sponsors/discover`, `POST /api/sponsors/verify` |
| **Contacts** | `POST /api/contacts/lookup` (Hunter first, Tavily fallback + quota status) |
| **Outreach & Reply Sync** | `GET /api/outreach/limits`, `POST /api/outreach/generate`, `POST /api/outreach/send`, `POST /api/outreach/sync-replies` |
| **Meetings** | `POST /api/meetings`, `PATCH /api/meetings/:id` |

Authenticated routes (`/api/meetings*`, `/api/outreach/send`, `/api/outreach/sync-replies`) require `Authorization: Bearer <Supabase access token>`.

---

## 7. Detailed Project Structure & End-to-End Workflow

SponsorScout AI is divided cleanly across three coordinated layers — the Next.js App Router frontend (`frontend/`), the Express 5 and LangGraph backend (`backend/`), and PostgreSQL migrations, triggers, and Row-Level Security policies (`supabase/migrations/`) — so that every user action flows seamlessly from AI discovery through outreach approval, automated reply tracking, meeting scheduling, and executive analytics without duplicating code or bypassing security boundaries.

On the **Frontend (`frontend/`)**, public entry starts at `app/page.tsx`, which introduces the platform and routes users to Supabase authentication in `app/login/page.tsx` and `app/signup/page.tsx` via the browser Supabase client in `lib/supabase.ts` (while protecting `/discover` so unauthenticated visitors are redirected to `/login`). Once signed in, employees land on the role-aware workspace in `app/dashboard/page.tsx` and launch searches from `app/discover/page.tsx`, monitor execution in `app/research/page.tsx`, and inspect ranked matches in `app/results/page.tsx` using the backend URL resolver in `lib/api.ts`. From the results view, employees can verify research sources, persist searches to `discovery_searches`, bookmark targets into `discovery_shortlists`, export CSV files, or claim companies directly into `app/employee/sponsors/page.tsx`. Assigned sponsors then flow into `app/employee/submit/page.tsx` for AI email drafting, `app/pipeline/page.tsx` for stage and follow-up management, `app/calendar/page.tsx` for meeting booking, and `app/notifications/page.tsx` for alert history, while Admin users access `app/admin/approvals/page.tsx` and `app/admin/analytics/page.tsx` powered by shared UI panels in `components/` (`AdminAnalyticsPanels.tsx`, `NotificationsBell.tsx`, `ScheduleMeetingModal.tsx`) and domain helpers in `lib/`.

On the **Backend (`backend/`)**, `server.js` runs the Express 5 REST API and binds incoming Bearer tokens to user-scoped Supabase clients through `backend/supabase.js` and `services/meetingservice.js` (`createUserSupabaseClient`) so every backend database call executes under the caller's own Supabase identity and RLS rules. When an employee initiates discovery (`/api/sponsors/discover`), `agent/sponsorgraph.js` invokes a five-node LangGraph `StateGraph` (`planSearches` → `researchSponsors` → `analyzeSponsors` → `rankSponsors` → `findSponsorContacts`). First, `planSearches` and `researchSponsors` call Tavily (`services/tavilyservice.js`) to gather live web pages around the event criteria, then `analyzeSponsors` prompts Gemini (`services/geminiservice.js`, `gemini-3.5-flash-lite` with retry handling) and uses `parseGeminiJson` error recovery to separate verified past sponsorship/CSR evidence from general company facts before `rankSponsors` selects the top source-backed candidates (`verifySponsorEvidence` exposes the same evidence-checking logic on demand at `/api/sponsors/verify`). Next, `findSponsorContacts` (and `/api/contacts/lookup`) executes `lookupSponsorContactWithFallback`, which always queries Hunter.io (`services/hunterservice.js`) first with strict department/role filtering (excluding `support@`, `noreply@`, `admin@`, and unrelated addresses), a single-credit lookup cap per company, a 30-minute in-memory cache, and a 5-minute cooldown when Hunter hits a `429` billing quota limit; whenever Hunter returns no eligible contact or is rate-limited, it automatically falls back to `searchContactWithTavily` to extract only explicitly published official emails or official contact page URLs.

For **Ownership, Outreach Generation, and Email Dispatch (`Resend` & `Gmail SMTP`)**, employees request exclusive ownership of discovered or manually added companies in `app/employee/sponsors/page.tsx`, preventing two team members from pitching the same sponsor simultaneously. Once an Admin approves the claim via `review_sponsor_claim` in `app/admin/approvals/page.tsx`, the assigned employee opens `app/employee/submit/page.tsx`, where contact fields are prefilled and daily sending capacity (`20–40/day` tracked by `lib/outreachStats.ts`) and follow-up count (`MAX_FOLLOWUPS_PER_SPONSOR = 2`) are verified. Calling `/api/outreach/generate` gathers fresh Tavily company context and instructs Gemini to draft either an initial pitch or `Follow-up #1` / `Follow-up #2` without fabricating claims, after which the draft enters `approval_requests` for Admin review. When an Admin approves and dispatches an email, `/api/outreach/send` enforces `EMAIL_SENDING_ENABLED=true` and executes an atomic three-step database safeguard (`begin_outreach_send` → transport dispatch → `finalize_outreach_send`, or `fail_outreach_send` on failure). Inside `services/emailservice.js`, `resolveEmailTransport` inspects environment configuration: if `GMAIL_USER` and `GMAIL_APP_PASSWORD` are set and Resend is either unconfigured or still using Resend's `@resend.dev` sandbox sender (which restricts delivery to a single verified test address), it sends via **Gmail SMTP** using `nodemailer` (`nodemailer.createTransport({ service: "gmail", ... })`); when a verified custom domain is configured in `RESEND_FROM_EMAIL` alongside `RESEND_API_KEY` (and Gmail is not explicitly preferred), it dispatches via **Resend** (`new Resend`) with a per-approval `idempotencyKey` to prevent duplicate sends, recording every dispatched message in `email_history` and incrementing sponsor follow-up counters.

For **Automated Reply Sync (`Gmail IMAP` + `mailparser` + `Gemini`) and Pipeline Statuses**, `services/replysyncservice.js` (exposed at `/api/outreach/sync-replies` and invoked via `lib/replySync.ts` from the employee sponsors, outreach, and pipeline pages) eliminates manual reply tracking by checking the Gmail inbox directly over TLS (`imap.gmail.com:993`) using **`ImapFlow`**. It searches recent `INBOX` messages from the last 14 days (up to the latest 35 UIDs) and passes raw RFC822 MIME messages to **`mailparser`** (`simpleParser`) to extract `messageId`, `inReplyTo`, sender address, subject, timestamp, and plain-text body. `stripQuotedReply` removes quoted thread history (`On ... wrote:` and `>` blocks), `findMatchingSponsorForMessage` correlates each incoming reply back to an owned sponsor via known recipient emails or subject/company tokens, and `resolveStageLabel` inspects prior sent timestamps in `email_history` to automatically identify whether the company replied after the `Initial Email`, `Follow-up #1`, or `Follow-up #2`. Gemini (with `inferReplyFallback` keyword backup) then classifies the reply into `interested`, `ready_to_sponsor`, `declined`, or `follow_up`, updates the sponsor atomically via the `record_sponsor_response` RPC, clears `next_followup_at` when a terminal response arrives, and appends deduplicated summary notes. These statuses directly drive the 11-stage Kanban board in `app/pipeline/page.tsx` and `lib/pipeline.ts` (`Discovered`, `Shortlisted`, `Claim Requested`, `Approved / Assigned`, `Contacted`, `Follow-up`, `Interested`, `Meeting Scheduled`, `Negotiation`, `Successfully Closed`, `Declined / Lost`), where employees also schedule `next_followup_at` dates grouped into `Overdue`, `Due Today`, and `Upcoming` queues.

Finally, **Meeting Calendar, Real-Time Notifications, and Admin Analytics** tie the closing stages and oversight together. In `app/calendar/page.tsx`, `components/ScheduleMeetingModal.tsx`, and `lib/calendar.ts`, employees view Month, Week, and Day schedules and click dates to book online or in-person meetings alongside agendas and agreed sponsorship factors via `/api/meetings`; both `validateMeetingEligibility` in `services/meetingservice.js` and PostgreSQL trigger `enforce_meeting_eligibility_and_ownership` strictly block booking unless the sponsor's status is `interested` and the actor is the assigned owner or Admin, while `flag_meetings_on_sponsor_decline()` flags existing meetings with `needs_review = true` instead of deleting them if a sponsor later declines. Across every page, `components/NotificationsBell.tsx`, `app/notifications/page.tsx`, and `lib/notifications.ts` combine instant database triggers (`notify_on_approval_requests`, `notify_on_sponsor_changes`, `audit_and_notify_meetings`) with deduplicated reminder RPCs (`sync_activity_notifications`, `sync_upcoming_meeting_reminders`, and `sync_follow_up_reminders` checking overdue/due `next_followup_at` dates) to surface clickable alerts that route users directly to `/admin/approvals`, `/employee/sponsors`, `/employee/submit`, `/pipeline`, or `/calendar`. All live records — `profiles`, `sponsors`, `approval_requests`, `discovery_searches`, `discovery_shortlists`, `email_history`, `meetings`, and Admin-restricted `audit_logs` — feed into `app/admin/analytics/page.tsx`, `lib/adminAnalytics.ts`, and `components/AdminAnalyticsPanels.tsx`, giving Admins date-, employee-, and stage-filtered visibility into **Companies Sponsored Over Time** (tracked via `sponsors.sponsored_at`), the **Sponsored Companies Ledger** (recording `sponsorship_tier` / in-kind contributions through `update_sponsor_deal_details` with CSV export), **Status of Ongoing Sponsorships**, **Daily Email Limit & Follow-up Impact (`0/2`, `1/2`, `2/2`)**, Growth and Operations SVG charts, the 11-stage Deal Funnel, Industry Reply/Conversion Rates, Campaign Volume, Employee Assignment metrics, and the complete audit log feed.

---

**SponsorScout AI** — *Discover Smarter. Connect Better.*

Developed by Hasini and Sahithi.
