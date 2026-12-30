import '@angular/compiler';

import { Router } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';

import { AuthService } from '../core/auth/auth.service';
import { LoginPageComponent } from './login-page.component';

function createComponent() {
  const authService = {
    login: vi.fn().mockResolvedValue({ id: 1, username: 'ada' }),
  };
  const router = {
    navigateByUrl: vi.fn().mockResolvedValue(true),
  };
  const component = new LoginPageComponent(
    authService as unknown as AuthService,
    router as unknown as Router,
  );

  return { component, authService, router };
}

describe('LoginPageComponent', () => {
  it('authenticates with the submitted credentials and then opens the home page', async () => {
    const { component, authService, router } = createComponent();

    await component.onLogin({ username: 'ada', password: 'secure-password', rememberMe: false });

    expect(authService.login).toHaveBeenCalledWith('ada', 'secure-password');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/home');
    expect(component.loginError).toBe('');
    expect(component.loginBusy).toBe(false);
  });

  it('clears stale errors and exposes a busy state until authentication completes', async () => {
    const { component, authService } = createComponent();
    let resolveLogin!: () => void;
    authService.login.mockReturnValue(new Promise<void>((resolve) => {
      resolveLogin = resolve;
    }));
    component.loginError = 'Previous error';

    const login = component.onLogin({ username: 'ada', password: 'secure-password', rememberMe: false });

    expect(component.loginError).toBe('');
    expect(component.loginBusy).toBe(true);
    resolveLogin();
    await login;

    expect(component.loginBusy).toBe(false);
  });

  it('shows the authentication error and does not navigate when login fails', async () => {
    const { component, authService, router } = createComponent();
    authService.login.mockRejectedValue(new Error('Invalid username or password.'));

    await component.onLogin({ username: 'ada', password: 'incorrect-password', rememberMe: false });

    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(component.loginError).toBe('Invalid username or password.');
    expect(component.loginBusy).toBe(false);
  });

  it('stops showing a busy state when navigation fails after a successful login', async () => {
    const { component, router } = createComponent();
    router.navigateByUrl.mockRejectedValue(new Error('Route unavailable'));

    await component.onLogin({ username: 'ada', password: 'secure-password', rememberMe: false });

    expect(component.loginError).toBe('Route unavailable');
    expect(component.loginBusy).toBe(false);
  });
});