import '@angular/compiler';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { api, clearCsrfToken, ensureCsrfToken, setAuthenticatedApiUserId } from './api';

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
}

describe('api CSRF handling', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('document', { cookie: '' });
    clearCsrfToken();
    setAuthenticatedApiUserId(42);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearCsrfToken();
    setAuthenticatedApiUserId(null);
  });

  it('fetches a CSRF token when none is already present', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ csrfToken: 'token-1' }));

    await expect(ensureCsrfToken()).resolves.toBe('token-1');

    expect(fetchMock).toHaveBeenCalledWith('/chatbot/user/42/csrf-token', {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
  });

  it('adds the CSRF header to state-changing API calls', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'token-1' }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));

    await api('/sessions', { method: 'POST', body: JSON.stringify({ scenario: {} }) });

    const [, requestInit] = fetchMock.mock.calls[1];
    expect(fetchMock.mock.calls[1][0]).toBe('/chatbot/user/42/sessions');
    expect((requestInit.headers as Headers).get('X-I2ST-XSRF-TOKEN')).toBe('token-1');
    expect((requestInit.headers as Headers).get('Content-Type')).toBe('application/json');
  });

  it('does not add the CSRF header to safe API calls', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true }));

    await api('/scenarios');

    const [, requestInit] = fetchMock.mock.calls[0];
    expect(fetchMock.mock.calls[0][0]).toBe('/chatbot/user/42/scenarios');
    expect((requestInit.headers as Headers).has('X-I2ST-XSRF-TOKEN')).toBe(false);
  });

  it('preserves the unsupported-review error contract after the CSRF handshake', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'review-token' }))
      .mockResolvedValueOnce(jsonResponse({ detail: {
        error: 'unsupported_policy_review', message: 'No mapped service policy corpus',
      } }, { status: 409 }));

    await expect(api('/reviews/generate', {
      method: 'POST', body: JSON.stringify({ caseId: 'case-1', sessionId: 'session-1' }),
    })).rejects.toMatchObject({ status: 409, code: 'unsupported_policy_review', message: 'No mapped service policy corpus' });
    expect(fetchMock.mock.calls[1][0]).toBe('/chatbot/user/42/reviews/generate');
    expect(fetchMock.mock.calls[1][1].headers.get('X-I2ST-XSRF-TOKEN')).toBe('review-token');
  });

  it('does not send a review write if token acquisition fails, and permits a later retry', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ detail: 'CSRF is not configured' }, { status: 503 }));
    const options = { method: 'POST', body: JSON.stringify({ caseId: 'case-1', sessionId: 'session-1' }) };
    await expect(api('/reviews/generate', options)).rejects.toThrow('CSRF is not configured');
    expect(fetchMock).toHaveBeenCalledOnce();
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'retry-token' }))
      .mockResolvedValueOnce(jsonResponse({ report_id: 'review-1' }));
    await expect(api('/reviews/generate', options)).resolves.toEqual({ report_id: 'review-1' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
