// ═══ TIRBEO API CLIENT ═══
// Talks to apps/api (Next.js). One domain: in prod the API lives on the same
// origin as the apps it serves (https://tirbeo.com/api/*); api.tirbeo.com is a
// redirect kept for old links. Same convention as the other apps in the
// monorepo (myprofile, admin, forms, support).
//
// All auth is cookie-session based: successful login/signup/2FA/OTP/magic-link
// set an httpOnly __session cookie that the dashboard (and other apps)
// pick up automatically.

// Vite exposes VITE_* vars; NEXT_PUBLIC_* is read too so the existing
// .env.local keys work without changes.
import { trackError } from './telemetry';
import { deviceIdHeader } from './device';
// A prod build (vite build) with a dirty .env.local would otherwise bake
// http://localhost:... into the bundle and every redirect would follow it.
const dropLoopbackInProd = (v?: string) =>
  v && !import.meta.env.DEV && /localhost|127\.0\.0\.1/.test(v) ? undefined : v;

const configuredApiUrl =
  dropLoopbackInProd(import.meta.env.VITE_API_URL as string | undefined) ||
  dropLoopbackInProd(import.meta.env.NEXT_PUBLIC_API_URL as string | undefined);

// Exported for realtime.ts (Pusher channel auth endpoint on the same origin)
export const API_BASE_URL = (() => {
  if (configuredApiUrl) return configuredApiUrl.replace(/\/$/, '');
  // Same-origin in production: accounts.tirbeo.com and the API share one
  // deployment, so a relative /api always targets the right environment —
  // previews included. Loopback hosts are never treated as prod.
  try {
    const h = window.location.hostname;
    if (h && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(h)) {
      return `${window.location.protocol}//${window.location.host}`;
    }
  } catch { /* SSR or no window yet */ }
  return import.meta.env.DEV ? 'http://localhost:3000' : 'https://tirbeo.com';
})();

export interface ApiResult<T = unknown> {
  ok: boolean;
  status: number;
  data: T | null;
  /** Human-readable error extracted from the response (when available). */
  error?: string;
  /**
   * Set when the API answered 403 `Captcha verification required` — the
   * request must carry a Cloudflare Turnstile token. `siteKey` is the public
   * key the API expects, so the widget can be mounted at REQUEST time even
   * when this app's own build-time env var is missing.
   */
  captchaRequired?: boolean;
  captchaSiteKey?: string | null;
  /**
   * Set when the account the API just spoke about is closed — banned,
   * suspended, deleted, deletion-pending or deactivated. A matched credential
   * arrives on a 200 with a session attached, so this is the signal to hand the
   * reader to the settings gate (which shows the closure screen) rather than a
   * generic "cannot sign in" message.
   */
  block?: BlockInfo | null;
}

export interface BlockInfo {
  kind: 'banned' | 'suspended' | 'deleted' | 'deletion_pending' | 'deactivated';
  reason?: string | null;
  until?: string | null;
  eventId?: string | null;
  message?: string | null;
}

function getCsrfToken(): string {
  if (typeof document === 'undefined') return '';
  const match = document.cookie.match(/(?:^|;\s*)__csrf=([^;]+)/);
  return match?.[1] || '';
}

async function postJson<T>(
  path: string,
  body: unknown,
  opts?: { turnstileToken?: string | null },
): Promise<{ status: number; data: T | null }> {
  const csrf = getCsrfToken();
  // Sent both ways on purpose: apps/api/proxy.ts gates suspicious auth traffic
  // on the `x-turnstile-token` HEADER, while the handlers read
  // `turnstileToken` from the JSON body.
  const turnstileToken = opts?.turnstileToken?.trim() || '';
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
      ...(turnstileToken ? { 'x-turnstile-token': turnstileToken } : {}),
      ...deviceIdHeader(),
    },
    // Send/receive cookies so the __session cookie set by the API is stored
    // for the API domain (shared with the dashboard on .tirbeo.com).
    credentials: 'include',
    body: JSON.stringify(turnstileToken ? { ...(body as object), turnstileToken } : body),
  });

  let data: T | null = null;
  try {
    data = (await res.json()) as T;
  } catch {
    // Response was not JSON (e.g. plain-text error) — leave data as null.
  }

  return { status: res.status, data };
}

/**
 * Raw gateway/API messages that must never reach the UI (e.g. the proxy's
 * "Authentication required. Provide a session cookie or Authorization:
 * Bearer <api_key> header.") get mapped to short, human copy.
 */
function sanitizeApiError(status: number, raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const msg = raw.toLowerCase();
  if (
    msg.startsWith('authentication required') ||
    msg.includes('provide a session cookie') ||
    msg.includes('authorization:') ||
    msg.startsWith('invalid authorization') ||
    msg.includes('unauthenticated')
  ) {
    return 'Your session has expired. Please sign in again.';
  }
  if (msg.includes('csrf')) {
    return 'Your request could not be verified. Please refresh the page and try again.';
  }
  if (msg === 'account_deleted') {
    return 'Your account has been deleted. If this is a mistake, please contact support@tirbeo.com.';
  }
  if (msg === 'account_banned') {
    return 'Your account has been permanently banned. Please contact support@tirbeo.com if you believe this is a mistake.';
  }
  if (msg === 'account_suspended') {
    return 'Your account is temporarily suspended. You will be able to sign in again when the suspension ends.';
  }
  if (msg === 'account_deletion_scheduled' || msg.includes('deletion_scheduled')) {
    return 'Your account is scheduled for deletion. Sign in to open it again.';
  }
  if (status === 429 || msg.includes('rate limit') || msg.includes('too many')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (status >= 500) {
    return 'Something went wrong on our end. Please try again.';
  }
  return raw;
}

/**
 * Decode the API's structured account-closure payload into a UI BlockInfo.
 * `features/auth/blockFacts.ts` in apps/api is the only producer, and every
 * body it writes carries `blocked:true` plus one flag per kind — on a 200 when
 * the credential matched (the person is signed in and the settings gate
 * explains the closure), on a 401/403 when it didn't (admin console, CLI, a
 * probe of a dead session). So the flag is the whole answer: no free-text
 * error matching, no second vocabulary.
 */
const CLOSURE_FLAGS: [BlockInfo['kind'], string][] = [
  ['banned', 'banned'],
  ['suspended', 'suspended'],
  ['deletion_pending', 'deletionPending'],
  ['deactivated', 'deactivated'],
  ['deleted', 'deleted'],
];

function extractBlock(
  status: number,
  data: (Record<string, unknown> & {
    error?: string;
    blocked?: boolean;
    eventId?: string | null;
    reason?: string | null;
    until?: string | null;
    message?: string | null;
  }) | null,
): BlockInfo | null {
  if (!data) return null;
  const refusal = status === 401 || status === 403;
  if (!refusal && data.blocked !== true) return null;
  for (const [kind, flag] of CLOSURE_FLAGS) {
    if (data[flag] !== true) continue;
    return {
      kind,
      reason: data.reason,
      until: kind === 'deleted' ? null : data.until,
      eventId: data.eventId,
      message: data.message,
    };
  }
  return null;
}

/** Every denied API response now carries a real `activity_events` id (or a
    persisted refCode). Suffixing it onto the human error lets a visitor quote
    "Ref: xxxxxxxx" and staff can look that exact row up in the admin event
    log — no separate plumbing needed at each toast site. */
function withEventRef(
  error: string | undefined,
  raw: Record<string, unknown> | null,
): string | undefined {
  if (!error || !raw) return error;
  const id =
    typeof raw.eventId === 'string' ? raw.eventId
    : typeof raw.refCode === 'string' ? raw.refCode
    : '';
  const compact = id.replace(/[^0-9a-z]/gi, '');
  if (!compact) return error;
  return `${error} · Ref: ${compact.slice(0, 8)}`;
}

export async function apiPost<T = Record<string, unknown>>(
  path: string,
  body: unknown,
  opts?: { turnstileToken?: string | null },
): Promise<ApiResult<T>> {
  try {
    const { status, data } = await postJson<T>(path, body, opts);
    const raw = data as (Record<string, unknown> & {
      error?: string;
      turnstileRequired?: boolean;
      siteKey?: string;
    }) | null;
    const error = withEventRef(sanitizeApiError(status, raw?.error), raw);
    return {
      ok: status >= 200 && status < 300,
      status,
      data,
      error,
      // 403 + turnstileRequired is a distinct, recoverable state: the UI must
      // mount a widget and retry, not show a dead-end error.
      captchaRequired: raw?.turnstileRequired === true,
      captchaSiteKey: raw?.siteKey ?? null,
      block: extractBlock(status, raw),
    };
  } catch {
    return { ok: false, status: 0, data: null, error: 'Could not reach the server. Please try again.' };
  }
}

async function requestJson<T>(
  path: string,
  method: 'GET' | 'DELETE',
  opts?: { body?: unknown },
): Promise<{ status: number; data: T | null }> {
  const csrf = getCsrfToken();
  // A DELETE can carry a JSON body — sensitive actions (e.g. removing a passkey)
  // read an identity proof from it. GET never has one.
  const hasBody = !!opts && opts.body !== undefined;
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: {
      ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
      ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
      ...deviceIdHeader(),
    },
    credentials: 'include',
    ...(hasBody ? { body: JSON.stringify(opts!.body) } : {}),
  });

  let data: T | null = null;
  try {
    data = (await res.json()) as T;
  } catch {
    data = null;
  }
  return { status: res.status, data };
}

export async function apiGet<T = Record<string, unknown>>(path: string): Promise<ApiResult<T>> {
  try {
    const { status, data } = await requestJson<T>(path, 'GET');
    const raw = data as (Record<string, unknown> & { error?: string }) | null;
    const error = withEventRef(sanitizeApiError(status, raw?.error), raw);
    return { ok: status >= 200 && status < 300, status, data, error, block: extractBlock(status, raw) };
  } catch {
    return { ok: false, status: 0, data: null, error: 'Could not reach the server. Please try again.' };
  }
}

export async function apiDelete<T = Record<string, unknown>>(
  path: string,
  opts?: { body?: unknown },
): Promise<ApiResult<T>> {
  try {
    const { status, data } = await requestJson<T>(path, 'DELETE', opts);
    const raw = data as (Record<string, unknown> & { error?: string }) | null;
    const error = withEventRef(sanitizeApiError(status, raw?.error), raw);
    return { ok: status >= 200 && status < 300, status, data, error, block: extractBlock(status, raw) };
  } catch {
    return { ok: false, status: 0, data: null, error: 'Could not reach the server. Please try again.' };
  }
}

/**
 * Human copy for a failed magic-link / OTP call.
 *
 * These two are the one place a 401 or 403 is NOT an expired session: a
 * consumed link, an expired token or a wrong code all come back that way, and
 * telling someone their session expired on a page they never signed in to is
 * both wrong and unactionable. Only a body that actually talks about
 * authentication is remapped; anything else falls through to the server's own
 * message, or a link-specific fallback.
 */
function readableError<T>(result: ApiResult<T>, fallback: string): string {
  if (result.block) return result.block.message || result.error || fallback;
  const raw = (result.error || '').toLowerCase();
  if (raw.startsWith('authentication required') || raw.includes('provide a session cookie')) {
    return 'Your session has expired. Please sign in again.';
  }
  if (result.status === 401 || result.status === 403) {
    return result.error || fallback;
  }
  return result.error || (result.status >= 500 ? 'Something went wrong. Please try again.' : fallback);
}

// ═══ AVAILABILITY CHECKS ═══

export interface EmailExistsData {
  exists: boolean;
  hasPassword: boolean;
  photoUrl?: string | null;
  name?: string | null;
  /** True when the account has a recovery (secondary) email stored on the DB. */
  hasRecoveryEmail?: boolean;
  /** Masked recovery email, e.g. `ab****@gmail.com`. */
  recoveryEmail?: string | null;
}

/** Check whether an email is already registered (API-backed). — 30s TTL + in-flight dedupe to cut 5s duplicate POSTs */
const emailExistsFrontCache = new Map<string, { result: ApiResult<EmailExistsData>; exp: number }>();
const emailExistsInFlight = new Map<string, Promise<ApiResult<EmailExistsData>>>();
export async function checkEmailExists(email: string): Promise<ApiResult<EmailExistsData>> {
  const key = email.toLowerCase().trim();
  const now = Date.now();
  const cached = emailExistsFrontCache.get(key);
  if (cached && cached.exp > now) return cached.result;
  const inflight = emailExistsInFlight.get(key);
  if (inflight) return inflight;
  const p = apiPost<EmailExistsData>('/api/auth/email-exists', { email }).then((res) => {
    // cache success only (avoid caching 5xx)
    if (res.ok) emailExistsFrontCache.set(key, { result: res, exp: now + 30_000 });
    emailExistsInFlight.delete(key);
    return res;
  });
  emailExistsInFlight.set(key, p);
  return p;
}

export interface UsernameExistsData {
  exists: boolean;
  valid: boolean;
  reserved: boolean;
}

// NOTE: a combined checkSignupAvailability() helper was removed — it called
// POST /api/auth/signup-availability, an endpoint that has never existed in
// apps/api (verified by route inventory + live 404 probe). The signup form
// (useAuthForm.checkSignupAvailability) composes checkEmailExists +
// checkUsernameExists instead, which are the real working endpoints.

/** Check whether a username is already taken (API-backed). — 30s TTL + in-flight dedupe */
const usernameExistsFrontCache = new Map<string, { result: ApiResult<UsernameExistsData>; exp: number }>();
const usernameExistsInFlight = new Map<string, Promise<ApiResult<UsernameExistsData>>>();
export async function checkUsernameExists(username: string): Promise<ApiResult<UsernameExistsData>> {
  const key = username.toLowerCase().trim();
  const now = Date.now();
  const cached = usernameExistsFrontCache.get(key);
  if (cached && cached.exp > now) return cached.result;
  const inflight = usernameExistsInFlight.get(key);
  if (inflight) return inflight;
  const p = apiPost<UsernameExistsData>('/api/auth/username-exists', { username }).then((res) => {
    if (res.ok) usernameExistsFrontCache.set(key, { result: res, exp: now + 30_000 });
    usernameExistsInFlight.delete(key);
    return res;
  });
  usernameExistsInFlight.set(key, p);
  return p;
}

// ═══ SIGNUP ═══

export interface SignupPayload {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  username?: string;
  dob?: string;
  gender?: string;
  photoUrl?: string;
  /** Work — the same wire names the settings app PATCHes to /api/profile. */
  companyRole?: string;
  companyName?: string;
  jobPlace?: string;
  jobStarted?: string;
  recoveryEmail?: string;
  totpSecret?: string;
  is2FAEnabled?: boolean;
  policyAccepted: boolean;
  adminDataAccess?: boolean;
  otpCode?: string;
  /** Cloudflare Turnstile token — required when the API answers 403 `turnstileRequired`. */
  turnstileToken?: string | null;
}

export interface SignupData {
  id: string;
  email: string;
  token: string;
}

export async function requestSignupOtp(email: string): Promise<ApiResult<{ message?: string }>> {
  return apiPost<{ message?: string }>('/api/auth/signup-otp/request', { email });
}

export async function verifySignupOtp(email: string, code: string): Promise<ApiResult<{ verified?: boolean }>> {
  return apiPost<{ verified?: boolean }>('/api/auth/signup-otp/verify', { email, code });
}

export async function signup(payload: SignupPayload): Promise<ApiResult<SignupData>> {
  const { turnstileToken, ...rest } = payload;
  return apiPost<SignupData>('/api/auth/signup', rest, { turnstileToken });
}

// ═══ LOGIN ═══

export interface LoginData {
  id?: string;
  email?: string;
  token?: string;
  /** 2FA required — verify via verify2FA / recovery2FA using tempToken. */
  needs2FA?: boolean;
  tempToken?: string;
  /** New IP / device — verify via a login email OTP. */
  needsOtp?: boolean;
}

/**
 * Sign in with a password.
 *
 * The API demands a Turnstile token on suspicious IPs and after repeated
 * failures, answering 403 `{ turnstileRequired: true, siteKey }`. The UI reads
 * `captchaRequired` off the result, mounts the widget with the returned
 * `captchaSiteKey`, and retries with `turnstileToken`.
 */
export async function login(
  email: string,
  password: string,
  turnstileToken?: string | null,
): Promise<ApiResult<LoginData>> {
  return apiPost<LoginData>('/api/auth/login', { email, password }, { turnstileToken });
}

export async function verify2FA(tempToken: string, code: string): Promise<ApiResult<LoginData>> {
  return apiPost<LoginData>('/api/auth/verify-2fa', { tempToken, code });
}

export async function recovery2FA(tempToken: string, recoveryCode: string): Promise<ApiResult<LoginData>> {
  return apiPost<LoginData>('/api/auth/recovery-2fa', { tempToken, recoveryCode });
}

export interface LoginOtpVerifyData {
  id?: string;
  email?: string;
  token?: string;
  /** When 2FA is enabled, an additional authenticator code is required. */
  requiresMfa?: boolean;
  tempToken?: string;
}

export interface LoginOtpRequestData {
  message?: string;
  retryAfterMs?: number;
  /** Device-bound proof key for the next resend (server-issued). */
  ptr?: string;
}
export async function requestLoginOtp(email: string): Promise<ApiResult<LoginOtpRequestData>> {
  const result = await apiPost<LoginOtpRequestData>('/api/auth/login-otp/request', { email, ptr: ptrFor('login-otp', email) });
  rememberPtr('login-otp', email, result.data?.ptr, result.status);
  return result;
}

export async function verifyLoginOtp(email: string, code: string): Promise<ApiResult<LoginOtpVerifyData>> {
  return apiPost<LoginOtpVerifyData>('/api/auth/login-otp/verify', { email, otpCode: code });
}

// ═══ PASSWORD RESET / RECOVERY ═══

export interface PasswordResetData {
  message?: string;
  retryAfterMs?: number;
  /** Device-bound proof key for the next resend (server-issued). */
  ptr?: string;
}

/* ptr — the server issues a device-bound proof key with the first send of a
   flow; every resend must carry it.

   Kept in sessionStorage, not in a module Map. The proof is per *device*, not
   per page load, so the key has to survive the reloads and navigations a reset
   actually takes (request a code → the page remounts → resend). Held in memory
   it was gone on the next document, every resend arrived without it, and the
   server answered 403 "This action needs the key from the page you were sent
   to" — which is the error that made the reset flow unusable. sessionStorage is
   still tab-scoped, so another device or another tab cannot replay it, and it
   dies with the tab. */
const PTR_PREFIX = 'tirbeo.ptr.';
const ptrMemory = new Map<string, string>();

function ptrStoreKey(method: string, email: string): string {
  return `${PTR_PREFIX}${method}:${email.toLowerCase()}`;
}

function ptrFor(method: string, email: string): string | undefined {
  const key = ptrStoreKey(method, email);
  try {
    const v = sessionStorage.getItem(key);
    if (v) return v;
  } catch {
    /* private mode / disabled storage — fall through to the in-memory copy */
  }
  return ptrMemory.get(key);
}

/** Drop a key the server just refused, so the next attempt is a fresh start. */
function forgetPtr(method: string, email: string) {
  const key = ptrStoreKey(method, email);
  ptrMemory.delete(key);
  try { sessionStorage.removeItem(key); } catch { /* nothing to clean up */ }
}

function rememberPtr(method: string, email: string, ptr: string | undefined, status?: number) {
  const key = ptrStoreKey(method, email);
  if (ptr) {
    ptrMemory.set(key, ptr);
    try { sessionStorage.setItem(key, ptr); } catch { /* memory copy still works */ }
  } else if (status === 403) {
    forgetPtr(method, email);
  }
}

/**
 * Request a password reset. method 'otp' emails a code, 'magic_link' emails a
 * reset link, 'recovery' emails the OTP to the account's recovery email.
 * Returns success even for unknown emails (anti-enumeration).
 */
export async function requestPasswordReset(email: string, method: 'otp' | 'magic_link' | 'recovery' = 'otp'): Promise<ApiResult<PasswordResetData>> {
  const key = `pw-reset-${method}`;
  const result = await apiPost<PasswordResetData>('/api/auth/password-reset/request', { email, method, ptr: ptrFor(key, email) });
  rememberPtr(key, email, result.data?.ptr, result.status);
  return result;
}

export interface PasswordResetVerifyData {
  /** Short-lived token to pass to confirmPasswordReset when setting the new password. */
  resetToken?: string;
}

/** Verify a password-reset code (emailed via requestPasswordReset with method 'otp'). */
export async function verifyPasswordReset(email: string, code: string): Promise<ApiResult<PasswordResetVerifyData>> {
  return apiPost<PasswordResetVerifyData>('/api/auth/password-reset/verify', { email, code });
}

/** Set a new password using the resetToken returned by verifyPasswordReset. */
export async function confirmPasswordReset(resetToken: string, newPassword: string): Promise<ApiResult<{ message?: string }>> {
  return apiPost<{ message?: string }>('/api/auth/password-reset/confirm', { resetToken, newPassword });
}

// ── Recovery-email code LOGIN (recovery-login/request|verify) ──────────────
// A code is mailed to the account's verified RECOVERY (secondary) address; on
// success the user is signed into their primary account — chained through 2FA
// when it is enabled (the verify reply carries `requiresMfa` + a tempToken).

export interface RecoveryLoginRequestData {
  ok?: boolean;
  /** Masked recovery address the code went to, e.g. `ab****@gmail.com`. */
  masked?: string;
  message?: string;
  retryAfterMs?: number;
  exceeded?: string;
  remaining?: Record<string, RemainingInfo>;
}

export interface RecoveryLoginVerifyData {
  id?: string;
  email?: string;
  token?: string;
  /** 2FA is on: a tempToken + authenticator/backup code is still required. */
  requiresMfa?: boolean;
  tempToken?: string;
}

export async function recoveryLoginRequest(email: string): Promise<ApiResult<RecoveryLoginRequestData>> {
  return apiPost<RecoveryLoginRequestData>('/api/auth/recovery-login/request', { email });
}

export async function recoveryLoginVerify(email: string, code: string): Promise<ApiResult<RecoveryLoginVerifyData>> {
  return apiPost<RecoveryLoginVerifyData>('/api/auth/recovery-login/verify', { email, code });
}

// ═══ MAGIC LINK ═══

export interface MagicLinkRequestResult {
  ok: boolean;
  status?: number;
  message?: string;
  error?: string;
  retryAfterMs?: number;
  /** Which limit tripped: 'magic-link' | 'global-email' | 'global-ip' | undefined. */
  exceeded?: string;
  /** Epoch ms when the exhausted window resets (server clock). */
  resetsAt?: number;
  /** Device-bound proof key for resends (server-issued, only on success). */
  ptr?: string;
}

/** Per-method limit status returned by /api/auth/remaining and send 429s. */
export interface RemainingInfo {
  used: number;
  remaining: number;
  max: number;
  resetAt: number;
  exceeded?: boolean;
}

/** Shared 429 payload shape from the auth send endpoints. */
export interface RateLimitPayload {
  retryAfterMs?: number;
  exceeded?: string;
  remaining?: Record<string, RemainingInfo>;
}

/** Live per-method rate-limit status — used by the magic-link resend page and the auth form. */
export async function getRemainingLimits(email: string, method?: string): Promise<ApiResult<{ remaining?: Record<string, RemainingInfo> }>> {
  const q = new URLSearchParams({ email });
  if (method) q.set('method', method);
  return apiGet<{ remaining?: Record<string, RemainingInfo> }>(`/api/auth/remaining?${q}`);
}

/**
 * Ask the backend to email a one-time magic link to the given address.
 * The API intentionally returns success even when the account doesn't exist
 * (prevents account enumeration), so the UI should show a generic message.
 */
export async function requestMagicLink(email: string, opts?: { ptr?: string }): Promise<MagicLinkRequestResult> {
  // Forward any ?redirect_to= the visitor arrived with so the link returns
  // them where they were headed; the API allowlist validates it server-side.
  let redirectTo: string | null = null;
  try { redirectTo = new URLSearchParams(window.location.search).get('redirect_to'); } catch { /* non-browser caller */ }
  const body: Record<string, unknown> = { email, ptr: opts?.ptr || ptrFor('magic-link', email) };
  if (redirectTo) body.redirect_to = redirectTo;
  const result = await apiPost<{ message?: string; retryAfterMs?: number; exceeded?: string; ptr?: string } & RateLimitPayload>('/api/auth/magic-link/request', body);
  if (!result.ok) {
    if (result.status === 403) forgetPtr('magic-link', email);
    // Cooldown 429s carry the human copy in `message` (not `error`) — surface it.
    // resetsAt: prefer the tripped limit's own resetAt, else now + retryAfterMs.
    const tripped = result.data?.exceeded ? result.data?.remaining?.[result.data.exceeded] : undefined;
    const retryAfterMs = result.data?.retryAfterMs;
    return {
      ok: false,
      status: result.status,
      error: result.data?.message || readableError(result, 'Failed to send magic link. Please try again.'),
      retryAfterMs,
      exceeded: result.data?.exceeded,
      resetsAt: tripped?.resetAt ?? (retryAfterMs ? Date.now() + retryAfterMs : undefined),
    };
  }
  rememberPtr('magic-link', email, result.data?.ptr, result.status);
  return { ok: true, message: result.data?.message, ptr: result.data?.ptr };
}

export interface MagicLinkVerifyResult {
  ok: boolean;
  email?: string;
  error?: string;
  block?: BlockInfo | null;
  /**
   * The link is valid but belongs to a DIFFERENT account than the one already
   * signed in. The server answers 200 `{ requiresLogout: true, currentEmail,
   * magicEmail }` instead of silently swapping the session. The caller must log
   * the current session out and resume verification of the same link.
   */
  requiresLogout?: boolean;
  currentEmail?: string | null;
  magicEmail?: string | null;
  /** Where the emailed link asked to land (server allowlist-validated) — was dropped before. */
  redirectTo?: string | null;
  /**
   * The link is valid and the mailbox is proven, but the account has an
   * authenticator on it. The server answers 200 `{ requiresMfa: true, tempToken }`
   * and issues no session; the person has to finish at the sign-in screen, where
   * the second factor is actually asked for.
   */
  requires2FA?: boolean;
}

/**
 * Exchange a magic link token for a session.
 * On success the API sets the httpOnly __session cookie, which the dashboard
 * (and other apps) pick up automatically on their next /api request.
 */
export async function verifyMagicLink(token: string): Promise<MagicLinkVerifyResult> {
  const result = await apiPost<{
    email?: string;
    requiresLogout?: boolean;
    requiresMfa?: boolean;
    currentEmail?: string | null;
    magicEmail?: string | null;
    redirect_to?: string | null;
  }>('/api/auth/magic-link/verify', { token });
  if (result.block) {
    return { ok: false, block: result.block, error: result.block.message || result.error };
  }
  // Account switch: the link is for someone else. Report it so the caller can
  // sign out and resume — this is not a failure of the link itself.
  if (result.ok && result.data?.requiresLogout) {
    return {
      ok: false,
      requiresLogout: true,
      currentEmail: result.data.currentEmail ?? null,
      magicEmail: result.data.magicEmail ?? null,
      error: 'That sign-in link is for a different account.',
    };
  }
  if (result.ok && result.data?.requiresMfa) {
    return {
      ok: false,
      requires2FA: true,
      email: result.data.email,
      error: 'This account uses two-factor authentication. Sign in and enter your code.',
    };
  }
  if (!result.ok || !result.data?.email) {
    return { ok: false, error: readableError(result, 'This magic link is invalid or has expired.') };
  }
  return { ok: true, email: result.data.email, redirectTo: result.data.redirect_to ?? null };
}

// ═══ SESSION CHECK ═══

export interface CurrentUserData {
  id: string;
  email: string;
  name?: string | null;
  username?: string | null;
  photoUrl?: string | null;
  loginCount?: number | null;
}

// Dedupe concurrent 401-triggered refreshes (e.g. mount + session polls firing
// together after a token rotation).
let refreshPromise: Promise<boolean> | null = null;

/**
 * Rotate the session via the httpOnly __refresh cookie (path=/api/auth/refresh).
 * On success the API re-issues __session/__csrf/__refresh cookies. Returns
 * false when the refresh cookie is missing/expired/spent.
 */
export function refreshSession(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
        });
        return res.ok;
      } catch (err) {
        // Same UI behavior (return false), but the reason is no longer lost.
        trackError('api: refreshSession', err);
        return false;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

/**
 * Fetch the current user from the API session cookie.
 * Returns ok:false (401) when there is no valid session.
 *
 * A 401 means the 15-minute access token expired while the 30-day __refresh
 * cookie is still valid — rotate the session once and retry before reporting
 * the user as signed out.
 */
export async function getCurrentUser(): Promise<ApiResult<CurrentUserData>> {
  // __session is httpOnly and invisible to document.cookie — __csrf is its
  // JS-readable twin (set/cleared/rotated with every session), so gate on it.
  //
  // But __csrf lives 15 minutes and __refresh lives 30 days, so a tab that sat
  // in the background half an hour has no __csrf left while its session is
  // perfectly good. Answering 401 there reports "signed out" to a person who is
  // signed in — and the screens behind it then clear the cookies that were the
  // only proof. Rotate first: a successful refresh re-issues all three.
  if (typeof document !== 'undefined' && !document.cookie.includes('__csrf=')) {
    if (!(await refreshSession())) return { ok: false, status: 401, data: null };
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${API_BASE_URL}/api/users/me`, { credentials: 'include' });
      if (res.status === 401 && attempt === 0 && (await refreshSession())) {
        continue;
      }
      if (res.status === 401) return { ok: false, status: 401, data: null };
      let data: CurrentUserData | null = null;
      try {
        data = (await res.json()) as CurrentUserData;
      } catch {
        // Non-JSON error body
      }
      const block = extractBlock(res.status, data as unknown as Parameters<typeof extractBlock>[1]);
      if (block) return { ok: false, status: res.status, data: null, block };
      return { ok: res.ok, status: res.status, data };
    } catch {
      return { ok: false, status: 0, data: null, error: 'Could not reach the server.' };
    }
  }
  return { ok: false, status: 0, data: null, error: 'Could not reach the server.' };
}

// ═══ PROFILE UPDATE ═══

/** Decode a `data:` image URL into a Blob for multipart upload. A bare string
    (not a data URL) is wrapped as jpeg so the caller never has to pre-convert. */
function dataUrlToBlob(input: string): Blob {
  const m = input.match(/^data:([^;]+);base64,(.+)$/);
  if (!m) return new Blob([input], { type: 'image/jpeg' });
  const mime = m[1];
  const raw = atob(m[2]);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/**
 * Upload the account avatar (cookie-authed). POSTs multipart to the real
 * endpoint `/api/profile/avatar`, which validates the image and persists
 * `userProfile.photoUrl` itself — there is no separate update-profile call to
 * make. Accepts a File/Blob or a `data:` URL string.
 *
 * Requires a live session: an anonymous POST is refused (401), which is exactly
 * why the signup flow either uploads while its fresh cookie is still valid or
 * defers to `flushPendingAvatar` on the next authenticated load.
 */
export async function uploadAvatarViaApi(
  input: File | Blob | string,
): Promise<{ url: string | null; error?: string }> {
  try {
    const csrf = getCsrfToken();
    const blob = typeof input === 'string' ? dataUrlToBlob(input) : input;
    const formData = new FormData();
    // The handler reads the file from `avatar` (or `file`) — use the primary name.
    formData.append('avatar', blob, 'avatar');
    const res = await fetch(`${API_BASE_URL}/api/profile/avatar`, {
      method: 'POST',
      headers: { ...(csrf ? { 'X-CSRF-Token': csrf } : {}) },
      credentials: 'include',
      body: formData,
    });
    const data = await res.json().catch(() => ({} as Record<string, unknown>));
    if (!res.ok) {
      return { url: null, error: (data as { error?: string }).error || 'Upload failed' };
    }
    const url = (data as { photoUrl?: string }).photoUrl ?? null;
    return url ? { url } : { url: null, error: 'Upload failed' };
  } catch {
    return { url: null, error: 'Upload failed' };
  }
}

// ── Pending avatar (deferred until a session exists) ──────────────────────
// A photo picked during signup cannot be uploaded until there is a session
// cookie. If the immediate post-signup upload fails, the data URL is parked in
// sessionStorage (tab-scoped, dies with the tab, never localStorage) keyed by
// the address, and `flushPendingAvatar` retries it on the next authenticated
// moment. Never fakes success: the UI only reports the photo as set once the
// endpoint confirms it.
const PENDING_AVATAR_PREFIX = 'tirbeo.pendingAvatar:';

export function savePendingAvatar(email: string, dataUrl: string): void {
  try { sessionStorage.setItem(PENDING_AVATAR_PREFIX + email.toLowerCase(), dataUrl); } catch { /* storage disabled */ }
}

export function clearPendingAvatar(email: string): void {
  try { sessionStorage.removeItem(PENDING_AVATAR_PREFIX + email.toLowerCase()); } catch { /* nothing to clean */ }
}

function listPendingAvatarEmails(): string[] {
  const out: string[] = [];
  try {
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(PENDING_AVATAR_PREFIX)) out.push(k.slice(PENDING_AVATAR_PREFIX.length));
    }
  } catch { /* storage disabled */ }
  return out;
}

/**
 * Best-effort flush of any parked avatar, called when a session is confirmed.
 * With an `email` it targets that one pending photo; without it, every parked
 * address is retried. A parked photo stays parked if there is no session or the
 * upload fails, so the next authenticated load tries again. Returns whether a
 * photo was uploaded, and whether one was even attempted (so callers can decide
 * whether to nag).
 */
export async function flushPendingAvatar(email?: string): Promise<{ uploaded: boolean; attempted: boolean; error?: string }> {
  const emails = (email ? [email.toLowerCase()] : listPendingAvatarEmails()).filter((e) => {
    try { return !!sessionStorage.getItem(PENDING_AVATAR_PREFIX + e); } catch { return false; }
  });
  if (!emails.length) return { uploaded: false, attempted: false };

  const session = await getCurrentUser();
  if (!session.ok || !session.data) return { uploaded: false, attempted: false }; // no session — leave it parked

  let lastErr: string | undefined;
  for (const addr of emails) {
    let dataUrl: string | null = null;
    try { dataUrl = sessionStorage.getItem(PENDING_AVATAR_PREFIX + addr); } catch { /* ignore */ }
    if (!dataUrl) continue;
    const { url, error } = await uploadAvatarViaApi(dataUrl);
    if (url) {
      clearPendingAvatar(addr);
      return { uploaded: true, attempted: true };
    }
    lastErr = error;
  }
  return { uploaded: false, attempted: true, error: lastErr };
}

/**
 * Update the current user's profile (cookie-authed, requires the CSRF header).
 */
export async function updateProfile(patch: Record<string, unknown>): Promise<ApiResult<CurrentUserData>> {
  try {
    // The __csrf cookie is intentionally not httpOnly; echo it back in the header.
    const csrf = document.cookie
      .split('; ')
      .find((c) => c.startsWith('__csrf='))
      ?.split('=')[1] || '';
    const res = await fetch(`${API_BASE_URL}/api/users/me`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
      },
      credentials: 'include',
      body: JSON.stringify(patch),
    });
    let data: CurrentUserData | null = null;
    try {
      data = (await res.json()) as CurrentUserData;
    } catch {
      // Non-JSON error body
    }

    const error = !res.ok
      ? sanitizeApiError(res.status, (data as any)?.error) || 'Update failed'
      : undefined;
    return { ok: res.ok, status: res.status, data, error };
  } catch {
    return { ok: false, status: 0, data: null, error: 'Could not reach the server.' };
  }
}

// ═══ LOGOUT ═══
export async function logout(): Promise<void> {
  try {
    await fetch(`${API_BASE_URL}/api/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(getCsrfToken() ? { 'X-CSRF-Token': getCsrfToken() } : {}),
      },
    });
  } catch (err) {
    // best-effort — even if the request fails the cookie may already be expired
    trackError('api: logout', err);
  }
}

// ═══ OAUTH / SOCIAL LOGIN ═══
// Moved to ./oauth.ts — social sign-in uses direct full-page navigation to
// `${API}/auth/{provider}` instead of fetch(), which cannot follow the API's
// cross-origin redirect to the provider (CORS) and added a needless round trip.

// Types are exported inline above with each function/type declaration.

