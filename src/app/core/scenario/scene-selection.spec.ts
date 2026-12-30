import { describe, expect, it } from 'vitest';
import { changeSceneChoice, resolveSceneSelection, SCENE_FIELDS, SceneChoiceKey, SceneDraft, sceneDraftForClearedSelection, sceneEdges, sceneOptions, sceneSelectionForOptions, sceneSelectionValid } from './scene-selection';
import { sceneCatalogFixture } from './scene-selection.fixture';

describe('builder automatic and manual building blocks', () => {
  const catalog = sceneCatalogFixture();
  const complete = { catalogVersion: catalog.catalogVersion, bundleId: 'bundle-a',
    settingId: 'a-settings', activityId: 'a-activities', processId: 'a-processes',
    pressureId: 'a-pressures', handoffId: 'a-handoffs' };

  it('fills all six automatic fields from compatible real catalog records', () => {
    expect(resolveSceneSelection(catalog, { catalogVersion: catalog.catalogVersion }, {}, () => 0)).toEqual(complete);
  });

  it('preserves all six manual fields', () => {
    expect(resolveSceneSelection(catalog, complete, {}, () => 0.99)).toEqual(complete);
  });

  it('extracts available source choices and randomizes only missing fields', () => {
    expect(resolveSceneSelection(catalog, { catalogVersion: catalog.catalogVersion },
      { settingId: 'a-settings' }, () => 0.99)).toEqual(complete);
  });

  it('keeps manual overrides independent of extracted and automatic choices', () => {
    const manual = { catalogVersion: catalog.catalogVersion, activityId: 'a-activities', handoffId: 'a-handoffs' };
    expect(resolveSceneSelection(catalog, manual, { bundleId: 'bundle-b' }, () => 0.99)).toEqual(complete);
    expect(manual).toEqual({ catalogVersion: catalog.catalogVersion, activityId: 'a-activities', handoffId: 'a-handoffs' });
  });

  it('reports incompatible manual choices instead of changing them', () => {
    expect(resolveSceneSelection(catalog, { ...complete, settingId: 'b-settings' })).toBeUndefined();
  });

  it('uses random option selection for missing fields while retaining source-supported fields', () => {
    const options = sceneCatalogFixture();
    const edge = options.tables['compatibility_edges'][0];
    for (const field of SCENE_FIELDS) {
      const alternate = `${field.key}-alternate`;
      options.tables[field.table].push({ id: alternate, label: `Alternative ${field.label}` });
      edge[field.edge] = [`a-${field.table}`, alternate];
    }
    const source = { bundleId: 'bundle-a', settingId: 'a-settings' };
    const first = resolveSceneSelection(options, { catalogVersion: options.catalogVersion }, source, () => 0)!;
    const last = resolveSceneSelection(options, { catalogVersion: options.catalogVersion }, source, () => 0.99)!;
    expect(first).toEqual(complete);
    expect(last).toEqual({ ...complete, activityId: 'activityId-alternate', processId: 'processId-alternate',
      pressureId: 'pressureId-alternate', handoffId: 'handoffId-alternate' });
    expect(source).toEqual({ bundleId: 'bundle-a', settingId: 'a-settings' });
    expect(sceneSelectionValid(options, first)).toBe(true);
    expect(sceneSelectionValid(options, last)).toBe(true);
  });
});

describe('exact Navy scene choices', () => {
  it('accepts automatic choices only against the current catalog', () => {
    const catalog = sceneCatalogFixture();
    const selection = { catalogVersion: catalog.catalogVersion };
    expect(sceneSelectionValid(catalog, selection)).toBe(true);
    expect(sceneSelectionValid(undefined, selection)).toBe(false);
    expect(sceneSelectionValid(catalog, undefined)).toBe(false);
    expect(sceneSelectionValid(catalog, { catalogVersion: 'stale' })).toBe(false);
    expect(sceneSelectionValid({ ...catalog, profileIds: ['military-army'] }, selection)).toBe(false);
    expect(sceneSelectionValid({ ...catalog, version: 'unknown' }, selection)).toBe(false);
  });

  it('filters by exact IDs and rejects unknown or incompatible combinations', () => {
    const catalog = sceneCatalogFixture();
    const selection = { catalogVersion: catalog.catalogVersion, settingId: 'a-settings' };
    expect(sceneEdges(catalog, selection).map(row => row.id)).toEqual(['bundle-a']);
    expect(sceneOptions(catalog, selection, 'activityId').map(row => row.id)).toEqual(['a-activities']);
    expect(sceneSelectionValid(catalog, { ...selection, activityId: 'b-activities' })).toBe(false);
    expect(sceneSelectionValid(catalog, { ...selection, bundleId: 'missing' })).toBe(false);
  });

  it('clears only the chosen field for No preference and preserves other choices', () => {
    const catalog = sceneCatalogFixture();
    const before = JSON.stringify(catalog);
    const selection = { catalogVersion: catalog.catalogVersion, bundleId: 'bundle-a',
      settingId: 'a-settings', activityId: 'a-activities', processId: 'a-processes',
      pressureId: 'a-pressures', handoffId: 'a-handoffs' };
    expect(changeSceneChoice(selection, 'settingId', '')).toEqual({
      ...selection, settingId: '',
    });
    expect(selection.processId).toBe('a-processes');
    expect(changeSceneChoice(selection, 'processId', 'a-processes')).toEqual(selection);
    expect(JSON.stringify(catalog)).toBe(before);
  });

  it('still clears downstream values when replacing a parent choice and when deriving options', () => {
    const catalog = sceneCatalogFixture();
    const selection = { catalogVersion: catalog.catalogVersion, bundleId: 'bundle-a',
      settingId: 'a-settings', activityId: 'a-activities', processId: 'a-processes' };
    expect(changeSceneChoice(selection, 'settingId', 'b-settings')).toEqual({
      catalogVersion: catalog.catalogVersion, bundleId: 'bundle-a', settingId: 'b-settings',
    });
    expect(sceneSelectionForOptions(selection, 'settingId')).toEqual({
      catalogVersion: catalog.catalogVersion, bundleId: 'bundle-a', settingId: '',
    });
    expect(sceneOptions(catalog, selection, 'bundleId').map(row => row.label)).toEqual(['Family a', 'Family b']);
  });
});

describe('signed scene drafts after clearing selections', () => {
  const fields: SceneChoiceKey[] = ['bundleId', ...SCENE_FIELDS.map(field => field.key)];
  const draft = (): SceneDraft => ({ accepted: true, reason: 'Compatible', token: 'unchanged-server-receipt',
    selection: { catalogVersion: 'test-version', bundleId: 'bundle-a', settingId: 'a-settings', activityId: 'a-activities',
      processId: 'a-processes', pressureId: 'a-pressures', handoffId: 'a-handoffs' },
    values: { bundleId: 'Authored work area', settingId: 'Authored setting', activityId: 'Authored activity' },
    origins: { bundleId: 'user-written', settingId: 'llm-generated', activityId: 'user-written' },
  });

  it.each(fields)('retains the exact receipt and unrelated wording when %s is cleared', key => {
    const original = draft(); const before = JSON.stringify(original);
    const next = changeSceneChoice(original.selection, key, '');
    expect(sceneDraftForClearedSelection(original, next)).toBe(original);
    expect(JSON.stringify(original)).toBe(before);
    expect(next).toEqual({ ...original.selection, [key]: '' });
  });

  it('supports successive clears and omitted fields without editing the signed selection or values', () => {
    const original = draft(); const before = JSON.stringify(original);
    let selection = original.selection;
    for (const key of fields) {
      selection = changeSceneChoice(selection, key, '');
      expect(sceneDraftForClearedSelection(original, selection)).toBe(original);
    }
    expect(sceneDraftForClearedSelection(original, { catalogVersion: 'test-version' })).toBe(original);
    expect(JSON.stringify(original)).toBe(before);
  });

  it.each(fields)('does not retain the old receipt for a replacement %s ID', key => {
    const original = draft();
    expect(sceneDraftForClearedSelection(original, { ...original.selection, [key]: 'replacement' })).toBeUndefined();
  });

  it('rejects a different catalog, an added choice, or a missing/unaccepted draft', () => {
    const original = draft();
    expect(sceneDraftForClearedSelection(original, { catalogVersion: 'another-catalog' })).toBeUndefined();
    expect(sceneDraftForClearedSelection({ ...original, selection: { catalogVersion: 'test-version' } }, original.selection)).toBeUndefined();
    expect(sceneDraftForClearedSelection(undefined, original.selection)).toBeUndefined();
    expect(sceneDraftForClearedSelection({ ...original, accepted: false }, original.selection)).toBeUndefined();
    expect(sceneDraftForClearedSelection({ ...original, token: '' }, original.selection)).toBeUndefined();
  });
});
