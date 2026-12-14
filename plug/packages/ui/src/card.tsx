import type { HTMLAttributes } from "react";
import { cn } from "./cn";

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  tone?: "white" | "ink" | "paper";
  padded?: boolean;
}

export function Card({ tone = "white", padded = true, className, ...rest }: CardProps) {
  const tones = {
    white: "bg-[var(--plug-white)] text-[var(--plug-ink)] border border-[var(--plug-gray-300)]",
    paper: "bg-[var(--plug-paper)] text-[var(--plug-ink)] border border-[var(--plug-gray-300)]",
    ink: "bg-[var(--plug-ink)] text-[var(--plug-paper)]",
  } as const;
  return <div className={cn("rounded-[var(--plug-radius-card)]", tones[tone], padded && "p-5", className)} {...rest} />;
}
