/**
 * Admissions workflow: statuses, allowed transitions, applicant-facing stages and email mapping.
 * The allowed-transition list mirrors public.transition_allowed() in supabase/migrations — keep them in sync.
 */

export const STATUSES = [
  "submitted",
  "screening",
  "screening_passed",
  "not_selected",
  "exam_invited",
  "exam_passed",
  "exam_failed",
  "cohort_selection",
  "cohort_registered",
  "waitlisted",
  "agreements_pending",
  "agreements_submitted",
  "confirmed",
  "completed",
  "hired",
  "withdrawn",
] as const;

export type Status = (typeof STATUSES)[number];

export const TRANSITIONS: ReadonlyArray<readonly [Status, Status]> = [
  ["submitted", "screening"],
  ["submitted", "not_selected"],
  ["screening", "screening_passed"],
  ["screening", "not_selected"],
  ["not_selected", "screening"],
  ["screening_passed", "exam_invited"],
  ["exam_invited", "exam_passed"],
  ["exam_invited", "exam_failed"],
  ["exam_failed", "exam_invited"],
  ["exam_passed", "cohort_selection"],
  ["cohort_selection", "cohort_registered"],
  ["cohort_selection", "waitlisted"],
  ["waitlisted", "cohort_registered"],
  ["waitlisted", "cohort_selection"],
  ["cohort_registered", "agreements_pending"],
  ["cohort_registered", "cohort_selection"],
  ["agreements_pending", "cohort_selection"],
  ["agreements_pending", "agreements_submitted"],
  ["agreements_submitted", "agreements_pending"],
  ["agreements_submitted", "confirmed"],
  ["agreements_submitted", "cohort_selection"],
  ["confirmed", "cohort_selection"],
  // Outcomes, recorded by program admins (undo steps back one stage).
  ["confirmed", "completed"],
  ["completed", "hired"],
  ["completed", "confirmed"],
  ["hired", "completed"],
];

export function canTransition(from: Status, to: Status): boolean {
  if (to === "withdrawn") return canWithdraw(from);
  return TRANSITIONS.some(([f, t]) => f === from && t === to);
}

export function nextStatuses(from: Status): Status[] {
  const next = TRANSITIONS.filter(([f]) => f === from).map(([, t]) => t);
  if (canTransition(from, "withdrawn")) next.push("withdrawn");
  return next;
}

export const STATUS_LABEL: Record<Status, string> = {
  submitted: "Submitted",
  screening: "In screening",
  screening_passed: "Screening passed",
  not_selected: "Not selected",
  exam_invited: "Assessment invited",
  exam_passed: "Assessment passed",
  exam_failed: "Assessment not passed",
  cohort_selection: "Enrollment open",
  cohort_registered: "Cohort registered",
  waitlisted: "Waitlisted",
  agreements_pending: "Agreements to sign",
  agreements_submitted: "Awaiting confirmation",
  confirmed: "Confirmed",
  completed: "Program completed",
  hired: "Hired",
  withdrawn: "Withdrawn",
};

export type Tone = "neutral" | "info" | "progress" | "success" | "danger" | "warn";

export const STATUS_TONE: Record<Status, Tone> = {
  submitted: "info",
  screening: "info",
  screening_passed: "progress",
  not_selected: "danger",
  exam_invited: "progress",
  exam_passed: "success",
  exam_failed: "danger",
  cohort_selection: "progress",
  cohort_registered: "success",
  waitlisted: "warn",
  agreements_pending: "progress",
  agreements_submitted: "info",
  confirmed: "success",
  completed: "success",
  hired: "success",
  withdrawn: "neutral",
};

/** The milestones the applicant sees in their progress tracker. */
export const STAGES = [
  { key: "apply", label: "Apply", description: "Submit your application" },
  { key: "screening", label: "Screening", description: "Admissions reviews your application" },
  { key: "assessment", label: "Assessment", description: "Complete the TestGorilla assessment" },
  { key: "enroll", label: "Enrollment", description: "Choose your cohorts and sign your agreements" },
  { key: "confirmed", label: "Confirmed", description: "You're in — see you in the lab" },
  { key: "in_program", label: "In program", description: "Train with your cohort, using your program resources" },
  { key: "completed", label: "Completed", description: "Successfully complete the program" },
  { key: "hired", label: "Hired", description: "Interview with employer partners and start your career" },
] as const;

export type StageKey = (typeof STAGES)[number]["key"];

const STAGE_OF: Record<Status, StageKey> = {
  submitted: "screening",
  screening: "screening",
  screening_passed: "assessment",
  not_selected: "screening",
  exam_invited: "assessment",
  exam_passed: "enroll",
  exam_failed: "assessment",
  cohort_selection: "enroll",
  cohort_registered: "enroll",
  waitlisted: "enroll",
  agreements_pending: "enroll",
  agreements_submitted: "confirmed",
  confirmed: "in_program",
  completed: "hired",
  hired: "hired",
  withdrawn: "apply",
};

export function stageIndex(status: Status): number {
  return STAGES.findIndex((s) => s.key === STAGE_OF[status]);
}

/** Stage state for the tracker: which steps are complete, current, blocked. */
export function stageStates(status: Status): Array<"done" | "current" | "blocked" | "upcoming"> {
  const current = stageIndex(status);
  const blocked = status === "not_selected" || status === "exam_failed" || status === "withdrawn";
  return STAGES.map((_, i) => {
    if (status === "hired") return "done";
    if (i < current) return "done";
    if (i === current) return blocked ? "blocked" : "current";
    return "upcoming";
  });
}

/** Waiting for screening or the assessment: the best time to use the Practice Lab. */
export const PRE_ASSESSMENT_STATUSES: readonly Status[] = ["submitted", "screening", "screening_passed", "exam_invited"];

/**
 * Screening hold: until admissions passes screening, the applicant may only read their submitted application, read
 * and reply to admissions' messages, and use the Practice Lab. Every other portal feature stays closed. Mirrors
 * public.applicant_on_screening_hold() in supabase/migrations — keep them in sync.
 */
export const SCREENING_HOLD_STATUSES: readonly Status[] = ["submitted", "screening"];

export function isScreeningHold(status: Status): boolean {
  return SCREENING_HOLD_STATUSES.includes(status);
}

/** The screening fields that decide the applicant's screening action. */
export type ScreeningLinks = {
  status: Status;
  verification_invited_at: string | null;
  verification_url: string | null;
  verified_at: string | null;
  employer_application_url: string | null;
};

/**
 * The action an applicant in screening must take, once admissions has sent them a link: book the verification call
 * (or, under the old three-step flow, complete the employer application). Null while admissions is still reviewing.
 * Shown with the progress tracker on the portal home and the application page, even during the screening hold.
 */
export function screeningAction(a: ScreeningLinks, employer: string | null | undefined): { title: string; body: string; href: string; cta: string } | null {
  if (!isScreeningHold(a.status)) return null;
  if (a.verified_at && a.employer_application_url)
    return {
      title: `Complete your ${employer ?? "employer"} application`,
      body: `Your information has been verified. Please complete the ${employer ?? "employer"} application; admissions will then send your online assessment.`,
      href: a.employer_application_url,
      cta: "Take action",
    };
  if (!a.verified_at && a.verification_invited_at && a.verification_url)
    return {
      title: "Schedule your verification call",
      body: "Book a short video call so admissions can verify the information in your application. Have a photo ID and proof of work authorization (US passport, Green card, or other documents) ready. Refer to the email we sent you.",
      href: a.verification_url,
      cta: "Take action",
    };
  return null;
}

/** Statuses that don't count toward an applicant's progress (closed applications). */
const CLOSED_STATUSES: readonly Status[] = ["withdrawn", "not_selected", "exam_failed"];

/**
 * Account-wide hold for portal-wide features (applying to another program): the applicant has an
 * application in screening and none that admissions has moved past screening.
 */
export function onScreeningHold(statuses: readonly Status[]): boolean {
  return (
    statuses.some(isScreeningHold) && !statuses.some((s) => !isScreeningHold(s) && !CLOSED_STATUSES.includes(s))
  );
}

/** Statuses reached after the trainee finishes the program. */
export const OUTCOME_STATUSES: readonly Status[] = ["completed", "hired"];

/** Applicants (and admissions) can withdraw at any stage — even after confirmation — until they finish the program. */
export function canWithdraw(status: Status): boolean {
  return status !== "withdrawn" && !OUTCOME_STATUSES.includes(status);
}

/** Confirmed trainees and beyond: they hold (or held) a seat in a running or finished cohort. */
export function isTrainee(status: Status): boolean {
  return status === "confirmed" || OUTCOME_STATUSES.includes(status);
}

/** Statuses where the applicant holds a seat or waitlist spot and may leave it to pick another cohort. */
export const COHORT_HOLD_STATUSES: readonly Status[] = [
  "cohort_registered",
  "waitlisted",
  "agreements_pending",
  "agreements_submitted",
  "confirmed",
];

export function canChangeCohort(status: Status): boolean {
  return COHORT_HOLD_STATUSES.includes(status);
}

/**
 * Standard reasons admissions picks from when an applicant is not selected. The reason is shown to the applicant
 * only inside their portal (never in email). `{employer}` is replaced with the program's employer partner.
 */
export const NOT_SELECTED_REASONS = [
  "Did not meet the minimum age requirement (18 or older by program completion).",
  "Did not meet key program requirements, as determined by initial screening by {employer}.",
  "Did not meet the education requirement (high school diploma or GED).",
  "The application was incomplete or its information could not be verified.",
  "The program reached capacity for this intake.",
] as const;

export function notSelectedReasons(employer: string | null | undefined): string[] {
  return NOT_SELECTED_REASONS.map((r) => r.replace("{employer}", employer?.trim() || "the employer partner"));
}

/** Reasons a trainee can give for leaving the program (they pick one or more). */
export const LEAVE_REASONS = [
  "Schedule conflict or the time commitment is too much",
  "I accepted a job or another opportunity",
  "Personal or family reasons",
  "Transportation or the training location",
  "Financial reasons",
  "Health reasons",
  "The program isn't what I expected",
  "I'm relocating",
  "Other",
] as const;

/** Admissions can send an applicant back to the very beginning (a fresh application form) until they finish the program. */
export function canReset(status: Status): boolean {
  return !OUTCOME_STATUSES.includes(status);
}

/** Statuses where admissions decides the applicant's final cohort (from their own choices) and confirms. */
export const PLACEMENT_STATUSES: readonly Status[] = ["cohort_registered", "waitlisted", "agreements_pending", "agreements_submitted"];

export function isTerminal(status: Status): boolean {
  return status === "hired" || status === "withdrawn" || status === "not_selected" || status === "exam_failed";
}

/** What the applicant should do next, if anything. */
export function applicantNextAction(status: Status): { title: string; body: string; tab?: string; href?: string; cta?: string } {
  switch (status) {
    case "submitted":
    case "screening":
      return {
        title: "Practice while we review your application",
        body: "Admissions is reviewing your application (usually a few business days) and will email you with any update. Meanwhile, use the Practice Lab to get ready for the assessment: cognitive ability, situational judgment, hand tools and typing.",
        href: "/portal/practice",
        cta: "Open the Practice Lab",
      };
    case "screening_passed":
      return {
        title: "You passed initial screening",
        body: "Your assessment invitation is being prepared. Watch your inbox for the TestGorilla link, and warm up in the Practice Lab in the meantime.",
        href: "/portal/practice",
        cta: "Keep practicing",
      };
    case "exam_invited":
      return {
        title: "Complete your assessment",
        body: "Open your TestGorilla assessment and complete it. When you're done, let us know so we can follow up on your result.",
        tab: "exam",
      };
    case "exam_passed":
      return {
        title: "You passed the assessment!",
        body: "Congratulations! Admissions is finalizing your acceptance into the program. We'll email you as soon as enrollment opens for you.",
      };
    case "cohort_selection":
      return {
        title: "You're accepted: enroll now",
        body: "Welcome to the program! Rank up to three cohorts, then sign your program agreements on the same page. Admissions confirms your final placement.",
        tab: "enrollment",
      };
    case "waitlisted":
      return {
        title: "You're on the waitlist",
        body: "Your chosen cohorts are full right now. Sign your program agreements now so you're ready: we'll move you up automatically and email you the moment a seat opens.",
        tab: "enrollment",
      };
    case "cohort_registered":
    case "agreements_pending":
      return {
        title: "Sign your program agreements",
        body: "Your seat is reserved. Review and e-sign each program agreement to lock it in.",
        tab: "enrollment",
      };
    case "agreements_submitted":
      return {
        title: "Awaiting registration confirmation",
        body: "Step complete: your cohort choices are in and your agreements are signed. You will be notified soon of cohort admission.",
      };
    case "confirmed":
      return {
        title: "You're in the program!",
        body: "Welcome aboard. Your cohort, training location and program resources are on the In program tab. Admissions records your completion when you finish.",
        tab: "program",
        cta: "Go to In program",
      };
    case "completed":
      return {
        title: "You completed the program!",
        body: "Congratulations, graduate. Partner employers can now see that you finished. Admissions will record your hire when you accept a job offer.",
      };
    case "hired":
      return {
        title: "You're hired!",
        body: "Congratulations on starting your career. Thank you for being part of the program.",
      };
    case "exam_failed":
      return {
        title: "Assessment result",
        body: "Unfortunately the assessment result did not meet the program threshold this time. Admissions may reach out about future opportunities.",
      };
    case "not_selected":
      return {
        title: "Application decision",
        body: "Thank you for your interest. We aren't able to move your application forward at this time.",
      };
    case "withdrawn":
      return {
        title: "Application withdrawn",
        body: "This application has been withdrawn and any seat you held was released. You're welcome to apply again for a future cohort, or to another program.",
      };
  }
}

/** Email template sent when an application enters a status (null = no email). */
export type EmailTemplate =
  | "application_received"
  | "screening_passed"
  | "exam_invite"
  | "exam_reminder"
  | "exam_passed"
  | "accepted"
  | "exam_failed"
  | "not_selected"
  | "cohort_registered"
  | "waitlisted"
  | "waitlist_promoted"
  | "choices_received"
  | "agreements_submitted"
  | "confirmed"
  | "program_completed"
  | "hired"
  | "new_message"
  | "application_reset"
  | "role_invite"
  | "role_granted"
  | "cohort_announcement"
  | "cohort_reminder"
  | "trainee_message"
  | "missed_session"
  | "verification_invite"
  | "employer_application"
  | "verified_links"
  | "status_update";

export const EMAIL_FOR_STATUS: Partial<Record<Status, EmailTemplate>> = {
  submitted: "application_received",
  screening_passed: "screening_passed",
  exam_invited: "exam_invite",
  exam_passed: "exam_passed",
  cohort_selection: "accepted",
  exam_failed: "exam_failed",
  not_selected: "not_selected",
  // Choices submitted: confirm the choices only. The cohort is named when admissions confirms (the "confirmed" email).
  agreements_pending: "choices_received",
  waitlisted: "waitlisted",
  agreements_submitted: "agreements_submitted",
  confirmed: "confirmed",
  completed: "program_completed",
  hired: "hired",
};

export const EDUCATION_LABEL: Record<string, string> = {
  no_hs: "No high school diploma / GED",
  hs_ged: "High school diploma / GED",
  some_college: "Some college (no degree)",
  certificate: "Technical certificate",
  associate: "Associate degree",
  bachelor: "Bachelor's degree",
  master_plus: "Master's degree or higher",
};

export const DEGREE_LEVELS = ["associate", "bachelor", "master_plus"] as const;

export const VISA_LABEL: Record<string, string> = {
  now: "Yes (now)",
  future: "Yes",
  no: "No",
};
