import type { ButtonHTMLAttributes } from "react";
import { cn } from "./cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "dark" | "danger";
export type ButtonSize = "md" | "lg" | "sm";

const base =
  "inline-flex items-center justify-center gap-2 rounded-[var(--plug-radius-control)] font-semibold transition-colors " +
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--plug-blue)] " +
  "disabled:cursor-not-allowed disabled:opacity-50 select-none";

const variants: Record<ButtonVariant, string> = {
  // Ink text on yellow (13.38:1). Never yellow text on light surfaces.
  primary: "bg-[var(--plug-yellow)] text-[var(--plug-ink)] hover:bg-[#F5CB00] active:bg-[#EBC300]",
  secondary: "bg-[var(--plug-white)] text-[var(--plug-ink)] border border-[var(--plug-gray-300)] hover:border-[var(--plug-ink)]",
  ghost: "bg-transparent text-[var(--plug-ink)] hover:bg-black/5",
  dark: "bg-[var(--plug-ink)] text-[var(--plug-paper)] hover:bg-[#2a2a2a]",
  danger: "bg-[var(--plug-red)] text-white hover:bg-[#9a1e14]",
};

const sizes: Record<ButtonSize, string> = {
  sm: "min-h-[44px] px-3 text-sm",
  md: "min-h-[44px] px-4 text-[15px]",
  lg: "min-h-[52px] px-6 text-base",
};

export function buttonClasses(variant: ButtonVariant = "primary", size: ButtonSize = "md", extra?: string) {
  return cn(base, variants[variant], sizes[size], extra);
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
}

export function Button({ variant = "primary", size = "md", block, className, type = "button", ...rest }: ButtonProps) {
  return <button type={type} className={buttonClasses(variant, size, cn(block && "w-full", className))} {...rest} />;
}
