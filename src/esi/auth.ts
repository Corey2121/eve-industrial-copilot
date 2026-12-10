// EVE SSO (OAuth2 + PKCE, no client secret needed) with refresh tokens.
// Tokens live in localStorage so a page reload keeps you logged in; access tokens
// (~20 min) are refreshed automatically before they expire.

export const SCOPES = [
  'esi-skills.read_skills.v1',
  'esi-skills.read_skillqueue.v1',
  'esi-location.read_ship_type.v1',
  'esi-location.read_location.v1',
  'esi-fittings.read_fittings.v1',
  'esi-ui.write_waypoint.v1',
  'esi-planets.manage_planets.v1',
  'esi-assets.read_assets.v1',
  'esi-characters.read_blueprints.v1',
  'esi-industry.read_character_jobs.v1',
  'esi-universe.read_structures.v1',
  'esi-industry.read_character_mining.v1',
  'esi-wallet.read_character_wallet.v1',
  'esi-markets.read_character_orders.v1',
  'esi-clones.read_implants.v1',
];

const SSO = 'https://login.eveonline.com/v2/oauth';
const KEY = 'eic_auth';
const CLIENT_KEY = 'eic_client_id';

export interface AuthSession {
  clientId: string;
  characterId: number;
  characterName: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // ms epoch
  scopes: string[];
}

export function redirectUri(): string {
  return window.location.origin + window.location.pathname;
}

export function getClientId(): string {
  return safeGet(CLIENT_KEY) ?? '';
}
export function setClientId(id: string) {
  safeSet(CLIENT_KEY, id.trim());
}

export function loadSession(): AuthSession | null {
  try {
    const raw = safeGet(KEY);
    return raw ? (JSON.parse(raw) as AuthSession) : null;
  } catch {
    return null;
  }
}
function saveSession(s: AuthSession | null) {
  if (s) safeSet(KEY, JSON.stringify(s));
  else safeRemove(KEY);
}
export function logout() {
  saveSession(null);
}

function b64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function randomString(len = 48): string {
  const a = new Uint8Array(len);
  crypto.getRandomValues(a);
  return b64url(a);
}

export async function beginLogin(clientId: string) {
  setClientId(clientId);
  const verifier = randomString(48);
  const state = randomString(16);
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  sessionStorage.setItem('eic_pkce', JSON.stringify({ verifier, state }));
  const params = new URLSearchParams({
    response_type: 'code',
    redirect_uri: redirectUri(),
    client_id: clientId.trim(),
    scope: SCOPES.join(' '),
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  });
  window.location.href = `${SSO}/authorize/?${params}`;
}

/** Call once on startup. Completes a login if the URL carries ?code=…&state=… */
export async function completeLoginFromUrl(): Promise<AuthSession | null> {
  const url = new URL(window.location.href);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code) return null;
  window.history.replaceState({}, document.title, url.pathname + url.hash);
  const pending = JSON.parse(sessionStorage.getItem('eic_pkce') ?? 'null') as { verifier: string; state: string } | null;
  sessionStorage.removeItem('eic_pkce');
  if (!pending || pending.state !== state) throw new Error('Login state did not match — please try logging in again.');
  const clientId = getClientId();
  const tok = await tokenRequest({ grant_type: 'authorization_code', code, client_id: clientId, code_verifier: pending.verifier });
  const s = sessionFromToken(clientId, tok);
  saveSession(s);
  return s;
}

interface TokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(`${SSO}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  });
  if (!res.ok) throw new Error(`EVE SSO token request failed (HTTP ${res.status})`);
  return res.json();
}

function sessionFromToken(clientId: string, tok: TokenResponse): AuthSession {
  const payload = JSON.parse(atob(tok.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
  const scp = payload.scp;
  return {
    clientId,
    characterId: Number(String(payload.sub).split(':')[2]),
    characterName: payload.name,
    accessToken: tok.access_token,
    refreshToken: tok.refresh_token,
    expiresAt: Date.now() + tok.expires_in * 1000,
    scopes: Array.isArray(scp) ? scp : scp ? [scp] : [],
  };
}

let refreshing: Promise<AuthSession | null> | null = null;

/** Returns a valid access token, refreshing it if it expires within a minute. */
export async function getAccessToken(): Promise<string | null> {
  const s = loadSession();
  if (!s) return null;
  if (s.expiresAt - Date.now() > 60_000) return s.accessToken;
  refreshing ??= (async () => {
    try {
      const tok = await tokenRequest({ grant_type: 'refresh_token', refresh_token: s.refreshToken, client_id: s.clientId });
      const next = sessionFromToken(s.clientId, tok);
      saveSession(next);
      return next;
    } catch (e) {
      console.warn('Token refresh failed', e);
      saveSession(null);
      return null;
    } finally {
      refreshing = null;
    }
  })();
  return (await refreshing)?.accessToken ?? null;
}

export function missingScopes(s: AuthSession | null): string[] {
  if (!s) return [];
  return SCOPES.filter((x) => !s.scopes.includes(x));
}

function safeGet(k: string) {
  try { return localStorage.getItem(k); } catch { return null; }
}
function safeSet(k: string, v: string) {
  try { localStorage.setItem(k, v); } catch { /* storage unavailable */ }
}
function safeRemove(k: string) {
  try { localStorage.removeItem(k); } catch { /* storage unavailable */ }
}
