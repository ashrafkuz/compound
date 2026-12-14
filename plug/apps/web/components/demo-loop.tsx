import { Badge } from "@plug/ui";
import { Send, Clock } from "lucide-react";

const CARDS = [
  { firm: "Example Capital", program: "Sophomore Insight Program", note: "Opens Jan 6. You qualify.", tag: "Found first" },
  { firm: "Larkspur Consulting", program: "Early Insight Day", note: "Drafted in your voice. Tap to send.", tag: "Ready" },
  { firm: "Copperline Tech", program: "Summer Internship (SWE)", note: "Sent. Confirmation saved to your tracker.", tag: "Sent" },
];

/** Placeholder for the 20-second demo loop: a CSS-animated stack of review cards. */
export function DemoLoop() {
  return (
    <div aria-label="Plug review queue preview" role="img" className="relative mx-auto h-[300px] w-full max-w-[340px]">
      <div className="demo-stack relative h-full">
        {CARDS.map((c, i) => (
          <div key={c.firm} className="demo-card absolute inset-x-0 top-0 rounded-[20px] border border-line bg-card p-5 shadow-[0_1px_0_rgba(0,0,0,0.04)]" style={{ zIndex: 3 - i, top: i * 10 }}>
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-muted">{c.firm}</span>
              <Badge tone={c.tag === "Sent" ? "green" : c.tag === "Found first" ? "ink" : "yellow"}>{c.tag}</Badge>
            </div>
            <p className="display mt-3 text-2xl">{c.program}</p>
            <p className="mt-2 flex items-center gap-2 text-sm text-muted">
              <Clock size={16} strokeWidth={1.75} aria-hidden /> Closes Feb 1
            </p>
            <div className="mt-4 rounded-[12px] bg-paper p-3 text-sm">
              &quot;I ran weekend shifts at a coffee shop and cut opening prep from 50 to 35 minutes...&quot;
            </div>
            <div className="mt-4 flex items-center gap-2 text-sm font-semibold">
              <Send size={16} strokeWidth={1.75} aria-hidden /> {c.note}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
