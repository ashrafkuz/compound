import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { INDUSTRIES, PROGRAM_TYPES, type AtsType, type EligibilityGroup, type Industry, type ProgramType, type WorkAuthRule } from "@plug/core";
import type { ProgramDraft } from "./types";
import { programKeyFor } from "./util";

export const REGISTRY_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "registry");

/** RFC 4180-ish CSV: quoted fields, doubled quotes, CRLF or LF. */
export function parseCsv(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let q = false;
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i]!;
    if (q) {
      if (c === '"' && csv[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && csv[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((f) => f.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== "")) rows.push(row);
  return rows;
}

export const REGISTRY_COLUMNS = [
  "firm", "title", "program_type", "track", "class_years", "eligibility_groups", "work_auth_rule", "locations",
  "last_cycle", "last_opened", "last_closed", "rolling", "apply_url", "ats_type", "source_url", "notes", "confidence",
] as const;

const list = (s: string | undefined) => (s ?? "").split(";").map((x) => x.trim()).filter(Boolean);

function isoDate(s: string | undefined): string | null {
  if (!s?.trim()) return null;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s.trim()) ? `${s.trim()}T12:00:00Z` : s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export class RegistryCsvError extends Error {}

/**
 * Admin CSV import for the early-programs registry. Every row becomes a draft for QA; last cycle's dates go
 * to program_cycles so forecasts work. Unknown fields stay unknown (empty class years, "unknown" work auth).
 */
export function importRegistryCsv(csv: string): ProgramDraft[] {
  const rows = parseCsv(csv.replace(/^﻿/, ""));
  if (!rows.length) return [];
  const header = rows[0]!.map((h) => h.trim().toLowerCase());
  for (const required of ["firm", "title", "program_type"]) {
    if (!header.includes(required)) throw new RegistryCsvError(`registry CSV is missing the "${required}" column`);
  }
  const col = (r: string[], name: string) => {
    const i = header.indexOf(name);
    return i >= 0 ? (r[i] ?? "").trim() : "";
  };
  const out: ProgramDraft[] = [];
  rows.slice(1).forEach((r, idx) => {
    const firm = col(r, "firm");
    const title = col(r, "title");
    if (!firm || !title || firm.startsWith("#")) return;
    const type = col(r, "program_type") as ProgramType;
    if (!PROGRAM_TYPES.includes(type)) throw new RegistryCsvError(`row ${idx + 2}: unknown program_type "${type}"`);
    const track = col(r, "track") as Industry;
    const war = (col(r, "work_auth_rule") || "unknown") as WorkAuthRule;
    if (!["any", "no_sponsorship", "require_us_person", "unknown"].includes(war)) throw new RegistryCsvError(`row ${idx + 2}: unknown work_auth_rule "${war}"`);
    const lastCycle = col(r, "last_cycle");
    const conf = Number(col(r, "confidence"));
    out.push({
      firmName: firm, programKey: programKeyFor(firm, title), title, programType: type,
      track: track && INDUSTRIES.includes(track) ? track : null,
      locations: list(col(r, "locations")),
      classYears: list(col(r, "class_years")).map(Number).filter((n) => n >= 1 && n <= 4),
      gradWindow: null,
      eligibilityGroups: list(col(r, "eligibility_groups")) as EligibilityGroup[],
      workAuthRule: war,
      // The registry holds last cycle's dates; this cycle's open/close come from forecasts until confirmed.
      opensAt: null, closesAt: null,
      rolling: /^(true|yes|1)$/i.test(col(r, "rolling")),
      applyUrl: col(r, "apply_url") || col(r, "source_url") || `registry:${programKeyFor(firm, title)}`,
      atsType: ((col(r, "ats_type") || "other") as AtsType),
      requisitionId: null, comp: null, description: col(r, "notes") || null, foundFirst: false,
      confidence: Number.isFinite(conf) && col(r, "confidence") !== "" ? conf : 0.6,
      method: "registry",
      lastCycle: lastCycle ? { cycle: lastCycle, openedAt: isoDate(col(r, "last_opened")), closedAt: isoDate(col(r, "last_closed")) } : null,
      notes: col(r, "notes") || null,
      sourceUrl: col(r, "source_url") || null,
    });
  });
  return out;
}

export function loadRegistryFile(name = "early-programs.csv"): ProgramDraft[] {
  return importRegistryCsv(readFileSync(join(REGISTRY_DIR, name), "utf8"));
}

export interface AtsBoardEntry {
  firm: string;
  ats: "greenhouse" | "lever" | "ashby" | "smartrecruiters" | "workday";
  board: string;
  workday?: { host: string; tenant: string; site: string };
  industry: string;
  verified: boolean;
  evidence?: string;
}

export function loadAtsBoards(): AtsBoardEntry[] {
  const raw = JSON.parse(readFileSync(join(REGISTRY_DIR, "ats-boards.json"), "utf8")) as { boards: AtsBoardEntry[] };
  return raw.boards;
}
