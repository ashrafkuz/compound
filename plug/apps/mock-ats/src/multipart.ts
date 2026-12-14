// Minimal multipart/form-data and urlencoded body parsing (zero dependencies).

export interface ParsedFile { field: string; filename: string; contentType: string; data: Buffer }
export interface ParsedBody { fields: Record<string, string | string[]>; files: ParsedFile[] }

function add(fields: Record<string, string | string[]>, name: string, value: string) {
  const prev = fields[name];
  if (prev === undefined) fields[name] = value;
  else if (Array.isArray(prev)) prev.push(value);
  else fields[name] = [prev, value];
}

function headerParam(header: string, key: string): string | null {
  const m = header.match(new RegExp(`${key}\\*?=(?:"((?:[^"\\\\]|\\\\.)*)"|([^;\\s]*))`, "i"));
  if (!m) return null;
  return (m[1] ?? m[2] ?? "").replace(/\\(.)/g, "$1");
}

export function parseBody(contentType: string, body: Buffer): ParsedBody {
  const fields: Record<string, string | string[]> = {};
  const files: ParsedFile[] = [];
  if (/^application\/x-www-form-urlencoded/i.test(contentType)) {
    for (const [k, v] of new URLSearchParams(body.toString("utf8"))) add(fields, k, v);
    return { fields, files };
  }
  if (/^application\/json/i.test(contentType)) {
    const obj = JSON.parse(body.toString("utf8") || "{}") as Record<string, unknown>;
    for (const [k, v] of Object.entries(obj)) add(fields, k, typeof v === "string" ? v : JSON.stringify(v));
    return { fields, files };
  }
  const boundary = headerParam(contentType, "boundary");
  if (!/^multipart\/form-data/i.test(contentType) || !boundary) return { fields, files };

  const delim = Buffer.from(`--${boundary}`);
  let pos = body.indexOf(delim);
  while (pos !== -1) {
    pos += delim.length;
    if (body.subarray(pos, pos + 2).toString() === "--") break; // closing delimiter
    if (body.subarray(pos, pos + 2).toString() === "\r\n") pos += 2;
    const headerEnd = body.indexOf("\r\n\r\n", pos);
    if (headerEnd === -1) break;
    const headers = body.subarray(pos, headerEnd).toString("utf8");
    const next = body.indexOf(delim, headerEnd + 4);
    if (next === -1) break;
    let data = body.subarray(headerEnd + 4, next);
    if (data.subarray(data.length - 2).toString() === "\r\n") data = data.subarray(0, data.length - 2);
    const disp = headers.split("\r\n").find((h) => /^content-disposition:/i.test(h)) ?? "";
    const ctype = headers.split("\r\n").find((h) => /^content-type:/i.test(h))?.replace(/^content-type:\s*/i, "") ?? "text/plain";
    const name = headerParam(disp, "name");
    const filename = headerParam(disp, "filename");
    if (name !== null) {
      if (filename !== null) {
        if (filename || data.length) files.push({ field: name, filename, contentType: ctype, data: Buffer.from(data) });
      } else add(fields, name, data.toString("utf8"));
    }
    pos = next;
  }
  return { fields, files };
}
