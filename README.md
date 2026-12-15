# FoundryReady (FR) — Advanced Manufacturing Training Programs

> **Trained today. Ready to start.**

Application and admissions platform for FoundryReady training programs: no-cost, hands-on, non-degree training funded by government and industry, starting with the
**ASU-TSMC Foundations for Equipment Technician Program** ($0 · 192+ hands-on hours · a guaranteed
TSMC Arizona interview upon successful completion of ASU & TSMC program milestones).

Built with Next.js 15 (App Router, Server Actions), Tailwind CSS 4, Framer Motion, Supabase (Auth, Postgres + RLS, Storage) and Resend.

---

## What it does

**Admissions journey** (every step is visible to the applicant in their portal and sends an email):

1. A prospective learner arrives from ASU's **Get Started Today** button → `/apply/asu-tsmc`
2. Signs in with **any email address** (Gmail, Yahoo, iCloud, Outlook, etc.) using a password or a one-time sign-in link (Google, Facebook and Apple buttons were removed from the sign-in pages)
3. Completes the application, following the *ET Program Admissions Process* deck:
   - **About you**: name, phone (email comes from the account)
   - **Eligibility**: 18+ by the end of the program; currently authorized to work in the U.S.; will require visa sponsorship in the future; years of professional work experience (0–5, 6–10, 10+)
   - **Education**: highest level completed (no HS diploma/GED, HS diploma/GED, associate, bachelor's, master's or higher), plus the degree name for associate's or higher; completed a STEM bachelor's or higher, and currently enrolled in one (each Yes/No/Unsure; if enrolled, the program name)
   - **Role & pay** (programs that define it in `src/lib/application-questions.ts`, e.g. ASU-TSMC): interest in the TSMC Arizona Equipment Technician role, cleanroom/bunny-suit willingness (Yes/No/Unsure), shift availability, acceptance of the anticipated $25–$30/hr pay range. These answers are informational and never filter applicants
   - **Resume upload** and a required **application acknowledgement** checkbox (six certification statements, timestamped as `acknowledged_at`)
   - Admissions sees all answers on the application page, with a warning for eligibility answers to review (under 18, not work-authorized, needs sponsorship, no diploma/GED). They're also in the CSV export
4. Admissions screens it in the **queue** (table or kanban) and moves it through the workflow
5. Passing applicants get the **TestGorilla** assessment link by email, plus automatic reminders (day 3 and day 7) and a manual "send reminder" button
   - As soon as they've applied (and while admissions screens their application), applicants get the **Practice Lab** (`/portal/practice`) as their next step. It has four practice assessments they can repeat as often as they like, each attempt different:
     - **Cognitive ability** (18 questions): numerical reasoning (percentages, ratios, fractions, costs, efficiency, tables and charts), problem solving and logic (sequences, deduction, rule-based compliance, ordering), and attention to detail. Every question is generated with new values
     - **Situational judgment** (10 of 24 fab scenarios): safety, quality and integrity, teamwork, communication, reliability, learning. Responses are scored 0 to 3, with explanations
     - **Hand tools** (12 questions from 30 illustrated tools): name the tool, spot the tool, and pick the right tool for the job, plus a tool library with a "hide names" self-quiz
     - **Typing speed**: fab-themed passages, live WPM and accuracy
     Recently seen tools and scenarios are used last, results are private to the applicant, and each attempt ends with a full answer review
6. Admissions records the result verified by TSMC Arizona
7. The applicant is emailed next steps
8. **Enrollment** (one step, one page): they rank their **top 3 cohorts** (dates, times, locations, **live seats left**) and are registered in the highest-ranked cohort with a free seat, or **waitlisted** and auto-promoted when a seat opens
9. Right after submitting their choices they **e-sign the program agreements** on the same page (typed name + drawn signature → signed PDF with timestamp/IP/document fingerprint). Waitlisted applicants can sign too, so a promotion goes straight to final confirmation. Signatures are program-wide and carry over if they change cohort
10. The application shows as **Ready to confirm** on the admin dashboard; admissions reviews it and **confirms the enrollment** (individually or in bulk from the queue), which sends the **final confirmation** (with a calendar invite)
11. When the trainee finishes, admissions records **successful program completion** (date + credentials earned)
12. Once they accept an offer, admissions records the **hire** (employer, job title, start date). The trainee and partner employers both see these outcomes, and each one sends a congratulations email

**Status flow:** `screening → exam_invited → exam_passed → cohort_selection → cohort_registered | waitlisted → agreements_pending → agreements_submitted → confirmed → completed → hired` (plus `not_selected`, `exam_failed`, `withdrawn`). Admissions steps, in order:
1. **Screening.** New applications land here automatically; the applicant still gets "application received". Screening runs in order:
   1. **Schedule video call to verify information**: emails a scheduling link (default set on the program as the *verification call scheduling link*).
   2. **Verified: send employer application & TestGorilla links**: after the call, one click passes screening and sends one email with both the employer's (e.g. TSMC Arizona) application link (program default: *employer application link*) and the TestGorilla assessment link (program default: *exam link*). The application moves to *Assessment invited*. Applications verified under the old three-step flow show **Pass screening & send assessment** to finish.
   **Not selected** is available at any point. The checklist on the application page shows which steps are done.

   **Screening hold.** While an application is submitted or in screening, the applicant's portal shows only the application they submitted (read-only), their messages with admissions (read and reply) and the Practice Lab. Every other section (assessment, enrollment, applying to another program, withdrawing) opens once admissions passes screening. Once admissions sends the verification call invite, the portal home and the application page show the progress tracker at Screening with a **Take action** button that opens the scheduling link. Every link admissions sends (verification call scheduling, employer application, TestGorilla assessment) is emailed and also shown on the applicant's application page under **Your links from admissions**, during screening too, until they reach enrollment. Enforced in the pages and in the database (`applicant_on_screening_hold()`, `applicant_withdraw`, `submit_application`).
2. **Assessment.** Record passed / not passed, or send a reminder.
3. **Acceptance.** A passed assessment waits for **Accept into program & open enrollment**, which emails the applicant to enroll.
4. **Enrollment decision.** The applicant ranks up to 3 cohorts and signs agreements; they hold a seat in their highest choice with space. Admissions sees the choices with live seats, can **move** them to any other cohort in their list, and **accepts** them into the held cohort once agreements are signed (this confirms enrollment).
5. **Reset to start of application process** (any stage before completion) removes the application and emails the applicant to fill in the application form again. Any seat is released to the waitlist, and the old application (timeline, choices, signatures, messages) is kept as a snapshot in the audit log (`application.reset`). **Remove application** withdraws it instead (the applicant sees "Withdrawn").

6. **In program.** Confirmed trainees get an **In program** tab: their cohort (dates, times, location with directions), program resources (files or links added under Admin → Programs → *program* → Program resources, for the whole program or one cohort; files are private and only visible to that program's trainees), and **Leave the program**, which asks for one or more reasons. Reasons show on the admin application page and in the timeline.

7. **Cohort hub** (Admin → Cohorts → *cohort*). Program admins see:
   - **Cohort at a glance**: the cohort's phase and progress, currently enrolled, awaiting confirmation, waitlist, seats left, left the program (with a tally of leave reasons), retention %, completed and hired.
   - **Instructors**: assign instructors from the **instructor directory** (Admin → Instructors), with their role in this cohort. Enrolled trainees see them on the In program tab.
   - **Message this cohort**: email everyone in the cohort, either *enrolled trainees* or *enrolled + awaiting confirmation*. Each announcement is kept with its recipient count, shown on the trainees' In program tab, and written to the audit log (`cohort.announcement.send`). Row-level security limits instructors and announcements to people placed in that cohort.

8. **Instructor directory** (Admin → Instructors). Each instructor is added once (name, title, email, phone, short bio) and assigned to any number of cohorts across programs. Each card shows their current and past cohorts and programs. Inactive instructors keep their history but can't be assigned to new cohorts.

9. **Email templates** (Admin → Email templates). Program admins edit the subject, heading, text and button label of every applicant email, with placeholders such as `{{first_name}}`, `{{program_name}}`, `{{scheduling_link}}`, `{{employer_application_link}}`, `{{assessment_link}}` and `{{cohort_details}}`; a paragraph whose placeholder is empty for an applicant is left out. Customized wording is stored in `email_templates`; "Restore default wording" deletes it. The links those emails send (verification scheduling, employer application, TestGorilla) are set on each program's page and pre-filled whenever admissions sends that step.

10. **Cohort tracking** (`/cohorts`, role **Cohort manager**; program admins also have access). IT grants the role on Users & roles and picks the programs; the manager sees every cohort in those programs.
   - **Grades:** each cohort has its own module list; one score (0–100) per student per module in a spreadsheet-style grid (Enter moves down). Overall grade = average of graded modules.
   - **Attendance:** sessions are created from the cohort's dates and meeting days (add make-up days, cancel holidays). Mark Present / Late / Absent / Excused (everyone starts Present). Attendance % = (present + late) ÷ (present + late + absent); excused sessions don't count.
   - **At risk:** grade below 70% or attendance below 90% is highlighted on the roster, grade grid, attendance sheet and student page.
   - **Email:** the whole cohort (also saved as an announcement), at-risk students only, or students selected on the roster.
   - **Visibility:** trainees see their own grades and attendance on the In program tab; partner employers see full detail (module scores + attendance) on a consenting trainee's candidate page; program admins see and edit everything. Enforced by RLS (`manages_cohort()`), with per-student totals from `tracking_student_stats()`.
   - **Lateness trends:** a weekly late/absent chart per trainee (student portal, cohort manager student page, employer candidate page) and per cohort (roster tab, instructor cohort page), with an arrow when a trainee has been late more or less often in their last 10 sessions.

11. **QR class check-in** (role **Instructor**, `/teach`). A program admin opens Admin → Instructors and clicks **Give sign-in access**: an instructor who already has an account is linked at once; otherwise they're emailed an invite and linked when they register with that email. Instructors see only the cohorts they're assigned to, and can take and fix attendance only on the day of the session (no grades, no emailing students).
   - **In class:** Today → **Start check-in** opens a full-screen QR (`/sessions/[id]/screen`) for the projector. The QR and a 6-character code change every 30 seconds (codes are accepted for about 90 seconds), so a photo sent to someone at home stops working. Trainees scan with their phone camera, sign in if asked, and are checked in; the portal also shows a "Class check-in is open" card for typing the code.
   - **Late** is counted from when the instructor opens check-in (per program: Late after N minutes, closes after M minutes; +5 minutes and Close buttons on the session page). **Mark the rest Absent** ends check-in and records everyone who didn't check in.
   - **"We missed you today" email** goes to each trainee marked Absent that way (on by default per program, can be turned off for a session).
   - **Location check (optional, per program):** when on, the trainee's phone location is compared with the training site's position (Admin → Training locations → Check-in area, or the instructor's position when starting). Check-ins outside the area, without a location, or from a phone already used by another trainee that session are **flagged**; they count as Present until a cohort manager marks them "Looks fine" or Absent on the session page.
   - Enforced in the database: `checkin_open`, `trainee_check_in`, `session_mark_rest_absent`, `ensure_today_session` (SECURITY DEFINER, checking `teaches_cohort()` / `manages_cohort()`), plus same-day RLS on `session_attendance` for instructors.

Applicants can withdraw at any stage up to confirmed; completion and hire can each be undone by admissions if recorded by mistake.
The rules are enforced in the database (`public.transition_allowed`) and mirrored in `src/lib/workflow.ts`.

### User types

| Role | Area | Can |
|---|---|---|
| **Applicant** | `/portal` | Practice Lab (cognitive ability, situational judgment, hand tools, typing), apply, track status (through completion and hire), open the assessment, rank cohorts, e-sign, message admissions, change cohort or withdraw, permanently delete their account (Account settings) |
| **Employer partner** (e.g. TSMC Arizona) | `/employer` | Cohort calendar for partnered programs (where and when trainees learn, how many are admitted/confirmed, graduation dates). Program outcomes (completed, hired by whom) for consenting candidates. See **only the fields the program allows**, and only for applicants who consented, for programs their organization partners on. Pipeline dashboard, shortlist, interview-interest and assessment-result notes to admissions, CSV export. |
| **Program admin** (admissions manager) | `/admin` | Analytics (incl. graduates, hires, placement rate), queue with filters and bulk actions, CSV export, full workflow including recording program completion and hires, cohorts and waitlists, programs, agreements, employer-visibility policy, messaging and internal notes |
| **Cohort manager** | `/cohorts` | Grades, attendance, at-risk lists, flagged check-in review and emails for every cohort in their programs |
| **Instructor** | `/teach` | Today's classes, QR check-in, same-day attendance for the cohorts they teach, attendance and lateness by trainee |
| **IT admin** | `/admin` | Read-only cohort calendar; users and roles, employer orgs, audit log, email log, integrations and settings; read-only admissions |
| **Web developer** | `/admin` | Site content CMS (landing copy, FAQs, stats, banners), feature flags, system health. **No access to applicant data.** |

**Deactivating or deleting a user** (IT admin → Users & roles; the user's email must be typed to confirm) removes everything tied to them: their uploaded and generated files (resumes, signatures, signed agreement PDFs), applications with their cohort choices, seats, signatures, messages, employer shortlist entries and notes, grades and attendance, email history, practice results, pending invitations and cohort-manager programs (a freed seat promotes the waitlist). Files are deleted first, through the Storage API with the IT admin's own session, so nothing is left behind if a step fails. **Deactivate** also signs the user out, blocks sign-in, removes their roles and blanks their name and phone, but keeps the empty login so it can be reactivated (as a plain applicant account). **Delete** removes the login too. An applicant's own activity log is removed; a staff member's actions on other records stay on the audit trail, without their name once deleted. If storage still holds files from accounts that no longer exist, the Users page offers **Delete leftover files**. Shared logic: `purge_user_data()`.

Access is enforced twice: route guards (`src/middleware.ts` + `src/lib/rbac.ts`) and Postgres RLS / SECURITY DEFINER RPCs that check the caller's role.

**Extras included:** an interactive cohort calendar (year timeline by location, month calendar of class days, grid; hover previews and a detail panel tailored to each role), waitlist with auto-promotion, admin analytics (funnel, stage mix, sources, education, visa, cohort fill, 60-day trend), applicant–admin messaging with internal notes, a multi-program catalog, an audit log of sign-ins, record/file views, exports and role changes, and feature flags.

---

## Project layout

```
src/app/
  page.tsx                       FoundryReady home
  programs/[slug]/               Program landing (hero video, curriculum, formats, cohorts, FAQ)
  apply/[slug]/route.ts          Partner entry link → register/apply (keeps UTM)
  (auth)/login|register|…        Auth pages
  auth/callback|after|signout    OAuth/magic-link callback, role-based landing
  portal/                        Applicant portal
  admin/                         Admin, IT and web developer console
  employer/                      Employer partner portal
  api/files                      Short-lived signed file links (storage RLS decides access)
  api/cron/reminders             Daily assessment reminders
src/lib/                         workflow, rbac, session, email, notify, pdf, ics, audit, validation
supabase/migrations/             Schema, functions, RLS, storage
supabase/seed.sql                Program, cohorts, agreements, TSMC Arizona partner, flags
scripts/create-demo-users.sql    One demo login per role
tests/unit                       Vitest
tests/e2e                        Playwright happy path (needs a reachable Supabase project)
```

---

## Setup

### 1. Supabase

A project named **talent-vault-training** (ref `oyyksxbizrzmzdtwlucn`, us-west-1) has already been created. The migrations, seed data and demo users are already applied.

For a fresh project, run these in order in the SQL editor (or use `supabase db push`):

1. `supabase/migrations/*.sql`, in filename order
2. `supabase/seed.sql`
3. `scripts/create-demo-users.sql`, after replacing `__DEMO_PASSWORD__`

**Authentication settings** (Dashboard → Authentication):

- **URL Configuration:** set the Site URL to your domain, and add `https://<domain>/auth/callback` (plus `http://localhost:3000/auth/callback`) to the redirect URLs.
- **Providers:**
  - **Google** (Gmail): create an OAuth client in Google Cloud Console. The redirect URI is `https://oyyksxbizrzmzdtwlucn.supabase.co/auth/v1/callback`.
  - **Facebook**: create a Meta app with Facebook Login, using the same redirect URI.
  - **Apple** (iCloud): needs a Services ID, a key and your Team ID from the Apple Developer account.
  - **Yahoo / Outlook / any other email**: works out of the box with email + password or magic link. Supabase has no Yahoo OAuth provider.
- **Passwords:** turn on **Leaked Password Protection**. The Supabase security advisor flags it.
- **Email confirmation** is on by default. Keep it on in production. For automated E2E runs, turn it off or confirm test users with SQL.
- For production email volume, configure custom SMTP under Auth → SMTP. Resend works well here.

**Branded authentication emails** (Dashboard → Authentication → Emails → Templates). Supabase sends these, not the app. Paste each file's HTML into the matching template and set the subject:

| Template | File | Subject |
|---|---|---|
| Confirm signup | `supabase/templates/confirm-signup.html` | Confirm your email to finish joining FoundryReady |
| Magic link | `supabase/templates/magic-link.html` | Your FoundryReady sign-in link |
| Reset password | `supabase/templates/reset-password.html` | Reset your FoundryReady password |
| Change email address | `supabase/templates/change-email.html` | Confirm your new FoundryReady email address |
| Invite user | `supabase/templates/invite-user.html` | You're invited to FoundryReady |
| Reauthentication | `supabase/templates/reauthentication.html` | Your FoundryReady verification code |

Every link in these templates goes to `{{ .SiteURL }}/auth/confirm?token_hash=…`, which checks the token on the server. That makes links work in any browser (e.g. requested in Chrome, opened from Outlook in Edge), which the default `{{ .ConfirmationURL }}` code exchange can't do. The page asks the person to press a button first, so email scanners such as Outlook Safe Links can't use up the one-time link. **After changing the templates, paste each file into Supabase → Authentication → Emails → Templates**, and make sure the Site URL is `https://foundryready.org`.

The templates share one layout generated by `scripts/build-email-templates.py` (edit copy there, then run it). Their logo
and banner images are served from `public/email/` at `https://foundryready.org/email/…`, so they appear once the site is
live on that domain; `scripts/render-email-images.mjs` re-renders them.

To change the sender from "Supabase Auth" to "FoundryReady Admissions", and to remove the "powered by Supabase" footer, set up **custom SMTP** under Authentication → Emails → SMTP Settings. Resend works: host `smtp.resend.com`, port 465, user `resend`, password = your Resend API key, sender `admissions@<your verified domain>`, sender name `FoundryReady Admissions`. Custom SMTP also lifts Supabase's low default sending limit.

### 2. Environment

Copy `.env.example` to `.env.local` and fill it in:

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Project URL and publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server only.** Used by the reminder cron, and to email waitlist promotions triggered by an applicant withdrawing |
| `NEXT_PUBLIC_SITE_URL` | Public URL, used in email links |
| `RESEND_API_KEY`, `EMAIL_FROM` | Transactional email. The default sender is `FoundryReady Admissions <admissions@foundryready.org>`: register `foundryready.org` and verify it in Resend, or set `EMAIL_FROM` to another verified address. Without a key, emails are logged as `simulated` in **Admin → Email log** |
| `CRON_SECRET` | Protects `/api/cron/reminders` |
| `NEXT_PUBLIC_HERO_CLIPS` | Optional comma-separated hero video URLs |

### 3. Run

```bash
npm install
npm run dev          # http://localhost:3000
npm run lint && npm run typecheck && npm test
npm run build
```

### 4. Deploy (Vercel)

1. Import the repo and add the env vars above.
2. `vercel.json` schedules `/api/cron/reminders` daily at 16:00 UTC (9 AM Arizona). Vercel sends `CRON_SECRET` as a Bearer token.
3. Every push to the production branch deploys automatically. If a push ever doesn't show up under **Deployments**, Vercel missed the GitHub notification: use **Create Deployment** with the branch or commit SHA. Don't use **Redeploy** on an older deployment, which rebuilds that older commit.

### 5. Connect ASU's "Get Started Today" button

Ask ASU Engineering Online to point the button on
<https://asuengineeringonline.com/tsmc-foundations-equipment-technician-program> to:

```
https://<your-domain>/apply/asu-tsmc?utm_source=asu&utm_medium=referral&utm_campaign=tsmc-foundations
```

New visitors land on account creation and go straight into the application after signing in. Signed-in visitors go directly to the application. The source shows up in admin analytics.

---

## Media library

Site photos (featured program, program pages, catalog) come from **Admin → Media library** (IT admins and web
developers): upload real program photos (public `site-media` bucket, `site_media` table), hide or delete any image.
Program photos show first, then eight generated cleanroom and sub-fab images; they rotate on each visit. A program's own
"Hero image URL" still takes priority on its pages.

## Custom domain (foundryready.org)

In production the site treats `foundryready.org` as its home: requests to the temporary `*.vercel.app` production
address are redirected there (path kept), and email links use it even if `NEXT_PUBLIC_SITE_URL` still points at
vercel.app. Preview deployments are unaffected. Set `CANONICAL_HOST` to use a different domain, or `CANONICAL_HOST=off`
to disable the redirect.

Supabase must also know the domain, or sign-in emails and Google sign-in fall back to the old address:
Authentication → URL Configuration → **Site URL** `https://foundryready.org`, and **Redirect URLs**
`https://foundryready.org/**` and `https://www.foundryready.org/**`.

## Adding a program (e.g. ASU-Amkor, ASU-Intel)

Every partnership is its own row in `programs`, with its own landing page at `/programs/<slug>`, apply link at
`/apply/<slug>`, cohorts, agreements, assessment link and employer-visibility policy. No code changes are needed:

1. **Admin → Programs → New program.** Set the slug (e.g. `asu-amkor`), names, the **academic partner** and
   **employer partner**, industry and career role. Leave landing-page copy blank to get generic wording built from
   those names, or fill in the hero headline, outcome line (e.g. "A guaranteed Amkor interview"), who-should-apply
   list and skills keywords.
2. Add topics, formats, FAQs and stats under **Advanced content (JSON)**, using the ASU-TSMC program as a template.
3. Add agreement templates and cohorts for the program, and link the employer org under partner employers.
4. Tick **Accepting applications** to list it, and **Feature on the home page** to make it the featured program.
   Unticked programs still appear in the catalog as "Coming soon".
5. Give the partner their entry link: `https://<site>/apply/<slug>?utm_source=<partner>`.

Emails, the application form (visa and consent questions) and the applicant portal name the program's own employer
partner automatically.

## Demo accounts

These accounts exist in the Supabase project. They kept their original `@talent-vault.org` login emails after the FoundryReady rebrand. **The password is not stored in the repo.** Your Claude session shared it with you; rotate it, or delete these users, before launch.

| Email | Role |
|---|---|
| `applicant.demo@talent-vault.org` | Applicant |
| `admissions.demo@talent-vault.org` | Program admin |
| `it.demo@talent-vault.org` | IT admin |
| `webdev.demo@talent-vault.org` | Web developer |
| `employer.demo@talent-vault.org` | Employer partner (TSMC Arizona) |

---

## Content to confirm before launch

These values are **seeded placeholders**. Program admins can edit them in the admin console:

- **Training locations**: Admin → Training locations (name + address, managed once; cohorts pick one from a dropdown). The seeded campuses are examples; locations are "spread across the Phoenix metro".
- **Cohort dates, times and capacities**: Admin → Cohorts. Program admins can also delete a cohort there (affected applicants are emailed and sent back to cohort selection).
- **Agreement text**: Admin → Programs → ASU-TSMC → Program agreements. Each agreement is marked `PLACEHOLDER`. Editing the text creates a new version.
- **TestGorilla link**: Admin → Programs (default link), or per applicant when sending the invite.
- **Curriculum topic names**: the published topics include electronics, sensors, pneumatics, vacuum systems and safety. The other three names are best guesses, editable under Admin → Site content.
- **Employer-visible fields**: Admin → Programs (checklist).
- ASU and TSMC are mentioned only as text ("in partnership with"). Add official logos only with written brand approval.

## Media

The hero clips and section images were generated with Higgsfield and are served from its CDN (`src/lib/media.ts`). To self-host them:

1. Download them into `public/media/`.
2. Set `NEXT_PUBLIC_HERO_CLIPS=/media/hero-1.mp4,/media/hero-2.mp4,…` and update the `IMAGES` entries.

## Testing

- `npm test` runs the Vitest unit tests: workflow transitions, RBAC matrix, validation, CSV and ICS.
- `npm run test:e2e` runs the Playwright happy path across applicant, admin and employer. It needs `E2E_BASE_URL`, `E2E_DEMO_PASSWORD` and a reachable Supabase project.
- Database behavior was verified with SQL impersonation tests. They cover:
  - cohort rank fallback, waitlisting and promotion
  - no overbooking
  - applicant isolation
  - the employer field policy and consent filter
  - that web developers can't read applications
  - that IT admins can't change status
  - applicant self-deletion: wrong email and staff accounts are refused; a confirmed applicant's seat goes to the waitlist; all their rows and their login are removed
  - training locations: cohorts copy the chosen location, edits sync to every cohort there, and a location in use can't be deleted
  - cohort calendar: program and IT admins see every cohort with waitlist numbers, employers see only their partnered programs without waitlist details, and web developers and applicants are refused
  - program outcomes: only program admins record completion/hire, completion must come before hire, graduates can't withdraw, the applicant and consenting candidates' partner employers see the outcome, and undo steps back one stage
  - enrollment: applicants can sign while waitlisted, a promotion with agreements already signed goes straight to awaiting final confirmation, and signatures carry over when changing cohort
  - cohort deletion: program admins only; registered applicants and anyone waitlisted only there go back to cohort selection, and people still on another waitlist stay there

## Security notes

- Every table has RLS. Clients can't write workflow state directly: all transitions go through role-checked SECURITY DEFINER RPCs that record `application_events`.
- Files live in a private bucket under per-user folders. Downloads use 60-second signed URLs that storage RLS authorizes.
- Staff and employer views of applicant records, file access and exports are written to `audit_log`.
- CSV exports neutralize spreadsheet formulas.
