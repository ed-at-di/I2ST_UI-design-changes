import '@angular/compiler';

import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { of, throwError } from 'rxjs';

vi.mock('../api', async () => {
  const actual = await vi.importActual<typeof import('../api')>('../api');
  return {
    ...actual,
    clearCsrfToken: vi.fn(),
    refreshCsrfToken: vi.fn().mockResolvedValue('csrf-token'),
    setAuthenticatedApiUserId: vi.fn(),
  };
});

import { AuthService } from './auth.service';
import { clearCsrfToken, refreshCsrfToken, setAuthenticatedApiUserId } from '../api';

const clearCsrfTokenMock = vi.mocked(clearCsrfToken);
const refreshCsrfTokenMock = vi.mocked(refreshCsrfToken);
const setAuthenticatedApiUserIdMock = vi.mocked(setAuthenticatedApiUserId);

const user = { id: 42, username: 'ada', first_name: 'Ada', last_name: 'Lovelace' };
const me = {
  role: { key: 'instructor', displayName: 'Instructor' },
  capabilities: ['session.use', 'scenario.author', 'review.read_own'],
};

function createService() {
  const http = {
    get: vi.fn(),
    post: vi.fn(),
    delete: vi.fn(),
  };
  const service = new AuthService(http as unknown as HttpClient);
  return { service, http };
}

describe('AuthService', () => {
  beforeEach(() => {
    clearCsrfTokenMock.mockClear();
    refreshCsrfTokenMock.mockClear();
    setAuthenticatedApiUserIdMock.mockClear();
  });

  it('restores an authenticated user once and reuses the in-flight session check', async () => {
    const { service, http } = createService();
    http.get.mockImplementation((url: string) => {
      if (url === '/imitate-api/isLoggedIn') return of({ isLoggedIn: true, userProfile: user });
      if (url === '/chatbot/user/42/me') return of(me);
      throw new Error(`Unexpected GET URL: ${url}`);
    });

    const [firstUser, secondUser] = await Promise.all([service.ensureSession(), service.ensureSession()]);

    expect(http.get).toHaveBeenCalledTimes(2);
    expect(http.get).toHaveBeenCalledWith('/imitate-api/isLoggedIn', { withCredentials: true });
    expect(http.get).toHaveBeenCalledWith('/chatbot/user/42/me', { withCredentials: true });
    expect(firstUser).toEqual(user);
    expect(secondUser).toEqual(user);
    expect(service.isAuthenticated).toBe(true);
    expect(service.authorization).toEqual({
      role: 'instructor',
      displayName: 'Instructor',
      capabilities: ['session.use', 'scenario.author', 'review.read_own'],
    });
    expect(setAuthenticatedApiUserIdMock).toHaveBeenCalledWith(user.id);
    expect(refreshCsrfTokenMock).toHaveBeenCalledOnce();
  });

  it('treats missing or failed session checks as unauthenticated', async () => {
    const { service, http } = createService();
    http.get.mockReturnValue(of({ isLoggedIn: true }));

    await expect(service.ensureSession()).resolves.toBeNull();
    expect(service.currentUser).toBeNull();

    const failedCheck = createService();
    failedCheck.http.get.mockReturnValue(throwError(() => new Error('Network unavailable')));
    await expect(failedCheck.service.ensureSession()).resolves.toBeNull();
    expect(failedCheck.service.isAuthenticated).toBe(false);
    expect(clearCsrfTokenMock).toHaveBeenCalled();
  });

  it('posts credentials, stores the returned user, and resets a prior session check', async () => {
    const { service, http } = createService();
    http.get.mockReturnValue(of({ isLoggedIn: false }));
    await service.ensureSession();
    http.post.mockReturnValue(of(user));
    http.get.mockImplementation((url: string) => {
      if (url === '/chatbot/user/42/me') return of(me);
      if (url === '/imitate-api/isLoggedIn') return of({ isLoggedIn: false });
      throw new Error(`Unexpected GET URL: ${url}`);
    });

    await expect(service.login('ada', 'secure-password')).resolves.toEqual(user);

    expect(http.post).toHaveBeenCalledWith('/imitate-api/login', {
      username: 'ada',
      password: 'secure-password',
    }, { withCredentials: true });
    expect(service.currentUser).toEqual(user);
    expect(service.authorization?.role).toBe('instructor');
    expect(setAuthenticatedApiUserIdMock).toHaveBeenCalledWith(user.id);
    expect(refreshCsrfTokenMock).toHaveBeenCalledTimes(1);

    http.delete.mockReturnValue(of(undefined));
    await service.logout();
    await service.ensureSession();
    expect(http.get).toHaveBeenCalledTimes(3);
  });

  it('maps HTTP authentication failures to user-safe messages', async () => {
    const { service, http } = createService();
    const logError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    http.post.mockReturnValue(throwError(() => new HttpErrorResponse({
      status: 401,
      statusText: 'Unauthorized',
      error: { message: 'Incorrect credentials' },
    })));

    await expect(service.login('ada', 'incorrect-password')).rejects.toThrow('Incorrect credentials');

    logError.mockRestore();
  });

  it('clears local authentication state even when logout request fails', async () => {
    const { service, http } = createService();
    service.currentUser = user;
    http.delete.mockReturnValue(throwError(() => new Error('Logout unavailable')));
    const logError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await service.logout();

    expect(http.delete).toHaveBeenCalledWith('/imitate-api/logout', { withCredentials: true });
    expect(service.currentUser).toBeNull();
    expect(service.isAuthenticated).toBe(false);
    expect(clearCsrfTokenMock).toHaveBeenCalled();
    logError.mockRestore();
  });

  it('does not describe populated credentials as missing when the server returns a bare 400', async () => {
    const { service, http } = createService();
    const logError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    http.post.mockReturnValue(throwError(() => new HttpErrorResponse({
      status: 400,
      statusText: 'Bad Request',
      error: null,
    })));

    try {
      await expect(service.login('ada', 'synthetic &+= password')).rejects.toThrow(
        'The login server rejected the sign-in request (HTTP 400). Please verify your username and password.'
      );
      expect(http.post).toHaveBeenCalledWith('/imitate-api/login', {
        username: 'ada',
        password: 'synthetic &+= password',
      }, { withCredentials: true });
    } finally {
      logError.mockRestore();
    }
  });

  it('preserves the server explanation for a rejected login request', async () => {
    const { service, http } = createService();
    const logError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    http.post.mockReturnValue(throwError(() => new HttpErrorResponse({
      status: 400,
      statusText: 'Bad Request',
      error: { message: 'Request rejected by login validation.' },
    })));

    try {
      await expect(service.login('ada', 'synthetic-password')).rejects.toThrow('Request rejected by login validation.');
    } finally {
      logError.mockRestore();
    }
  });

  it('does not leave a usable local login after the CSRF handshake fails', async () => {
    const { service, http } = createService();
    http.post.mockReturnValue(of(user));
    refreshCsrfTokenMock.mockRejectedValueOnce(new Error('CSRF service unavailable'));
    const logError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(service.login('ada', 'secure-password')).rejects.toThrow('CSRF service unavailable');

    expect(service.isAuthenticated).toBe(false);
    expect(setAuthenticatedApiUserIdMock).toHaveBeenLastCalledWith(null);
    expect(clearCsrfTokenMock).toHaveBeenCalled();
    logError.mockRestore();
    http.get.mockReturnValue(of(me));
    await expect(service.login('ada', 'secure-password')).resolves.toEqual(user);
  });

  it('keeps authenticated identity but records explicit unassigned-role status', async () => {
    const { service, http } = createService();
    http.get.mockImplementation((url: string) => {
      if (url === '/imitate-api/isLoggedIn') return of({ isLoggedIn: true, userProfile: user });
      if (url === '/chatbot/user/42/me') {
        return throwError(() => new HttpErrorResponse({
          status: 403,
          statusText: 'Forbidden',
          error: { detail: { code: 'i2st_role_not_assigned' } },
        }));
      }
      throw new Error(`Unexpected GET URL: ${url}`);
    });

    await expect(service.ensureSession()).resolves.toEqual(user);
    expect(service.isAuthenticated).toBe(true);
    expect(service.authorization).toBeNull();
    expect(service.authorizationErrorCode).toBe('i2st_role_not_assigned');
  });
});
