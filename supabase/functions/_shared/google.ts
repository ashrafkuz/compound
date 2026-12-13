// Google calls made by the backend: checking the caller's token, and reading one Drive file.
// The extension sends its Google access token with every request; we never store it.
import { INDEXABLE_MIME_TYPES, MAX_FILE_BYTES, MIME, type Extracted, extractFromBytes, pptxToText } from './extract.ts';

export const DRIVE_READONLY = 'https://www.googleapis.com/auth/drive.readonly';
const TOKENINFO = 'https://oauth2.googleapis.com/tokeninfo';
const DRIVE = 'https://www.googleapis.com/drive/v3/files';

export interface GoogleUser {
  sub: string;
  email: string;
  scopes: string[];
}

export class HttpError extends Error {
  constructor(public status: number, message: string, public code = 'error') {
    super(message);
  }
}

type Fetch = typeof fetch;

const cache = new Map<string, { user: GoogleUser; until: number }>();

/**
 * Checks a Google access token with Google and returns the account it belongs to.
 * The token must have been issued to Compound's own OAuth client, so a token minted for some other
 * app cannot be replayed here.
 */
export async function verifyGoogleToken(token: string, clientId: string, f: Fetch = fetch, now = Date.now()): Promise<GoogleUser> {
  const hit = cache.get(token);
  if (hit && hit.until > now) return hit.user;
  if (!token) throw new HttpError(401, 'Missing Google token.', 'auth');

  const res = await f(`${TOKENINFO}?access_token=${encodeURIComponent(token)}`);
  if (!res.ok) throw new HttpError(401, 'Google token is not valid.', 'auth');
  const info = (await res.json()) as Record<string, unknown>;
  const aud = String(info.aud ?? info.azp ?? '');
  if (aud !== clientId) throw new HttpError(401, 'Google token was issued to another app.', 'auth');
  if (typeof info.sub !== 'string' || !info.sub) throw new HttpError(401, 'Google token has no account.', 'auth');

  const user: GoogleUser = {
    sub: info.sub,
    email: typeof info.email === 'string' ? info.email : '',
    scopes: String(info.scope ?? '').split(' ').filter(Boolean),
  };
  const ttl = Math.min(Number(info.expires_in ?? 0) * 1000, 5 * 60 * 1000);
  if (ttl > 0) cache.set(token, { user, until: now + ttl });
  if (cache.size > 1000) cache.clear();
  return user;
}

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
  if (res.status === 401) throw new HttpError(401, 'Google rejected the token.', 'auth');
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
