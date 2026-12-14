import type { SVGProps } from "react";

/** Geometry from brand/plug-mark.svg (viewBox 0 0 100 100). */
const INK = "#111111";
const YELLOW = "#FFD60A";
const PAPER = "#FAF8F2";

export interface MarkProps extends Omit<SVGProps<SVGSVGElement>, "children"> {
  size?: number;
  /** On an ink background the prongs turn paper colored. */
  onDark?: boolean;
  title?: string;
}

function MarkShapes({ onDark, small }: { onDark?: boolean; small?: boolean }) {
  const prong = onDark ? PAPER : INK;
  return (
    <>
      <rect x="36" y="10" width="8" height="20" rx="4" fill={prong} />
      <rect x="56" y="10" width="8" height="20" rx="4" fill={prong} />
      <rect x="10" y="26" width="80" height="54" rx="20" fill={YELLOW} />
      <path d="M24 76 L18 94 L42 79 Z" fill={YELLOW} />
      {/* Drop the text lines below 24px (brand rule). */}
      {small ? null : (
        <>
          <rect x="27" y="44" width="46" height="7" rx="3.5" fill={INK} />
          <rect x="27" y="57" width="28" height="7" rx="3.5" fill={INK} />
        </>
      )}
    </>
  );
}

export function PlugMark({ size = 32, onDark, title = "Plug", ...rest }: MarkProps) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} role="img" aria-label={title} {...rest}>
      <MarkShapes onDark={onDark} small={size < 24} />
    </svg>
  );
}

export function PlugAppIcon({ size = 48, title = "Plug", ...rest }: Omit<MarkProps, "onDark">) {
  return (
    <svg viewBox="0 0 1024 1024" width={size} height={size} role="img" aria-label={title} {...rest}>
      <rect width="1024" height="1024" rx="230" fill={INK} />
      <g transform="translate(152 152) scale(7.2)">
        <MarkShapes onDark small={size < 24} />
      </g>
    </svg>
  );
}

/** Mark + "plug" wordmark. The wordmark uses the display font (Plus Jakarta Sans 800) via CSS. */
export function PlugLockup({ height = 32, onDark, className }: { height?: number; onDark?: boolean; className?: string }) {
  return (
    <span className={className} style={{ display: "inline-flex", alignItems: "center", gap: height * 0.12, lineHeight: 1 }} aria-label="Plug">
      <PlugMark size={height} onDark={onDark} aria-hidden title="" />
      <span
        aria-hidden
        style={{
          fontFamily: "var(--plug-font-display)",
          fontWeight: 800,
          fontSize: height * 0.82,
          letterSpacing: "-0.03em",
          color: onDark ? PAPER : INK,
          transform: `translateY(-${height * 0.04}px)`,
        }}
      >
        plug
      </span>
    </span>
  );
}

export const PLUG_MARK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="36" y="10" width="8" height="20" rx="4" fill="${INK}"/><rect x="56" y="10" width="8" height="20" rx="4" fill="${INK}"/><rect x="10" y="26" width="80" height="54" rx="20" fill="${YELLOW}"/><path d="M24 76 L18 94 L42 79 Z" fill="${YELLOW}"/><rect x="27" y="44" width="46" height="7" rx="3.5" fill="${INK}"/><rect x="27" y="57" width="28" height="7" rx="3.5" fill="${INK}"/></svg>`;

export const PLUG_APP_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><rect width="1024" height="1024" rx="230" fill="${INK}"/><g transform="translate(152 152) scale(7.2)"><rect x="36" y="10" width="8" height="20" rx="4" fill="${PAPER}"/><rect x="56" y="10" width="8" height="20" rx="4" fill="${PAPER}"/><rect x="10" y="26" width="80" height="54" rx="20" fill="${YELLOW}"/><path d="M24 76 L18 94 L42 79 Z" fill="${YELLOW}"/><rect x="27" y="44" width="46" height="7" rx="3.5" fill="${INK}"/><rect x="27" y="57" width="28" height="7" rx="3.5" fill="${INK}"/></g></svg>`;
