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

## 7. Run Locally

Requires **Node.js 18+** (or 20+) and a **Supabase** project with the migrations in `supabase/migrations/` applied.

### 1. Backend

Create `backend/.env` (git-ignored — never commit secrets):

```env
PORT=5000
SUPABASE_URL=https://YOUR-PROJECT.supabase.co
SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
TAVILY_API_KEY=YOUR_TAVILY_API_KEY
GEMINI_API_KEY=YOUR_GEMINI_API_KEY
HUNTER_API_KEY=YOUR_HUNTER_API_KEY

# Email dispatch & automatic reply sync
EMAIL_SENDING_ENABLED=true
RESEND_API_KEY=YOUR_RESEND_API_KEY
RESEND_FROM_EMAIL=onboarding@resend.dev
GMAIL_USER=your-gmail@gmail.com
GMAIL_APP_PASSWORD=xxxx xxxx xxxx xxxx
```

```bash
cd backend
npm install
npm start
```

The backend API runs at **http://localhost:5000**.

### 2. Frontend

Create `frontend/.env.local` (git-ignored — never commit secrets):

```env
NEXT_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
NEXT_PUBLIC_API_URL=http://localhost:5000
```

```bash
cd frontend
npm install
npm run dev
```

The frontend runs at **http://localhost:3000**. Start the backend first so discovery, contact lookup, AI email generation, dispatch, and reply sync requests succeed.

---

## 8. Deployment

- **Backend (Render):** Root directory `backend`, build `npm install`, start `npm start`. Configure `PORT`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `TAVILY_API_KEY`, `GEMINI_API_KEY`, `HUNTER_API_KEY`, `EMAIL_SENDING_ENABLED`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `GMAIL_USER`, and `GMAIL_APP_PASSWORD`. *(Note: Render's free tier spins down when idle, so the first request after inactivity may take up to a minute.)*
- **Frontend (Vercel):** Set **Root Directory** to `frontend` (uses `frontend/vercel.json` with `outputDirectory: ".next"`). Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `NEXT_PUBLIC_API_URL` (your Render URL without a trailing slash, e.g. `https://sponsorscout-vk1c.onrender.com`). Redeploy without build cache after changing `NEXT_PUBLIC_*` variables.
- **Supabase Auth URL Configuration:** Set **Site URL** to `https://sponsor-scout-nine.vercel.app` and add `https://sponsor-scout-nine.vercel.app/**` (plus `http://localhost:3000/**` for local dev) under **Redirect URLs**.

---

## 9. Common Problems & Security Notes

| Message / Issue | Cause and Fix |
| :--- | :--- |
| `permission denied for table audit_logs` | Run `supabase/migrations/202612140001_fix_audit_logs_and_analytics_permissions.sql` in Supabase SQL Editor. |
| `404` on `sync_activity_notifications` / `sync_upcoming_meeting_reminders` or missing tables | Run `202612100006`, `202612110001`, and `202612220001` in order in Supabase SQL Editor (then reload PostgREST schema cache). |
| `403 Forbidden` inserting into `discovery_searches` | Run `supabase/migrations/202612100004_discovery_history_and_shortlists.sql` to grant `authenticated` privileges and RLS policies. |
| `Email sending is currently disabled` | Set `EMAIL_SENDING_ENABLED=true` in `backend/.env` (or Render env vars) and restart the backend. |
| Resend error: `You can only send testing emails to your own email address` | Verify a custom domain at `resend.com/domains` and update `RESEND_FROM_EMAIL`, or configure `GMAIL_USER` + `GMAIL_APP_PASSWORD` to send via Gmail SMTP. |
| Hunter returns `429` (`0` searches remaining) | Free Hunter keys allow 50 searches/month; Tavily fallback handles contact lookup automatically until the quota resets or another key is configured. |
| Vercel error: `Output Directory "Default" was not found` | Ensure Vercel **Root Directory** is `frontend` and `frontend/vercel.json` is present (`"outputDirectory": ".next"`). |

**Security:** `.env` and `.env.local` files are git-ignored — never commit API keys or `service_role` credentials. All database mutations from client and backend services execute through user-scoped Supabase JWTs and PostgreSQL RLS/trigger safeguards.

---

**SponsorScout AI** — *Discover Smarter. Connect Better.*
