import '@angular/compiler';
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../api', () => ({ api: vi.fn() }));
import { api } from '../api';
import { DomainCatalogService } from './domain-catalog.service';
import { sceneCatalogFixture } from './scene-selection.fixture';

const apiMock = vi.mocked(api);
const civilian = {
  id: 'general-workplace', label: 'General workplace', short_description: 'Civilian context.',
  setting_types: ['office'], activity_types: ['shift handoff'], process_terms: ['supervisory chain'],
};
const military = { ...civilian, id: 'military-army', label: 'Army workplace', service_branch: 'Army' };
beforeEach(() => { apiMock.mockReset(); });

describe('DomainCatalogService', () => {
  it('retains the real six-field Navy catalog and rejects broken relationships', async () => {
    const catalog = sceneCatalogFixture();
    apiMock.mockResolvedValue({ domainProfiles: [civilian, military], scenarioBuilder: catalog });
    const service = new DomainCatalogService();
    await service.list();
    expect(service.buildingBlocks).toEqual(catalog);
    catalog.tables['compatibility_edges'][0]['handoff_ids'] = ['unknown'];
    await expect(service.list()).rejects.toThrow('relationships');
    expect(service.buildingBlocks).toBeUndefined();
  });

  it('rejects empty building-block tables instead of rendering placeholder options', async () => {
    const catalog = sceneCatalogFixture();
    catalog.tables['pressures'] = [];
    apiMock.mockResolvedValue({ domainProfiles: [civilian], scenarioBuilder: catalog });
    await expect(new DomainCatalogService().list()).rejects.toThrow('options');
  });

  it('reads backend domains and branch context through the authenticated catalog helper', async () => {
    apiMock.mockResolvedValue({ domainProfiles: [civilian, military], scenarios: [] });
    await expect(new DomainCatalogService().list()).resolves.toEqual([
      { id: 'general-workplace', label: 'General workplace', description: 'Civilian context.', serviceBranch: '',
        settings: ['office'], activities: ['shift handoff'], processes: ['supervisory chain'] },
      { id: 'military-army', label: 'Army workplace', description: 'Civilian context.', serviceBranch: 'Army',
        settings: ['office'], activities: ['shift handoff'], processes: ['supervisory chain'] },
    ]);
    expect(apiMock).toHaveBeenCalledOnce();
    expect(apiMock).toHaveBeenCalledWith('/catalog/ui');
  });

  it('accepts an empty catalog and explicitly empty example lists', async () => {
    apiMock.mockResolvedValueOnce({ domainProfiles: [] });
    await expect(new DomainCatalogService().list()).resolves.toEqual([]);
    apiMock.mockResolvedValueOnce({ domainProfiles: [{ ...civilian, setting_types: [], activity_types: [], process_terms: [] }] });
    expect((await new DomainCatalogService().list())[0].settings).toEqual([]);
  });

  it.each([
    {}, { domainProfiles: {} }, { domainProfiles: [null] },
    { domainProfiles: [{ ...civilian, id: '' }] },
    { domainProfiles: [{ ...civilian, label: 1 }] },
    { domainProfiles: [{ ...civilian, short_description: null }] },
    { domainProfiles: [{ ...civilian, setting_types: 'office' }] },
    { domainProfiles: [{ ...civilian, activity_types: [null] }] },
    { domainProfiles: [{ ...civilian, process_terms: undefined }] },
    { domainProfiles: [{ ...civilian, service_branch: '' }] },
    { domainProfiles: [civilian, civilian] },
  ])('rejects malformed or duplicate profiles instead of using placeholders: %j', async response => {
    apiMock.mockResolvedValue(response);
    await expect(new DomainCatalogService().list()).rejects.toThrow('invalid');
  });

  it.each(['Sign in again', 'Catalog unavailable'])('propagates API errors for the page to display: %s', async message => {
    apiMock.mockRejectedValue(new Error(message));
    await expect(new DomainCatalogService().list()).rejects.toThrow(message);
  });
});
