import { execFileSync, spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const hasPython = spawnSync("python3", ["--version"]).status === 0;

describe("check_tells.py cross-check", () => {
  it.skipIf(!hasPython)("TS port flags the corpus exactly like the python scanner", () => {
    const out = execFileSync("python3", ["tools/check_tells_crosscheck.py"], { cwd: root, encoding: "utf8", timeout: 60_000 });
    expect(out).toMatch(/0 mismatch\(es\)/);
    expect(out).not.toMatch(/^FAIL/m);
  });
});
