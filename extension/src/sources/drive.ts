// All Drive access from the extension goes through this module, so the scope can later move from
// drive.readonly to drive.file (with Google's file picker) without touching callers.
import { googleFetch } from '../background/auth';

export const INDEXABLE_MIME_TYPES = [
  'application/vnd.google-apps.document',
  'application/vnd.google-apps.presentation',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/markdown',
  'text/x-markdown',
] as const;
export const FOLDER_MIME = 'application/vnd.google-apps.folder';
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export interface DriveItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  size?: string;
  parents?: string[];
}

const FILES = 'https://www.googleapis.com/drive/v3/files';

/** A Drive request Google refused. `reason` is Google's short error code, never file contents. */
export class DriveError extends Error {
  constructor(readonly status: number, readonly reason: string) {
    super(`Drive list failed (${status} ${reason}).`);
  }
}

async function googleReason(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: { errors?: { reason?: string }[]; status?: string } };
    return body.error?.errors?.[0]?.reason ?? body.error?.status ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

async function listAll(q: string): Promise<DriveItem[]> {
  const out: DriveItem[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({
      q,
      corpora: 'user',
      pageSize: '1000',
      fields: 'nextPageToken, files(id, name, mimeType, modifiedTime, size, parents)',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const res = await googleFetch(`${FILES}?${params}`);
    if (!res.ok) throw new DriveError(res.status, await googleReason(res));
    const body = (await res.json()) as { files?: DriveItem[]; nextPageToken?: string };
    out.push(...(body.files ?? []));
    pageToken = body.nextPageToken;
  } while (pageToken);
  return out;
}

/** Files Compound can read: Docs, Slides, PDF, Word, PowerPoint, text and Markdown. Not trashed. */
export function listIndexableFiles(): Promise<DriveItem[]> {
  const types = INDEXABLE_MIME_TYPES.map((t) => `mimeType = '${t}'`).join(' or ');
  return listAll(`trashed = false and (${types})`);
}

/** Every folder, so excluded folders can be applied to everything inside them. */
export function listFolders(): Promise<DriveItem[]> {
  return listAll(`trashed = false and mimeType = '${FOLDER_MIME}'`);
}
