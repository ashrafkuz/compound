// Prints the TS port's tell flags as JSON, for tools/check_tells_crosscheck.py.
// Usage: npx tsx packages/humanizer/scripts/scan.ts <file> [more files...]
//   one file  -> { "flags": [{kind, line, snippet}], "stats": {...}|null }
//   many files -> { "<file>": { flags, stats }, ... }
import { readFileSync } from "node:fs";
import { scanTells } from "../src/tells";

const files = process.argv.slice(2);
if (!files.length) {
  console.error("usage: scan.ts <file> [more files...]");
  process.exit(2);
}
const scan = (f: string) => scanTells(readFileSync(f, "utf8"));
const out = files.length === 1 ? scan(files[0]!) : Object.fromEntries(files.map((f) => [f, scan(f)]));
process.stdout.write(JSON.stringify(out, null, 2) + "\n");
