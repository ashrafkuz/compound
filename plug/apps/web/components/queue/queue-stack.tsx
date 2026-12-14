"use client";
import { useCallback, useRef, useState, useTransition } from "react";
import { Ban, CalendarClock, ExternalLink, RefreshCw, Send, SkipForward, TriangleAlert } from "lucide-react";
import { Badge, Button, buttonClasses } from "@plug/ui";
import type { QueueCard } from "@/lib/queue-data";
import { neverFirmAction, regenerateAnswerAction, sendApplicationAction, skipApplicationAction, type ActionResult } from "@/app/actions/queue";
import { useAnalytics } from "../analytics";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmt = (iso: string) => { const d = new Date(iso); return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`; };

function AnswerEditor({ a, value, onChange }: { a: QueueCard["answers"][number]; value: string; onChange: (v: string) => void }) {
  const [instruction, setInstruction] = useState("");
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const over = a.maxLength !== null && value.length > a.maxLength;
  return (
    <div className="space-y-2">
      <label className="block text-sm font-semibold" htmlFor={`ans-${a.id}`}>{a.question}</label>
      <textarea id={`ans-${a.id}`} value={value} onChange={(e) => onChange(e.target.value)} rows={Math.min(10, Math.max(3, Math.ceil(value.length / 70)))} data-testid="answer-text" />
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        {a.maxLength ? <span className={over ? "font-semibold text-bad" : ""}>{value.length} / {a.maxLength} characters</span> : <span>{value.length} characters</span>}
        {a.edited ? <Badge tone="gray">Edited</Badge> : null}
        <button type="button" className="ml-auto inline-flex min-h-[44px] items-center gap-1 font-semibold text-ink" onClick={() => setOpen((o) => !o)}>
          <RefreshCw size={14} aria-hidden /> Regenerate
        </button>
      </div>
      {a.flags.length ? (
        <ul className="space-y-1 rounded-[12px] border border-bad p-2 text-sm text-bad">
          {a.flags.map((f) => <li key={f} className="flex gap-1"><TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden />{f}</li>)}
        </ul>
      ) : null}
      {open ? (
        <div className="flex flex-col gap-2 sm:flex-row">
          <input type="text" value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="Optional: mention my DECA finals" aria-label="Instruction for the rewrite" />
          <Button variant="dark" disabled={pending} onClick={() => start(async () => {
            const r = await regenerateAnswerAction(a.id, instruction);
            if (r.ok) { if (r.text) onChange(r.text); setMsg(r.message); setOpen(false); } else setMsg(r.error);
          })}>{pending ? "Rewriting..." : "Rewrite"}</Button>
        </div>
      ) : null}
      {msg ? <p className="text-sm text-muted" role="status">{msg}</p> : null}
    </div>
  );
}

function Card({ c, onDone, swipeable }: { c: QueueCard; onDone: (msg: string) => void; swipeable: boolean }) {
  const [values, setValues] = useState<Record<string, string>>(Object.fromEntries(c.answers.map((a) => [a.id, a.answer])));
  const [error, setError] = useState<string | null>(null);
  const [capConfirm, setCapConfirm] = useState<{ cap: number; used: number } | null>(null);
  const [pending, start] = useTransition();
  const [dx, setDx] = useState(0);
  const startX = useRef<number | null>(null);
  const { track } = useAnalytics();
  const dirty = c.answers.some((a) => values[a.id]?.trim() !== a.answer.trim());
  const needsYou = c.status === "needs_you";

  const handle = (r: ActionResult) => {
    if (r.ok) onDone(r.message);
    else if (r.needsCapConfirm) setCapConfirm(r.needsCapConfirm);
    else setError(r.error);
  };
  const send = useCallback((useCapSlot = false) => start(async () => {
    setError(null);
    const edits = Object.fromEntries(c.answers.filter((a) => values[a.id]?.trim() !== a.answer.trim()).map((a) => [a.id, values[a.id]!]));
    if (Object.keys(edits).length) track("draft_edited", { count: Object.keys(edits).length });
    const r = await sendApplicationAction({ applicationId: c.id, useCapSlot, edits });
    if (r.ok) track("application_queued", { reason: "student_approved" });
    handle(r);
  }), [c, values, track]); // eslint-disable-line react-hooks/exhaustive-deps
  const skip = () => start(async () => handle(await skipApplicationAction(c.id)));
  const never = () => { if (confirm(`Never apply to ${c.firm}? Plug will skip everything from them.`)) start(async () => handle(await neverFirmAction(c.id))); };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!swipeable || (e.target as HTMLElement).closest("textarea,input,button,a")) return;
    startX.current = e.clientX;
  };
  const onPointerMove = (e: React.PointerEvent) => { if (startX.current !== null) setDx(e.clientX - startX.current); };
  const onPointerUp = () => {
    if (startX.current === null) return;
    startX.current = null;
    if (dx > 110 && !needsYou) send();
    else if (dx < -110) skip();
    setDx(0);
  };

  return (
    <article
      className="rounded-[20px] border border-line bg-card p-5 touch-pan-y"
      style={swipeable && dx ? { transform: `translateX(${dx}px) rotate(${dx / 30}deg)`, transition: "none" } : { transition: "transform 0.2s" }}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
      data-testid="queue-card" aria-label={`${c.firm}: ${c.program}`}
    >
      {swipeable && dx ? (
        <p className={`mb-2 text-center text-sm font-bold ${dx > 0 ? "text-ok" : "text-muted"}`}>{dx > 0 ? (needsYou ? "" : "Release to send") : "Release to skip"}</p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-muted">{c.firm}</span>
        {needsYou ? <Badge tone="red">Needs you</Badge> : <Badge>Ready</Badge>}
        {c.cap !== null ? <Badge tone="ink">{c.cap - c.capUsed} of {c.cap} slots left</Badge> : null}
      </div>
      <h2 className="display mt-2 text-2xl">{c.program}</h2>
      {c.closesAt ? <p className="mt-1 flex items-center gap-1 text-sm text-muted"><CalendarClock size={16} aria-hidden /> Deadline {fmt(c.closesAt)}</p> : null}
      {c.fitReason ? <p className="mt-2 text-sm">{c.fitReason}</p> : null}
      {needsYou && c.needsYouReason ? (
        <p className="mt-3 rounded-[12px] bg-paper p-3 text-sm">{c.needsYouReason}</p>
      ) : c.queueReasons.length ? (
        <p className="mt-3 text-sm text-muted">Waiting on you because: {c.queueReasons.slice(0, 3).join("; ")}.</p>
      ) : null}

      {c.answers.length ? (
        <div className="mt-4 space-y-5">{c.answers.map((a) => <AnswerEditor key={a.id} a={a} value={values[a.id] ?? ""} onChange={(v) => setValues((s) => ({ ...s, [a.id]: v }))} />)}</div>
      ) : <p className="mt-4 text-sm text-muted">No written questions on this one. Plug filled the standard fields from your profile.</p>}

      {c.screenshots.length ? (
        <div className="mt-4">
          <p className="mb-2 text-sm font-semibold">The filled form</p>
          <div className="flex gap-2 overflow-x-auto">
            {c.screenshots.map((s) => (
              <a key={s.id} href={s.url} target="_blank" rel="noopener noreferrer" className="shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={s.url} alt={`Filled form for ${c.firm}`} className="h-40 w-auto rounded-[12px] border border-line object-cover object-top" data-testid="queue-screenshot" />
              </a>
            ))}
          </div>
        </div>
      ) : null}

      {error ? <p role="alert" className="mt-3 text-sm font-medium text-bad">{error}</p> : null}
      {capConfirm ? (
        <div role="alertdialog" aria-label="Use a capped slot" className="mt-4 space-y-3 rounded-[20px] bg-ink p-4 text-paper">
          <p>{c.firm} takes only {capConfirm.cap} applications per candidate this cycle. You&apos;ve used {capConfirm.used}. Use one of your {capConfirm.cap} slots on this?</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => { setCapConfirm(null); send(true); }} disabled={pending} data-testid="cap-confirm">Use one of my {capConfirm.cap} slots</Button>
            <Button variant="ghost" className="text-paper hover:bg-white/10" onClick={() => setCapConfirm(null)}>Not this one</Button>
          </div>
        </div>
      ) : null}

      <div className="mt-5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {needsYou ? (
          <a href={c.applyUrl} target="_blank" rel="noopener noreferrer" className={buttonClasses("primary", "md", "col-span-2")}>
            <ExternalLink size={18} aria-hidden /> Finish on their site
          </a>
        ) : (
          <Button className="col-span-2" disabled={pending} onClick={() => send()} data-testid="queue-send">
            <Send size={18} aria-hidden /> {pending ? "Working..." : dirty ? "Edit and send" : "Send"}
          </Button>
        )}
        <Button variant="secondary" disabled={pending} onClick={skip} data-testid="queue-skip"><SkipForward size={18} aria-hidden /> Skip</Button>
        <Button variant="secondary" disabled={pending} onClick={never}><Ban size={18} aria-hidden /> Never this firm</Button>
      </div>
    </article>
  );
}

export function QueueStack({ cards }: { cards: QueueCard[] }) {
  const [left, setLeft] = useState(cards);
  const [toast, setToast] = useState<string | null>(null);
  const done = (id: string) => (msg: string) => {
    setLeft((l) => l.filter((c) => c.id !== id));
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };
  return (
    <div>
      {toast ? <div role="status" className="fixed inset-x-4 bottom-20 z-50 rounded-[12px] bg-ink p-4 text-paper md:bottom-6 md:left-auto md:right-6 md:w-96">{toast}</div> : null}
      {left.length === 0 ? (
        <div className="rounded-[20px] border border-line bg-card p-8 text-center" data-testid="queue-empty">
          <p className="display text-2xl">Nothing waiting on you. Plug is still looking.</p>
        </div>
      ) : (
        <>
          <p className="mb-3 text-sm text-muted md:hidden">{left.length} waiting. Swipe right to send, left to skip, or use the buttons.</p>
          {/* Mobile: a stack, top card only. Desktop: a list. */}
          <div className="md:hidden">
            <div className="relative">
              {left.slice(1, 3).map((c, i) => (
                <div key={c.id} aria-hidden className="absolute inset-x-0 top-0 h-24 rounded-[20px] border border-line bg-card" style={{ transform: `translateY(${(i + 1) * -8}px) scale(${1 - (i + 1) * 0.03})`, zIndex: -1 - i }} />
              ))}
              <Card key={left[0]!.id} c={left[0]!} onDone={done(left[0]!.id)} swipeable />
            </div>
          </div>
          <div className="hidden space-y-4 md:block">
            {left.map((c) => <Card key={c.id} c={c} onDone={done(c.id)} swipeable={false} />)}
          </div>
        </>
      )}
    </div>
  );
}
