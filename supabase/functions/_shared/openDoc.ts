// Reads a Google Doc or Slides deck the student has open (or names) through whichever linked account can see it.
import { MIME } from './extract.ts';
import { type DriveFile, HttpError, getDriveFile, readDriveText } from './google.ts';
import type { AccessTokens } from './oauth.ts';

export interface OpenDocContext {
  store: { listAccounts(owner: string): Promise<{ sub: string; needsReconnect: boolean }[]> };
  tokens: Pick<AccessTokens, 'get' | 'forget'>;
  fetch?: typeof fetch;
}

/**
 * Reads the open doc through whichever linked account can see it, trying the one that worked last time
 * first. Returns null when none of the student's accounts can read it.
 */
export async function readOpenDoc(ctx: OpenDocContext, owner: string, docId: string, preferred: string | undefined): Promise<{ account: string; file: DriveFile; text: string } | null> {
  const f = ctx.fetch ?? fetch;
  const accounts = (await ctx.store.listAccounts(owner)).filter((a) => !a.needsReconnect);
  accounts.sort((a, b) => Number(b.sub === preferred) - Number(a.sub === preferred));
  for (const a of accounts) {
    try {
      const token = await ctx.tokens.get(a.sub);
      const file = await getDriveFile(token, docId, f);
      if ((file.mimeType !== MIME.gdoc && file.mimeType !== MIME.gslides) || file.trashed) throw new HttpError(400, 'Only Google Docs and Slides are checked.', 'not_a_doc');
      const { text } = await readDriveText(token, file, f);
      return { account: a.sub, file, text };
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      if (e.code === 'not_a_doc') throw e;
      if (e.code === 'drive_auth') ctx.tokens.forget(a.sub);
      // not_found, drive (403), account_reconnect, drive_auth: try the next account.
    }
  }
  return null;
}

