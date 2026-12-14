// Plug mock ATS: a zero-dependency Node http server that serves Greenhouse, Lever and Ashby style apply pages and
// listing APIs from a deterministic synthetic catalog. Run: `tsx apps/mock-ats/src/server.ts` (PORT, default 4100).
//
// Routes
//   GET  /                                              index of all seed jobs
//   GET  /greenhouse/:board/jobs/:id                    Greenhouse apply page      POST same path to submit
//   GET  /greenhouse/:board/jobs/:id/confirmation       Greenhouse confirmation
//   GET  /lever/:board/:id  (also /lever/:board/:id/apply)  Lever posting + apply form  POST /lever/:board/:id/apply
//   GET  /lever/:board/:id/thanks                       Lever confirmation
//   GET  /ashby/:board/:id  (also /ashby/:board/:id/application)  Ashby apply page  POST /ashby/:board/:id/application
//   GET  /ashby/:board/:id/application/submitted        Ashby confirmation
//   GET  /greenhouse/v1/boards/:board/jobs[?content=true]  and  /greenhouse/v1/boards/:board/jobs/:id
//   GET  /lever/v0/postings/:board?mode=json
//   GET  /ashby/posting-api/job-board/:board[?includeCompensation=true]
//   GET  /assessment/:ats/:board/:id, /__captcha/*      blocker stand-ins
//   GET  /__submissions   POST /__reset   GET /healthz
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { pathToFileURL } from "node:url";
import { allJobs, getJob, jobFeatures, jobsForBoard, type MockAts, type MockJob } from "./catalog";
import { buildForm, normalize, validate, type UploadedFile } from "./forms";
import { ashbyBoard, greenhouseBoard, greenhouseJob, leverPostings } from "./listings";
import { parseBody } from "./multipart";
import { renderAccountWall, renderApply, renderAssessment, renderCaptchaFrame, renderConfirmation, renderIndex } from "./render";

export interface MockSubmission {
  id: string;
  ats: MockAts;
  board: string;
  jobId: string;
  jobTitle: string;
  firmName: string;
  receivedAt: string;
  /** Raw POST fields by input name. */
  fields: Record<string, string | string[]>;
  /** Uploaded files (content is not kept, only name and size). */
  files: UploadedFile[];
  /** Semantic view keyed by field key (first_name, email, work_auth, eeo_gender, resume, why_firm, ...), option labels not values. */
  values: Record<string, string>;
}

const MAX_BODY = 12 * 1024 * 1024;

export interface MockAtsState { submissions: MockSubmission[]; rejected: Array<{ ats: MockAts; board: string; jobId: string; errors: string[]; at: string }> }

function send(res: ServerResponse, status: number, body: string | Buffer, type = "text/html; charset=utf-8", extra: Record<string, string> = {}) {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store", ...extra });
  res.end(body);
}
const json = (res: ServerResponse, status: number, data: unknown) => send(res, status, JSON.stringify(data, null, 2), "application/json; charset=utf-8", { "access-control-allow-origin": "*" });

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error("body too large")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function baseUrl(req: IncomingMessage): string {
  return `http://${req.headers.host ?? "localhost"}`;
}

function notFound(res: ServerResponse) {
  send(res, 404, `<!DOCTYPE html><html><head><title>Not found</title></head><body><h1>Page not found</h1><p>The job you are looking for is no longer open.</p></body></html>`);
}

/** Match an apply-related path; returns the job and the sub-route ("", "apply", "application", "confirmation", ...). */
function matchApply(path: string): { ats: MockAts; board: string; id: string; rest: string } | null {
  let m = path.match(/^\/greenhouse\/([^/]+)\/jobs\/([^/]+)(?:\/(confirmation))?\/?$/);
  if (m) return { ats: "greenhouse", board: m[1]!, id: m[2]!, rest: m[3] ?? "" };
  m = path.match(/^\/lever\/([^/]+)\/([^/]+)(?:\/(apply|thanks))?\/?$/);
  if (m && m[1] !== "v0") return { ats: "lever", board: m[1]!, id: m[2]!, rest: m[3] ?? "" };
  m = path.match(/^\/ashby\/([^/]+)\/([^/]+)(?:\/(application(?:\/submitted)?))?\/?$/);
  if (m && m[1] !== "posting-api") return { ats: "ashby", board: m[1]!, id: m[2]!, rest: m[3] ?? "" };
  return null;
}

function confirmationPath(job: MockJob) {
  if (job.ats === "greenhouse") return `/greenhouse/${job.firm.slug}/jobs/${job.id}/confirmation`;
  if (job.ats === "lever") return `/lever/${job.firm.slug}/${job.id}/thanks`;
  return `/ashby/${job.firm.slug}/${job.id}/application/submitted`;
}

export function createMockAtsServer(state: MockAtsState = { submissions: [], rejected: [] }): Server {
  let seq = 0;
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://mock.local");
      const path = url.pathname;
      const method = req.method ?? "GET";

      if (path === "/healthz") return json(res, 200, { ok: true });
      if (path === "/__submissions" && method === "GET") return json(res, 200, state.submissions);
      if (path === "/__rejected" && method === "GET") return json(res, 200, state.rejected);
      if (path === "/__reset" && method === "POST") {
        state.submissions.length = 0;
        state.rejected.length = 0;
        return json(res, 200, { ok: true });
      }
      if (path.startsWith("/__captcha/")) return send(res, 200, renderCaptchaFrame(path));
      if (path === "/" && method === "GET") return send(res, 200, renderIndex(allJobs()));

      // ---- listing APIs ----
      let m = path.match(/^\/greenhouse\/v1\/boards\/([^/]+)\/jobs(?:\/(\d+))?\/?$/);
      if (m && method === "GET") {
        const jobs = jobsForBoard("greenhouse", m[1]!);
        if (!jobs) return json(res, 404, { status: 404, error: "Job board not found" });
        if (m[2]) {
          const job = jobs.find((j) => j.id === m![2]);
          return job ? json(res, 200, greenhouseJob(job, baseUrl(req), true)) : json(res, 404, { status: 404, error: "Job not found" });
        }
        return json(res, 200, greenhouseBoard(jobs, baseUrl(req), url.searchParams.get("content") === "true"));
      }
      m = path.match(/^\/lever\/v0\/postings\/([^/]+)\/?$/);
      if (m && method === "GET") {
        const jobs = jobsForBoard("lever", m[1]!);
        if (!jobs) return json(res, 404, { ok: false, error: "Document not found" });
        const skip = Number(url.searchParams.get("skip") ?? 0);
        const limit = Number(url.searchParams.get("limit") ?? jobs.length);
        return json(res, 200, leverPostings(jobs.slice(skip, skip + limit), baseUrl(req)));
      }
      m = path.match(/^\/ashby\/posting-api\/job-board\/([^/]+)\/?$/);
      if (m && method === "GET") {
        const jobs = jobsForBoard("ashby", m[1]!);
        if (!jobs) return json(res, 404, { success: false, errors: ["Job board not found"] });
        return json(res, 200, ashbyBoard(jobs, baseUrl(req), url.searchParams.get("includeCompensation") === "true"));
      }
      m = path.match(/^\/assessment\/(greenhouse|lever|ashby)\/([^/]+)\/(\d+)\/?$/);
      if (m) {
        const job = getJob(m[1] as MockAts, m[2]!, m[3]!);
        return job ? send(res, 200, renderAssessment(job)) : notFound(res);
      }

      // ---- apply pages ----
      const a = matchApply(path);
      if (!a) return notFound(res);
      const job = getJob(a.ats, a.board, a.id);
      if (!job) return notFound(res);
      const features = jobFeatures(job.id);
      const isConfirmation = a.rest === "confirmation" || a.rest === "thanks" || a.rest === "application/submitted";

      if (method === "GET") {
        if (isConfirmation) {
          const sid = url.searchParams.get("submission") ?? "";
          if (!state.submissions.some((s) => s.id === sid)) return notFound(res);
          return send(res, 200, renderConfirmation(job, sid));
        }
        if (features.accountWall) return send(res, 200, renderAccountWall(job));
        return send(res, 200, renderApply(buildForm(job)));
      }

      if (method === "POST" && !isConfirmation) {
        const postPathOk = a.ats === "greenhouse" ? a.rest === "" : a.ats === "lever" ? a.rest === "apply" : a.rest === "application";
        if (!postPathOk) return send(res, 405, "Method not allowed", "text/plain");
        if (features.accountWall) return send(res, 403, renderAccountWall(job));
        const raw = await readBody(req);
        const body = parseBody(String(req.headers["content-type"] ?? ""), raw);
        const files: UploadedFile[] = body.files.map((f) => ({ field: f.field, filename: f.filename, size: f.data.length, contentType: f.contentType }));
        const form = buildForm(job);
        const errors = validate(form, body.fields, files);
        if (errors.length) {
          state.rejected.push({ ats: job.ats, board: job.firm.slug, jobId: job.id, errors, at: new Date().toISOString() });
          return send(res, 422, renderApply(form, errors));
        }
        const id = `sub_${job.ats}_${job.id}_${++seq}`;
        state.submissions.push({
          id, ats: job.ats, board: job.firm.slug, jobId: job.id, jobTitle: job.title, firmName: job.firm.name,
          receivedAt: new Date().toISOString(), fields: body.fields, files, values: normalize(form, body.fields, files),
        });
        res.writeHead(303, { location: `${confirmationPath(job)}?submission=${encodeURIComponent(id)}` });
        return res.end();
      }
      return send(res, 405, "Method not allowed", "text/plain");
    } catch (err) {
      send(res, 500, `Internal error: ${(err as Error).message}`, "text/plain");
    }
  });
}

/** Start the mock on `port` (0 = random free port). Resolves once listening. */
export function startMockAts(port = 0, host = "127.0.0.1"): Promise<{ url: string; port: number; close: () => Promise<void>; state: MockAtsState }> {
  const state: MockAtsState = { submissions: [], rejected: [] };
  const server = createMockAtsServer(state);
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const addr = server.address();
      const actual = typeof addr === "object" && addr ? addr.port : port;
      const shownHost = host === "0.0.0.0" || host === "::" ? "localhost" : host;
      resolve({
        url: `http://${shownHost}:${actual}`,
        port: actual,
        state,
        close: () => new Promise<void>((r) => { server.closeAllConnections?.(); server.close(() => r()); }),
      });
    });
  });
}

const isMain = (() => {
  try { return !!process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href; } catch { return false; }
})();

if (isMain) {
  const port = Number(process.env.PORT ?? 4100);
  startMockAts(port, process.env.HOST ?? "0.0.0.0").then(({ url }) => {
    console.log(`mock-ats listening on ${url} (${allJobs().length} jobs)`);
  });
}
