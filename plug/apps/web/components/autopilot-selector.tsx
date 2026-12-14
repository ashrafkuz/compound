"use client";
import { useState } from "react";
import { Lock, ShieldCheck } from "lucide-react";
import { AUTOPILOT_LEVELS } from "@plug/core/checks/autopilot";
import { Badge } from "@plug/ui";
import { useAnalytics } from "./analytics";

/**
 * The big autopilot selector. Picking a level shows its plain-language consent text; moving above the
 * last consented level needs the box checked (the server checks it too).
 */
export function AutopilotSelector({ current, consented, allowed, name = "autopilotLevel" }: { current: number; consented: number | null; allowed: number[]; name?: string }) {
  const [level, setLevel] = useState(current);
  const { track } = useAnalytics();
  const info = AUTOPILOT_LEVELS.find((l) => l.level === level)!;
  const mustConsent = consented === null || level > consented;
  return (
    <fieldset className="space-y-3">
      <legend className="mb-2 text-lg font-semibold">Autopilot level</legend>
      <div className="grid gap-3">
        {AUTOPILOT_LEVELS.map((l) => {
          const locked = !allowed.includes(l.level);
          const selected = level === l.level;
          return (
            <label
              key={l.level}
              className={`relative flex min-h-[44px] cursor-pointer gap-4 rounded-[20px] border-2 p-4 transition-colors ${selected ? "border-ink bg-card" : "border-line bg-card"} ${locked ? "cursor-not-allowed opacity-60" : ""}`}
            >
              <input
                type="radio"
                name={name}
                value={l.level}
                checked={selected}
                disabled={locked}
                onChange={() => {
                  setLevel(l.level);
                  track("autopilot_level_set", { level: l.level });
                }}
                className="mt-1"
                data-testid={`autopilot-${l.level}`}
              />
              <span className="flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-lg font-semibold">{l.name}</span>
                  {l.level === 1 ? <Badge tone="gray">Default</Badge> : null}
                  {locked ? (
                    <Badge tone="gray">
                      <Lock size={12} aria-hidden /> Season Pass
                    </Badge>
                  ) : null}
                </span>
                <span className="mt-1 block text-muted">{l.summary}</span>
              </span>
            </label>
          );
        })}
      </div>
      <div className="rounded-[20px] bg-ink p-5 text-paper" aria-live="polite" data-testid="consent-text">
        <p className="flex items-center gap-2 font-semibold">
          <ShieldCheck size={18} strokeWidth={1.75} aria-hidden /> What you&apos;re agreeing to
        </p>
        <p className="mt-2 text-paper/90">{info.consent}</p>
        {mustConsent ? (
          <label className="mt-3 flex min-h-[44px] items-center gap-3">
            <input type="checkbox" name="autopilotConsent" required className="[accent-color:var(--plug-yellow)]" data-testid="autopilot-consent" />
            <span>I agree. I can change this any time in Settings.</span>
          </label>
        ) : (
          <input type="hidden" name="autopilotConsent" value="on" />
        )}
      </div>
    </fieldset>
  );
}
