import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { firstValueFrom, Subject } from 'rxjs';

import { I2stAuthorization, I2stRoleKey, ImitateUser } from '../models';
import { clearCsrfToken, refreshCsrfToken, setAuthenticatedApiUserId } from '../api';

const LOGIN_URL = '/imitate-api/login';
const LOGOUT_URL = '/imitate-api/logout';
const IS_LOGGED_IN_URL = '/imitate-api/isLoggedIn';

interface I2stIdentityResponse {
  role?: {
    key?: string;
    displayName?: string;
  };
  capabilities?: unknown;
}

const ROLE_KEYS: I2stRoleKey[] = ['developer', 'instructor', 'trainee', 'admin'];

function isRoleKey(value: string): value is I2stRoleKey {
  return ROLE_KEYS.includes(value as I2stRoleKey);
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  readonly sessionEnded = new Subject<void>();
  currentUser: ImitateUser | null = null;
  authorization: I2stAuthorization | null = null;
  authorizationErrorCode: string | null = null;

  private sessionCheckPromise: Promise<ImitateUser | null> | null = null;

  get isAuthenticated(): boolean {
    return this.currentUser !== null;
  }

  constructor(private readonly http: HttpClient) {}

  /**
   * Restores the authenticated user from the backend's session cookie (e.g. after a
   * full page refresh, when in-memory state is lost but the JWT/session cookie is
   * still valid). Safe to call repeatedly; the underlying request only runs once
   * until the session is confirmed one way or the other.
   */
  async ensureSession(): Promise<ImitateUser | null> {
    if (this.currentUser) return this.currentUser;
    if (!this.sessionCheckPromise) {
      this.sessionCheckPromise = this.checkSession();
    }
    return this.sessionCheckPromise;
  }

  private async checkSession(): Promise<ImitateUser | null> {
    try {
      const response = await firstValueFrom(
        this.http.get<{ isLoggedIn: boolean; userProfile?: ImitateUser }>(IS_LOGGED_IN_URL, { withCredentials: true })
      );
      this.currentUser = response.isLoggedIn && response.userProfile ? response.userProfile : null;
      setAuthenticatedApiUserId(this.currentUser?.id);
      if (this.currentUser) {
        await refreshCsrfToken();
        await this.loadAuthorization(this.currentUser);
      } else {
        this.authorization = null;
        this.authorizationErrorCode = null;
      }
    } catch {
      this.currentUser = null;
      this.authorization = null;
      this.authorizationErrorCode = null;
      clearCsrfToken();
      setAuthenticatedApiUserId(null);
    }
    return this.currentUser;
  }

  async logout(): Promise<void> {
    this.sessionEnded.next();
    try {
      await firstValueFrom(this.http.delete(LOGOUT_URL, { withCredentials: true }));
    } catch (err) {
      console.error('[AuthService.logout] request failed', err);
    } finally {
      this.currentUser = null;
      this.authorization = null;
      this.authorizationErrorCode = null;
      this.sessionCheckPromise = null;
      clearCsrfToken();
      setAuthenticatedApiUserId(null);
    }
  }

  async login(username: string, password: string): Promise<ImitateUser> {
    try {
      const user = await firstValueFrom(
        this.http.post<ImitateUser>(LOGIN_URL, { username, password }, { withCredentials: true })
      );
      this.currentUser = user;
      this.sessionCheckPromise = null;
      setAuthenticatedApiUserId(user.id);
      clearCsrfToken();
      await refreshCsrfToken();
      await this.loadAuthorization(user);
      return user;
    } catch (err) {
      this.currentUser = null;
      this.authorization = null;
      this.authorizationErrorCode = null;
      this.sessionCheckPromise = null;
      clearCsrfToken();
      setAuthenticatedApiUserId(null);
      // Log a plain-text summary (not just the object reference) so the real status/body
      // shows up even when the console output is copy-pasted rather than expanded live.
      if (err instanceof HttpErrorResponse) {
        const bodyText =
          typeof err.error === 'string' ? err.error : JSON.stringify(err.error, null, 2);
        console.error(
          `[AuthService.login] request failed\nurl: ${err.url}\nstatus: ${err.status} ${err.statusText}\nbody: ${bodyText}`
        );
      } else {
        console.error('[AuthService.login] request failed (non-Http error)', err);
      }
      throw new Error(this.extractErrorMessage(err));
    }
  }

  private extractErrorMessage(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
      // If the dev-server proxy for /imitate-api isn't active (e.g. proxy.conf.json was
      // edited after `ng serve` started, or the app is being served from a build that
      // has no proxy at all), the request falls through to Angular's SPA route and gets
      // back `index.html` with a 200 status. HttpClient then fails to parse that HTML as
      // JSON and reports it as an HttpErrorResponse with status 200 and a parser error in
      // `err.error` — which would otherwise silently fall into the generic "default" case.
      if (err.status === 200 && this.looksLikeHtmlParseFailure(err.error)) {
        return 'Login request did not reach the IMITATE API (got the app shell back instead of JSON). ' +
          'Restart the dev server (proxy.conf.json changes require a restart) and confirm /imitate-api is proxied.';
      }
      const bodyMessage = this.parsedMessageFrom(err.error);
      if (bodyMessage) return bodyMessage;
      switch (err.status) {
        case 0:
          return 'Could not reach the login server. Please check your connection and try again.';
        case 400:
          return 'The login server rejected the sign-in request (HTTP 400). Please verify your username and password.';
        case 401:
          return 'Invalid username or password.';
        case 403:
          return 'Account locked or password expired. Please contact your administrator.';
        case 404:
          return 'No account found for that username.';
        default:
          return `Unable to sign in (server returned ${err.status} ${err.statusText || ''}).`.trim();
      }
    }
    return err instanceof Error ? err.message : 'Unable to sign in. Please try again.';
  }

  /**
   * Detects the specific "HttpClient tried to parse a non-JSON body as JSON" failure
   * shape, which surfaces as a SyntaxError (XHR backend) or a plain string containing
   * markup (fetch backend) inside `err.error` rather than a real error status.
   */
  private looksLikeHtmlParseFailure(body: unknown): boolean {
    if (body instanceof SyntaxError) return true;
    if (typeof body === 'string' && /^\s*<(!doctype|html)/i.test(body)) return true;
    return false;
  }

  /**
   * The backend sometimes returns a non-JSON body (e.g. a plain-text
   * "Internal Server Error") for error responses. HttpClient surfaces the
   * resulting JSON parse failure as an Error/SyntaxError in place of the
   * response body, so only trust `message`/`error` fields on genuine JSON
   * object payloads to avoid leaking parser error text to the user.
   */
  private parsedMessageFrom(body: unknown): string | null {
    if (!body || typeof body !== 'object' || body instanceof Error) {
      return null;
    }
    const record = body as { message?: unknown; error?: unknown };
    if (typeof record.message === 'string') return record.message;
    if (typeof record.error === 'string') return record.error;
    return null;
  }

  private async loadAuthorization(user: ImitateUser): Promise<void> {
    const userId = encodeURIComponent(String(user.id));
    try {
      const response = await firstValueFrom(
        this.http.get<I2stIdentityResponse>(`/chatbot/user/${userId}/me`, { withCredentials: true })
      );
      const roleKey = String(response.role?.key || '').trim();
      const capabilities = Array.isArray(response.capabilities)
        ? response.capabilities.filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
        : [];
      if (!isRoleKey(roleKey)) {
        throw new Error('Invalid I2ST role projection returned by the service.');
      }
      this.authorization = {
        role: roleKey,
        displayName: String(response.role?.displayName || roleKey),
        capabilities,
      };
      this.authorizationErrorCode = null;
    } catch (err) {
      this.authorization = null;
      const code = this.errorCodeFromHttp(err);
      this.authorizationErrorCode = code;
      if (code !== 'i2st_role_not_assigned') {
        throw err;
      }
    }
  }

  private errorCodeFromHttp(err: unknown): string | null {
    if (!(err instanceof HttpErrorResponse)) return null;
    if (!err.error || typeof err.error !== 'object') return null;
    const detail = (err.error as { detail?: unknown }).detail;
    if (!detail || typeof detail !== 'object') return null;
    const code = (detail as { code?: unknown }).code;
    return typeof code === 'string' ? code : null;
  }
}
