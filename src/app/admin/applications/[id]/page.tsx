import Link from "next/link";
import { answerRows, eligibilityFlags, type AnswerRow } from "@/lib/application-questions";
import { notFound } from "next/navigation";
import { ArrowLeft, Check, Download, FileText, Trash2, X } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/session";
import { can } from "@/lib/rbac";
import { adminAct, adminMessage, deleteMessage } from "@/app/admin/actions";
import { Timeline, type TimelineEvent } from "@/components/portal/Timeline";
import { StatusTracker } from "@/components/portal/StatusTracker";
import { MessageThread, type Message } from "@/components/portal/MessageThread";
import { ActionForm, SubmitButton } from "@/components/ui/forms";
import { Alert, Badge, Card, Input, Label, Select, Textarea } from "@/components/ui";
import type { CohortAvailability } from "@/lib/data";
import { EDUCATION_LABEL, PLACEMENT_STATUSES, notSelectedReasons, STATUS_LABEL, STATUS_TONE, VISA_LABEL, canReset, canWithdraw, isTrainee, type Status } from "@/lib/workflow";
import { OutcomePanel } from "@/components/admin/OutcomePanel";
import { EnrollmentDecision } from "@/components/admin/EnrollmentDecision";
import { todayInArizona } from "@/lib/schedule";
import { formatDate, formatDateTime } from "@/lib/utils";
import { audit } from "@/lib/audit";

export const metadata = { title: "Application review" };

type Op = {
  op: string;
  label: string;
  variant?: "gold" | "dark" | "outline" | "danger";
  confirm?: string;
  needsUrl?: boolean;
  /** A link the admin can confirm or change before the email goes out (screening steps). */
  link?: { label: string; value: string; placeholder: string; hint?: string };
};

/** Where an application is within screening: 1 verification call, 2 verified + employer application and assessment links. */
type Screening = {
  invitedAt: string | null;
  verifiedAt: string | null;
  verificationUrl: string;
  applicationUrl: string;
};

/**
 * Workflow actions, in order: screening -> assessment -> acceptance -> enrollment (placement is handled by the
 * Enrollment decision block) -> confirmation. Only removal carries a note.
 */

function opsFor(status: Status, employer: string | null, applicantName: string, sc: Screening): Op[] {
  const ops: Op[] = [];
  switch (status) {
    case "submitted": // legacy: new applications start in screening
      ops.push({ op: "start_screening", label: "Start screening", variant: "dark" });
      break;
    case "screening":
      // Screening runs in order: verification call, then verified + employer application and assessment links together.
      if (!sc.verifiedAt) {
        ops.push({
          op: "verification_invite",
          label: sc.invitedAt ? "Resend verification call invite" : "1. Schedule video call to verify information",
          variant: sc.invitedAt ? "outline" : "gold",
          link: { label: "Scheduling link", value: sc.verificationUrl, placeholder: "https://calendly.com/…", hint: "Emailed to the applicant so they can book a time." },
        });
      }
      if (sc.invitedAt && !sc.verifiedAt) {
        ops.push({
          op: "verify_and_send_links",
          label: "2. Verified, send application links",
          confirm: `Confirm you've verified ${applicantName}'s information on the video call? They'll pass screening and get one email with both the ${employer ?? "employer"} application link and the TestGorilla assessment link. Both links also appear in their portal.`,
          link: { label: `${employer ?? "Employer"} application link`, value: sc.applicationUrl, placeholder: "https://…" },
          needsUrl: true,
        });
      }
      // Verified under the old three-step flow, before the assessment went out: finish with the assessment.
      if (sc.verifiedAt) ops.push({ op: "pass_and_invite", label: "Pass screening & send assessment", needsUrl: true });
      ops.push({ op: "not_selected", label: "Not selected", variant: "outline", confirm: "Mark this applicant as not selected? They'll be emailed that a decision was made; the reason is visible only in their portal." });
      break;
    case "screening_passed":
      ops.push({ op: "send_invite", label: "Send assessment invite", needsUrl: true });
      break;
    case "exam_invited":
      ops.push({ op: "exam_passed", label: `Record: passed (${employer ?? "partner"} verified)` });
      ops.push({ op: "exam_failed", label: "Record: not passed", variant: "outline", confirm: "Record a failing assessment result? The applicant will be emailed." });
      ops.push({ op: "send_reminder", label: "Send reminder email", variant: "dark" });
      break;
    case "exam_passed":
      ops.push({
        op: "accept",
        label: "Accept into program & open enrollment",
        confirm: `Accept ${applicantName} into the program? They'll be emailed to choose cohorts and sign agreements.`,
      });
      break;
    case "exam_failed":
      ops.push({ op: "send_invite", label: "Re-invite to assessment", needsUrl: true, variant: "dark" });
      break;
    case "cohort_selection":
      ops.push({ op: "cohort_reminder", label: "Email reminder to choose cohorts", variant: "dark", confirm: `Email ${applicantName} a reminder to choose cohorts and sign agreements?` });
      break;
  }
  if (canReset(status))
    ops.push({
      op: "reset",
      label: "Reset to start of application process",
      variant: "outline",
      confirm: `Reset ${applicantName} to the very beginning? This application is removed and they're emailed to fill in a new application form. Any seat is released to the waitlist; the old application (timeline, choices, signatures, messages) is saved in the audit log.`,
    });
  if (canWithdraw(status))
    ops.push({ op: "withdraw", label: "Remove application", variant: "danger", confirm: "Remove this application from the program? Any seat is released to the waitlist, and the applicant sees it as withdrawn." });
  return ops;
}

/** Confirmation shown after a workflow step (the action redirects back with ?done=<op>). */
const DONE_MESSAGE: Record<string, string> = {
  verification_invite: "Step 1 done: the verification call invite was emailed. After the call, use step 2 below.",
  verify_and_send_links: "Step 2 done: verified and passed screening. The employer application and TestGorilla links were emailed together and are in the applicant's portal.",
  pass_and_invite: "Screening passed: the assessment invite was emailed.",
  send_invite: "Assessment invite emailed.",
  send_reminder: "Assessment reminder emailed.",
  cohort_reminder: "Cohort reminder emailed.",
};

/** What admissions is waiting on, when there's no decision to make yet. */
const WAITING: Partial<Record<Status, string>> = {
  cohort_selection: "Accepted. Waiting for the applicant to rank their cohorts and sign agreements.",
};

export default async function AdminApplicationPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ done?: string }>;
}) {
  const { id } = await params;
  const { done } = await searchParams;
  const session = await requirePermission("admissions.read", `/admin/applications/${id}`);
  const canManage = can(session.roles, "admissions.manage");
  const canDeleteMessages = session.roles.includes("program_admin");
  const supabase = await createClient();

  const { data: app } = await supabase.from("applications").select("*, programs(id, name, short_name, default_exam_url, employer_partner, verification_scheduling_url, employer_application_url)").eq("id", id).maybeSingle();
  if (!app) notFound();
  const program = Array.isArray(app.programs) ? app.programs[0] : app.programs;
  const status = app.status as Status;

  const [
    { data: events },
    { data: messages },
    { data: prefs },
    { data: enrollments },
    { data: sigs },
    { data: templates },
    { data: emails },
    { data: employerNotes },
    cohortsRes,
    { data: employers },
  ] = await Promise.all([
      supabase.from("application_events").select("id, to_status, note, created_at, actor_id").eq("application_id", id).order("created_at"),
      supabase.from("messages").select("id, body, internal, created_at, sender_id").eq("application_id", id).order("created_at"),
      supabase.from("cohort_preferences").select("cohort_id, rank").eq("application_id", id).order("rank"),
      supabase.from("cohort_enrollments").select("cohort_id, status, waitlist_position").eq("application_id", id),
      supabase.from("agreement_signatures").select("template_id, template_version, typed_name, signed_at, ip, pdf_path").eq("application_id", id),
      supabase.from("agreement_templates").select("id, title, version, required").eq("program_id", program!.id).eq("active", true).order("sort"),
      supabase.from("email_log").select("id, template, subject, status, created_at").eq("application_id", id).order("created_at", { ascending: false }).limit(20),
      supabase.from("employer_notes").select("id, kind, body, created_at, employer_orgs(name)").eq("application_id", id).order("created_at", { ascending: false }),
      supabase.rpc("cohort_availability", { p_program: program!.id }),
      isTrainee(status) ? supabase.from("employer_orgs").select("id, name").order("name") : Promise.resolve({ data: [] }),
    ]);

  // Resolve staff names for timeline/messages (staff can read profiles).
  const actorIds = Array.from(new Set([...(events ?? []).map((e) => e.actor_id), ...(messages ?? []).map((m) => m.sender_id)].filter(Boolean))) as string[];
  const { data: people } = actorIds.length ? await supabase.from("profiles").select("id, full_name, email").in("id", actorIds) : { data: [] };
  const nameOf = (uid: string | null) => {
    if (!uid) return "System";
    if (uid === app.user_id) return `${app.first_name} (applicant)`;
    const p = (people ?? []).find((x) => x.id === uid);
    return p?.full_name || p?.email || "Staff";
  };

  // Waiting on cohort choices: since the latest move into cohort_selection, and the last reminder sent.
  const waitingSince = status === "cohort_selection" ? [...(events ?? [])].reverse().find((e) => e.to_status === "cohort_selection")?.created_at ?? null : null;
  const waitingDays = waitingSince ? Math.max(0, Math.floor((Date.now() - new Date(waitingSince).getTime()) / 86_400_000)) : 0;
  const lastCohortReminder = (emails ?? []).find((e) => e.template === "cohort_reminder")?.created_at ?? null;

  const cohorts = (cohortsRes.data ?? []) as CohortAvailability[];
  const cohortById = Object.fromEntries(cohorts.map((c) => [c.cohort_id, c]));
  const showDecision = canManage && PLACEMENT_STATUSES.includes(status);
  const requiredTemplates = (templates ?? []).filter((t) => t.required);
  const signedRequired = requiredTemplates.filter((t) => (sigs ?? []).some((x) => x.template_id === t.id && x.template_version === t.version)).length;
  const screening: Screening = {
    invitedAt: app.verification_invited_at,
    verifiedAt: app.verified_at,
    verificationUrl: app.verification_url ?? program?.verification_scheduling_url ?? "",
    applicationUrl: app.employer_application_url ?? program?.employer_application_url ?? "",
  };
  const ops = canManage ? opsFor(status, program?.employer_partner ?? null, `${app.first_name} ${app.last_name}`, screening) : [];
  const sigByTpl = new Map((sigs ?? []).map((s) => [s.template_id, s]));

  await audit(supabase, "application.view", "application", id);

  return (
    <div>
      <Link href="/admin/applications" className="inline-flex items-center gap-1.5 text-sm font-bold text-ink/60 hover:text-maroon">
        <ArrowLeft className="h-4 w-4" /> Back to queue
      </Link>

      <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-maroon">{program?.short_name}</p>
          <h1 className="mt-1 text-3xl font-black tracking-tight">
            {app.first_name} {app.last_name}
          </h1>
          <p className="text-sm text-ink/60">
            {app.email} · {app.phone} · Applied {formatDate(app.submitted_at)}
            {app.utm_source ? ` · via ${app.utm_source}` : ""}
          </p>
        </div>
        <Badge tone={STATUS_TONE[status]} className="self-start text-sm">
          {STATUS_LABEL[status]}
        </Badge>
      </div>

      <Card className="mt-6">
        <StatusTracker status={status} />
      </Card>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_400px]">
        <div className="grid content-start gap-6">
          <Card>
            <h2 className="font-black">Application</h2>
            <dl className="mt-4 grid gap-x-8 gap-y-4 sm:grid-cols-2">
              {[
                ...answerRows(app, { education: EDUCATION_LABEL, visa: VISA_LABEL }),
                ["Shares with employers", app.share_with_employers ? "Yes" : "No", !!app.share_with_employers] as AnswerRow,
                ["Acknowledgement", app.acknowledged_at ? `Certified ${formatDate(app.acknowledged_at)}` : "—", app.acknowledged_at ? true : null] as AnswerRow,
                ["Assessment", app.exam_result ? app.exam_result : app.exam_invited_at ? `Invited ${formatDate(app.exam_invited_at)}${app.exam_self_reported_at ? " · applicant says complete" : ""}${app.exam_reminders_sent ? ` · ${app.exam_reminders_sent} reminder(s)` : ""}` : "—", null] as AnswerRow,
                ["Employer application", app.employer_application_sent_at ? `Link sent ${formatDate(app.employer_application_sent_at)}${app.employer_application_self_reported_at ? " · applicant says complete" : ""}` : "—", null] as AnswerRow,
              ].map(([k, v, match]) => (
                <div key={k}>
                  <dt className="text-xs font-bold uppercase tracking-wider text-ink/50">{k}</dt>
                  <dd className="mt-1 flex items-center gap-2 font-medium">
                    {match === true && (
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white" title="What admissions is looking for">
                        <Check className="h-3.5 w-3.5" strokeWidth={3} aria-label="Meets expectation" />
                      </span>
                    )}
                    {match === false && (
                      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-red-600 text-white" title="Opposite of what admissions is looking for">
                        <X className="h-3 w-3" strokeWidth={3} aria-label="Does not meet expectation" />
                      </span>
                    )}
                    {v}
                  </dd>
                </div>
              ))}
            </dl>
            {eligibilityFlags(app).length > 0 && (
              <Alert tone="warn" className="mt-4">
                Review eligibility: the applicant {eligibilityFlags(app).join("; ")}.
              </Alert>
            )}
            {app.resume_path && (
              <div className="mt-6 flex flex-wrap gap-3">
                <a href={`/api/files?path=${encodeURIComponent(app.resume_path)}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-bold text-white hover:bg-maroon">
                  <FileText className="h-4 w-4" /> Open resume
                </a>
                <a href={`/api/files?path=${encodeURIComponent(app.resume_path)}&download=1`} className="inline-flex items-center gap-2 rounded-full border border-ink/20 px-4 py-2 text-sm font-bold hover:border-ink">
                  <Download className="h-4 w-4" /> Download
                </a>
              </div>
            )}
          </Card>

          {Array.isArray(app.leave_reasons) && app.leave_reasons.length > 0 && (
            <Card className="border-red-200 bg-red-50/40">
              <h2 className="font-black">Left the program</h2>
              <p className="mt-1 text-sm text-ink/60">
                {app.left_at ? `On ${formatDateTime(app.left_at)}` : ""}
                {app.left_cohort_id && cohortById[app.left_cohort_id] ? ` · from ${cohortById[app.left_cohort_id].name}` : ""}
              </p>
              <ul className="mt-3 flex flex-wrap gap-2">
                {(app.leave_reasons as string[]).map((r) => (
                  <li key={r} className="rounded-full bg-white px-3 py-1 text-sm font-bold text-red-800 ring-1 ring-red-200">
                    {r}
                  </li>
                ))}
              </ul>
              {app.leave_detail && <p className="mt-3 whitespace-pre-wrap rounded-xl bg-white p-3 text-sm text-ink/80">{app.leave_detail}</p>}
            </Card>
          )}

          {((prefs ?? []).length > 0 || (enrollments ?? []).length > 0) && (
            <Card>
              <h2 className="font-black">Cohort choices</h2>
              <ul className="mt-4 divide-y divide-ink/5">
                {(prefs ?? []).map((p) => {
                  const c = cohortById[p.cohort_id];
                  const e = (enrollments ?? []).find((x) => x.cohort_id === p.cohort_id);
                  return (
                    <li key={p.cohort_id} className="flex items-center justify-between gap-3 py-3 text-sm">
                      <span>
                        <strong>#{p.rank}</strong> {c?.name} <span className="text-ink/50">· {c?.seats_left} seats left</span>
                      </span>
                      {e && <Badge tone={e.status === "registered" ? "success" : e.status === "waitlisted" ? "warn" : "neutral"}>{e.status === "waitlisted" ? `Waitlist #${e.waitlist_position}` : e.status}</Badge>}
                    </li>
                  );
                })}
                {(enrollments ?? [])
                  .filter((e) => !(prefs ?? []).some((p) => p.cohort_id === e.cohort_id))
                  .map((e) => (
                    <li key={e.cohort_id} className="flex items-center justify-between py-3 text-sm">
                      <span>{cohortById[e.cohort_id]?.name} <span className="text-ink/50">(assigned by admissions)</span></span>
                      <Badge tone={e.status === "registered" ? "success" : "neutral"}>{e.status}</Badge>
                    </li>
                  ))}
              </ul>
            </Card>
          )}

          {(["agreements_pending", "agreements_submitted"].includes(status) || isTrainee(status)) && (
            <Card>
              <h2 className="font-black">Program agreements</h2>
              <ul className="mt-4 divide-y divide-ink/5">
                {(templates ?? []).map((t) => {
                  const s = sigByTpl.get(t.id);
                  const current = s && s.template_version === t.version;
                  return (
                    <li key={t.id} className="flex flex-col gap-2 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
                      <span className="font-bold">
                        {t.title} <span className="font-normal text-ink/50">v{t.version}</span>
                      </span>
                      {current ? (
                        <span className="flex items-center gap-3">
                          <span className="text-ink/60">
                            {s.typed_name} · {formatDateTime(s.signed_at)} · IP {s.ip ?? "?"}
                          </span>
                          {s.pdf_path && (
                            <a className="font-bold text-maroon hover:underline" href={`/api/files?path=${encodeURIComponent(s.pdf_path)}`} target="_blank" rel="noopener noreferrer">
                              PDF
                            </a>
                          )}
                        </span>
                      ) : (
                        <Badge tone="warn">Not signed</Badge>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}

          <Card>
            <h2 className="font-black">Messages & internal notes</h2>
            <div className="mt-4">
              <MessageThread
                viewerId={session.userId}
                messages={((messages ?? []) as Message[]).map((m) => ({ ...m, sender_name: nameOf(m.sender_id) }))}
                actions={(m) =>
                  canDeleteMessages && m.sender_id !== app.user_id ? (
                    <ActionForm
                      action={deleteMessage}
                      confirm={
                        m.internal
                          ? "Delete this internal note?"
                          : "Delete this message? The applicant will no longer see it in their portal (any email already sent can't be recalled)."
                      }
                      className="mt-2 text-right"
                    >
                      <input type="hidden" name="message_id" value={m.id} />
                      <input type="hidden" name="application_id" value={app.id} />
                      <SubmitButton size="sm" variant="ghost" className="h-7 px-2 text-xs opacity-70 hover:opacity-100" pendingText="Deleting…">
                        <Trash2 className="h-3.5 w-3.5" aria-hidden /> Delete
                      </SubmitButton>
                    </ActionForm>
                  ) : null
                }
              />
            </div>
            {canManage && (
              <ActionForm action={adminMessage} resetOnSuccess className="mt-5 grid gap-3">
                <input type="hidden" name="application_id" value={app.id} />
                <Textarea name="body" required placeholder="Leave an internal note, or untick the box below to message the applicant…" aria-label="Message" />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="flex items-center gap-2 text-sm font-bold">
                    <input type="checkbox" name="internal" defaultChecked className="h-4 w-4 accent-maroon" /> Internal note (applicant can&apos;t see). Untick to send to the applicant
                    by email.
                  </label>
                  <SubmitButton size="sm" variant="dark" pendingText="Saving…">
                    Save
                  </SubmitButton>
                </div>
              </ActionForm>
            )}
          </Card>

          {(employerNotes ?? []).length > 0 && (
            <Card>
              <h2 className="font-black">Employer partner feedback</h2>
              <ul className="mt-4 space-y-3">
                {(employerNotes ?? []).map((n) => {
                  const org = Array.isArray(n.employer_orgs) ? n.employer_orgs[0] : n.employer_orgs;
                  return (
                    <li key={n.id} className="rounded-xl bg-mist p-3 text-sm">
                      <p className="text-xs font-bold text-ink/50">
                        {org?.name} · {n.kind.replace(/_/g, " ")} · {formatDateTime(n.created_at)}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap">{n.body}</p>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </div>

        <div className="grid content-start gap-6">
          {isTrainee(status) && (
            <OutcomePanel
              appId={app.id}
              status={status}
              outcome={app}
              canManage={canManage}
              employers={(employers ?? []) as Array<{ id: string; name: string }>}
              defaultCompletionDate={
                app.assigned_cohort_id && cohortById[app.assigned_cohort_id]?.end_date
                  ? [cohortById[app.assigned_cohort_id].end_date, todayInArizona()].sort()[0]
                  : todayInArizona()
              }
            />
          )}
          {canManage && (ops.length > 0 || showDecision || WAITING[status]) && (
            <Card className="border-maroon/30">
              <h2 className="font-black">Move through the workflow</h2>
              <p className="mt-1 text-sm text-ink/60">The applicant sees each change in their portal and gets an email.</p>
              {done && (
                <Alert tone="success" className="mt-4">
                  {DONE_MESSAGE[done] ?? "Done — the applicant has been notified where applicable."}
                </Alert>
              )}
              <div className="mt-5 space-y-4">
                {(status === "screening" || status === "submitted") && (
                  <ol className="grid gap-1.5 rounded-2xl bg-mist p-4 text-sm">
                    {(screening.verifiedAt
                      ? [
                          // Verified under the old three-step flow: the assessment hasn't gone out yet.
                          ["Verification call invite sent", screening.invitedAt],
                          ["Information verified & employer application sent", screening.verifiedAt],
                          ["Passed screening & assessment sent", null],
                        ]
                      : [
                          ["Verification call invite sent", screening.invitedAt],
                          [`Verified: ${program?.employer_partner ?? "employer"} application & TestGorilla links sent`, null],
                        ]
                    ).map(([label, at], i) => (
                      <li key={i} className={`flex items-center gap-2 ${at ? "font-bold text-emerald-800" : "text-ink/60"}`}>
                        <span className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-black ${at ? "bg-emerald-600 text-white" : "bg-white text-ink/50 ring-1 ring-ink/15"}`}>
                          {at ? <Check className="h-3 w-3" strokeWidth={3} aria-hidden /> : i + 1}
                        </span>
                        {label}
                        {at && <span className="font-normal text-ink/50">· {formatDate(at)}</span>}
                      </li>
                    ))}
                  </ol>
                )}
                {WAITING[status] && (
                  <div className="rounded-2xl bg-mist p-4 text-sm text-ink/70">
                    <p className="font-bold">{WAITING[status]}</p>
                    {status === "cohort_selection" && (
                      <p className="mt-1">
                        {waitingSince ? `Waiting ${waitingDays} day${waitingDays === 1 ? "" : "s"} (since ${formatDate(waitingSince)}).` : null}{" "}
                        {lastCohortReminder ? `Last reminder sent ${formatDate(lastCohortReminder)}.` : "No reminder sent yet."}
                      </p>
                    )}
                  </div>
                )}
                {showDecision && (
                  <EnrollmentDecision
                    appId={app.id}
                    applicantName={`${app.first_name} ${app.last_name}`}
                    status={status}
                    prefs={prefs ?? []}
                    enrollments={enrollments ?? []}
                    cohortById={cohortById}
                    signed={{ done: signedRequired, total: requiredTemplates.length }}
                  />
                )}
                {ops.map((o) => (
                  <ActionForm key={o.op} action={adminAct} confirm={o.confirm} className="rounded-2xl border border-ink/10 p-4">
                    <input type="hidden" name="application_id" value={app.id} />
                    <input type="hidden" name="op" value={o.op} />
                    {o.link && (
                      <div className="mb-3">
                        <Label htmlFor={`link-${o.op}`}>{o.link.label}</Label>
                        <Input id={`link-${o.op}`} name="step_url" type="url" required defaultValue={o.link.value} placeholder={o.link.placeholder} />
                        {o.link.hint && <p className="mt-1 text-xs text-ink/50">{o.link.hint}</p>}
                      </div>
                    )}
                    {o.needsUrl && (
                      <div className="mb-3">
                        <Label htmlFor={`url-${o.op}`}>TestGorilla link</Label>
                        <Input id={`url-${o.op}`} name="exam_url" type="url" defaultValue={app.exam_url ?? program?.default_exam_url ?? ""} placeholder="https://app.testgorilla.com/…" />
                      </div>
                    )}
                    {o.op === "not_selected" && (
                      <div className="mb-3 grid gap-2">
                        <Label htmlFor="reason-not-selected">Reason (required)</Label>
                        <Select id="reason-not-selected" name="reason" required defaultValue="">
                          <option value="" disabled>
                            Choose a reason…
                          </option>
                          {notSelectedReasons(program?.employer_partner).map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                          <option value="other">Other (write it below)</option>
                        </Select>
                        <Textarea
                          name="note"
                          placeholder="Additional detail (required if you chose Other)"
                          className="min-h-16 text-sm"
                          aria-label="Additional detail"
                        />
                        <p className="text-xs text-ink/50">
                          The applicant is emailed that a decision was made. The reason is shown only after they sign in.
                        </p>
                      </div>
                    )}
                    {/* Only removal carries a note: the applicant deserves a reason. Other steps send their standard email. */}
                    {o.op === "withdraw" && (
                      <Textarea
                        name="note"
                        placeholder="Reason for removal (optional, included in the email to the applicant)"
                        className="mb-3 min-h-16 text-sm"
                        aria-label="Reason for removal"
                      />
                    )}
                    <SubmitButton variant={o.variant ?? "gold"} size="sm" className="w-full" pendingText="Updating…">
                      {o.label}
                    </SubmitButton>
                  </ActionForm>
                ))}
              </div>
            </Card>
          )}

          <Card>
            <h2 className="font-black">Timeline</h2>
            <div className="mt-5">
              <Timeline showActor events={((events ?? []) as Array<TimelineEvent & { actor_id: string | null }>).map((e) => ({ ...e, actor_name: nameOf(e.actor_id) }))} />
            </div>
          </Card>

          <Card>
            <h2 className="font-black">Emails sent</h2>
            {(emails ?? []).length === 0 ? (
              <p className="mt-3 text-sm text-ink/50">None yet.</p>
            ) : (
              <ul className="mt-3 divide-y divide-ink/5 text-sm">
                {(emails ?? []).map((e) => (
                  <li key={e.id} className="py-2">
                    <p className="font-bold">{e.subject}</p>
                    <p className="text-xs text-ink/50">
                      {formatDateTime(e.created_at)} · <span className={e.status === "failed" ? "text-red-700" : ""}>{e.status}</span>
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
