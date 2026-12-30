import '@angular/compiler';
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../api', () => ({ api: vi.fn() }));
import { api } from '../api';
import { EvaluationAuthoringService, EvaluationInput } from './evaluation-authoring.service';
import { BUILDING_BLOCK_KEYS } from './scene-selection';

const apiMock = vi.mocked(api);
const input: EvaluationInput = {
  mode: 'new', curriculumScenarioId: '', domainProfileId: 'general-workplace',
  performanceObjective: 'Clarify the facts', ratingSystemId: 10, kpaId: 1, kpaTitle: 'Communication',
  behaviors: [{ id: '101', title: 'Active listening', description: '' }], roles: ['Witness'],
  scenarioFactors: ['Age'], scenarioComplexities: [], otherDetails: 'A pending change.', decisionPoints: [],
};
const scenario = { id: 'evaluation-1', title: 'A scenario title', summary: 'A backend-authored summary.', publicFacts: ['A public fact.'] };
const point = { cue: 'A cue', learnerBehavior: 'A behavior', consequence: 'Observable evidence' };
beforeEach(() => { apiMock.mockReset(); });

describe('EvaluationAuthoringService', () => {
  it('generates all six values with the authenticated structure endpoint', async () => {
    const values = Object.fromEntries(BUILDING_BLOCK_KEYS.map(key => [key, `Generated ${key}`]));
    apiMock.mockResolvedValue({ buildingBlockValues: values });
    await expect(new EvaluationAuthoringService().structure(input, 'all')).resolves.toEqual(values);
    expect(apiMock).toHaveBeenCalledWith('/scenarios/evaluation/structure', {
      method: 'POST', body: JSON.stringify({ evaluation: input, target: 'all' }),
    });
  });

  it.each([{}, { settingId: '' }, { settingId: 'x'.repeat(501) }, { privateMemory: 'Private' },
    { settingId: 'Valid text', processId: 'Unexpected change' }])('rejects invalid single-field output: %j', async values => {
    apiMock.mockResolvedValue({ buildingBlockValues: values });
    await expect(new EvaluationAuthoringService().structure(input, 'settingId')).rejects.toThrow('invalid building blocks');
  });

  it('requires all six values for joint generation', async () => {
    apiMock.mockResolvedValue({ buildingBlockValues: { settingId: 'Only one' } });
    await expect(new EvaluationAuthoringService().structure(input, 'all')).rejects.toThrow('invalid building blocks');
  });

  it('requests workplace selection with the accepted map and returns the selected IDs', async () => {
    const sceneSelection = { catalogVersion: 'catalog', ...Object.fromEntries(BUILDING_BLOCK_KEYS.map(key => [key, key])) };
    const buildingBlockValues = Object.fromEntries(BUILDING_BLOCK_KEYS.map(key => [key, `Generated ${key}`]));
    const evaluation = { ...input, decisionPoints: [point] };
    apiMock.mockResolvedValue({ sceneSelection, buildingBlockValues });
    await expect(new EvaluationAuthoringService().planStructure(evaluation)).resolves.toEqual({ sceneSelection, buildingBlockValues });
    expect(apiMock).toHaveBeenCalledWith('/scenarios/evaluation/structure', {
      method: 'POST', body: JSON.stringify({ evaluation, target: 'all', selectScene: true }),
    });
  });

  it('uses the authenticated scenario authoring endpoint and returns public fields', async () => {
    apiMock.mockResolvedValue({ scenario });
    await expect(new EvaluationAuthoringService().scenario(input)).resolves.toEqual(scenario);
    expect(apiMock).toHaveBeenCalledWith('/scenarios/evaluation/scenario', { method: 'POST', body: JSON.stringify(input) });
  });

  it('generates decisions without including generated scenario data in the request', async () => {
    apiMock.mockResolvedValue({ decisionPoints: [point] });
    await expect(new EvaluationAuthoringService().decisions(input)).resolves.toEqual([point]);
    expect(apiMock).toHaveBeenCalledWith('/scenarios/evaluation/decision-map', {
      method: 'POST', body: JSON.stringify(input),
    });
  });

  it.each([{}, { scenario: null }, { scenario: { ...scenario, summary: '' } },
    { scenario: { ...scenario, publicFacts: [] } }, { scenario: { ...scenario, privateMemory: 'not public' } }])
    ('rejects malformed or nonpublic scenario results: %j', async response => {
      apiMock.mockResolvedValue(response);
      await expect(new EvaluationAuthoringService().scenario(input)).rejects.toThrow('invalid draft');
    });

  it.each([{}, { decisionPoints: [] }, { decisionPoints: [null] },
    { decisionPoints: [{ ...point, consequence: '' }] }, { decisionPoints: Array(7).fill(point) }])
    ('rejects incomplete or oversized decision maps: %j', async response => {
      apiMock.mockResolvedValue(response);
      await expect(new EvaluationAuthoringService().decisions(input)).rejects.toThrow('invalid draft');
    });

  it('propagates authentication/provider failures without returning placeholder content', async () => {
    apiMock.mockRejectedValue(new Error('Generation failed'));
    await expect(new EvaluationAuthoringService().scenario(input)).rejects.toThrow('Generation failed');
    await expect(new EvaluationAuthoringService().decisions(input)).rejects.toThrow('Generation failed');
  });
});
