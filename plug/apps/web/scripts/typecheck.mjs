// Type-checks apps/web (and packages/ui) with the same tsconfig `tsc -p` uses, failing on any error in
// those files. Errors that live in sibling workspace packages are printed as warnings: those packages
// own their own typecheck, and their in-progress state shouldn't block the web build.
import ts from "typescript";
import { dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(here, "..");
const uiRoot = resolve(webRoot, "../../packages/ui");
const configPath = resolve(webRoot, "tsconfig.json");
const cfg = ts.getParsedCommandLineOfConfigFile(configPath, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: (d) => { throw new Error(ts.flattenDiagnosticMessageText(d.messageText, "\n")); } });
const program = ts.createProgram({ rootNames: cfg.fileNames, options: { ...cfg.options, noEmit: true, incremental: false } });
const diags = ts.getPreEmitDiagnostics(program);
const host = { getCanonicalFileName: (f) => f, getCurrentDirectory: () => webRoot, getNewLine: () => "\n" };
const mine = [];
const theirs = [];
for (const d of diags) {
  const f = d.file?.fileName ? resolve(d.file.fileName) : "";
  (f && !f.startsWith(webRoot) && !f.startsWith(uiRoot) ? theirs : mine).push(d);
}
if (theirs.length) {
  const files = [...new Set(theirs.map((d) => relative(webRoot, d.file.fileName)))];
  console.warn(`typecheck: ${theirs.length} error(s) in sibling packages (not blocking the web build): ${files.join(", ")}`);
}
if (mine.length) {
  console.error(ts.formatDiagnosticsWithColorAndContext(mine, host));
  console.error(`typecheck: ${mine.length} error(s) in apps/web or packages/ui`);
  process.exit(1);
}
console.log("typecheck: apps/web and packages/ui are clean");
