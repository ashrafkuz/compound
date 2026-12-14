"use client";
import { useMemo, useState } from "react";
import { Pill } from "@plug/ui";

/** Searchable firm checklist. Submits selected firm ids under `name`. */
export function FirmPicker({ name, firms, selected, label, hint }: { name: string; firms: Array<{ id: string; name: string }>; selected: string[]; label: string; hint?: string }) {
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set(selected));
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (n ? firms.filter((f) => f.name.toLowerCase().includes(n)) : firms).slice(0, 60);
  }, [firms, q]);
  const toggle = (id: string) => setPicked((s) => { const c = new Set(s); if (c.has(id)) c.delete(id); else c.add(id); return c; });
  return (
    <div className="space-y-2">
      <p className="font-semibold">{label}</p>
      {hint ? <p className="hint">{hint}</p> : null}
      {[...picked].map((id) => <input key={id} type="hidden" name={name} value={id} />)}
      {picked.size ? (
        <div className="flex flex-wrap gap-2">
          {[...picked].map((id) => (
            <button key={id} type="button" onClick={() => toggle(id)} aria-label={`Remove ${firms.find((f) => f.id === id)?.name}`}>
              <Pill active>{firms.find((f) => f.id === id)?.name ?? "Firm"} ×</Pill>
            </button>
          ))}
        </div>
      ) : null}
      <input type="text" placeholder="Search firms" value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Search ${label}`} />
      <div className="max-h-48 overflow-y-auto rounded-[12px] border border-line bg-card">
        {shown.map((f) => (
          <label key={f.id} className="flex min-h-[44px] cursor-pointer items-center gap-3 border-b border-line px-3 last:border-0">
            <input type="checkbox" checked={picked.has(f.id)} onChange={() => toggle(f.id)} />
            <span>{f.name}</span>
          </label>
        ))}
      </div>
    </div>
  );
}
