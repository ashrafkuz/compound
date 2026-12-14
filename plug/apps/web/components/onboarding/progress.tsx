export const STEP_TITLES = ["Resume", "Basics", "What you want", "Eligibility", "Work authorization", "Your voice", "Settings"];

export function OnboardingProgress({ step }: { step: number }) {
  const pct = Math.round((step / STEP_TITLES.length) * 100);
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-sm">
        <span className="font-semibold">Step {step} of {STEP_TITLES.length}: {STEP_TITLES[step - 1]}</span>
        <span className="text-muted">{pct}%</span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Onboarding progress">
        <div className="h-full rounded-full bg-ink" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
