#!/usr/bin/env python3
"""Cross-check the TypeScript tell scanner (packages/humanizer/src/tells.ts) against tools/check_tells.py.

Runs both scanners over every packages/humanizer/test/corpus/*.txt file and compares the ordered list of
(flag kind, line) pairs. Prints a per-file report and exits non-zero on any mismatch.

Usage: python3 tools/check_tells_crosscheck.py [corpus files...]
"""

import collections
import glob
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True  # keep tools/ free of __pycache__
sys.path.insert(0, os.path.join(ROOT, "tools"))

import check_tells  # noqa: E402


def ts_scan(files):
    cmd = ["npx", "--no-install", "tsx", "packages/humanizer/scripts/scan.ts", *files]
    res = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True)
    if res.returncode != 0:
        sys.stderr.write(res.stderr)
        raise SystemExit(f"TS scanner failed with exit code {res.returncode}")
    out = json.loads(res.stdout)
    if len(files) == 1:
        out = {files[0]: out}
    return out


def main():
    files = sys.argv[1:] or sorted(glob.glob(os.path.join(ROOT, "packages/humanizer/test/corpus/*.txt")))
    if not files:
        raise SystemExit("no corpus files found")
    rel = [os.path.relpath(f, ROOT) for f in files]
    ts = ts_scan(rel)
    mismatches = 0
    total = 0
    for f in rel:
        with open(os.path.join(ROOT, f), encoding="utf-8") as fh:
            text = fh.read()
        py_flags, _ = check_tells.scan(text)
        py_pairs = [(k, ln) for k, ln, _ in py_flags]
        ts_pairs = [(fl["kind"], fl["line"]) for fl in ts[f]["flags"]]
        total += len(py_pairs)
        if py_pairs == ts_pairs:
            print(f"ok   {f}: {len(py_pairs)} flag(s)")
            continue
        mismatches += 1
        print(f"FAIL {f}: python {len(py_pairs)} flag(s), ts {len(ts_pairs)} flag(s)")
        pc, tc = collections.Counter(py_pairs), collections.Counter(ts_pairs)
        for key in sorted(set(pc) | set(tc), key=str):
            if pc[key] != tc[key]:
                print(f"     {key[0]!r} line {key[1]}: python {pc[key]}, ts {tc[key]}")
        if pc == tc:
            print("     same flags, different order")
    print(f"\n{len(rel)} file(s), {total} python flag(s), {mismatches} mismatch(es).")
    sys.exit(1 if mismatches else 0)


if __name__ == "__main__":
    main()
