import type { HTMLAttributes } from "react";
import { cn } from "./cn";

export type BadgeTone = "yellow" | "ink" | "green" | "red" | "blue" | "gray";

const tones: Record<BadgeTone, string> = {
  yellow: "bg-[var(--plug-yellow)] text-[var(--plug-ink)]",
  ink: "bg-[var(--plug-ink)] text-[var(--plug-yellow)]",
  green: "bg-[var(--plug-green)] text-white",
  red: "bg-[var(--plug-red)] text-white",
  blue: "bg-[var(--plug-blue)] text-white",
  gray: "bg-[#ECEAE4] text-[var(--plug-gray-600)]",
};

export function Badge({ tone = "yellow", className, ...rest }: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return (
    <span
      className={cn("inline-flex items-center gap-1 rounded-[var(--plug-radius-pill)] px-2.5 py-0.5 text-xs font-semibold", tones[tone], className)}
      {...rest}
    />
  );
}
