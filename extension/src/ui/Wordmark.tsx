import wordmark from '../../../brand-kit/logo/wordmark-on-dark.svg';

/** The wordmark is always the supplied SVG. Minimum width 80 px. */
export function Wordmark({ width = 96 }: { width?: number }) {
  return <img src={wordmark} alt="compound." width={Math.max(80, width)} style={{ display: 'block', height: 'auto' }} />;
}
