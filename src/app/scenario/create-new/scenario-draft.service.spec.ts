import '@angular/compiler';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '@/core/auth/auth.service';
import { emptyStage } from './create-new.options';
import { ScenarioDraft, ScenarioDraftService } from './scenario-draft.service';

function draft(): ScenarioDraft {
  return {
    version: 1, workflowVersion: 4, mode: 'existing', step: 3, title: 'Source scenario', role: 'Witness',
    state: {
      creationMethod: 'template',
      sourceId: 'source-1', objective: 'Objective', kpa: '10:1', behaviors: ['101'],
      domain: 'Civilian', domainProfileId: 'general-workplace', stages: [emptyStage()],
      selectedFactors: ['Age'], selectedComplexities: [], otherFactor: '', otherComplexity: '',
      otherDetails: 'Notes', decisionPoints: [{ cue: 'Cue', learnerBehavior: 'Behavior', consequence: 'Evidence' }],
      generated: false, activeStageIndex: 0,
    },
  };
}

const auth = { currentUser: { id: 'user-one' } };
const service = () => new ScenarioDraftService(auth as AuthService);
let values: Map<string, string>;

beforeEach(() => {
  auth.currentUser = { id: 'user-one' };
  values = new Map();
  vi.stubGlobal('localStorage', {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { values.set(key, value); }),
    removeItem: vi.fn((key: string) => { values.delete(key); }),
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('ScenarioDraftService', () => {
  it('round-trips per-character appearance and preserves legacy unspecified appearance', () => {
    const saved = draft();
    saved.state.stages[0].appearance = { gender: 'FEMALE', skinTone: 'DARK', eyeColor: 'BLUE', skinAge: null };
    saved.state.stages.push({ ...emptyStage(), role: 'Subject',
      appearance: { gender: 'MALE', skinTone: 'LIGHT', eyeColor: 'BROWN', skinAge: 'OLD' } });
    service().save(saved);
    expect(service().read()?.state.stages).toEqual(saved.state.stages);
    service().save(draft());
    expect(service().read()?.state.stages[0]).not.toHaveProperty('appearance');
  });

  it.each([
    { gender: 'FEMALE', skinTone: 'MEDIUM', eyeColor: 'BLUE', skinAge: null },
    { gender: 'FEMALE', skinTone: 'DARK', eyeColor: 'BLUE', skinAge: null, branchRank: 'NONE' },
    { gender: 'FEMALE' },
    null,
  ])('rejects corrupt appearance without overwriting the saved draft: %j', appearance => {
    const saved = draft();
    const raw = JSON.stringify({ ...saved, state: { ...saved.state,
      stages: [{ ...saved.state.stages[0], appearance }] } });
    values.set('i2st.scenario-draft.v1:user-one', raw);
    expect(() => service().read()).toThrow('Unable to restore');
    expect(values.get('i2st.scenario-draft.v1:user-one')).toBe(raw);
  });

  it('round-trips rubric identity and scoped multi-KPA choices without catalog data', () => {
    const value = draft();
    value.state.kpa = '';
    value.state.rubricId = 10;
    value.state.behaviors = ['1:101', '2:101'];
    service().save(value);
    expect(service().read()).toEqual(value);
  });

  it.each([0, -1, 1.5, '10', true])('rejects invalid rubric identity %j', rubricId => {
    const value = draft();
    values.set('i2st.scenario-draft.v1:user-one', JSON.stringify({ ...value, state: { ...value.state, rubricId } }));
    expect(() => service().read()).toThrow('Unable to restore');
  });

  it.each([
    ['new', 0, 1, 'kpa-focus'], ['new', 1, 1, 'kpa-focus'], ['new', 2, 3, 'details'],
    ['new', 3, 4, 'evaluation'], ['new', 4, 5, 'persona'], ['new', 5, 6, 'review'],
    ['existing', 0, 1, 'kpa-focus'], ['existing', 1, 0, 'source'], ['existing', 2, 3, 'details'],
    ['existing', 3, 4, 'evaluation'], ['existing', 4, 5, 'persona'], ['existing', 5, 6, 'review'],
  ] as const)('migrates v2 %s step %s to current step %s', (mode, step, expected, key) => {
    const saved: ScenarioDraft = { ...draft(), workflowVersion: 2, mode, step };
    values.set('i2st.scenario-draft.v1:user-one', JSON.stringify(saved));
    const restored = service().read()!;
    expect(restored.workflowVersion).toBe(4);
    expect(restored.step).toBe(expected);
    expect(restored.state.sourceId).toBe(saved.state.sourceId);
    expect(restored.state.objective).toBe(saved.state.objective);
    expect(service().route(restored)).toBe(`/scenario/${mode}/${key}`);
  });

  it('migrates v3 progress, stales unverifiable outputs, and retains local copy state', () => {
    const saved = draft();
    saved.workflowVersion = 3;
    saved.step = 2;
    Object.assign(saved.state, { visitedSteps: [0, 1, 2, 3, 4, 5], copyName: 'Saved local copy', savedCopySignature: 'current' });
    service().save(saved);
    const restored = service().read()!;
    expect(restored.workflowVersion).toBe(4);
    expect(restored.state.visitedSteps).toEqual([0, 1, 3, 4, 5, 6]);
    expect(restored.state.decisionMapInputSignature).toBe('');
    expect(restored.state.structureInputSignature).toBe('');
    expect(restored.state.copyName).toBe('Saved local copy');
  });
  it('removes legacy participant-sex draft values while retaining the stage', () => {
    const saved = JSON.parse(JSON.stringify(draft()));
    saved.state.stages[0].sex = 'Female';
    saved.state.stages[0].voicePresentation = 'Male';
    values.set('i2st.scenario-draft.v1:user-one', JSON.stringify(saved));
    const restored = service().read()!;
    expect(restored.state.stages[0]).not.toHaveProperty('sex');
    expect(restored.state.stages[0].voicePresentation).toBe('Male');
  });
  it.each([
    ['new', 0, 1, 'kpa-focus'], ['new', 1, 3, 'details'], ['new', 2, 4, 'evaluation'],
    ['new', 3, 5, 'persona'], ['new', 4, 6, 'review'],
    ['existing', -1, 0, 'source'], ['existing', 0, 1, 'kpa-focus'],
    ['existing', 1, 3, 'details'], ['existing', 4, 6, 'review'],
  ] as const)('migrates the legacy %s step %s to step %s without losing author input', (mode, step, expected, key) => {
    const saved: ScenarioDraft = { ...draft(), workflowVersion: undefined, mode, step };
    delete saved.state.creationMethod;
    values.set('i2st.scenario-draft.v1:user-one', JSON.stringify(saved));
    const restored = service().read()!;
    expect(restored.workflowVersion).toBe(4);
    expect(restored.step).toBe(expected);
    const firstOldStep = mode === 'new' ? 1 : 0;
    const oldStep = step + 1;
    const visitedSteps = Array.from({ length: oldStep - firstOldStep + 1 }, (_, index) => index + firstOldStep)
      .map(visitedStep => visitedStep >= 2 ? visitedStep + 1 : visitedStep);
    expect(restored.state).toEqual({ ...saved.state, creationMethod: mode === 'existing' ? 'template' : 'scratch',
      visitedSteps, decisionMapInputSignature: '', structureInputSignature: '' });
    expect(service().route(restored)).toBe(`/scenario/${mode}/${key}`);
    expect(service().route(saved)).toBe(`/scenario/${mode}/${key}`);
  });

  it('preserves automatic modes, manual overrides and resolved source blocks independently', () => {
    const saved = draft();
    saved.state.sceneChoices = { catalogVersion: 'current', handoffId: 'manual-handoff' };
    saved.state.sceneSelection = { catalogVersion: 'current', bundleId: 'area', settingId: 'setting',
      activityId: 'activity', processId: 'process', pressureId: 'pressure', handoffId: 'manual-handoff' };
    saved.state.extractedSceneSelection = { catalogVersion: 'current', settingId: 'setting' };
    saved.state.sceneSourceId = 'source-1';
    saved.state.buildingBlockValues = { settingId: 'Editable fictional setting' };
    service().save(saved);
    expect(service().read()).toEqual(saved);
  });

  it.each([{ settingId: '' }, { settingId: 'x'.repeat(501) }, { privateMemory: 'private' }])(
    'rejects malformed authored building-block values: %j', buildingBlockValues => {
      values.set('i2st.scenario-draft.v1:user-one', JSON.stringify({
        ...draft(), state: { ...draft().state, buildingBlockValues },
      }));
      expect(() => service().read()).toThrow('Unable to restore');
    });

  it.each([{ settingId: 1 }, { privateMemory: 'not public' }, { catalogVersion: null }])(
    'rejects malformed persisted building blocks: %j', fields => {
      const saved = { ...draft(), state: { ...draft().state, sceneSelection: { catalogVersion: 'current', ...fields } } };
      values.set('i2st.scenario-draft.v1:user-one', JSON.stringify(saved));
      expect(() => service().read()).toThrow('Unable to restore');
    });

  it('persists the last full instance across service recreation and replaces the previous mode', () => {
    expect(service().read()).toBeNull();
    service().save(draft());
    expect(service().read()).toEqual(draft());
    const replacement = { ...draft(), mode: 'new' as const, step: 1 };
    service().save(replacement);
    expect(values.size).toBe(1);
    expect(service().read()).toEqual(replacement);
  });

  it('preserves public Evaluation output and its input signature across service recreation', () => {
    const saved = draft();
    saved.state.evaluation = {
      scenario: {
        id: 'evaluation-1', title: 'Generated title', summary: 'Public incident summary.',
        publicFacts: ['A schedule change was requested.'],
      },
      inputSignature: '{"objective":"Objective"}',
    };
    service().save(saved);
    expect(service().read()).toEqual(saved);
  });

  it.each([
    { scenario: { id: 'evaluation-1', title: 'Title', summary: 'Summary', publicFacts: [] }, inputSignature: 'inputs' },
    { scenario: { id: 'evaluation-1', title: 'Title', summary: 'Summary', publicFacts: ['Fact'], privateMemory: 'Private' }, inputSignature: 'inputs' },
    { scenario: { id: 'evaluation-1', title: 'Title', summary: 'Summary', publicFacts: ['Fact'] }, inputSignature: null },
  ])('rejects malformed or nonpublic saved Evaluation results: %j', evaluation => {
    const saved = JSON.stringify({ ...draft(), state: { ...draft().state, evaluation } });
    values.set('i2st.scenario-draft.v1:user-one', saved);
    expect(() => service().read()).toThrow('Unable to restore');
    expect(values.get('i2st.scenario-draft.v1:user-one')).toBe(saved);
  });

  it('isolates drafts by authenticated user and only deletes that user’s draft', () => {
    service().save(draft());
    auth.currentUser = { id: 'user-two' };
    expect(service().read()).toBeNull();
    service().save({ ...draft(), title: 'User two draft' });
    service().clear();
    expect(service().read()).toBeNull();
    auth.currentUser = { id: 'user-one' };
    expect(service().read()?.title).toBe('Source scenario');
  });

  it('returns the correct route and numbered badge for both creation flows', () => {
    expect(service().route(draft())).toBe('/scenario/existing/details');
    expect(service().stepLabel(draft())).toBe('Step 4 of 7 \u00b7 Scenario Builder');
    const fresh = { ...draft(), mode: 'new' as const, step: 1 };
    expect(service().route(fresh)).toBe('/scenario/new/kpa-focus');
    expect(service().stepLabel(fresh)).toBe('Step 1 of 6 \u00b7 Assessment');
    expect(service().route({ ...draft(), step: 0 })).toBe('/scenario/existing/source');
    expect(service().route({ ...fresh, workflowVersion: 4, step: 6 })).toBe('/scenario/new/review');
  });

  it.each([
    'not-json', 'null', '{}',
    JSON.stringify({ ...draft(), version: 2 }),
    JSON.stringify({ ...draft(), workflowVersion: 3, step: 6 }),
    JSON.stringify({ ...draft(), mode: 'new', step: -1 }),
    JSON.stringify({ ...draft(), state: { ...draft().state, behaviors: [101] } }),
    JSON.stringify({ ...draft(), state: { ...draft().state, creationMethod: ['template'] } }),
    JSON.stringify({ ...draft(), workflowVersion: 5 }),
    JSON.stringify({ ...draft(), workflowVersion: 3, state: { ...draft().state, visitedSteps: [6] } }),
    JSON.stringify({ ...draft(), state: { ...draft().state, copyName: 1 } }),
    JSON.stringify({ ...draft(), state: { ...draft().state, savedCopySignature: false } }),
    JSON.stringify({ ...draft(), state: { ...draft().state, activeStageIndex: 3 } }),
    JSON.stringify({ ...draft(), state: { ...draft().state, stages: [] } }),
    JSON.stringify({ ...draft(), state: { ...draft().state, stages: [{ role: 'Witness' }] } }),
    JSON.stringify({ ...draft(), state: { ...draft().state, decisionPoints: [null] } }),
  ])('reports malformed/versioned drafts without deleting or overwriting them: %s', saved => {
    values.set('i2st.scenario-draft.v1:user-one', saved);
    expect(() => service().read()).toThrow('Unable to restore');
    expect(values.get('i2st.scenario-draft.v1:user-one')).toBe(saved);
  });

  it('surfaces blocked storage and quota failures explicitly', () => {
    vi.mocked(localStorage.setItem).mockImplementation(() => { throw new Error('Quota exceeded'); });
    expect(() => service().save(draft())).toThrow('could not be saved locally');
    vi.mocked(localStorage.getItem).mockImplementation(() => { throw new Error('Storage disabled'); });
    expect(() => service().read()).toThrow('Unable to restore');
    vi.mocked(localStorage.removeItem).mockImplementation(() => { throw new Error('Storage disabled'); });
    expect(() => service().clear()).toThrow('Unable to delete');
    expect(console.error).toHaveBeenCalledTimes(3);
  });
});
