import Link from "next/link";
import { RichText } from "@/components/ui/RichText";
import { CheckInFlow } from "@/components/checkin/CheckInFlow";
import { ProgressCard, type ModuleScore } from "@/components/tracking/ProgressCard";
import { statsByStudent } from "@/lib/tracking-data";
import { todayInArizona } from "@/lib/schedule";
import { statsFromCounts, type DayMark, type StudentStats } from "@/lib/tracking";
import { answerRows } from "@/lib/application-questions";
import { notFound } from "next/navigation";
import { ArrowLeft, Check, Download, ExternalLink, FileSignature, PartyPopper } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { requireSession } from "@/lib/session";
import { StatusTracker } from "@/components/portal/StatusTracker";
import { Timeline, type TimelineEvent } from "@/components/portal/Timeline";
import { CohortPicker } from "@/components/portal/CohortPicker";
import { MarkExamComplete } from "@/components/portal/ExamActions";
import { SignaturePad } from "@/components/portal/SignaturePad";
import { MessageThread, type Message } from "@/components/portal/MessageThread";
import { CohortDetails } from "@/components/program/CohortCard";
import { OutcomeCard } from "@/components/portal/OutcomeCard";
import { InProgram, type CohortAnnouncement, type CohortInstructor, type ProgramResource } from "@/components/portal/InProgram";
import { StepCompleteDialog } from "@/components/portal/StepCompleteDialog";
import { PracticePromo } from "@/components/practice/PracticePromo";
import { ActionForm, SubmitButton } from "@/components/ui/forms";
import { Alert, Badge, ButtonLink, buttonClass, Card, Input, Label, Textarea } from "@/components/ui";
import { changeCohort, sendApplicantMessage, signAgreement, withdrawApplication } from "@/app/portal/actions";
import type { CohortAvailability } from "@/lib/data";
import {
  EDUCATION_LABEL,
  STATUS_LABEL,
  STATUS_TONE,
  VISA_LABEL,
  applicantNextAction,
  canWithdraw,
  canChangeCohort,
  isTrainee,
  PRE_ASSESSMENT_STATUSES,
  isScreeningHold,
  type Status,
} from "@/lib/workflow";
import { cn, formatDate, formatDateTime } from "@/lib/utils";

export const metadata = { title: "Application" };

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "exam", label: "Assessment" },
  { key: "enrollment", label: "Enrollment" },
  { key: "program", label: "In program" },
  { key: "messages", label: "Messages" },
  { key: "details", label: "My application" },
] as const;

/** Statuses where the links admissions sent (verification call, employer application, assessment) are still useful. */
const LINK_STATUSES: readonly Status[] = ["submitted", "screening", "screening_passed", "exam_invited", "exam_passed"];

/** The only sections open while the application is in screening. */
const HOLD_TABS: ReadonlyArray<(typeof TABS)[number]["key"]> = ["details", "messages"];

export default async function ApplicationPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; submitted?: string; chosen?: string; done?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const session = await requireSession(`/portal/applications/${id}`);
  const supabase = await createClient();

  const { data: app } = await supabase
    .from("applications")
    .select("*, programs(id, slug, name, short_name, employer_partner)")
    .eq("id", id)
    .eq("user_id", session.userId)
    .maybeSingle();
  if (!app) notFound();

  const status = app.status as Status;
  const program = Array.isArray(app.programs) ? app.programs[0] : app.programs;
  // Cohorts and agreements used to be separate tabs; old links (emails) land on Enrollment.
  const requested = sp.tab === "cohorts" || sp.tab === "agreements" ? "enrollment" : sp.tab;
  // In screening the applicant sees only the application they submitted and admissions' messages (read and reply).
  const hold = isScreeningHold(status);
  const visibleTabs = TABS.filter((t) => (hold ? HOLD_TABS.includes(t.key) : t.key !== "program" || isTrainee(status)));
  const tab = visibleTabs.some((t) => t.key === requested) ? requested! : hold ? "details" : "overview";

  const [{ data: events }, { data: messages }, { data: enrollments }, { data: prefs }, { data: templates }, { data: signatures }, cohortsRes] =
    await Promise.all([
      supabase.from("application_events").select("id, to_status, note, created_at").eq("application_id", id).order("created_at"),
      supabase.from("messages").select("id, body, internal, created_at, sender_id").eq("application_id", id).order("created_at"),
      supabase.from("cohort_enrollments").select("cohort_id, status, waitlist_position").eq("application_id", id),
      supabase.from("cohort_preferences").select("cohort_id, rank").eq("application_id", id).order("rank"),
      supabase.from("agreement_templates").select("id, title, body, version, required, sort").eq("program_id", program!.id).eq("active", true).order("sort"),
      supabase.from("agreement_signatures").select("template_id, template_version, typed_name, signed_at, pdf_path").eq("application_id", id),
      supabase.rpc("cohort_availability", { p_program: program!.id }),
    ]);
  const cohorts = ((cohortsRes.data ?? []) as CohortAvailability[]).filter((c) => c.status === "open");
  const cohortById = Object.fromEntries(((cohortsRes.data ?? []) as CohortAvailability[]).map((c) => [c.cohort_id, c]));
  const assigned = app.assigned_cohort_id ? cohortById[app.assigned_cohort_id] : null;
  const baseNext = applicantNextAction(status);
  // Screening steps: book the verification call, then complete the employer's application.
  const next =
    status === "screening" && app.verified_at && app.employer_application_url
      ? {
          ...baseNext,
          title: `Complete your ${program?.employer_partner ?? "employer"} application`,
          body: `Your information has been verified. Please complete the ${program?.employer_partner ?? "employer"} application; admissions will then send your online assessment. Meanwhile, keep practicing in the Practice Lab.`,
          href: app.employer_application_url as string,
          cta: "Start the application",
          external: true,
        }
      : status === "screening" && app.verification_invited_at && app.verification_url
        ? {
            ...baseNext,
            title: "Schedule your verification call",
            body: "Book a short video call so admissions can verify the information in your application. Have a photo ID and proof of education (diploma, GED certificate or transcript) ready.",
            href: app.verification_url as string,
            cta: "Schedule my call",
            external: true,
          }
        : { ...baseNext, external: false };
  // Every link admissions has sent, kept in the portal (not only in email) until the applicant reaches enrollment.
  const sentLinks: Array<{ key: string; title: string; body: string; href: string; cta: string; sentAt: string | null }> = [];
  if (LINK_STATUSES.includes(status)) {
    if (app.verification_url && app.verification_invited_at && !app.verified_at)
      sentLinks.push({
        key: "verification",
        title: "Schedule your verification call",
        body: "Book a short video call so admissions can verify your information. Have a photo ID and proof of education ready.",
        href: app.verification_url,
        cta: "Schedule my call",
        sentAt: app.verification_invited_at,
      });
    if (app.employer_application_url && app.employer_application_sent_at)
      sentLinks.push({
        key: "employer",
        title: `${program?.employer_partner ?? "Employer"} application`,
        body: `A separate application with ${program?.employer_partner ?? "the employer partner"}. Please complete it.`,
        href: app.employer_application_url,
        cta: "Open the application",
        sentAt: app.employer_application_sent_at,
      });
    if (app.exam_url && status === "exam_invited")
      sentLinks.push({
        key: "assessment",
        title: "TestGorilla assessment",
        body: "Take it in one sitting in a quiet place, then mark it complete on the Assessment tab.",
        href: app.exam_url,
        cta: "Open my assessment",
        sentAt: app.exam_invited_at,
      });
  }
  // Why they weren't selected: shown here (signed in) and never in email.
  const decisionReason =
    status === "not_selected" ? [...((events ?? []) as Array<{ to_status: string; note: string | null }>)].reverse().find((e) => e.to_status === "not_selected")?.note ?? null : null;
  const hasSeat = (enrollments ?? []).some((e) => e.status === "registered");
  // In program: resources for this program (RLS shows only the trainee's own cohort's, plus program-wide ones).
  let resources: ProgramResource[] = [];
  let instructors: CohortInstructor[] = [];
  let announcements: CohortAnnouncement[] = [];
  let progress: { stats: StudentStats | null; modules: ModuleScore[]; marks: DayMark[] } | null = null;
  // Class check-in open right now for this trainee's cohort (backup to scanning the QR code).
  const { data: openCheckin } = status === "confirmed" ? await supabase.rpc("trainee_open_checkin") : { data: null };
  const checkinOpen = openCheckin as { window: string; require_location: boolean; checked_in: boolean } | null;
  if (tab === "program" && isTrainee(status)) {
    const { data: rows } = await supabase
      .from("program_resources")
      .select("id, title, description, url, file_path, file_name, cohort_id, created_at")
      .eq("program_id", program!.id)
      .order("sort")
      .order("created_at", { ascending: false });
    const files = (rows ?? []).filter((r) => r.file_path).map((r) => r.file_path as string);
    const { data: signed } = files.length ? await supabase.storage.from("program-resources").createSignedUrls(files, 3600) : { data: [] };
    const urlFor = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
    resources = (rows ?? []).map((r) => ({ ...r, href: r.url ?? (r.file_path ? urlFor.get(r.file_path) ?? null : null) }));
    // Cohort hub: RLS limits these to the trainee's own cohort.
    if (app.assigned_cohort_id) {
      const [{ data: ins }, { data: ann }] = await Promise.all([
        supabase
          .from("cohort_instructors")
          .select("id, role, instructors(name, email, phone, bio)")
          .eq("cohort_id", app.assigned_cohort_id)
          .order("sort")
          .order("created_at"),
        supabase
          .from("cohort_announcements")
          .select("id, subject, body, created_at")
          .eq("cohort_id", app.assigned_cohort_id)
          .order("created_at", { ascending: false })
          .limit(20),
      ]);
      instructors = ((ins ?? []) as unknown as Array<{ id: string; role: string; instructors: Omit<CohortInstructor, "id" | "role"> | null }>).flatMap((r) =>
        r.instructors ? [{ id: r.id, role: r.role, ...r.instructors }] : [],
      );
      announcements = ann ?? [];
      // Grades and attendance (RLS: the trainee's own rows only).
      const [{ data: mods }, { data: myGrades }, statRows, { data: myMarks }] = await Promise.all([
        supabase.from("cohort_modules").select("id, name").eq("cohort_id", app.assigned_cohort_id).order("sort").order("created_at"),
        supabase.from("module_grades").select("module_id, score").eq("application_id", app.id),
        statsByStudent(supabase, [app.assigned_cohort_id]),
        supabase
          .from("session_attendance")
          .select("status, minutes_after_open, cohort_sessions!inner(session_date, canceled)")
          .eq("application_id", app.id)
          .eq("cohort_sessions.canceled", false),
      ]);
      const score = new Map((myGrades ?? []).map((g) => [g.module_id, Number(g.score)]));
      progress = {
        stats: statRows.get(app.id) ?? null,
        modules: (mods ?? []).map((m) => ({ name: m.name, score: score.get(m.id) ?? null })),
        marks: ((myMarks ?? []) as unknown as Array<{ status: DayMark["status"]; minutes_after_open: number | null; cohort_sessions: { session_date: string } }>).map((m) => ({
          date: m.cohort_sessions.session_date,
          status: m.status,
          minutes_after_open: m.minutes_after_open,
        })),
      };
    }
  }
  const signedIds = new Map((signatures ?? []).map((s) => [s.template_id, s]));
  // Enrollment = cohorts + agreements. Signing opens once cohorts are chosen (even on the waitlist).
  const chosen = !["submitted", "screening", "screening_passed", "not_selected", "exam_invited", "exam_passed", "exam_failed", "cohort_selection", "withdrawn"].includes(status);
  const canSign = status === "agreements_pending" || status === "waitlisted";
  const requiredTemplates = (templates ?? []).filter((t) => t.required);
  const signedRequired = requiredTemplates.filter((t) => signedIds.get(t.id)?.template_version === t.version).length;
  const allSigned = requiredTemplates.length > 0 && signedRequired === requiredTemplates.length;

  return (
    <div>
      <Link href="/portal" className="inline-flex items-center gap-1.5 text-sm font-bold text-ink/60 hover:text-maroon">
        <ArrowLeft className="h-4 w-4" /> All applications
      </Link>

      {sp.submitted && (
        <Alert tone="success" title="Application submitted!" className="mt-4">
          We&apos;ve emailed a confirmation to {app.email}. You can follow your progress right here.
        </Alert>
      )}

      <Card className="mt-4 overflow-hidden p-0">
        <div className="relative overflow-hidden bg-ink p-6 text-white sm:p-8">
          <div className="absolute -right-24 -top-24 h-64 w-64 rounded-full bg-maroon/60 blur-3xl" aria-hidden />
          <div className="relative flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-gold">{program?.short_name}</p>
              <h1 className="mt-2 text-2xl font-black sm:text-3xl">
                {app.first_name} {app.last_name}
              </h1>
              <p className="mt-1 text-sm text-white/60">Applied {formatDate(app.submitted_at)} · ID {app.id.slice(0, 8)}</p>
            </div>
            <Badge tone={STATUS_TONE[status]} className="self-start text-sm">
              {STATUS_LABEL[status]}
            </Badge>
          </div>
        </div>
        {hold ? (
          <div className="p-6 sm:p-8">
            <p className="font-black text-ink">Admissions is reviewing your application</p>
            <p className="mt-1 text-sm text-ink/60">
              We&apos;ll email you when there&apos;s an update. Until then you can view the application you submitted (it can&apos;t be changed),
              read or reply to messages from admissions, and get ready for the assessment in the Practice Lab.
            </p>
            <ButtonLink href="/portal/practice" variant="gold" size="sm" className="mt-4">
              Open the Practice Lab
            </ButtonLink>
          </div>
        ) : (
          <div className="p-6 sm:p-8">
            <StatusTracker status={status} />
          </div>
        )}
      </Card>

      {sentLinks.length > 0 && (
        <Card className="mt-6 border-gold bg-gold/10">
          <p className="text-xs font-bold uppercase tracking-widest text-maroon">Your links from admissions</p>
          <p className="mt-1 text-sm text-ink/70">The same links we emailed you, saved here so you can always find them.</p>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {sentLinks.map((l) => (
              <li key={l.key} className="flex flex-col rounded-2xl border border-ink/10 bg-white p-4">
                <p className="font-black text-ink">{l.title}</p>
                <p className="mt-1 flex-1 text-sm text-ink/60">{l.body}</p>
                {l.sentAt && <p className="mt-2 text-xs text-ink/50">Sent {formatDate(l.sentAt)}</p>}
                <a href={l.href} target="_blank" rel="noopener noreferrer" className={buttonClass("gold", "sm", "mt-3 self-start")}>
                  {l.cta} <ExternalLink className="h-4 w-4" aria-hidden />
                </a>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {checkinOpen && !checkinOpen.checked_in && (
        <Card className="mt-6 border-emerald-300 bg-emerald-50/60">
          <p className="text-xs font-bold uppercase tracking-widest text-emerald-800">Class check-in is open</p>
          <p className="mt-1 text-sm text-ink/70">Scan the QR code on the screen, or type the code shown under it.</p>
          <div className="mt-4 max-w-sm">
            <CheckInFlow windowId={null} requireLocation={checkinOpen.require_location} auto={false} />
          </div>
        </Card>
      )}
      <nav className="mt-6 flex gap-1 overflow-x-auto rounded-2xl bg-white p-1.5 shadow-sm" aria-label="Application sections">
        {visibleTabs.map((t) => (
          <Link
            key={t.key}
            href={`?tab=${t.key}`}
            scroll={false}
            className={cn(
              "whitespace-nowrap rounded-xl px-4 py-2.5 text-sm font-bold transition",
              tab === t.key ? "bg-ink text-white" : "text-ink/60 hover:bg-mist hover:text-ink",
            )}
          >
            {t.label}
            {!hold && t.key === next.tab && <span className="ml-1.5 inline-block h-2 w-2 rounded-full bg-gold align-middle" aria-label="action needed" />}
          </Link>
        ))}
      </nav>

      <div className="mt-6">
        {tab === "overview" && (
          <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
            <Card>
              <h2 className="text-lg font-black">Status history</h2>
              <div className="mt-6">
                <Timeline events={(events ?? []) as TimelineEvent[]} />
              </div>
            </Card>
            <div className="grid content-start gap-6">
              {(status === "completed" || status === "hired") && (
                <OutcomeCard
                  audience="applicant"
                  outcome={{
                    completedOn: app.completed_on,
                    completionNote: app.completion_note,
                    employer: status === "hired" ? app.hired_employer_name : null,
                    jobTitle: app.hired_job_title,
                    startDate: app.hired_start_date,
                  }}
                />
              )}
              <Card className={cn((next.tab || next.href) && "border-gold bg-gold/10")}>
                <p className="text-xs font-bold uppercase tracking-widest text-maroon">Next step</p>
                <p className="mt-2 text-lg font-black">{next.title}</p>
                <p className="mt-1 text-sm text-ink/70">{next.body}</p>
                {status === "not_selected" && decisionReason && (
                  <div className="mt-4 rounded-xl border border-ink/10 bg-white p-4">
                    <p className="text-xs font-bold uppercase tracking-widest text-ink/50">Reason</p>
                    <p className="mt-1 text-sm font-bold text-ink">{decisionReason}</p>
                  </div>
                )}
                {(next.tab || next.href) &&
                  (next.external ? (
                    <a href={next.href} target="_blank" rel="noopener noreferrer" className={buttonClass("gold", "md", "mt-4")}>
                      {next.cta} <ExternalLink className="h-4 w-4" aria-hidden />
                    </a>
                  ) : (
                    <ButtonLink href={next.href ?? `?tab=${next.tab}`} className="mt-4">
                      {next.cta ?? "Continue"}
                    </ButtonLink>
                  ))}
                {status === "withdrawn" && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <ButtonLink href={`/portal/apply/${program?.slug}`}>Apply again</ButtonLink>
                    <ButtonLink href="/portal" variant="outline">
                      Browse other programs
                    </ButtonLink>
                  </div>
                )}
              </Card>
              {PRE_ASSESSMENT_STATUSES.includes(status) && <PracticePromo compact />}
              {assigned && status !== "withdrawn" && (
                <Card>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold uppercase tracking-widest text-maroon">Your cohort</p>
                    <Badge tone={isTrainee(status) ? "success" : "progress"}>{isTrainee(status) ? "Confirmed" : "Awaiting confirmation"}</Badge>
                  </div>
                  <p className="mt-2 text-lg font-black">{assigned.name}</p>
                  <div className="mt-3">
                    <CohortDetails c={assigned} />
                  </div>
                  {canChangeCohort(status) && (
                    <Link href="?tab=details#change-cohort" className="mt-4 inline-block text-sm font-bold text-maroon hover:underline">
                      Switch to a different cohort →
                    </Link>
                  )}
                </Card>
              )}
              {canWithdraw(status) && (
                <Link href={`?tab=details#${canChangeCohort(status) ? "change-cohort" : "withdraw"}`} className="text-center text-sm font-bold text-ink/50 hover:text-maroon hover:underline">
                  {canChangeCohort(status) ? "Need a different cohort, or want to withdraw?" : "Need to withdraw?"}
                </Link>
              )}
            </div>
          </div>
        )}

        {tab === "exam" && (
          <Card>
            <h2 className="text-lg font-black">TestGorilla assessment</h2>
            {status === "exam_invited" ? (
              <div className="mt-4 space-y-5">
                <p className="text-ink/70">
                  Invitation sent {formatDateTime(app.exam_invited_at)}. Complete the assessment in one sitting in a quiet place. Results are
                  reviewed by {program?.employer_partner ?? "the program\u2019s employer partner"} and posted here by admissions.
                </p>
                {app.exam_url && (
                  <ButtonLink href={app.exam_url} target="_blank" rel="noopener noreferrer" size="lg">
                    Open my assessment <ExternalLink className="h-4 w-4" />
                  </ButtonLink>
                )}
                <MarkExamComplete applicationId={app.id} done={!!app.exam_self_reported_at} />
                <p className="text-sm text-ink/60">
                  Want to warm up first?{" "}
                  <Link href="/portal/practice" className="font-bold text-maroon hover:underline">
                    Try the Practice Lab
                  </Link>{" "}
                  (typing speed and attention to detail).
                </p>
              </div>
            ) : app.exam_result ? (
              <Alert tone={app.exam_result === "passed" ? "success" : "danger"} title={app.exam_result === "passed" ? "Passed" : "Not passed"} className="mt-4">
                Result recorded {formatDateTime(app.exam_result_at)}.
              </Alert>
            ) : (
              <div className="mt-4 space-y-4">
                <p className="text-ink/60">Your assessment link will appear here after you pass initial screening.</p>
                {PRE_ASSESSMENT_STATUSES.includes(status) && <PracticePromo />}
              </div>
            )}
          </Card>
        )}

        {tab === "enrollment" && (
          <div className="grid gap-6">
            {sp.done === "1" && status === "agreements_submitted" && (
              <StepCompleteDialog title="Awaiting registration confirmation" message="You will be notified soon of cohort admission." />
            )}
            {status === "agreements_submitted" && (
              <div className="flex items-start gap-4 rounded-2xl border border-emerald-300 bg-emerald-50 p-5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-success text-white">
                  <Check className="h-5 w-5" aria-hidden />
                </span>
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.2em] text-success">Step complete</p>
                  <p className="mt-0.5 text-lg font-black text-ink">Awaiting registration confirmation</p>
                  <p className="text-sm text-ink/70">You will be notified soon of cohort admission.</p>
                </div>
              </div>
            )}
            {sp.chosen === "registered" && status !== "agreements_submitted" && (
              <Alert tone="success" title="Your cohort choices are in!">
                Next: sign your program agreements below. Admissions then confirms which cohort you&apos;re accepted into and emails you.
              </Alert>
            )}
            {sp.chosen === "waitlisted" && (
              <Alert tone="warn" title="You're on the waitlist">
                Your chosen cohorts are full right now. Sign your agreements below so you&apos;re ready: when a seat opens you&apos;ll go
                straight to final confirmation.
              </Alert>
            )}

            {/* Step 1: cohorts */}
            <section aria-labelledby="step-cohorts">
              <StepHeading id="step-cohorts" n={1} title="Choose your cohorts" done={chosen} current={status === "cohort_selection"} />
              {status === "cohort_selection" ? (
                <CohortPicker applicationId={app.id} cohorts={cohorts} />
              ) : (enrollments ?? []).length > 0 || (prefs ?? []).length > 0 ? (
                <Card>
                  {status === "waitlisted" && (
                    <Alert tone="warn" className="mb-5" title="You're on the waitlist">
                      We&apos;ll register you automatically and email you if a seat opens in any of your choices.
                    </Alert>
                  )}
                  <ol className="grid gap-4 md:grid-cols-3">
                    {(prefs ?? []).map((p) => {
                      const c = cohortById[p.cohort_id];
                      const e = (enrollments ?? []).find((x) => x.cohort_id === p.cohort_id);
                      if (!c) return null;
                      return (
                        <li
                          key={p.cohort_id}
                          className={cn(
                            "rounded-2xl border p-5",
                            e?.status === "registered" ? (isTrainee(status) ? "border-emerald-400 bg-emerald-50" : "border-gold bg-gold/10") : "border-ink/10",
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-black text-maroon">Choice #{p.rank}</span>
                            {e && e.status !== "released" && (
                              <Badge tone={e.status === "waitlisted" ? "warn" : isTrainee(status) ? "success" : "progress"}>
                                {e.status === "waitlisted" ? `Waitlist #${e.waitlist_position}` : isTrainee(status) ? "Confirmed" : "Awaiting confirmation"}
                              </Badge>
                            )}
                          </div>
                          <p className="mt-2 font-black">{c.name}</p>
                          <div className="mt-3">
                            <CohortDetails c={c} />
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                  {canChangeCohort(status) && (
                    <Link href="?tab=details#change-cohort" className="mt-5 inline-block text-sm font-bold text-maroon hover:underline">
                      Switch to a different cohort →
                    </Link>
                  )}
                </Card>
              ) : (
                <Card>
                  <p className="text-ink/60">
                    {status === "exam_passed"
                      ? "You passed the assessment! Cohort selection opens as soon as admissions accepts you into the program. We'll email you."
                      : "Cohort selection opens once admissions accepts you into the program after a successful assessment."}
                  </p>
                </Card>
              )}
            </section>

            {/* Step 2: agreements */}
            <section id="agreements" aria-labelledby="step-agreements" className="scroll-mt-24">
              <StepHeading
                id="step-agreements"
                n={2}
                title="Sign your program agreements"
                done={allSigned}
                current={canSign && !allSigned}
                aside={requiredTemplates.length > 0 ? `${signedRequired} of ${requiredTemplates.length} signed` : undefined}
              />
              <div className="grid gap-4">
                {isTrainee(status) && (
                  <Alert tone="success" title="You're confirmed!">
                    <span className="inline-flex items-center gap-2">
                      <PartyPopper className="h-4 w-4" /> Admissions confirmed your enrollment on {formatDate(app.confirmed_at)}.
                    </span>
                  </Alert>
                )}
                {!chosen && (
                  <Alert tone="info" title="Preview: nothing to sign yet">
                    These are the agreements every participant in this program signs. You can read them now; you&apos;ll sign them right
                    after you submit your cohort choices.
                  </Alert>
                )}
                {(templates ?? []).length === 0 ? (
                  <Card>
                    <p className="text-ink/60">The program agreements will be posted here soon.</p>
                  </Card>
                ) : (
                  (templates ?? []).map((t) => {
                    const sig = signedIds.get(t.id);
                    const signedCurrent = !!sig && sig.template_version === t.version;
                    return (
                      <Card key={t.id}>
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <h3 className="flex items-center gap-2 text-lg font-black">
                            <FileSignature className="h-5 w-5 text-maroon" /> {t.title}
                          </h3>
                          {signedCurrent ? (
                            <Badge tone="success">Signed {formatDate(sig.signed_at)}</Badge>
                          ) : canSign ? (
                            <Badge tone="progress">Signature needed</Badge>
                          ) : (
                            <Badge tone="neutral">
                              {t.required ? "Required" : "Optional"} · v{t.version}
                            </Badge>
                          )}
                        </div>
                        <div className="mt-4 max-h-64 overflow-y-auto rounded-xl bg-mist p-4 text-sm leading-relaxed text-ink/80">
                          <RichText text={t.body} />
                        </div>
                        {signedCurrent ? (
                          <p className="mt-4 text-sm text-ink/60">
                            Signed as <strong>{sig.typed_name}</strong>.{" "}
                            {sig.pdf_path && (
                              <a href={`/api/files?path=${encodeURIComponent(sig.pdf_path)}`} className="inline-flex items-center gap-1 font-bold text-maroon hover:underline">
                                <Download className="h-4 w-4" /> Download signed PDF
                              </a>
                            )}
                          </p>
                        ) : canSign ? (
                          <ActionForm action={signAgreement} className="mt-5 grid gap-4">
                            <input type="hidden" name="application_id" value={app.id} />
                            <input type="hidden" name="template_id" value={t.id} />
                            <label className="flex items-start gap-3 text-sm">
                              <input type="checkbox" name="agree" className="mt-0.5 h-5 w-5 accent-maroon" required />
                              I have read this document and agree to sign it electronically. My electronic signature is legally binding, just like a
                              handwritten one.
                            </label>
                            <div className="grid gap-4 sm:grid-cols-2">
                              <div>
                                <Label htmlFor={`name-${t.id}`}>Type your full legal name</Label>
                                <Input id={`name-${t.id}`} name="typed_name" required defaultValue={`${app.first_name} ${app.last_name}`} />
                              </div>
                              <div>
                                <Label>Draw your signature</Label>
                                <SignaturePad />
                              </div>
                            </div>
                            <SubmitButton pendingText="Signing…" className="justify-self-start">
                              Sign document
                            </SubmitButton>
                          </ActionForm>
                        ) : null}
                      </Card>
                    );
                  })
                )}
              </div>
            </section>
          </div>
        )}

        {tab === "messages" && (
          <Card>
            <h2 className="text-lg font-black">Messages with admissions</h2>
            <div className="mt-6">
              <MessageThread
                viewerId={session.userId}
                messages={((messages ?? []) as Message[]).map((m) => ({
                  ...m,
                  sender_name: m.sender_id === session.userId ? "You" : "Admissions",
                }))}
              />
            </div>
            <ActionForm action={sendApplicantMessage} resetOnSuccess className="mt-6 grid gap-3">
              <input type="hidden" name="application_id" value={app.id} />
              <Label htmlFor="body">New message</Label>
              <Textarea id="body" name="body" required maxLength={5000} placeholder="Ask a question or share an update…" />
              <SubmitButton className="justify-self-start" pendingText="Sending…">
                Send message
              </SubmitButton>
            </ActionForm>
          </Card>
        )}

        {tab === "program" && isTrainee(status) && progress && (progress.modules.length > 0 || progress.stats) && (
          <div className="mb-6">
            <ProgressCard title="Your progress" audience="trainee" stats={progress.stats ?? statsFromCounts({ grade: null, graded: 0, present: 0, late: 0, absent: 0, excused: 0 })} modules={progress.modules} marks={progress.marks} today={todayInArizona()} />
          </div>
        )}
        {tab === "program" && isTrainee(status) && (
          <InProgram appId={app.id} status={status} programName={program?.name ?? ""} cohort={assigned} resources={resources} instructors={instructors} announcements={announcements} />
        )}

        {tab === "details" && (
          <Card>
            <h2 className="text-lg font-black">Your application</h2>
            <dl className="mt-5 grid gap-x-8 gap-y-4 sm:grid-cols-2">
              {[
                ["Name", `${app.first_name} ${app.last_name}`],
                ["Email", app.email],
                ["Phone", app.phone],
                ...answerRows(app, { education: EDUCATION_LABEL, visa: VISA_LABEL }),
                ["Share with employer partners", app.share_with_employers ? "Yes" : "No"],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs font-bold uppercase tracking-wider text-ink/50">{k}</dt>
                  <dd className="mt-1 font-medium">{v}</dd>
                </div>
              ))}
            </dl>
            {app.resume_path && (
              <a href={`/api/files?path=${encodeURIComponent(app.resume_path)}`} className="mt-6 inline-flex items-center gap-2 font-bold text-maroon hover:underline">
                <Download className="h-4 w-4" /> View my resume
              </a>
            )}
            {canChangeCohort(status) && (
              <div id="change-cohort" className="mt-10 scroll-mt-24 rounded-2xl border border-gold/60 bg-gold/10 p-5">
                <p className="font-bold text-ink">Option 1 · Leave my cohort and pick another</p>
                <p className="mt-1 text-sm text-ink/70">
                  {hasSeat
                    ? `Give up your seat in ${assigned?.name ?? "your current cohort"} and choose new cohorts. Your application stays active — you won't need to reapply or retake the assessment.`
                    : "Leave the waitlists you're on and choose different cohorts. Your application stays active."}{" "}
                  Your current seat goes to the next person on the waitlist. Your signed agreements carry over, so you won&apos;t need to sign again.
                </p>
                <ActionForm
                  action={changeCohort}
                  confirm={{
                    title: "Leave your cohort and choose another?",
                    body: "Your application stays active — you'll go straight back to choosing your top 3 cohorts.",
                    points: [
                      hasSeat
                        ? `Your seat in ${assigned?.name ?? "your current cohort"} will be released to the next person on the waitlist.`
                        : "You'll be removed from the waitlists you're currently on.",
                      "We can't hold your current seat — if you want it back you'll need to re-select it, subject to availability.",
                      "Your signed agreements carry over. Admissions confirms your new cohort once you're registered.",
                    ],
                    confirmLabel: "Leave cohort",
                    cancelLabel: "Keep my seat",
                    tone: "default",
                  }}
                  className="mt-4 grid gap-3"
                >
                  <input type="hidden" name="application_id" value={app.id} />
                  <Label htmlFor="change-reason">Reason (optional)</Label>
                  <Textarea id="change-reason" name="reason" maxLength={500} placeholder="e.g. schedule changed, a closer location works better…" className="min-h-16 bg-white text-sm" />
                  <SubmitButton variant="dark" size="sm" className="justify-self-start" pendingText="Releasing seat…">
                    Leave cohort &amp; choose another
                  </SubmitButton>
                </ActionForm>
              </div>
            )}
            {canWithdraw(status) && !hold && (
              <div id="withdraw" className="mt-6 scroll-mt-24 rounded-2xl border border-red-200 bg-red-50/50 p-5">
                <p className="font-bold text-ink">{canChangeCohort(status) ? "Option 2 · " : ""}Withdraw my entire application</p>
                <p className="mt-1 text-sm text-ink/70">
                  {hasSeat
                    ? `You can withdraw at any time — even after you're confirmed. Your seat in ${assigned?.name ?? "your cohort"} will be released to the next person on the waitlist.`
                    : status === "waitlisted"
                      ? "You can withdraw at any time. You'll be removed from every cohort waitlist you're on."
                      : "You can withdraw at any time. Admissions will stop processing your application."}{" "}
                  This can&apos;t be undone — you&apos;d need to contact admissions to reapply.
                </p>
                <ActionForm
                  action={withdrawApplication}
                  confirm={{
                    title: "Withdraw your entire application?",
                    body: `This ends your application to the ${program?.short_name ?? "program"}.`,
                    points: [
                      ...(hasSeat ? [`Your seat in ${assigned?.name ?? "your cohort"} will be released to the next person on the waitlist.`] : []),
                      ...(status === "waitlisted" ? ["You'll be removed from every cohort waitlist."] : []),
                      "Admissions will stop processing your application.",
                      "This can't be undone — you'd need to contact admissions to reapply.",
                    ],
                    confirmLabel: "Withdraw application",
                    cancelLabel: "Keep my application",
                  }}
                  className="mt-4 grid gap-3"
                >
                  <input type="hidden" name="application_id" value={app.id} />
                  <Label htmlFor="withdraw-reason">Reason (optional)</Label>
                  <Textarea id="withdraw-reason" name="reason" maxLength={500} placeholder="e.g. schedule conflict, accepted another opportunity…" className="min-h-16 bg-white text-sm" />
                  <SubmitButton variant="danger" size="sm" className="justify-self-start" pendingText="Withdrawing…">
                    Withdraw my application
                  </SubmitButton>
                </ActionForm>
              </div>
            )}
            <p className="mt-6 border-t border-ink/10 pt-4 text-sm text-ink/60">
              Want to remove everything, including your login?{" "}
              <Link href="/portal/account#delete" className="font-bold text-maroon hover:underline">
                Delete my FoundryReady account
              </Link>
            </p>
          </Card>
        )}
      </div>
    </div>
  );
}

function StepHeading({ id, n, title, done, current, aside }: { id: string; n: number; title: string; done: boolean; current: boolean; aside?: string }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <span
        className={cn(
          "flex h-9 w-9 items-center justify-center rounded-full text-sm font-black",
          done ? "bg-maroon text-white" : current ? "bg-gold text-ink" : "bg-white text-ink/40 ring-1 ring-ink/10",
        )}
      >
        {done ? <Check className="h-5 w-5" aria-hidden /> : n}
      </span>
      <h2 id={id} className="text-xl font-black">
        <span className="text-ink/40">Step {n} · </span>
        {title}
      </h2>
      {aside && <span className="ml-auto rounded-full bg-white px-3 py-1 text-xs font-bold text-ink/60 ring-1 ring-ink/10">{aside}</span>}
    </div>
  );
}
