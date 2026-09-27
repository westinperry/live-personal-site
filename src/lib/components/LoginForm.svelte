<script lang="ts">
  import { applyAction, deserialize, enhance } from '$app/forms';
  import { env } from '$env/dynamic/public';
  import { browserAuthConfig } from '$lib/auth/browser-config';
  import { onMount } from 'svelte';
  import type { SubmitFunction } from '@sveltejs/kit';
  import type { Auth } from 'firebase/auth';

  let { serverError = '', next = null }: { serverError?: string; next?: string | null } = $props();
  let busy = $state<'password' | 'google' | 'signup' | null>(null);
  let emailMode = $state<'password' | 'signup'>('password');
  let loginError = $state('');
  let redirectSupported = false;
  const redirectKey = 'google-sign-in-pending';
  let client = $state<{ auth: Auth; sdk: typeof import('firebase/auth') } | null>(null);

  // Load before a click so the Google popup opens within the user gesture.
  onMount(() => {
    let mounted = true;
    async function initialize() {
      try {
        const [{ initializeApp, getApps }, sdk] = await Promise.all([
          import('firebase/app'), import('firebase/auth')
        ]);
        const config = browserAuthConfig(window.location.protocol, window.location.host, env.PUBLIC_FIREBASE_PROJECT_ID, env.PUBLIC_FIREBASE_AUTH_DOMAIN);
        redirectSupported = config.redirectSupported;
        const existing = getApps().find((app) => app.name === 'site-auth');
        const app = existing ?? initializeApp({ apiKey: env.PUBLIC_FIREBASE_API_KEY,
          authDomain: config.authDomain, projectId: env.PUBLIC_FIREBASE_PROJECT_ID }, 'site-auth');
        const auth = existing ? sdk.getAuth(app) : sdk.initializeAuth(app, { persistence: sdk.inMemoryPersistence, popupRedirectResolver: sdk.browserPopupRedirectResolver });
        if (mounted) { client = { auth, sdk }; busy = 'google'; }
        const result = await sdk.getRedirectResult(auth);
        const pending = sessionStorage.getItem(redirectKey);
        sessionStorage.removeItem(redirectKey);
        if (result) {
          if (mounted) busy = 'google';
          try {
            const formData = new FormData();
            formData.set('idToken', await result.user.getIdToken());
            if (next) formData.set('next', next);
            const response = await fetch('/login?/login', {
              method: 'POST', body: formData, headers: { 'x-sveltekit-action': 'true', accept: 'application/json' }
            });
            await applyAction(deserialize(await response.text()));
          } finally {
            await sdk.signOut(auth);
            if (mounted) busy = null;
          }
        } else if (pending && mounted) {
          loginError = 'Google sign-in was not completed. Please try again.';
        }
        if (mounted) client = { auth, sdk };
      } catch {
        if (mounted) loginError = 'Sign-in is temporarily unavailable. Please reload and try again.';
      } finally {
        if (mounted) busy = null;
      }
    }
    void initialize();
    return () => { mounted = false; };
  });

  async function redirectToGoogle(auth: Auth, sdk: typeof import('firebase/auth')) {
    if (!redirectSupported) throw new Error('Redirect sign-in requires HTTPS.');
    sessionStorage.setItem(redirectKey, 'true');
    const provider = new sdk.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try { await sdk.signInWithRedirect(auth, provider); }
    catch (error) { sessionStorage.removeItem(redirectKey); throw error; }
  }

  function login(method: 'password' | 'google' | 'signup'): SubmitFunction {
    return async ({ formData, cancel }) => {
      if (busy || !client) { cancel(); return; }
      loginError = '';
      if (next) formData.set('next', next);
      if (method === 'signup' && formData.get('password') !== formData.get('confirmPassword')) {
        cancel();
        loginError = 'Passwords do not match.';
        return;
      }
      busy = method;
      const { auth, sdk } = client;
      try {
        if (method === 'google' && redirectSupported && (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
          (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))) {
          cancel();
          await redirectToGoogle(auth, sdk);
          return;
        }
        try {
          const provider = new sdk.GoogleAuthProvider();
          provider.setCustomParameters({ prompt: 'select_account' });
          const credential = method === 'google'
            ? await sdk.signInWithPopup(auth, provider, sdk.browserPopupRedirectResolver)
            : method === 'signup'
              ? await sdk.createUserWithEmailAndPassword(auth, String(formData.get('email')).trim(), String(formData.get('password')))
              : await sdk.signInWithEmailAndPassword(auth, String(formData.get('email')).trim(), String(formData.get('password')));
          // If session creation fails afterward, the account already exists: retry sign-in.
          if (method === 'signup') emailMode = 'password';
          formData.set('idToken', await credential.user.getIdToken());
        } finally {
          await sdk.signOut(auth);
        }
        formData.delete('email');
        formData.delete('password');
        formData.delete('confirmPassword');
      } catch (error) {
        cancel();
        busy = null;
        const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : '';
        if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
          loginError = 'Google sign-in was canceled. Please try again.';
        } else if (code === 'auth/popup-blocked') {
          if (!redirectSupported) {
            loginError = 'The sign-in window was blocked. To test redirect sign-in locally, use an HTTPS development server.';
            return;
          }
          busy = 'google';
          try { await redirectToGoogle(auth, sdk); }
          catch { busy = null; loginError = 'Unable to start Google sign-in. Please try again.'; }
        } else if (code === 'auth/account-exists-with-different-credential') {
          loginError = 'This email already uses another sign-in method. Sign in with that method.';
        } else if (code === 'auth/email-already-in-use') {
          loginError = 'Unable to create this account. Try signing in with email or Google.';
        } else if (code === 'auth/weak-password' || code === 'auth/password-does-not-meet-requirements') {
          loginError = 'Choose a stronger password with more characters, uppercase and lowercase letters, a number, and a symbol.';
        } else if (code === 'auth/too-many-requests') {
          loginError = 'Too many attempts. Please wait and try again.';
        } else {
          loginError = method === 'google'
            ? 'Unable to sign in with Google. Please try again.'
            : method === 'signup'
              ? 'Unable to create your account. Please try again.'
              : 'Invalid email or password, or sign-in is temporarily unavailable.';
        }
        return;
      }
      return async ({ update }) => {
        try { await update(); } finally { busy = null; }
      };
    };
  }
</script>
<form class="stack" method="POST" action="/login?/login" use:enhance={login('google')}>
  <button disabled={busy !== null || !client}>
    {busy === 'google' ? 'Signing in with Google…' : 'Sign in with Google'}
  </button>
</form>
<details class="other-options">
  <summary>See other options</summary>
  <div class="email-options">
    <h2>{emailMode === 'signup' ? 'Create an account' : 'Sign in with email'}</h2>
    <form class="stack" method="POST" action="/login?/login" use:enhance={(submission) => login(emailMode)(submission)}>
      <label>Email<input name="email" type="email" autocomplete="username" required /></label>
      <label>Password<input name="password" type="password" autocomplete={emailMode === 'signup' ? 'new-password' : 'current-password'} minlength={emailMode === 'signup' ? 6 : undefined} required /></label>
      {#if emailMode === 'signup'}
        <label>Confirm password<input name="confirmPassword" type="password" autocomplete="new-password" required /></label>
      {/if}
      <button disabled={busy !== null || !client}>
        {busy === 'signup' ? 'Creating account…' : busy === 'password' ? 'Signing in…' : emailMode === 'signup' ? 'Create account' : 'Sign in'}
      </button>
    </form>
    <p class="switch-mode">
      {emailMode === 'signup' ? 'Already have an account?' : 'New here?'}
      <button type="button" class="text-button" disabled={busy !== null || !client} onclick={() => { emailMode = emailMode === 'signup' ? 'password' : 'signup'; loginError = ''; }}>
        {emailMode === 'signup' ? 'Sign in' : 'Create an account'}
      </button>
    </p>
  </div>
</details>
{#if loginError || serverError}<p class="error" role="alert">{loginError || serverError}</p>{/if}
<noscript><p>Enable JavaScript to sign in.</p></noscript>

<style>
  .other-options { margin-top: 1.5rem; }
  summary { cursor: pointer; color: var(--muted); font-size: .9rem; }
  .email-options { padding-top: 1.5rem; }
  h2 { font-size: 1.5rem; margin-bottom: 1.25rem; }
  .switch-mode { margin-top: 1rem; font-size: .9rem; color: var(--muted); }
  .text-button { border: 0; padding: 0; background: transparent; color: var(--ink); text-decoration: underline; text-underline-offset: .2em; }
</style>
