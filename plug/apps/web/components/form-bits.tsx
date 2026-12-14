import type { InputHTMLAttributes, ReactNode } from "react";

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      {children}
      {hint ? <span className="hint mt-1 block">{hint}</span> : null}
    </label>
  );
}

export function TextField({ label, hint, ...rest }: { label: string; hint?: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <Field label={label} hint={hint}>
      <input type="text" {...rest} />
    </Field>
  );
}

export function CheckRow({ label, hint, ...rest }: { label: ReactNode; hint?: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="flex min-h-[44px] cursor-pointer items-start gap-3 py-2">
      <input type="checkbox" className="mt-0.5 shrink-0" {...rest} />
      <span>
        <span className="block">{label}</span>
        {hint ? <span className="hint block">{hint}</span> : null}
      </span>
    </label>
  );
}

export function ErrorNote({ error }: { error?: string }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-[12px] border border-bad bg-card p-3 text-sm font-medium text-bad">
      {error}
    </p>
  );
}
