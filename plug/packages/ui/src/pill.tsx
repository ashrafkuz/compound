import type { HTMLAttributes } from "react";
import { cn } from "./cn";

export interface PillProps extends HTMLAttributes<HTMLSpanElement> {
  active?: boolean;
}

/** Rounded 999px chip, echoing the bubble. */
export function Pill({ active, className, ...rest }: PillProps) {
  return (
    <span
      className={cn(
        "inline-flex min-h-[32px] items-center gap-1.5 rounded-[var(--plug-radius-pill)] border px-3 text-sm font-medium",
        active
          ? "border-[var(--plug-ink)] bg-[var(--plug-ink)] text-[var(--plug-paper)]"
          : "border-[var(--plug-gray-300)] bg-[var(--plug-white)] text-[var(--plug-ink)]",
        className,
      )}
      {...rest}
    />
  );
}
