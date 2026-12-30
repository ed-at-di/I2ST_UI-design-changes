import '@angular/compiler';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { KpaCatalogService } from './kpa-catalog.service';

const kpa = { key: '10:2', id: 2, ratingSystemId: 10, title: 'Communication', description: 'Clear communication' };

function createService(response: unknown) {
  const get = vi.fn().mockReturnValue(of(response));
  const service = new KpaCatalogService({ get } as unknown as HttpClient);
  return { service, get };
}

describe('KpaCatalogService', () => {
  it('loads named rubrics through the active organization-scoped trainee lookup', async () => {
    const { service, get } = createService([
      { id: 10, name: 'Assessment rubric' }, { id: 10, name: 'Assessment rubric' },
      { id: 11, name: 'Assessment rubric' },
    ]);
    expect(await service.rubrics()).toEqual([
      { id: 10, name: 'Assessment rubric' }, { id: 11, name: 'Assessment rubric' },
    ]);
    const [url, options] = get.mock.calls[0];
    expect(url).toBe('/imitate-api/get-rating-systems-lookup');
    expect(options.withCredentials).toBe(true);
    expect(options.params.toString()).toBe('active=true');
    expect(await createService([]).service.rubrics()).toEqual([]);
  });

  it.each([null, '<html>Sign in</html>', { data: [] }, [null], [{ id: 0, name: 'Invalid' }],
    [{ id: 10, name: '' }], [{ id: '10', name: 'Invalid' }], [{ id: 10, title: 'Not a rubric name' }]])(
    'rejects malformed rubric lookups: %j', async response => {
      await expect(createService(response).service.rubrics()).rejects.toThrow('invalid rubric catalog');
    });

  it('does not cap organization catalogs or inject a default rubric', async () => {
    const rubrics = Array.from({ length: 60 }, (_, index) => ({ id: index + 100, name: `Organization rubric ${index + 1}` }));
    const { service, get } = createService(rubrics);
    expect(await service.rubrics()).toEqual(rubrics);
    expect(get.mock.calls[0][1].params.keys()).toEqual(['active']);
  });

  it('fetches the current authenticated catalog again instead of caching another session response', async () => {
    const organizationA = [{ id: 20, name: 'Organization A rubric' }];
    const organizationB = [{ id: 30, name: 'Organization B rubric' }];
    const { service, get } = createService(organizationA);
    expect(await service.rubrics()).toEqual(organizationA);
    get.mockReturnValueOnce(of(organizationB));
    expect(await service.rubrics()).toEqual(organizationB);
    expect(get).toHaveBeenCalledTimes(2);
    for (const [url, options] of get.mock.calls) {
      expect(url).toBe('/imitate-api/get-rating-systems-lookup');
      expect(options.withCredentials).toBe(true);
      expect(options.params.toString()).toBe('active=true');
    }
  });

  it('uses the credentialed, active organization lookup and preserves rating-system identity', async () => {
    const row = { id: 2, rating_system_id: 10, title: 'Communication', description: 'Clear communication' };
    const { service, get } = createService({ total_count: 3, data: [row, row, { ...row, rating_system_id: 11 }] });
    expect(await service.list()).toEqual([kpa, { ...kpa, key: '11:2', ratingSystemId: 11 }]);
    const [url, options] = get.mock.calls[0];
    expect(url).toBe('/imitate-api/kpa-lookup');
    expect(options.withCredentials).toBe(true);
    expect(options.params.toString()).toBe('length=0&start=0&isActive=true');
  });

  it('fetches behaviors with both KPA and rating-system IDs and retains duplicate-title IDs', async () => {
    const row = { id: 21, kpa_id: 2, rating_system_id: 10, title: 'Listen', description: 'Listen carefully' };
    const { service, get } = createService([row, row, { ...row, id: 22 }]);
    expect(await service.behaviors(kpa)).toEqual([
      { id: '21', title: 'Listen', description: 'Listen carefully' },
      { id: '22', title: 'Listen', description: 'Listen carefully' },
    ]);
    const [url, options] = get.mock.calls[0];
    expect(url).toBe('/imitate-api/behavior-lookup');
    expect(options.withCredentials).toBe(true);
    expect(options.params.toString()).toBe('rating_system_id=10&kpa_id=2');
  });

  it('accepts empty catalogs and empty behavior lists', async () => {
    expect(await createService({ total_count: 0, data: [] }).service.list()).toEqual([]);
    expect(await createService([]).service.behaviors(kpa)).toEqual([]);
  });

  it('retains real rating descriptions and rejects malformed anchors', async () => {
    const row = { id: 21, kpa_id: 2, rating_system_id: 10, title: 'Listen', rate_anchors: [{ rate: 3, description: 'Listens actively.' }] };
    expect(await createService([row]).service.behaviors(kpa)).toEqual([
      expect.objectContaining({ rateAnchors: [{ rate: 3, description: 'Listens actively.' }] }),
    ]);
    await expect(createService([{ ...row, rate_anchors: [{ rate: '3', description: 'Invalid' }] }]).service.behaviors(kpa))
      .rejects.toThrow('invalid rubric rating anchors');
  });

  it.each([null, '<html>Sign in</html>', [], { data: [null] }, { data: [{ id: 2, title: 'Missing system' }] }, { data: [{ id: 2, rating_system_id: 10, title: '' }] }])('rejects malformed KPA responses: %j', async response => {
    await expect(createService(response).service.list()).rejects.toThrow('invalid rubric catalog');
  });

  it.each([{ data: [] }, [null], [{ id: 1, title: 'Wrong scope', kpa_id: 3, rating_system_id: 10 }], [{ id: 1, title: 'Wrong system', kpa_id: 2, rating_system_id: 11 }]])('rejects malformed or out-of-scope behaviors: %j', async response => {
    await expect(createService(response).service.behaviors(kpa)).rejects.toThrow('invalid rubric behaviors');
  });

  it.each(['list', 'rubrics'] as const)('surfaces %s lookup HTTP errors without placeholder data', async lookup => {
    for (const [status, message] of [
      [401, 'session has expired'], [403, 'does not have access'], [500, 'HTTP 500'], [0, 'Unable to load'],
    ] as const) {
      const { service, get } = createService(null);
      get.mockReturnValue(throwError(() => new HttpErrorResponse({ status })));
      await expect(service[lookup]()).rejects.toThrow(message);
    }
  });
});
