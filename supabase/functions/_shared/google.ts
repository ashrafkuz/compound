// Drive calls made by the backend: listing a student's files and reading one file.
// Access tokens come from oauth.ts (minted server-side from each linked account's refresh token).
import { INDEXABLE_MIME_TYPES, MAX_FILE_BYTES, MIME, type Extracted, extractFromBytes, pptxToText } from './extract.ts';

export const DRIVE_READONLY = 'https://www.googleapis.com/auth/drive.readonly';
const DRIVE = 'https://www.googleapis.com/drive/v3/files';

export class HttpError extends Error {
  /** `extra` is merged into the JSON error body, e.g. { account } for account_reconnect. Never document text. */
  constructor(public status: number, message: string, public code = 'error', public extra: Record<string, unknown> = {}) {
    super(message);
  }
}

type Fetch = typeof fetch;

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  webViewLink?: string;
  size?: string;
  trashed?: boolean;
  ownedByMe?: boolean;
}

/** Why a file is not indexed, or null if it should be. Keeps the same rules as the extension's list. */
export function skipReason(file: DriveFile): string | null {
  if (file.trashed) return 'In the trash.';
  if (!INDEXABLE_MIME_TYPES.includes(file.mimeType)) return 'File type is not read by Compound.';
  if (file.size && Number(file.size) > MAX_FILE_BYTES) return 'Larger than 10 MB.';
  return null;
}

async function driveGet(token: string, url: string, f: Fetch): Promise<Response> {
  const res = await f(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401) throw new HttpError(502, 'Google rejected the access token. It will try again.', 'drive_auth');
  if (res.status === 404) throw new HttpError(404, 'File not found or no longer shared with you.', 'not_found');
  if (!res.ok) {
    // Only Google's error reason goes into the message, never file content.
    let reason = '';
    try {
      reason = ((await res.json()) as { error?: { errors?: { reason?: string }[] } }).error?.errors?.[0]?.reason ?? '';
    } catch {
      /* not JSON */
    }
    throw new HttpError(502, `Drive returned ${res.status}${reason ? ` (${reason})` : ''}.`, 'drive');
  }
  return res;
}

export async function getDriveFile(token: string, fileId: string, f: Fetch = fetch): Promise<DriveFile> {
  const fields = 'id,name,mimeType,modifiedTime,webViewLink,size,trashed,ownedByMe';
  const res = await driveGet(token, `${DRIVE}/${encodeURIComponent(fileId)}?fields=${fields}&supportsAllDrives=true`, f);
  return (await res.json()) as DriveFile;
}

/** Text of a Drive file. Google Slides are exported as PowerPoint so slide numbers survive. */
export async function readDriveText(token: string, file: DriveFile, f: Fetch = fetch): Promise<Extracted> {
  const id = encodeURIComponent(file.id);
  if (file.mimeType === MIME.gdoc) {
    const res = await driveGet(token, `${DRIVE}/${id}/export?mimeType=text/plain`, f);
    return { text: await res.text(), sections: [] };
  }
  if (file.mimeType === MIME.gslides) {
    const res = await driveGet(token, `${DRIVE}/${id}/export?mimeType=${encodeURIComponent(MIME.pptx)}`, f);
    return pptxToText(new Uint8Array(await res.arrayBuffer()));
  }
  const res = await driveGet(token, `${DRIVE}/${id}?alt=media&supportsAllDrives=true`, f);
  return extractFromBytes(file.mimeType, new Uint8Array(await res.arrayBuffer()));
}

/** Metadata for the extension's sync plan. Never file contents. */
export interface DriveItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  size?: string;
  parents?: string[];
}

async function listAll(token: string, q: string, f: Fetch): Promise<DriveItem[]> {
  const out: DriveItem[] = [];
  let pageToken: string | undefined;
  let pages = 0;
  do {
    const params = new URLSearchParams({
      q,
      corpora: 'user',
      pageSize: '1000',
      fields: 'nextPageToken, files(id, name, mimeType, modifiedTime, size, parents)',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const res = await driveGet(token, `${DRIVE}?${params}`, f);
    const body = (await res.json()) as { files?: DriveItem[]; nextPageToken?: string };
    out.push(...(body.files ?? []).map(({ id, name, mimeType, modifiedTime, size, parents }) => ({ id, name, mimeType, modifiedTime, size, parents })));
    pageToken = body.nextPageToken;
  } while (pageToken && ++pages < 50); // 50,000 items is far beyond any student's Drive.
  return out;
}

/** Files Compound can read (Docs, Slides, PDF, Word, PowerPoint, text, Markdown), plus every folder for exclusions. */
export async function listDriveItems(token: string, f: Fetch = fetch): Promise<{ files: DriveItem[]; folders: DriveItem[] }> {
  const types = INDEXABLE_MIME_TYPES.map((t) => `mimeType = '${t}'`).join(' or ');
  const [files, folders] = await Promise.all([
    listAll(token, `trashed = false and (${types})`, f),
    listAll(token, "trashed = false and mimeType = 'application/vnd.google-apps.folder'", f),
  ]);
  return { files, folders };
}

/** Every folder the account can see, for the excluded-folders picker. Names and IDs only. */
export async function listDriveFolders(token: string, f: Fetch = fetch): Promise<{ id: string; name: string; parents: string[] }[]> {
  const folders = await listAll(token, "trashed = false and mimeType = 'application/vnd.google-apps.folder'", f);
  return folders.map((x) => ({ id: x.id, name: x.name, parents: x.parents ?? [] }));
}
