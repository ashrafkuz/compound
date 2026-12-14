import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/** Node-only half of instrumentation.ts: load the repo-root .env (existing values win). */
export function loadRootEnv() {
  const root = resolve(process.cwd(), "../..");
  const file = resolve(root, ".env");
  if (!existsSync(file) || !existsSync(resolve(root, "pnpm-workspace.yaml"))) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)?\s*$/);
    if (!m) continue;
    let v = (m[2] ?? "").trim();
    if (/^(["'`]).*\1$/.test(v)) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, "");
    if (process.env[m[1]!] === undefined || process.env[m[1]!] === "") process.env[m[1]!] = v;
  }
}

loadRootEnv();
