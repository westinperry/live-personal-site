import { expect, it } from 'vitest';
import { browserAuthConfig } from '../src/lib/auth/browser-config';
it('uses the hosted helper and disables redirects for HTTP development', () => {
  expect(browserAuthConfig('http:', 'localhost:5173', 'test-project', 'test-project.firebaseapp.com')).toEqual({ authDomain: 'test-project.firebaseapp.com', redirectSupported: false });
});
it('keeps production helpers on the current HTTPS origin', () => {
  expect(browserAuthConfig('https:', 'westinperry.com', 'test-project', 'auth.westinperry.com')).toEqual({ authDomain: 'westinperry.com', redirectSupported: true });
});
it('supports trusted local HTTPS and a fallback hosted domain for HTTP', () => {
  expect(browserAuthConfig('https:', 'localhost:5173', 'test-project').redirectSupported).toBe(true);
  expect(browserAuthConfig('http:', '127.0.0.1:5173', 'test-project').authDomain).toBe('test-project.firebaseapp.com');
});
