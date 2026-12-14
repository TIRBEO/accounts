import { useState, useEffect, useCallback, useRef } from 'react';
import { checkEmailExists, checkUsernameExists, requestSignupOtp, getRemainingLimits, API_BASE_URL } from '../../lib/api';
import { trackError, trackEvent, emailDomain } from '../../lib/telemetry';
import { validateEmail, validateName, validateUsername, validatePassword, validateConfirmPassword, validateVerificationCode, validateTwoFactorCode, validateBackupCode, validateDob, validateSignupEmailDomain, SIGNUP_EMAIL_DOMAIN_ERROR } from '../../lib/validations';
import type { FormErrors, SignupStep, LoginStep } from '../../lib/validations';
import type { ToastType } from '../../lib/toast';
import { rememberAuthEmail } from '../../lib/auth-email-cache';

/* How long a send locks its own button for, when the server gives no deadline.
   Shared with the magic-link sent page so both count down from one number. */
export const COOLDOWN_SECONDS = 30;
const WINDOW_MS = 15 * 60 * 1000;
const SYNC_DEBOUNCE_MS = 2000;
const LIMITS_SYNC_MS = 30_000;

/* One sentence, said wherever a CONFIRMED "no account" stops a recovery path.
 * A check that could not run never produces it — see the prefetch below. */
export const MISSING_COPY = 'No Tirbeo account found for this email.';

export interface LoginProfile {
  email: string;
  exists: boolean;
  photoUrl?: string | null;
  name?: string | null;
  hasRecoveryEmail?: boolean;
  recoveryEmail?: string | null;
}

const DEFAULT_SEND_LIMITS: Record<string, number> = {
  'login-otp': 5,
  'magic-link': 3,
  'otp': 5,
  'recovery': 5,
  'signup-otp': 5,
  'global-email': 5,
  'global-ip': 20,
};

/* Every auth section is its own page. The path is the source of truth so a
   refresh, a shared link and the browser's Back button all land on the same
   screen the visitor was looking at. */
const LOGIN_PATHS: Record<LoginStep, string> = {
  email: '/login/email',
  otp: '/login/code',
  '2fa': '/login/2fa',
  recovery: '/login/recovery',
  'more-options': '/login/more-options',
  forgot: '/login/forgot',
  'magic-sent': '/login/magic-sent',
  'code-request': '/login/code-request',
  'magic-link-request': '/login/magic-link',
  'recovery-request': '/login/recovery-request',
};

const SIGNUP_PATHS: Record<SignupStep, string> = {
  1: '/signup',
  2: '/signup/about',
  3: '/signup/verify',
  4: '/signup/password',
};

type AuthRoute = {
  mode: 'login' | 'signup';
  signupStep: SignupStep;
  loginStep: LoginStep;
  loginHome: boolean;
};

function parseAuthRoute(pathname: string): AuthRoute {
  const path = pathname.replace(/\/+$/, '') || '/';

  if (path === '/login') {
    return { mode: 'login', signupStep: 1, loginStep: 'email', loginHome: true };
  }

  /* The emailed link lands here; it is the magic-sent step, not another page. */
  if (path === '/magic-sent') {
    return { mode: 'login', signupStep: 1, loginStep: 'magic-sent', loginHome: false };
  }

  const loginMatch = (Object.entries(LOGIN_PATHS) as [LoginStep, string][]).find(([, url]) => url === path);
  if (loginMatch) {
    return { mode: 'login', signupStep: 1, loginStep: loginMatch[0], loginHome: false };
  }

  if (path === '/signup' || path.startsWith('/signup/')) {
    const signupMatch = (Object.entries(SIGNUP_PATHS) as [string, string][]).find(([, url]) => url === path);
    const step = signupMatch ? (Number(signupMatch[0]) as SignupStep) : 1;
    return { mode: 'signup', signupStep: step, loginStep: 'email', loginHome: false };
  }

  return { mode: 'login', signupStep: 1, loginStep: 'email', loginHome: true };
}

export function useAuthForm(onShowToast: (msg: string, type: ToastType) => void) {
  const initialRoute = useState<AuthRoute>(() =>
    parseAuthRoute(typeof window !== 'undefined' ? window.location.pathname : '/login'),
  )[0];

  const [mode, setMode] = useState<'login' | 'signup'>(initialRoute.mode);
  const [signupStep, setSignupStepState] = useState<SignupStep>(initialRoute.signupStep);
  const [loginStep, setLoginStepState] = useState<LoginStep>(initialRoute.loginStep);
  const [loginHome, setLoginHome] = useState(initialRoute.loginHome);
  /* Set when a lookup finds no account for the address. The screen holds its
     ground and says so inline instead of swapping itself for the sign-up form:
     yanking someone out of the flow they were in is how you get a typo'd email
     turned into a half-registered account. */
  const [noAccountEmail, setNoAccountEmail] = useState<string | null>(null);

  /* Inline feedback line on the login screens — errors and confirmations show
     as text on the screen itself instead of toasts. */
  const [loginNotice, setLoginNotice] = useState<{ msg: string; tone: 'error' | 'success' } | null>(null);

  const pushPath = useCallback((url: string) => {
    if (typeof window !== 'undefined' && window.location.pathname !== url) {
      window.history.pushState(null, '', url);
    }
  }, []);

  const goToLoginHome = useCallback(() => {
    setMode('login');
    setLoginStepState('email');
    setLoginHome(true);
    pushPath('/login');
  }, [pushPath]);

  const switchMode = useCallback((next: 'login' | 'signup') => {
    setMode(next);
    setLoginHome(next === 'login');
    setLoginStepState('email');
    setSignupStepState(1);
    pushPath(next === 'login' ? '/login' : '/signup');
  }, [pushPath]);

  const setLoginStep = useCallback((next: LoginStep) => {
    setLoginStepState(next);
    setLoginHome(false);
    pushPath(LOGIN_PATHS[next]);
  }, [pushPath]);

  const setSignupStep = useCallback((next: SignupStep) => {
    setMode('signup');
    setLoginHome(false);
    setSignupStepState(next);
    pushPath(SIGNUP_PATHS[next]);
  }, [pushPath]);

  useEffect(() => {
    const onPop = () => {
      const route = parseAuthRoute(window.location.pathname);
      setMode(route.mode);
      setSignupStepState(route.signupStep);
      setLoginStepState(route.loginStep);
      setLoginHome(route.loginHome);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // ─── Signup form state ───
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [isPasskeyLoading, setIsPasskeyLoading] = useState(false);
  const [gender, setGender] = useState('');
  const [dob, setDob] = useState('');
  const [username, setUsername] = useState('');
  const [verificationCode, setVerificationCodeState] = useState('');

  // ─── Profile picture ───
  const [profilePic, setProfilePic] = useState<string | null>(null);
  const [showImageEditor, setShowImageEditor] = useState(false);
  const [tempImageUrl, setTempImageUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ─── Login state ───
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [loginTempToken, setLoginTempToken] = useState('');
  const [loginPending2fa, setLoginPending2fa] = useState(false);
  const [loginOtpCode, setLoginOtpCode] = useState('');
  const [backupCode, setBackupCode] = useState('');
  const [loginWithBackup, setLoginWithBackup] = useState(false);
  const [recoveryMethod, setRecoveryMethod] = useState<'code' | 'recovery' | null>(null);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [recoveryStage, setRecoveryStage] = useState<'code' | 'password'>('code');
  const [loginProfile, setLoginProfile] = useState<LoginProfile | null>(null);

  // ─── Consent state ───
  const [consentTerms, setConsentTerms] = useState(false);
  const [consentPrivacy, setConsentPrivacy] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);

  // ─── Server-synced limits ───
  const [sendLimits, setSendLimits] = useState<Record<string, number>>(DEFAULT_SEND_LIMITS);
  const limitsSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastLimitsSyncRef = useRef<number>(0);

  const fetchLimits = useCallback(async () => {
    try {
      const base = API_BASE_URL;
      // Read only. Seeding the server's limit rows is an admin concern — the
      // old POST {action:'init'} from here was rejected as unauthenticated for
      // every guest, so it only ever added a 401 to the logs.
      const res = await fetch(`${base.replace(/\/$/, '')}/api/auth/limits`, { credentials: 'include' });
      if (res.status === 401) return;
      if (res.ok) {
        const data = await res.json();
        if (data?.limits && typeof data.limits === 'object') {
          setSendLimits(prev => ({ ...prev, ...data.limits }));
        }
      }
    } catch (err) {
      trackError('limits:fetch', err);
    }
  }, []);

  // Only sync limits periodically (not on every render)
  useEffect(() => {
    const now = Date.now();
    if (now - lastLimitsSyncRef.current < LIMITS_SYNC_MS) return;
    lastLimitsSyncRef.current = now;
    fetchLimits();
    limitsSyncTimerRef.current = setTimeout(() => { lastLimitsSyncRef.current = 0; }, LIMITS_SYNC_MS);
  }, [fetchLimits]);

  // (removed duplicate init — covered by periodic sync above)

  // ─── Send attempts tracking ───
  /* Pure display cache projected from server state (/api/auth/remaining plus
     the `remaining` maps carried by every send response and 429). The server
     is the source of truth: the cache is re-fetched immediately on mount and
     whenever the flow's step/method changes — so a reload shows the real
     counts — and the optimistic bump below is reconciled with every send. */
  const [sendAttempts, setSendAttempts] = useState<Record<string, { count: number; windowStart: number }>>({});

  /**
   * Apply the server's per-method `remaining` map to the display cache.
   * Window start is derived from the server's resetAt (fixed-window anchor)
   * so local expiry matches the server's window exactly — a reload can never
   * hand back sends the server hasn't reset.
   */
  const applyRemainingMap = useCallback(
    (rem: Record<string, any>, opts?: { replace?: boolean }) => {
      const now = Date.now();
      const next: Record<string, { count: number; windowStart: number }> = {};
      const nextResets: Record<string, number> = {};
      for (const [m, info] of Object.entries(rem as Record<string, any>)) {
        const max = info?.max ?? sendLimits[m] ?? DEFAULT_SEND_LIMITS[m] ?? 3;
        const remaining = info?.remaining ?? max;
        const used = Math.max(0, Math.min(max, info?.used ?? max - remaining));
        const windowStart = info?.resetAt ? Math.max(0, info.resetAt - WINDOW_MS) : now;
        next[m] = { count: used, windowStart };
        if (info?.resetAt && (info.exceeded || remaining <= 0)) nextResets[m] = info.resetAt;
      }
      if (opts?.replace) {
        // Full-map sync replaces the cache wholesale, so no stale per-method
        // counts survive an email/flow switch.
        setSendAttempts(next);
        if (Object.keys(nextResets).length) setWindowResetsAt(nextResets);
      } else {
        if (Object.keys(next).length) setSendAttempts(prev => ({ ...prev, ...next }));
        if (Object.keys(nextResets).length) setWindowResetsAt(prev => ({ ...prev, ...nextResets }));
      }
    },
    [sendLimits],
  );

  // Sync from DB — so frontend shows real remaining, not just in-memory numbers
  const syncFromDb = useCallback(async () => {
    if (validateEmail(email)) return;
    try {
      const res = await getRemainingLimits(email);
      if (!res.ok || !res.data?.remaining) return;
      applyRemainingMap(res.data.remaining, { replace: true });
    } catch (err) {
      trackError('remaining:sync', err);
    }
  }, [email, applyRemainingMap]);

  // Latest syncFromDb for event-driven calls (mount, step switches, send
  // responses) without re-triggering those effects on every keystroke.
  const syncFromDbRef = useRef(syncFromDb);
  useEffect(() => { syncFromDbRef.current = syncFromDb; }, [syncFromDb]);

  const debouncedSyncRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const periodicSyncRef = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    if (debouncedSyncRef.current) clearTimeout(debouncedSyncRef.current);
    debouncedSyncRef.current = setTimeout(() => { syncFromDb(); }, SYNC_DEBOUNCE_MS);
    return () => { if (debouncedSyncRef.current) clearTimeout(debouncedSyncRef.current); };
  }, [syncFromDb, mode, email, loginStep]);
  // Immediate fetch on mount and whenever the flow's step/method changes —
  // counts survive page reloads without waiting for the 2s debounce or 30s
  // tick, and a method switch never shows the previous flow's numbers.
  useEffect(() => {
    void syncFromDbRef.current();
  }, [mode, loginStep, signupStep, recoveryMethod]);
  // Periodic sync every 30s for cross-tab consistency
  useEffect(() => {
    periodicSyncRef.current = setInterval(syncFromDb, 30000);
    return () => { if (periodicSyncRef.current) clearInterval(periodicSyncRef.current); };
  }, [syncFromDb]);

  const getSendCount = (method: string) => {
    const entry = sendAttempts[method];
    if (!entry || Date.now() - entry.windowStart >= WINDOW_MS) return 0;
    return entry.count;
  };
  const getMaxSends = (method: string) => sendLimits[method] ?? DEFAULT_SEND_LIMITS[method] ?? 3;
  const canSend = (method: string) => getSendCount(method) < getMaxSends(method);
  /** Optimistic display bump only — sendWithRateLimit reconciles it with the
   *  server's `remaining` map (or a /api/auth/remaining re-sync) as soon as
   *  the request lands. It never authorizes a send the server hasn't counted. */
  const incrementSend = (method: string) => {
    setSendAttempts(prev => {
      const now = Date.now();
      const entry = prev[method];
      const windowStart = !entry || now - entry.windowStart >= WINDOW_MS ? now : entry.windowStart;
      const next = { ...prev, [method]: { count: ((entry && now - entry.windowStart < WINDOW_MS) ? entry.count : 0) + 1, windowStart } };
      return next;
    });
  };
  const remainingSends = (method: string) => {
    const max = getMaxSends(method);
    const used = getSendCount(method);
    return Math.max(0, max - used);
  };

  /** Immediate /api/auth/remaining sync — used by the more-options screen so
   *  badges show fresh per-method counts on open (not the debounced sync). */
  const refreshRemaining = useCallback(async () => {
    await syncFromDb();
  }, [syncFromDb]);

  // ─── Server-reported window resets (epoch ms per method) ───
  // Populated from 429 payloads (resetsAt / remaining[x].resetAt) and the
  // /api/auth/remaining sync. When set and in the future, the UI shows
  // "Limit reached — resets at HH:MM" straight from server data instead of a
  // locally guessed 30s cooldown.
  const [windowResetsAt, setWindowResetsAt] = useState<Record<string, number>>({});
  const setResetAt = useCallback((method: string, resetsAt?: number) => {
    if (!resetsAt || resetsAt <= Date.now()) return;
    setWindowResetsAt(prev => (prev[method] === resetsAt ? prev : { ...prev, [method]: resetsAt }));
  }, []);
  const getResetAt = useCallback(
    (method: string) => {
      const at = windowResetsAt[method];
      return at && at > Date.now() ? at : 0;
    },
    [windowResetsAt],
  );

  // ─── Per-method send deadlines ───
  /* One number per send: the instant its button unlocks. The countdown is
     counted against `now`, so a tab throttled in the background resumes on the
     real deadline instead of an interval that fell behind and reads as a hang. */
  const [cooldownUntil, setCooldownUntil] = useState<Record<string, number>>({});
  const [now, setNow] = useState(() => Date.now());

  const isInCooldown = (key: string) => (cooldownUntil[key] || 0) > now;
  const getCooldownRemaining = (key: string) =>
    Math.max(0, Math.ceil(((cooldownUntil[key] || 0) - now) / 1000));
  const startCooldown = useCallback((key: string, endAtMs?: number) => {
    // Local UX only — the server is the authority on every request. When the
    // 429 carried a deadline (its window reset, or retryAfterMs), the button
    // unlocks at that instant rather than at a guessed 30s.
    const at = Date.now();
    const end = endAtMs && endAtMs > at ? endAtMs : at + COOLDOWN_SECONDS * 1000;
    setNow(at);
    setCooldownUntil(prev => ({ ...prev, [key]: end }));
  }, []);

  const isLocked = Object.values(cooldownUntil).some(v => v > now);
  useEffect(() => {
    if (!isLocked) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    const bump = () => setNow(Date.now());
    document.addEventListener('visibilitychange', bump);
    window.addEventListener('focus', bump);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', bump);
      window.removeEventListener('focus', bump);
    };
  }, [isLocked]);

  // ─── Validation state ───
  const [errors, setErrors] = useState<FormErrors>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});

  /* A refusal sits under the boxes it describes, and stops being true the moment
     one of them holds a different code — so editing the code clears it here, in
     the one place every caller already goes through. */
  const setVerificationCode = useCallback((value: string) => {
    setVerificationCodeState(value);
    setErrors((prev) => (prev.verificationCode ? { ...prev, verificationCode: undefined } : prev));
  }, []);

  // ─── Username availability state ───
  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'available' | 'taken' | 'error'>('idle');
  const [usernameMessage, setUsernameMessage] = useState('');
  const [usernameSuggestions, setUsernameSuggestions] = useState<string[]>([]);

  // ─── Signup email availability state ───
  const [emailCheckStatus, setEmailCheckStatus] = useState<'idle' | 'checking' | 'available' | 'taken' | 'blocked' | 'error'>('idle');
  const signupAvailabilityRequestRef = useRef(0);

  // ─── SEND OTP WHEN ENTERING STEP 3 (with rate limit guard) ───
  const otpAutoSentRef = useRef<string>('');
  useEffect(() => {
    if (mode !== 'signup' || signupStep !== 3 || !email || email === otpAutoSentRef.current) return;
    if (!canSend('signup-otp') || isInCooldown('signup-otp')) return;
    otpAutoSentRef.current = email;

    let cancelled = false;
    const sendOtpForVerification = async () => {
      if (!canSend('signup-otp')) return;
      incrementSend('signup-otp');
      startCooldown('signup-otp');
      try {
        const result = await requestSignupOtp(email);
        if (cancelled) return;
        if (!result.ok) {
          if (result.status === 429) {
            const data: any = (result as any).data || {};
            const exceeded = data.exceeded as string | undefined;
            const resetsAt: number | undefined =
              data.remaining?.[exceeded || 'signup-otp']?.resetAt ||
              (data.retryAfterMs ? Date.now() + data.retryAfterMs : undefined);
            if (resetsAt) setResetAt('signup-otp', resetsAt);
            if (data.remaining && typeof data.remaining === 'object') applyRemainingMap(data.remaining);
            // `resetsAt` already folds in the server's retryAfterMs; with
            // neither, the button falls back to the local 30s lock.
            startCooldown('signup-otp', resetsAt);
            onShowToast(result.error || 'Please wait before requesting another code', 'error');
          } else if (result.status === 400 && /major email provider/i.test(result.error || '')) {
            /* The server refused the provider before sending. Put the person
               back on the field that owns the rule and show it inline, rather
               than leaving them on a code screen with a generic toast. */
            otpAutoSentRef.current = '';
            setSignupStep(1);
            setErrors({ email: result.error });
            setTouched({ email: true });
            setEmailCheckStatus('blocked');
            onShowToast(result.error || SIGNUP_EMAIL_DOMAIN_ERROR, 'error');
          } else {
            onShowToast(result.status === 409 ? 'An account with this email already exists' : 'Error sending verification code', 'error');
          }
          // The signup-otp send response carries no counts map — re-sync so
          // the optimistic bump is reconciled with the server's truth.
          void syncFromDb();
        } else {
          void syncFromDb();
          onShowToast('Verification code sent to ' + email, 'success');
          trackEvent('auth.otp_sent', { metadata: { flow: 'signup', domain: emailDomain(email) } });
        }
      } catch (err) {
        trackError('signup:send-otp', err);
        if (!cancelled) void syncFromDb();
      }
    };
    void sendOtpForVerification();
    return () => { cancelled = true; };
  }, [signupStep, mode, email]);

  // ─── PRE-FETCH LOGIN PROFILE ───
  /* The three steps that ask for an address share one lookup, so whoever types
     a Gmail here learns it has no account before pressing a button rather than
     after. 350ms of quiet keeps a typing pass at one request per address, and
     checkEmailExists already dedupes in-flight and caches for 30s. */
  useEffect(() => {
    // Email existence checks run only on /login/email — never on the hub
    // (/login) or any other /login/* page.
    const prefetched = loginStep === 'email' && !loginHome;
    if (mode !== 'login' || !prefetched || validateEmail(email)) return;
    if (loginProfile?.email === email) return;

    const timer = setTimeout(() => {
      checkEmailExists(email)
        .then((res) => {
          if (res.ok && res.data?.exists) {
            setLoginProfile({ email, exists: true, photoUrl: res.data.photoUrl, name: res.data.name, hasRecoveryEmail: !!res.data.hasRecoveryEmail, recoveryEmail: res.data.recoveryEmail });
          } else if (res.ok && res.data && res.data.exists === false) {
            // A confirmed "no" from the server — this is authoritative and may
            // gate the forgot/reset path.
            setLoginProfile({ email, exists: false });
          }
          // else: the check could not run (network/5xx). Leave the profile as-is
          // (fail OPEN) so a flaky check never locks a real user out.
        })
        .catch((err) => trackError('login:profile-prefetch', err));
    }, 350);
    return () => clearTimeout(timer);
  }, [mode, loginStep, loginHome, email]);

  // ─── Generate username suggestions ───
  const generateSuggestions = useCallback(async (base: string): Promise<string[]> => {
    const clean = base.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 14) || 'user';
    const randNum = () => String(Math.floor(10 + Math.random() * 90));
    const randLetters = (n = 2) => Array.from({ length: n }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');
    const words = ['nova','prime','vibe','flux','spark','orbit','apex','wave','forge','nest','drift','bloom','crest','verse','craft','grid','pulse','mint'];
    const pick = () => words[Math.floor(Math.random() * words.length)];
    const a = pick(), b = pick(), c = pick(), d = pick();
    const pool = [
      `${clean}_${a}`,
      `${a}_${clean}`,
      `${clean}${b}`,
      `${b}${clean}`,
      `${clean}_${c}${randNum()}`,
      `${clean}__${randLetters(3)}`,
      `${clean}x${d}`,
      `${a}${clean}${randNum().slice(0,1)}`,
      `${clean}_${randLetters(3)}${randNum().slice(0,1)}`,
      `the_${clean}_${a}`,
      `${clean}__${a}`,
      `${a}__${clean}`,
    ].filter((v, i, arr) => arr.indexOf(v) === i && v.length >= 3 && v.length <= 30 && /^[a-z0-9_]+$/.test(v));

    // shuffle pool
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }

    const suggestions: string[] = [];
    // batched parallel checks (3 at a time) to cut 4.7s sequential -> ~1.2s
    for (let i = 0; i < pool.length && suggestions.length < 4; i += 3) {
      const batch = pool.slice(i, i + 3);
      const results = await Promise.all(
        batch.map(async (c) => {
          try {
            const r = await checkUsernameExists(c);
            return { c, r };
          } catch (err) {
            trackError('signup:username-suggest', err);
            return { c, r: { ok: false } as any };
          }
        }),
      );
      for (const { c, r } of results) {
        if (suggestions.length >= 4) break;
        if (r.ok && r.data?.valid && !r.data?.exists && !r.data?.reserved) suggestions.push(c);
      }
    }
    // fallback: more distinct variants if still <4 (also batched)
    const extras = ['nova','pulse','grid','mint','flux'];
    let n = 0;
    while (suggestions.length < 4 && n < 20) {
      const w = extras[n % extras.length];
      const cand = n % 2 === 0 ? `${clean}_${w}${randNum().slice(0,1)}` : `${w}_${clean}${randLetters(1)}`;
      if (!pool.includes(cand) && !suggestions.includes(cand) && cand.length >= 3 && cand.length <= 30) {
        const res = await checkUsernameExists(cand);
        if (res.ok && res.data?.valid && !res.data?.exists && !res.data?.reserved) suggestions.push(cand);
      }
      n++;
    }
    return suggestions.slice(0, 4);
  }, []);

  // ─── SIGNUP: check email and username together ───
  const checkSignupAvailability = useCallback(async (
    nextEmail = email,
    nextUsername = username,
  ): Promise<{
    emailAvailable: boolean;
    usernameAvailable: boolean;
    /** Confirmed duplicate, as reported by the API. */
    emailTaken: boolean;
    usernameTaken: boolean;
    /**
     * A reason to stop at step 1 — and only a confirmed duplicate belongs
     * here. `*Available: false` also covers "the check could not run", and
     * treating that as a refusal would let a flaky availability endpoint lock a
     * brand-new person out of joining. Nothing is lost by letting them through:
     * users.email and users.username are UNIQUE, so /api/auth/signup answers
     * 409 for a real duplicate whatever the pre-check managed to say.
     */
    emailError?: string;
    /** The address is well-formed but its provider is not open to signup. */
    emailDomainError?: string;
    usernameError?: string;
  }> => {
    const requestId = ++signupAvailabilityRequestRef.current;
    const emailError = validateEmail(nextEmail);
    const usernameError = validateUsername(nextUsername);

    if (emailError || usernameError) {
      setEmailCheckStatus('idle');
      setUsernameStatus(usernameError ? 'error' : 'idle');
      setUsernameMessage(usernameError || '');
      return { emailAvailable: false, usernameAvailable: false, emailTaken: false, usernameTaken: false, emailError, usernameError };
    }

    /* The provider rule is checked beside the field, before a code is sent.
       This is the same rule the API applies at signup, so a throwaway address
       no longer looks fine through three steps and then fails at the end. */
    const emailDomainError = validateSignupEmailDomain(nextEmail);
    if (emailDomainError) {
      setEmailCheckStatus('blocked');
      setUsernameStatus('idle');
      setUsernameMessage('');
      return {
        emailAvailable: false,
        usernameAvailable: false,
        emailTaken: false,
        usernameTaken: false,
        emailError: emailDomainError,
        emailDomainError,
      };
    }

    setEmailCheckStatus('checking');
    setUsernameStatus('checking');
    setUsernameMessage('Checking availability…');

    try {
      const [emailResult, usernameResult] = await Promise.all([
        checkEmailExists(nextEmail, { forSignup: true }),
        checkUsernameExists(nextUsername),
      ]);

      if (requestId !== signupAvailabilityRequestRef.current) {
        return { emailAvailable: false, usernameAvailable: false, emailTaken: false, usernameTaken: false };
      }

      const emailTaken = Boolean(emailResult.data?.exists);
      const providerBlocked = emailResult.ok && emailResult.data?.signupDomainAllowed === false;
      const providerError = providerBlocked ? SIGNUP_EMAIL_DOMAIN_ERROR : undefined;
      const usernameTaken = Boolean(usernameResult.data?.exists || usernameResult.data?.reserved);
      const emailAvailable = emailResult.ok && !emailTaken && !providerBlocked;
      const usernameAvailable = usernameResult.ok && Boolean(usernameResult.data?.valid) && !usernameTaken;

      setEmailCheckStatus(
        providerBlocked ? 'blocked' : emailResult.ok ? (emailTaken ? 'taken' : 'available') : 'error',
      );
      if (usernameResult.ok && usernameResult.data?.reserved) {
        setUsernameStatus('taken');
        setUsernameMessage('This username is reserved');
        setUsernameSuggestions(await generateSuggestions(nextUsername));
      } else if (usernameResult.ok && usernameResult.data?.exists) {
        setUsernameStatus('taken');
        setUsernameMessage('This username is already taken');
        setUsernameSuggestions(await generateSuggestions(nextUsername));
      } else if (usernameAvailable) {
        setUsernameStatus('available');
        setUsernameMessage(`${nextUsername} is available`);
        setUsernameSuggestions([]);
      } else {
        setUsernameStatus('error');
        setUsernameMessage('Unable to check username availability');
        setUsernameSuggestions([]);
      }

      return {
        emailAvailable,
        usernameAvailable,
        emailTaken: emailResult.ok && emailTaken,
        usernameTaken: usernameResult.ok && usernameTaken,
        emailError: providerError || (emailResult.ok && emailTaken ? 'An account with this email already exists' : undefined),
        emailDomainError: providerError,
        usernameError: !usernameResult.ok
          ? undefined
          : usernameResult.data?.reserved
            ? 'This username is reserved'
            : usernameTaken
              ? 'This username is already taken'
              : !usernameResult.data?.valid
                ? "That username isn't allowed here. Try letters, numbers, - or _."
                : undefined,
      };
    } catch (err) {
      trackError('signup:availability-check', err);
      if (requestId !== signupAvailabilityRequestRef.current) {
        return { emailAvailable: false, usernameAvailable: false, emailTaken: false, usernameTaken: false };
      }
      setEmailCheckStatus('error');
      setUsernameStatus('error');
      setUsernameMessage('Unable to check availability');
      setUsernameSuggestions([]);
      return {
        emailAvailable: false, usernameAvailable: false,
        emailTaken: false, usernameTaken: false,
      };
    }
  }, [email, username, generateSuggestions]);

  useEffect(() => {
    if (mode !== 'signup' || signupStep !== 1 || !email || !username || validateEmail(email) || validateUsername(username)) {
      setEmailCheckStatus('idle');
      if (!username || validateUsername(username)) {
        setUsernameStatus('idle');
        setUsernameMessage('');
      }
      return;
    }
    const timer = setTimeout(() => { void checkSignupAvailability(email, username); }, 700);
    return () => clearTimeout(timer);
  }, [mode, signupStep, email, username, checkSignupAvailability]);

  // ─── Check username ───
  // There is no separate username probe: the debounced availability watcher
  // above asks for the email and the username together and sets both statuses,
  // so a second caller could only race it for the same fields.

  // ─── REAL-TIME VALIDATION ───
  const validateField = useCallback((field: string, value: string) => {
    let error: string | undefined;
    switch (field) {
      case 'firstName':
        error = value.trim() ? validateName(value, 'First name') : 'First name is required';
        break;
      case 'lastName':
        error = validateName(value, 'Last name');
        break;
      case 'email':
        /* On signup the provider rule belongs to this field, not to the last
           step: an unknown domain is refused while the address is on screen. */
        error = validateEmail(value) || (mode === 'signup' ? validateSignupEmailDomain(value) : undefined);
        break;
      case 'username':
        error = validateUsername(value);
        break;
      case 'password': {
        // Login never applies signup strength rules: an existing password can
        // be short or simple, and wrong credentials are reported by the
        // server notice ("Invalid email or password"), not a strength hint.
        error = mode === 'login' ? (value ? undefined : 'Password is required') : validatePassword(value).error;
        break;
      }
      case 'confirmPassword':
        error = validateConfirmPassword(password, value);
        break;
      case 'verificationCode':
        error = validateVerificationCode(value);
        break;
      case 'twoFactorCode':
        error = validateTwoFactorCode(value);
        break;
      case 'backupCode':
        error = validateBackupCode(value);
        break;
      case 'loginOtpCode':
        error = validateVerificationCode(value);
        break;
      case 'recoveryCode':
        error = validateVerificationCode(value);
        break;
      case 'dob':
        error = validateDob(value);
        break;
      case 'gender':
        error = value ? undefined : 'Gender is required';
        break;
    }
    setErrors(prev => ({ ...prev, [field]: error }));
    return error;
  }, [password, mode]);

  const handleBlur = (field: string) => {
    try {
      setTouched(prev => ({ ...prev, [field]: true }));
      const raw = getFieldValue(field);
      const value = field === 'email' ? raw.trim() : raw;
      if (!value) return;
      if (field === 'email' && value !== raw) setEmail(value);
      if (field === 'email' && !validateEmail(value)) rememberAuthEmail(value);
      validateField(field, value);
      if (mode === 'signup' && signupStep === 1 && (field === 'email' || field === 'username')) {
        const nextEmail = field === 'email' ? value : email;
        const nextUsername = field === 'username' ? value : username;
        if (!validateEmail(nextEmail) && !validateUsername(nextUsername)) {
          void checkSignupAvailability(nextEmail, nextUsername);
        }
      }
    } catch (err) {
      trackError('form:handle-blur', err);
    }
  };

  const getFieldValue = (field: string): string => {
    switch (field) {
      case 'firstName': return firstName;
      case 'lastName': return lastName;
      case 'email': return email;
      case 'username': return username;
      case 'password': return password;
      case 'confirmPassword': return confirmPassword;
      case 'verificationCode': return verificationCode;
      case 'twoFactorCode': return twoFactorCode;
      case 'backupCode': return backupCode;
      case 'loginOtpCode': return loginOtpCode;
      case 'recoveryCode': return recoveryCode;
      case 'dob': return dob;
      case 'gender': return gender;
      default: return '';
    }
  };

  const validateStep = async (step: number): Promise<boolean> => {
    const newErrors: FormErrors = {};
    let isValid = true;

    if (step === 1) {
      const firstNameError = firstName.trim() ? validateName(firstName, 'First name') : 'First name is required';
      const lastNameError = lastName.trim() ? validateName(lastName, 'Last name') : 'Last name is required';
      const emailError = validateEmail(email) || validateSignupEmailDomain(email);
      const usernameError = validateUsername(username);
      if (firstNameError) { newErrors.firstName = firstNameError; isValid = false; }
      if (lastNameError) { newErrors.lastName = lastNameError; isValid = false; }
      if (emailError) { newErrors.email = emailError; isValid = false; }
      if (usernameError) { newErrors.username = usernameError; isValid = false; }
      if (isValid) {
        const availability = await checkSignupAvailability(email, username);
        // Only a confirmed duplicate stops the person here; a check that could
        // not run is not a refusal. The email-code step stays silent about a
        // taken address on purpose (no account enumeration), so the real answer
        // comes from signup — which the UNIQUE columns back up.
        if (availability.emailTaken || availability.emailError) {
          newErrors.email = availability.emailError || 'An account with this email already exists';
          isValid = false;
        }
        if (availability.emailDomainError) {
          newErrors.email = availability.emailDomainError;
          isValid = false;
        }
        if (availability.usernameTaken || availability.usernameError) {
          newErrors.username = availability.usernameError || 'This username is already taken';
          isValid = false;
        }
      }
    } else if (step === 2) {
      const genderError = gender ? undefined : 'Gender is required';
      const dobError = validateDob(dob);
      if (genderError) { newErrors.gender = genderError; isValid = false; }
      if (dobError) { newErrors.dob = dobError; isValid = false; }
    } else if (step === 3) {
      const codeError = validateVerificationCode(verificationCode);
      if (codeError) { newErrors.verificationCode = codeError; isValid = false; }
    } else if (step === 4) {
      const { error: pwError } = validatePassword(password);
      const confirmError = validateConfirmPassword(password, confirmPassword);
      if (pwError) { newErrors.password = pwError; isValid = false; }
      if (confirmError) { newErrors.confirmPassword = confirmError; isValid = false; }
      if (!consentTerms) { newErrors.consentTerms = 'You must accept the Terms of Service'; isValid = false; }
      if (!consentPrivacy) { newErrors.consentPrivacy = 'You must acknowledge the Privacy Policy'; isValid = false; }
    }

    setErrors(newErrors);
    setTouched(Object.keys(newErrors).reduce((acc, key) => ({ ...acc, [key]: true }), {}));
    return isValid;
  };

  // ─── Reset helpers ───
  const resetToHome = useCallback(() => {
    setSignupStep(1);
    setLoginStep('email');
    setLoginProfile(null);
    setErrors({});
    setTouched({});
    otpAutoSentRef.current = '';
    // Drop the display cache — a finished flow must not leave stale counts
    // behind; the next email/step switch re-fetches fresh numbers from the
    // server anyway.
    setSendAttempts({});
    setWindowResetsAt({});
    setCooldownUntil({});
  }, []);

  const clearValidation = useCallback(() => {
    setErrors({});
    setTouched({});
  }, []);

  const resetRecovery = useCallback(() => {
    setPassword('');
    setConfirmPassword('');
    setRecoveryCode('');
    setRecoveryStage('code');
    setErrors({});
    setTouched({});
  }, []);

  // ─── Shared send helper with rate limit enforcement ───
  /* Local state gates the click for UX; the server is the authority. After
     every request the cache is reconciled from the response's own `remaining`
     map (send successes and 429s both carry it on login-otp / magic-link /
     password-reset), or via a /api/auth/remaining re-sync when the response
     doesn't (signup-otp, network errors, failed sends). */
  const sendWithRateLimit = useCallback(async (
    method: string,
    sendFn: () => Promise<any>,
    opts?: { cooldownKey?: string; requireGlobal?: boolean }
  ): Promise<{ ok: boolean; status?: number; data?: any; error?: string; retryAfterMs?: number; block?: any }> => {
    const key = opts?.cooldownKey || method;
    if (opts?.requireGlobal && (!canSend('global-email') || !canSend('global-ip'))) {
      return { ok: false, status: 429, error: 'Too many verification attempts. Please try again later.' };
    }
    if (!canSend(method)) {
      return { ok: false, status: 429, error: 'Maximum sends reached. Please try again later.' };
    }
    if (isInCooldown(key)) {
      return { ok: false, status: 429, error: `Please wait ${getCooldownRemaining(key)}s before sending again.` };
    }

    incrementSend(method); // optimistic bump — reconciled below when the response lands
    startCooldown(key);

    try {
      const result = await sendFn();
      const payload = (result as any)?.data || {};
      const serverRemaining: Record<string, any> | undefined =
        payload.remaining && typeof payload.remaining === 'object' ? payload.remaining : undefined;

      if (!result.ok && result.status === 429) {
        const retryAfterMs = (result as any)?.data?.retryAfterMs ?? (result as any)?.retryAfterMs;
        // Server-reported reset (resetsAt or remaining[x].resetAt) wins over
        // the locally guessed retryAfter — the UI can show real HH:MM copy.
        const exceeded = payload.exceeded as string | undefined;
        const resetsAt =
          (exceeded && payload.remaining?.[exceeded]?.resetAt) ||
          payload.remaining?.[method]?.resetAt ||
          (result as any)?.resetsAt ||
          (retryAfterMs ? Date.now() + retryAfterMs : undefined);
        if (resetsAt) setResetAt(method, resetsAt);
        // The server's own deadline wins; the guessed 30s only applies when the
        // 429 said nothing about when the caller may try again.
        startCooldown(key, resetsAt || (retryAfterMs ? Date.now() + retryAfterMs : undefined));
        // Counts come from the server's authoritative map; the blanket
        // "mark exhausted" fallback only applies when the payload carried none.
        if (serverRemaining) {
          applyRemainingMap(serverRemaining);
        } else {
          const max = getMaxSends(method);
          setSendAttempts(prev => ({ ...prev, [method]: { count: max, windowStart: Date.now() } }));
        }
      } else if (serverRemaining) {
        // Any other outcome that still carries the server's counts (success,
        // or a 502 "could not send" with authoritative numbers) — apply them.
        applyRemainingMap(serverRemaining);
      } else {
        // Success without a counts map (signup-otp) or a non-429 failure —
        // either way, ask the server what's left so the optimistic bump
        // (or a bump the server never charged) can't drift.
        void syncFromDbRef.current();
      }
      return result;
    } catch (err) {
      trackError(`send:${method}`, err);
      void syncFromDbRef.current();
      return { ok: false, status: 500, error: 'Network error' };
    }
  }, [canSend, isInCooldown, getCooldownRemaining, incrementSend, startCooldown, setResetAt, getMaxSends, applyRemainingMap]);

  return {
    // Mode
    mode, setMode, switchMode,
    signupStep, setSignupStep,
    loginStep, setLoginStep, loginHome, goToLoginHome,
    noAccountEmail, setNoAccountEmail,
    loginNotice, setLoginNotice,
    firstName, setFirstName,
    lastName, setLastName,
    email, setEmail: (v: string) => {
      // Retyping invalidates the "no account" notice — it was about the
      // previous address, and leaving it up would accuse the new one.
      setEmail(v);
      setNoAccountEmail((cur) => (cur !== null && cur !== v ? null : cur));
    },
    password, setPassword,
    confirmPassword, setConfirmPassword,
    showPassword, setShowPassword,
    showConfirm, setShowConfirm,
    isPasskeyLoading, setIsPasskeyLoading,
    gender, setGender,
    dob, setDob,
    username, setUsername,
    verificationCode, setVerificationCode,
    // Profile picture
    profilePic, setProfilePic,
    showImageEditor, setShowImageEditor,
    tempImageUrl, setTempImageUrl,
    fileInputRef,
    // Login state
    twoFactorCode, setTwoFactorCode,
    loginTempToken, setLoginTempToken,
    loginPending2fa, setLoginPending2fa,
    loginOtpCode, setLoginOtpCode,
    backupCode, setBackupCode,
    loginWithBackup, setLoginWithBackup,
    recoveryMethod, setRecoveryMethod,
    recoveryCode, setRecoveryCode,
    resetToken, setResetToken,
    recoveryStage, setRecoveryStage,
    loginProfile, setLoginProfile,
    // Consent
    consentTerms, setConsentTerms,
    consentPrivacy, setConsentPrivacy,
    // Submit
    isSubmitting, setIsSubmitting,
    // Rate limiting / cooldowns
    isInCooldown,
    getCooldownRemaining,
    startCooldown,
    canSend,
    incrementSend,
    remainingSends,
    getMaxSends,
    refreshRemaining,
    sendLimits,
    // Server-reported window resets (epoch ms per method)
    getResetAt,
    setResetAt,
    // Validation
    errors, setErrors,
    touched, setTouched,
    validateField,
    handleBlur,
    getFieldValue,
    validateStep,
    // Username
    usernameStatus, setUsernameStatus,
    usernameMessage, setUsernameMessage,
    usernameSuggestions, setUsernameSuggestions,
    // Email
    emailCheckStatus, setEmailCheckStatus,
    // Shared send helper
    sendWithRateLimit,
    // Reset
    resetToHome,
    clearValidation,
    resetRecovery,
  };
}
