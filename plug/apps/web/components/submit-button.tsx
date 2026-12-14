"use client";
import { useFormStatus } from "react-dom";
import { buttonClasses, type ButtonVariant } from "@plug/ui";

export function SubmitButton({ children, pendingText = "Saving...", variant = "primary", className, name, value, testId }: { children: React.ReactNode; pendingText?: string; variant?: ButtonVariant; className?: string; name?: string; value?: string; testId?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} name={name} value={value} className={buttonClasses(variant, "lg", className)} data-testid={testId}>
      {pending ? pendingText : children}
    </button>
  );
}
