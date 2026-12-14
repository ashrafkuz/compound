"use client";
import { useActionState, useEffect } from "react";
import { MailCheck } from "lucide-react";
import { buttonClasses } from "@plug/ui";
import { requestLinkAction, type LinkState } from "@/app/actions/auth";
import { useAnalytics } from "./analytics";

export function SignupForm({ next, cta = "Get my plug", compact, dark }: { next?: string; cta?: string; compact?: boolean; dark?: boolean }) {
  const [state, action, pending] = useActionState<LinkState, FormData>(requestLinkAction, { status: "idle" });
  const { track } = useAnalytics();
  useEffect(() => {
    if (state.status === "sent") track("signup_started");
  }, [state.status, track]);

  if (state.status === "sent") {
    return (
      <div role="status" className={`rounded-[20px] border p-5 ${dark ? "border-white/20 bg-white/5 text-paper" : "border-line bg-card"}`}>
        <div className="flex items-start gap-3">
          <MailCheck className="mt-0.5 shrink-0" size={22} strokeWidth={1.75} aria-hidden />
          <div>
            <p className="font-semibold">Check your email.</p>
            <p className={dark ? "text-paper/80" : "text-muted"}>
              We sent a sign-in link to <strong>{state.email}</strong>. It works once and expires in 15 minutes.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-3" noValidate>
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <div className={compact ? "flex flex-col gap-2 sm:flex-row" : "flex flex-col gap-3"}>
        <label className="sr-only" htmlFor="signup-email">
          School email
        </label>
        <input
          id="signup-email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@berkeley.edu"
          defaultValue={state.email}
          required
          aria-invalid={state.field === "email"}
          aria-describedby={state.status === "error" ? "signup-error" : undefined}
          className="flex-1"
        />
        <button type="submit" disabled={pending} className={buttonClasses("primary", "lg", compact ? "sm:w-auto" : "w-full")}>
          {pending ? "Sending..." : cta}
        </button>
      </div>
      <label className={`flex min-h-[44px] items-center gap-3 text-sm ${dark ? "text-paper/90" : "text-ink"}`}>
        <input type="checkbox" name="age18" aria-invalid={state.field === "age"} />
        <span>I&apos;m 18 or older</span>
      </label>
      {state.status === "error" ? (
        <p id="signup-error" role="alert" className={`text-sm font-medium ${dark ? "text-volt" : "text-bad"}`}>
          {state.message}
        </p>
      ) : (
        <p className={`text-sm ${dark ? "text-paper/70" : "text-muted"}`}>Use your school email. No password, just a link.</p>
      )}
    </form>
  );
}
