import { expect, type APIRequestContext, type Page } from "@playwright/test";

export function uniqueEmail(prefix = "e2e") {
  return `${prefix}.${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}@berkeley.edu`;
}

/** Fetch the latest magic link from the local-only dev route (retries while the email is being "sent"). */
export async function lastLink(request: APIRequestContext, email: string): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const res = await request.get(`/api/dev/last-link?email=${encodeURIComponent(email)}`);
    if (res.ok()) return ((await res.json()) as { link: string }).link;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`no magic link for ${email}`);
}

export async function requestLink(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("School email").fill(email);
  await page.getByLabel("I'm 18 or older").check();
  await page.getByRole("button", { name: "Email me a link" }).click();
}

export async function signIn(page: Page, email: string) {
  await requestLink(page, email);
  await expect(page.getByText("Check your email.")).toBeVisible();
  const link = await lastLink(page.request, email);
  // The link points at APP_URL; keep the test on its own base URL.
  const url = new URL(link);
  await page.goto(`${url.pathname}${url.search}`);
}

/** A minimal, valid one-page PDF with real text (Helvetica, uncompressed content stream). Synthetic data only. */
export function makeResumePdf(lines: string[]): Buffer {
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const content = ["BT", "/F1 11 Tf", "14 TL", "56 740 Td", ...lines.map((l, i) => (i === 0 ? `(${esc(l)}) Tj` : `T* (${esc(l)}) Tj`)), "ET"].join("\n");
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`,
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out, "latin1"));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

export const SYNTHETIC_RESUME = [
  "Jordan Synthetic",
  "jordan.synthetic@berkeley.edu | 510-555-0142 | linkedin.com/in/jordan-synthetic-example",
  "EDUCATION",
  "University of California, Berkeley | Expected May 2029",
  "B.A. Economics, GPA: 3.72",
  "EXPERIENCE",
  "Golden Bear Tutoring | Math Tutor | Sep 2025 - Present",
  "- Tutored 12 high school students in algebra and statistics each week",
  "- Built a shared problem bank in Google Sheets used by 5 tutors",
  "LEADERSHIP",
  "Cal Finance Society (synthetic) | Analyst | Sep 2025 - Present",
  "- Pitched a consumer stock to 30 members",
  "SKILLS",
  "Excel, Python, SQL, Spanish",
  "AWARDS",
  "Dean's List, Fall 2025",
];
