"use client";

import * as React from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { markEmployerApplicationComplete, markExamComplete } from "@/app/portal/actions";
import { Alert, Button } from "@/components/ui";
import type { ActionState } from "@/lib/action-state";

const STEP = {
  exam: {
    action: markExamComplete,
    label: "I\u2019ve completed the TestGorilla assessment",
    done: "TestGorilla assessment marked as complete",
    message: "Thanks! We'll let you know as soon as your result has been reviewed.",
  },
  employer: {
    action: markEmployerApplicationComplete,
    label: "I\u2019ve completed the employment application",
    done: "Employment application marked as complete",
    message: "Thanks! Admissions can see that you've submitted it.",
  },
} as const;

/** Lets the applicant tell admissions they've finished a step done outside FoundryReady. */
export function MarkStepComplete({ applicationId, step, done, label }: { applicationId: string; step: keyof typeof STEP; done: boolean; label?: string }) {
  const s = STEP[step];
  const [pending, start] = React.useTransition();
  const [res, setRes] = React.useState<ActionState>(null);
  if (done || res?.ok)
    return (
      <Alert tone="success" title={s.done}>
        {res?.message ?? s.message}
      </Alert>
    );
  return (
    <div>
      <Button variant="outline" disabled={pending} onClick={() => start(async () => setRes(await s.action(applicationId)))}>
        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
        {label ?? s.label}
      </Button>
      {res?.error && <Alert tone="danger" className="mt-3">{res.error}</Alert>}
    </div>
  );
}

