import { describe, expect, it } from 'vitest';
import { DRIVE_FILE_SCOPE, DRIVE_SCOPE, buildAuthUrl, codeChallenge, parseRedirect } from '../background/auth';
import { docIdFromUrl } from '../shared/googleDoc';
// @ts-expect-error plain JS build helper
import { extensionIdFromKey } from '../../scripts/extension-id.mjs';
import manifest from '../../manifest.base.json';

describe('Google sign-in (code + PKCE)', () => {
  it('builds a code-flow URL with PKCE, offline access and the account chooser', async () => {
    const url = new URL(buildAuthUrl({ clientId: 'web', redirectUri: 'https://x.chromiumapp.org/', challenge: 'c', state: 's', loginHint: 'a@b.c' }));
    const p = url.searchParams;
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(p.get('response_type')).toBe('code');
    expect(p.get('code_challenge_method')).toBe('S256');
    expect(p.get('access_type')).toBe('offline');
    expect(p.get('prompt')).toBe('consent select_account');
    expect(p.get('scope')!.split(' ')).toEqual(['openid', 'email', DRIVE_SCOPE]);
    expect(p.get('login_hint')).toBe('a@b.c');
  });
  it('computes the RFC 7636 S256 challenge', async () => {
    // Test vector from RFC 7636 appendix B.
    expect(await codeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });
  it('returns the code only when the state matches', () => {
    expect(parseRedirect('https://x.chromiumapp.org/?state=s1&code=abc', 's1')).toBe('abc');
    expect(() => parseRedirect('https://x.chromiumapp.org/?state=other&code=abc', 's1')).toThrow(/did not match/);
    expect(() => parseRedirect('https://x.chromiumapp.org/?state=s1&error=access_denied', 's1')).toThrow(/cancelled/);
  });
});

describe('docIdFromUrl', () => {
  const id = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
  it('reads the ID from an editor URL', () => {
    expect(docIdFromUrl(`https://docs.google.com/document/d/${id}/edit`)).toBe(id);
  });
  it('handles multi-account URLs', () => {
    expect(docIdFromUrl(`https://docs.google.com/document/u/1/d/${id}/edit#heading=h.1`)).toBe(id);
  });
  it('ignores the Docs home page and other sites', () => {
    expect(docIdFromUrl('https://docs.google.com/document/u/0/')).toBeNull();
    expect(docIdFromUrl(`https://example.com/document/d/${id}/edit`)).toBeNull();
    expect(docIdFromUrl('not a url')).toBeNull();
  });
});

describe('manifest', () => {
  it('pins the extension ID with a key', () => {
    expect(extensionIdFromKey(manifest.key)).toBe('bjaglgnbdhehinkophjalcihimeofann');
  });
  it('holds no OAuth client or Google host access (Google tokens stay on the server)', () => {
    expect('oauth2' in manifest).toBe(false);
    // Page hosts are only for the page script and cards; no Google API or sign-in host, and nothing broad.
    expect(manifest.host_permissions).toContain('https://*.supabase.co/*');
    for (const h of manifest.host_permissions as string[]) {
      expect(h).not.toMatch(/googleapis\.com|accounts\.google\.com|oauth2/);
      expect(h).not.toMatch(/^(<all_urls>|https:\/\/\*\/\*|\*:\/\/)/);
    }
    // Other sites only when the student adds one and allows it in Chrome's prompt.
    expect(manifest.optional_host_permissions).toEqual(['https://*/*']);
  });
});

describe('starting draft permission', () => {
  it('adds drive.file to the existing scopes and goes straight to the hinted account', () => {
    const url = new URL(buildAuthUrl({ clientId: 'c', redirectUri: 'https://x.chromiumapp.org/', challenge: 'ch', state: 's', loginHint: 'me@berkeley.edu', extraScopes: [DRIVE_FILE_SCOPE] }));
    expect(url.searchParams.get('scope')!.split(' ')).toEqual(['openid', 'email', 'https://www.googleapis.com/auth/drive.readonly', DRIVE_FILE_SCOPE]);
    expect(url.searchParams.get('include_granted_scopes')).toBe('true');
    expect(url.searchParams.get('prompt')).toBe('consent');
    expect(url.searchParams.get('login_hint')).toBe('me@berkeley.edu');
  });
  it('does not ask for drive.file at sign-in', () => {
    const url = new URL(buildAuthUrl({ clientId: 'c', redirectUri: 'https://x.chromiumapp.org/', challenge: 'ch', state: 's' }));
    expect(url.searchParams.get('scope')).not.toContain('drive.file');
    expect(url.searchParams.get('prompt')).toBe('consent select_account');
  });
});
