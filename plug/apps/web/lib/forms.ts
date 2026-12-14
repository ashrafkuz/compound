/** Small FormData helpers for server actions. */
export function str(form: FormData, key: string, max = 500): string {
  const v = form.get(key);
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}
export function optStr(form: FormData, key: string, max = 500): string | null {
  const v = str(form, key, max);
  return v ? v : null;
}
export function bool(form: FormData, key: string): boolean {
  const v = form.get(key);
  return v === "on" || v === "true" || v === "1" || v === "yes";
}
export function int(form: FormData, key: string, min: number, max: number): number | null {
  const n = Number(str(form, key, 20));
  return Number.isFinite(n) && str(form, key) !== "" ? Math.max(min, Math.min(max, Math.round(n))) : null;
}
export function list(form: FormData, key: string, max = 50): string[] {
  return form.getAll(key).filter((v): v is string => typeof v === "string").map((v) => v.trim()).filter(Boolean).slice(0, max);
}
export function csvList(form: FormData, key: string, max = 20): string[] {
  return str(form, key, 2000).split(/[,\n]/).map((s) => s.trim()).filter(Boolean).slice(0, max);
}
export function lines(form: FormData, key: string, max = 30): string[] {
  return str(form, key, 8000).split(/\n/).map((s) => s.replace(/^[-*•]\s*/, "").trim()).filter(Boolean).slice(0, max);
}
