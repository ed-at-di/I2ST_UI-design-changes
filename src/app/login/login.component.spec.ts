import '@angular/compiler';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getRememberedLogin, LoginComponent, setRememberedLogin } from './login.component';

const key = 'i2st.remembered-login';

describe('Remembered login privacy', () => {
  let stored: Map<string, string>;

  beforeEach(() => {
    stored = new Map();
    vi.stubGlobal('window', { localStorage: {
      getItem: (name: string) => stored.get(name) ?? null,
      setItem: (name: string, value: string) => stored.set(name, value),
      removeItem: (name: string) => stored.delete(name),
    } });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('never serializes a password, even if a caller passes extra properties', () => {
    const credentials = { username: 'ada', password: 'synthetic-secret' };
    setRememberedLogin(credentials);
    expect(JSON.parse(stored.get(key)!)).toEqual({ username: 'ada' });
  });

  it('removes legacy passwords before restoring the login form', () => {
    stored.set(key, JSON.stringify({ username: 'ada', password: 'synthetic-secret' }));
    const component = new LoginComponent();
    expect(component.username).toBe('ada');
    expect(component.password).toBe('');
    expect(component.rememberMe).toBe(true);
    expect(JSON.parse(stored.get(key)!)).toEqual({ username: 'ada' });
  });

  it('restores a username-only record without pre-filling a password', () => {
    stored.set(key, JSON.stringify({ username: 'ada' }));
    expect(getRememberedLogin()).toEqual({ username: 'ada' });
    expect(new LoginComponent().password).toBe('');
  });

  it.each(['null', '{', '{"password":"synthetic-secret"}'])('discards invalid legacy data: %s', value => {
    stored.set(key, value);
    expect(getRememberedLogin()).toBeNull();
    expect(stored.has(key)).toBe(false);
  });

  it('clears remembered data when the option is disabled', () => {
    stored.set(key, JSON.stringify({ username: 'ada' }));
    setRememberedLogin(null);
    expect(stored.has(key)).toBe(false);
  });

  it('still opens and submits when browser storage is unavailable', () => {
    vi.stubGlobal('window', { get localStorage() { throw new Error('Storage disabled'); } });
    expect(() => new LoginComponent()).not.toThrow();
    expect(() => setRememberedLogin({ username: 'ada' })).not.toThrow();
  });
});

describe('LoginComponent', () => {
  it('emits the entered credentials when submitted', () => {
    const component = new LoginComponent();
    const emittedCredentials: Array<{ username: string; password: string; rememberMe: boolean }> = [];
    component.login.subscribe((credentials) => emittedCredentials.push(credentials));
    component.username = 'ada';
    component.password = 'secure-password';

    component.onSubmit();

    expect(emittedCredentials).toEqual([{ username: 'ada', password: 'secure-password', rememberMe: false }]);
  });

  it('toggles password visibility in both directions', () => {
    const component = new LoginComponent();

    component.togglePasswordVisibility();
    expect(component.passwordVisible).toBe(true);

    component.togglePasswordVisibility();
    expect(component.passwordVisible).toBe(false);
  });
});
