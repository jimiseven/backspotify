/* global crypto */
(function () {
  const STORAGE_KEY = 'smb_auth_v1';
  const PENDING_KEY = 'smb_pkce_pending_v1';

  function base64UrlEncode(bytes) {
    let str = '';
    bytes.forEach((b) => { str += String.fromCharCode(b); });
    const b64 = btoa(str);
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  function randomString(length) {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    return base64UrlEncode(Array.from(bytes));
  }

  async function sha256(plain) {
    const encoder = new TextEncoder();
    const data = encoder.encode(plain);
    const hash = await crypto.subtle.digest('SHA-256', data);
    return new Uint8Array(hash);
  }

  async function pkceChallengeFromVerifier(v) {
    const hashed = await sha256(v);
    return base64UrlEncode(Array.from(hashed));
  }

  function getConfig() {
    const raw = localStorage.getItem('smb_config_v1');
    if (!raw) return null;
    try {
      const cfg = JSON.parse(raw);
      if (!cfg.clientId || !cfg.redirectUri) return null;
      return cfg;
    } catch {
      return null;
    }
  }

  function loadAuthState() {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    try { return JSON.parse(raw) || {}; } catch { return {}; }
  }

  function saveAuthState(state) {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state || {}));
  }

  function clearRole(role) {
    const st = loadAuthState();
    delete st[role];
    saveAuthState(st);
  }

  function getRole(role) {
    const st = loadAuthState();
    return st[role] || null;
  }

  function nowSeconds() {
    return Math.floor(Date.now() / 1000);
  }

  function buildScopes() {
    // Export requires: read playlists + read liked songs
    // Import requires: create/modify playlists + modify liked songs
    return [
      'playlist-read-private',
      'playlist-read-collaborative',
      'playlist-modify-public',
      'playlist-modify-private',
      'user-library-read',
      'user-library-modify'
    ].join(' ');
  }

  async function startLogin(role) {
    const cfg = getConfig();
    if (!cfg) throw new Error('Missing config. Set Client ID and Redirect URI first.');

    const verifier = randomString(64);
    const challenge = await pkceChallengeFromVerifier(verifier);
    const state = randomString(32);

    const pending = {
      role,
      verifier,
      state,
      createdAt: Date.now(),
      redirectUri: cfg.redirectUri,
      clientId: cfg.clientId
    };
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));

    const params = new URLSearchParams({
      client_id: cfg.clientId,
      response_type: 'code',
      redirect_uri: cfg.redirectUri,
      code_challenge_method: 'S256',
      code_challenge: challenge,
      state,
      scope: buildScopes()
    });

    window.location.assign('https://accounts.spotify.com/authorize?' + params.toString());
  }

  async function exchangeCodeForToken({ code, verifier, redirectUri, clientId }) {
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: clientId,
      code_verifier: verifier
    });

    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: body.toString()
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error('Token exchange failed (' + res.status + '): ' + text);
    }

    return await res.json();
  }

  async function handleCallback({ code, state }) {
    const pendingRaw = sessionStorage.getItem(PENDING_KEY);
    if (!pendingRaw) throw new Error('No pending PKCE login found (storage cleared?).');

    let pending;
    try { pending = JSON.parse(pendingRaw); } catch { throw new Error('Invalid pending login state.'); }

    if (pending.state !== state) throw new Error('State mismatch. Aborting.');

    const token = await exchangeCodeForToken({
      code,
      verifier: pending.verifier,
      redirectUri: pending.redirectUri,
      clientId: pending.clientId
    });

    const entry = {
      access_token: token.access_token,
      refresh_token: token.refresh_token || null,
      scope: token.scope,
      expires_in: token.expires_in,
      expires_at: nowSeconds() + (token.expires_in || 0)
    };

    const st = loadAuthState();
    st[pending.role] = entry;
    saveAuthState(st);

    sessionStorage.removeItem(PENDING_KEY);
  }

  async function refreshIfNeeded(role) {
    const cfg = getConfig();
    if (!cfg) throw new Error('Missing config.');

    const entry = getRole(role);
    if (!entry) return null;

    // refresh 60s early
    if (!entry.expires_at || nowSeconds() < (entry.expires_at - 60)) return entry;
    if (!entry.refresh_token) throw new Error('Token expired and no refresh_token available. Login again.');

    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: entry.refresh_token,
      client_id: cfg.clientId
    });

    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error('Token refresh failed (' + res.status + '): ' + text);
    }

    const token = await res.json();
    entry.access_token = token.access_token;
    entry.scope = token.scope || entry.scope;
    entry.expires_in = token.expires_in;
    entry.expires_at = nowSeconds() + (token.expires_in || 0);

    // Spotify may not return refresh_token on refresh
    const st = loadAuthState();
    st[role] = entry;
    saveAuthState(st);

    return entry;
  }

  window.SMBAuth = {
    startLogin,
    handleCallback,
    refreshIfNeeded,
    getRole,
    clearRole
  };
})();
