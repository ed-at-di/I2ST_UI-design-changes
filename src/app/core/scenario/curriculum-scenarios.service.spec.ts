import '@angular/compiler';
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../api', () => ({ api: vi.fn() }));
import { api } from '../api';
import { CurriculumScenariosService } from './curriculum-scenarios.service';

const apiMock = vi.mocked(api);
beforeEach(() => { apiMock.mockReset(); });

describe('CurriculumScenariosService', () => {
  it('extracts source blocks through the authenticated helper without sending editable source text', async () => {
    const sceneSelection = { catalogVersion: 'current', settingId: 'navy-setting' };
    apiMock.mockResolvedValue({ sceneSelection });
    await expect(new CurriculumScenariosService().buildingBlocks('source-1')).resolves.toEqual(sceneSelection);
    expect(apiMock).toHaveBeenCalledWith('/scenarios/evaluation/building-blocks', {
      method: 'POST', body: JSON.stringify({ curriculumScenarioId: 'source-1' }),
    });
  });

  it.each([{}, { sceneSelection: null }, { sceneSelection: [] },
    { sceneSelection: { catalogVersion: 'current', settingId: 2 } },
    { sceneSelection: { catalogVersion: 'current', privateMemory: 'not supported' } },
  ])('rejects malformed source-block responses: %j', async response => {
    apiMock.mockResolvedValue(response);
    await expect(new CurriculumScenariosService().buildingBlocks('source-1')).rejects.toThrow('could not be read');
  });

  it('loads the complete shared curriculum catalog without the assigned-record endpoint', async () => {
    const rows = Array.from({ length: 253 }, (_, i) => ({
      curriculum_scenario_id: `source-${i}`, scenario_text: `Text ${i}`,
      label: `Label ${i}`, reference: `Reference ${i}`,
    }));
    apiMock.mockResolvedValue({ data: rows });
    const result = await new CurriculumScenariosService().list();
    expect(apiMock).toHaveBeenCalledOnce();
    expect(apiMock).toHaveBeenCalledWith('/scenarios/source/curriculum');
    expect(result).toHaveLength(253);
    expect(result[252]).toEqual({ id: 'source-252', title: 'Label 252', text: 'Text 252', reference: 'Reference 252' });
  });
  it('accepts an empty library', async () => {
    apiMock.mockResolvedValue({ data: [] });
    await expect(new CurriculumScenariosService().list()).resolves.toEqual([]);
  });
  it('does not project source participant sex into the authoring voice assignment', async () => {
    apiMock.mockResolvedValue({ data: [{ curriculum_scenario_id: 'source', scenario_text: 'An account.',
      participant_roster: [
        { role: 'complainant', sex: 'Female', sex_origin: 'source-stated' },
        { role: 'witness', sex: 'Male', sex_origin: 'name-table-default' },
        { role: 'subject', sex: 'Male', sex_origin: 'model-cast' },
      ],
    }] });
    const sources = await new CurriculumScenariosService().list();
    expect(sources[0]).not.toHaveProperty('participantSex');
  });
  it.each([{}, { data: {} }, { data: [null] }, { data: [{ curriculum_scenario_id: 'id' }] }])('rejects invalid responses instead of showing mock scenarios: %j', async response => {
    apiMock.mockResolvedValue(response);
    await expect(new CurriculumScenariosService().list()).rejects.toThrow('invalid response');
  });
  it('propagates backend errors for display and retry', async () => {
    apiMock.mockRejectedValue(new Error('Scenario service unavailable'));
    await expect(new CurriculumScenariosService().list()).rejects.toThrow('Scenario service unavailable');
  });
});
