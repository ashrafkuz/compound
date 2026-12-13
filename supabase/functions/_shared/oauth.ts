// Google sign-in on the server: code exchange (the Web client's secret never leaves here), access
// tokens minted from stored refresh tokens, and revocation. Tokens are never logged.
import { decryptSecret } from './crypto.ts';
import { DRIVE_READONLY, HttpError } from './google.ts';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
type Fetch = typeof fetch;

export interface OAuthConfig {
  clientId: string;
  clientSecret: string;
  /** Chrome extension ID whose chromiumapp.org redirect URI is allowed. */
  extensionId: string;
}

export interface LinkedGoogleAccount {
  sub: string;
  email: string;
  scopes: string[];
  refreshToken: string | null;
}

export function allowedRedirectUri(cfg: OAuthConfig): string {
  return `https://${cfg.extensionId}.chromiumapp.org/`;
}

function decodeJwtPayload(jwt: string): Record<string, unknown> {
  const part = jwt.split('.')[1];
  if (!part) throw new HttpError(502, 'Google sent an unreadable sign-in.', 'google');
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (part.length % 4)) % 4);
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)))) as Record<string, unknown>;
  } catch {
    throw new HttpError(502, 'Google sent an unreadable sign-in.', 'google');
  }
}

async function postForm(url: string, form: Record<string, string>, f: Fetch): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await f(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(),
  });
  let body: Record<string, unknown> = {};
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    /* not JSON */
  }
  return { status: res.status, body };
}

/**
 * Exchanges an authorization code (PKCE) for tokens and returns the Google account.
 * The id_token comes straight from Google's token endpoint over TLS, so its claims are checked
 * without verifying the signature (OpenID Connect Core 3.1.3.7).
 */
export async function exchangeCode(
  cfg: OAuthConfig,
  input: { code: string; codeVerifier: string; redirectUri: string },
  f: Fetch = fetch,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<LinkedGoogleAccount> {
  if (input.redirectUri !== allowedRedirectUri(cfg)) throw new HttpError(400, 'Sign-in came from an unknown extension.', 'bad_request');
  const { status, body } = await postForm(
    TOKEN_URL,
    {
      grant_type: 'authorization_code',
      code: input.code,
      code_verifier: input.codeVerifier,
      redirect_uri: input.redirectUri,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
    },
    f,
  );
  if (status !== 200) throw new HttpError(400, 'Google did not accept the sign-in. Try again.', 'google_signin', { reason: String(body.error ?? status) });
  if (typeof body.id_token !== 'string' || typeof body.access_token !== 'string' || typeof body.scope !== 'string') {
    throw new HttpError(502, 'Google sent an incomplete sign-in.', 'google');
  }
  const claims = decodeJwtPayload(body.id_token);
  const aud = claims.aud;
  const audOk = aud === cfg.clientId || (Array.isArray(aud) && aud.includes(cfg.clientId));
  if (!audOk) throw new HttpError(401, 'Sign-in was issued to another app.', 'auth');
  if (claims.iss !== 'https://accounts.google.com' && claims.iss !== 'accounts.google.com') throw new HttpError(401, 'Sign-in was not issued by Google.', 'auth');
  if (typeof claims.exp === 'number' && claims.exp < nowSeconds - 60) throw new HttpError(401, 'Sign-in has expired. Try again.', 'auth');
  if (typeof claims.sub !== 'string' || !claims.sub) throw new HttpError(502, 'Google sent no account ID.', 'google');
  if (typeof claims.email !== 'string' || !claims.email) throw new HttpError(400, 'Google did not share the email address.', 'scope');

  const scopes = body.scope.split(' ').filter(Boolean);
  if (!scopes.includes(DRIVE_READONLY)) {
    throw new HttpError(403, 'Compound needs to read your Drive files. Connect again and leave Drive access ticked.', 'scope');
  }
  return {
    sub: claims.sub,
    email: claims.email,
    scopes,
    refreshToken: typeof body.refresh_token === 'string' ? body.refresh_token : null,
  };
}

/** What AccessTokens needs from storage. */
export interface TokenStore {
  getAccountSecret(sub: string): Promise<{ refreshTokenEnc: string } | null>;
  markAccountReconnect(sub: string, needsReconnect: boolean): Promise<void>;
}

/** Mints Google access tokens from stored refresh tokens and caches them until a minute before expiry. */
export class AccessTokens {
  private cache = new Map<string, { token: string; until: number }>();

  constructor(
    private readonly cfg: OAuthConfig,
    private readonly store: TokenStore,
    private readonly key: CryptoKey,
    private readonly f: Fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  async get(sub: string): Promise<string> {
    const hit = this.cache.get(sub);
    if (hit && hit.until > this.now()) return hit.token;

    const row = await this.store.getAccountSecret(sub);
    if (!row) throw new HttpError(404, 'That Google account is not linked.', 'not_found');
    const refreshToken = await decryptSecret(this.key, row.refreshTokenEnc);
    const { status, body } = await postForm(
      TOKEN_URL,
      { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret },
      this.f,
    );
    if (status === 400 && body.error === 'invalid_grant') {
      // Revoked, password changed, or the 7-day limit of an OAuth app in Testing mode.
      this.cache.delete(sub);
      await this.store.markAccountReconnect(sub, true);
      throw new HttpError(401, 'Reconnect this Google account to keep indexing it.', 'account_reconnect', { account: sub });
    }
    if (status !== 200 || typeof body.access_token !== 'string') throw new HttpError(502, 'Google did not issue an access token. It will try again.', 'google');
    const ttl = Math.max(0, Number(body.expires_in ?? 3600) - 60) * 1000;
    this.cache.set(sub, { token: body.access_token, until: this.now() + ttl });
    if (this.cache.size > 5000) this.cache.clear();
    return body.access_token;
  }

  forget(sub: string): void {
    this.cache.delete(sub);
  }
}

/** Best effort: tell Google to drop Compound's access for this account. */
export async function revokeRefreshToken(key: CryptoKey, refreshTokenEnc: string, f: Fetch = fetch): Promise<void> {
  try {
    const token = await decryptSecret(key, refreshTokenEnc);
    await f(REVOKE_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }).toString() });
  } catch {
    /* already revoked or unreachable: the row is deleted anyway */
  }
}
