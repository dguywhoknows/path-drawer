/*
 * Accounts via Supabase Auth. Signing in is optional: without an account, paths are saved in this browser only.
 *
 *   Auth.enabled         -> true when a Supabase project is configured
 *   Auth.user            -> { id, email } or null
 *   await Auth.client()  -> the supabase-js client (loaded on demand)
 *   await Auth.signOut()
 *   window 'auth:change' event fires when the user signs in or out
 */
(function () {
  const C = window.APP_CONFIG || {};
  const enabled = !!(C.supabaseUrl && C.supabaseAnonKey);
  const ref = enabled ? (C.supabaseUrl.match(/https?:\/\/([^.]+)\./) || [])[1] : null;
  const KEY = ref ? `sb-${ref}-auth-token` : null;

  function stored() {
    if (!KEY) return null;
    try { const s = JSON.parse(localStorage.getItem(KEY)); return s && s.access_token ? s : null; } catch { return null; }
  }
  let session = stored();
  const who = (s) => (s && s.user ? { id: s.user.id, email: s.user.email } : null);

  let clientPromise = null;
  function client() {
    if (!enabled) return Promise.reject(new Error('Accounts are not configured.'));
    if (!clientPromise) {
      clientPromise = new Promise((resolve, reject) => {
        const done = () => {
          const c = window.supabase.createClient(C.supabaseUrl, C.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: KEY } });
          c.auth.onAuthStateChange((_e, s) => {
            const before = Auth.user && Auth.user.id;
            session = s;
            Auth.user = who(s);
            if ((Auth.user && Auth.user.id) !== before) window.dispatchEvent(new Event('auth:change'));
          });
          resolve(c);
        };
        if (window.supabase && window.supabase.createClient) return done();
        const s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js';
        s.onload = done;
        s.onerror = () => reject(new Error('Could not load the sign-in library.'));
        document.head.appendChild(s);
      });
    }
    return clientPromise;
  }

  const Auth = {
    enabled,
    user: who(session),
    token: () => (session && session.access_token) || null,
    client,
    async signOut() {
      try { const c = await client(); await c.auth.signOut(); } catch {}
      if (KEY) localStorage.removeItem(KEY);
      session = null;
      Auth.user = null;
      window.dispatchEvent(new Event('auth:change'));
    },
  };
  window.Auth = Auth;

  if (enabled && session) client().then((c) => c.auth.getSession()).then(({ data }) => {
    if (!data.session && Auth.user) { session = null; Auth.user = null; window.dispatchEvent(new Event('auth:change')); }
  }).catch(() => {});
})();
