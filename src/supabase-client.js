/**
 * supabase-client.js — Supabase client wrapper using REST API directly.
 * Handles anonymous sign-in, session renewal, profile rows and the daily word.
 */
(function (root) {
  'use strict';

  const PROJECT_URL = 'https://uimdsuuroysqajtulthx.supabase.co';
  const ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVpbWRzdXVyb3lzcWFqdHVsdGh4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODk5MTQyODcsImV4cCI6MjEwNTQ5MDI4N30.F73d3BRq5uhT9uVB9DlewBL2Da8w1nMhdJa587JX6Y0';

  const SESSION_KEY = 'supabase_session';
  const PENDING_KEY = 'codebreaker:signin'; // the email a sign-in link was just sent to
  const PENDING_MS = 60 * 60 * 1000; // links expire after an hour
  let session = null;
  let refreshing = null;

  /** One REST call. Pass a token to act as the signed-in player; without one it's anonymous. */
  async function request(endpoint, options = {}, token) {
    const headers = {
      'Content-Type': 'application/json',
      'apikey': ANON_KEY,
      ...options.headers
    };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const response = await fetch(`${PROJECT_URL}${endpoint}`, { ...options, headers });
    const text = await response.text(); // some successful replies have no body
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    if (!response.ok) {
      const error = new Error(body?.message || body?.msg || body?.error_description || `HTTP ${response.status}`);
      error.status = response.status;
      error.code = body?.error_code || body?.code;
      throw error;
    }
    return body;
  }

  function readStoredSession() {
    try {
      const stored = JSON.parse(localStorage.getItem(SESSION_KEY));
      return stored?.access_token && stored?.refresh_token && stored?.user?.id ? stored : null;
    } catch {
      return null;
    }
  }

  /** The auth endpoints reply with the session itself, not wrapped in an object. */
  function storeSession(data) {
    if (!data?.access_token || !data?.user?.id) throw new Error('Sign-in returned no session');
    session = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: data.expires_at || Math.floor(Date.now() / 1000) + data.expires_in,
      user: data.user
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    return session;
  }

  function clearSession() {
    session = null;
    localStorage.removeItem(SESSION_KEY);
  }

  async function signInAnonymously() {
    return storeSession(await request('/auth/v1/signup', {
      method: 'POST',
      body: JSON.stringify({ data: {} })
    }));
  }

  async function refreshSession() {
    try {
      return storeSession(await request('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        body: JSON.stringify({ refresh_token: session.refresh_token })
      }));
    } catch (err) {
      if ([400, 401, 403].includes(err.status)) { // the login is no longer valid
        clearSession();
        return null;
      }
      throw err; // offline or server trouble: keep it and try again later
    }
  }

  /** The stored login, renewed if it is about to expire, or null. */
  async function getSession() {
    session = readStoredSession() || session; // another tab may have renewed it
    if (!session) return null;
    if (session.expires_at - 60 > Date.now() / 1000) return session;
    refreshing = refreshing || refreshSession().finally(() => { refreshing = null; });
    return refreshing;
  }

  /** Reuses the existing anonymous account; only creates one if there is none. */
  async function ensureSession() {
    return (await getSession()) || signInAnonymously();
  }

  async function signOut() {
    try {
      const sess = await getSession();
      if (sess) await request('/auth/v1/logout', { method: 'POST' }, sess.access_token);
    } catch {
      // Ignore errors on logout
    }
    clearSession();
  }

  /**
   * Erases this player's rows and anonymous account on the server, then forgets
   * the login. Returns false if this device has no login, so nothing to erase.
   */
  async function deleteMyData() {
    const sess = await getSession();
    if (!sess) return false;
    await request('/rest/v1/rpc/delete_my_data', { method: 'POST', body: '{}' }, sess.access_token);
    clearSession();
    return true;
  }

  // Another tab signed out or deleted the account: drop the copy held in memory.
  root.addEventListener?.('storage', (e) => {
    if (e.key === SESSION_KEY && !e.newValue) session = null;
  });

  // ---- Email sign-in ----
  /** The signed-in player as the server sees them now, or null. */
  async function getUser() {
    const sess = await getSession();
    if (!sess) return null;
    const user = await request('/auth/v1/user', {}, sess.access_token);
    // Remember a newly confirmed email, unless another tab has changed accounts meanwhile.
    if (user?.email !== sess.user.email && readStoredSession()?.access_token === sess.access_token) {
      session = { ...sess, user };
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    }
    return user;
  }

  function pendingSignIn() {
    try {
      const pending = JSON.parse(localStorage.getItem(PENDING_KEY));
      return pending && Date.now() - pending.at < PENDING_MS ? pending : null;
    } catch {
      return null;
    }
  }

  /**
   * Emails a sign-in link. A new address is added to this device's anonymous
   * account, which keeps its progress; a known address signs in to its account.
   */
  async function requestEmailSignIn(address, redirectTo, buy) {
    const email = address.trim().toLowerCase();
    const query = `?redirect_to=${encodeURIComponent(redirectTo)}`;
    const sess = await ensureSession();
    try {
      await request(`/auth/v1/user${query}`, { method: 'PUT', body: JSON.stringify({ email }) }, sess.access_token);
    } catch (err) {
      if (err.code !== 'email_exists') throw err;
      await request(`/auth/v1/otp${query}`, { method: 'POST', body: JSON.stringify({ email, create_user: false }) });
    }
    localStorage.setItem(PENDING_KEY, JSON.stringify({ email, buy: Boolean(buy), at: Date.now() }));
  }

  /**
   * Takes the tokens from an emailed link. Only accepted if this browser asked
   * for a link to that same address, so a crafted link can't swap accounts.
   */
  async function completeSignIn(hash) {
    const params = new URLSearchParams(hash.replace(/^#/, ''));
    const accessToken = params.get('access_token');
    const pending = pendingSignIn();
    if (!accessToken || !params.get('refresh_token') || !pending) return { error: true };
    const user = await request('/auth/v1/user', {}, accessToken);
    if (user?.email?.toLowerCase() !== pending.email) return { error: true };
    storeSession({
      access_token: accessToken,
      refresh_token: params.get('refresh_token'),
      expires_at: Number(params.get('expires_at')) || undefined,
      expires_in: Number(params.get('expires_in')) || 3600,
      user
    });
    localStorage.removeItem(PENDING_KEY);
    return { email: user.email, buy: pending.buy };
  }

  // ---- Google sign-in ----
  /**
   * Signs in with the token from Google's button. Google is added to this device's
   * anonymous account, which keeps its progress; if that Google login or its email
   * already has an account, this signs in to that one instead.
   */
  async function signInWithGoogle(idToken, nonce) {
    const grant = (extra, token) => request('/auth/v1/token?grant_type=id_token', {
      method: 'POST',
      body: JSON.stringify({ provider: 'google', id_token: idToken, nonce, ...extra })
    }, token);

    const sess = await ensureSession();
    let data = null;
    try {
      data = await grant({ link_identity: true }, sess.access_token);
    } catch (err) {
      const taken = /identity_already_exists|email_exists/.test(err.code)
        || /already (linked|been registered)/i.test(err.message);
      if (!taken) throw err;
    }
    if (!data?.user?.email) data = await grant({});
    storeSession(data);
    localStorage.removeItem(PENDING_KEY);
    return { email: data.user.email };
  }

  /** Signs out this device only; the account and its purchase stay. */
  async function signOutHere() {
    try {
      const sess = await getSession();
      if (sess) await request('/auth/v1/logout?scope=local', { method: 'POST' }, sess.access_token);
    } catch {
      // Forgetting the login locally is what matters.
    }
    localStorage.removeItem(PENDING_KEY);
    clearSession();
  }

  /** Whether this account has bought the archive. */
  async function ownsArchive() {
    if (!(await getSession())) return false;
    try {
      return (await rpc('archive_allowed', {})) === true;
    } catch (err) {
      console.warn('Could not check the purchase:', err.message);
      return false;
    }
  }

  async function fetchProfile() {
    const sess = await getSession();
    if (!sess) throw new Error('No session — sign in first');
    const data = await request(`/rest/v1/profiles?id=eq.${sess.user.id}&select=*`, {}, sess.access_token);
    return data && data.length > 0 ? data[0] : null;
  }

  async function upsertProfile(profileData) {
    const sess = await getSession();
    if (!sess) throw new Error('No session — sign in first');

    const payload = {
      id: sess.user.id,
      ...profileData,
      updated_at: new Date().toISOString()
    };

    const data = await request('/rest/v1/profiles?on_conflict=id&select=*', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify(payload)
    }, sess.access_token);
    return data && data.length > 0 ? data[0] : null;
  }

  async function fetchLeaderboard(difficulty, language = 'en') {
    try {
      const data = await request(
        `/rest/v1/leaderboard?difficulty=eq.${difficulty}&language=eq.${language}&order=best_round.desc&limit=50`,
        { method: 'GET' }
      );
      return data || [];
    } catch (err) {
      console.warn('Leaderboard fetch failed:', err.message);
      return [];
    }
  }

  /** Calls a database function as the signed-in player. */
  async function rpc(name, args) {
    const sess = await ensureSession();
    return request(`/rest/v1/rpc/${name}`, { method: 'POST', body: JSON.stringify(args) }, sess.access_token);
  }

  // The daily word stays on the server: these return the numbers and the verdict.
  const startDaily = (language) => rpc('daily_start', { p_lang: language });
  const guessDaily = (language, date, guess) => rpc('daily_guess', { p_lang: language, p_date: date, p_guess: guess });

  // Past daily puzzles, checked on the server the same way.
  const listArchive = (language) => rpc('archive_list', { p_lang: language });
  const startArchive = (language, date) => rpc('archive_start', { p_lang: language, p_date: date });
  const guessArchive = (language, date, guess) => rpc('archive_guess', { p_lang: language, p_date: date, p_guess: guess });

  async function updateDailyStats(streak, bestRound) {
    if (!(await getSession())) return null;

    const today = new Date().toISOString().split('T')[0];
    return upsertProfile({
      daily_streak: streak,
      last_daily_play_date: today,
      daily_best_round: bestRound
    });
  }

  const SupabaseClient = {
    signInAnonymously,
    ensureSession,
    getSession,
    signOut,
    deleteMyData,
    getUser,
    requestEmailSignIn,
    completeSignIn,
    signInWithGoogle,
    signOutHere,
    ownsArchive,
    fetchProfile,
    upsertProfile,
    fetchLeaderboard,
    startDaily,
    guessDaily,
    listArchive,
    startArchive,
    guessArchive,
    updateDailyStats
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = SupabaseClient;
  } else {
    root.SupabaseClient = SupabaseClient;
  }
})(typeof window !== 'undefined' ? window : globalThis);
