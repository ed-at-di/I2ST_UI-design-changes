import '@angular/compiler';

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api', () => ({ api: vi.fn() }));

import { api } from '../api';
import { CreatedScenarioRecord } from '../models';
import { CreatedScenariosService } from './created-scenarios.service';

const apiMock = vi.mocked(api);
const record = (overrides: Partial<CreatedScenarioRecord> = {}): CreatedScenarioRecord => ({
  id: 'saved-1',
  createdAt: '2026-08-31T00:00:00Z',
  preview: {},
  ratingSystem: null,
  scenario: {},
  ...overrides,
} as CreatedScenarioRecord);

describe('CreatedScenariosService', () => {
  beforeEach(() => {
    apiMock.mockReset();
  });

  it('lists saved non-curriculum scenarios and defaults missing data to an empty list', async () => {
    const service = new CreatedScenariosService();
    apiMock.mockResolvedValueOnce({ data: [record()] });

    await expect(service.list()).resolves.toEqual([record()]);
    expect(apiMock).toHaveBeenCalledWith('/scenarios/source/non-curriculum');

    apiMock.mockResolvedValueOnce({});
    await expect(service.list()).resolves.toEqual([]);
  });

  it('sends create and encoded update requests with serialized records', async () => {
    const service = new CreatedScenariosService();
    const draft = { preview: { scenarioTitle: 'Planning conversation' }, ratingSystem: null, scenario: {} } as never;
    apiMock.mockResolvedValue(record());

    await service.create(draft);
    await service.update('saved / 1', draft);

    expect(apiMock).toHaveBeenNthCalledWith(1, '/created-scenarios', {
      method: 'POST',
      body: JSON.stringify(draft),
    });
    expect(apiMock).toHaveBeenNthCalledWith(2, '/created-scenarios/saved%20%2F%201', {
      method: 'PUT',
      body: JSON.stringify(draft),
    });
  });

  it('returns accepted saved scenarios with their durable database IDs', async () => {
    const service = new CreatedScenariosService();
    const saved = record({
      scenario_id: 'database-42',
      scenario: {
        caseBible: {},
        caseBibleValidation: { validation_status: 'accepted' },
      },
    });

    await expect(service.resolveLaunchScenario(saved)).resolves.toMatchObject({
      scenario_id: 'database-42',
      scenarioId: 'database-42',
      savedScenarioId: 'database-42',
      caseBible: {},
    });
    expect(apiMock).not.toHaveBeenCalled();
  });

  it('regenerates legacy saved scenarios from nested authoring inputs', async () => {
    const service = new CreatedScenariosService();
    const payload = {
      title: 'Planning conversation',
      stages: [{ id: 'witness-stage', chatbotRole: 'Witness' }],
    };
    const saved = record({
      scenario_id: 'database-42',
      scenario: { authoring: { authoring: payload } },
    });
    apiMock.mockResolvedValueOnce({
      caseBible: {},
      caseBibleValidation: { validation_status: 'accepted' },
    });

    const launchScenario = await service.resolveLaunchScenario(saved);

    expect(apiMock).toHaveBeenCalledWith('/scenarios/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    expect(launchScenario).toMatchObject({
      scenario_id: 'database-42',
      scenarioId: 'database-42',
      v5Stages: [{ id: 'witness-stage', roleKey: 'witness', roleLabel: 'Witness' }],
    });
  });

  it('authors a Case Bible from the saved scenario when no authoring payload exists', async () => {
    const service = new CreatedScenariosService();
    const savedScenario = {
      title: 'Planning conversation',
      role: 'Witness',
      summary: 'A witness describes a difficult planning meeting.',
      public_facts: ['The planning meeting took place last week.'],
      persona: { style: 'Reserved', emotional_state: 'Concerned' },
    };
    const saved = record({
      scenario_id: 'database-legacy-42',
      preview: { chatbotRole: 'Witness' } as CreatedScenarioRecord['preview'],
      scenario: savedScenario,
    });
    apiMock.mockResolvedValueOnce({
      caseBible: { source_truth: { incident: 'Accepted saved scenario' } },
      caseBibleValidation: { validation_status: 'accepted' },
      role: 'Witness',
      persona: savedScenario.persona,
    });

    const launchScenario = await service.resolveLaunchScenario(saved);

    expect(apiMock).toHaveBeenCalledWith('/scenarios/generate', {
      method: 'POST',
      body: JSON.stringify({
        scenario: {
          ...savedScenario,
          scenario_id: 'database-legacy-42',
          scenarioId: 'database-legacy-42',
          savedScenarioId: 'database-legacy-42',
        },
      }),
    });
    expect(launchScenario).toMatchObject({
      scenario_id: 'database-legacy-42',
      caseBibleValidation: { validation_status: 'accepted' },
      v5Stages: [{ id: 'saved-witness', roleKey: 'witness', roleLabel: 'Witness', persona: savedScenario.persona }],
      rolePersonas: { witness: savedScenario.persona },
    });
  });

  it('rejects saved records that do not have a database scenario ID', async () => {
    const service = new CreatedScenariosService();

    await expect(service.resolveLaunchScenario(record())).rejects.toThrow(
      'This scenario is missing its database scenario ID and cannot be launched.',
    );
    expect(apiMock).not.toHaveBeenCalled();
  });

  it('deletes using the authenticated API and verifies the returned identity', async () => {
    const service = new CreatedScenariosService();
    apiMock.mockResolvedValueOnce({ scenarioId: 'saved / 1', sessionIds: ['attempt'], caseIds: ['case'] });
    await expect(service.deleteCall('saved / 1')).resolves.toEqual({
      scenarioId: 'saved / 1', sessionIds: ['attempt'], caseIds: ['case'],
    });
    expect(apiMock).toHaveBeenCalledWith('/created-scenarios/saved%20%2F%201', { method: 'DELETE' });
    apiMock.mockResolvedValueOnce({ scenarioId: 'different', sessionIds: [], caseIds: [] });
    await expect(service.deleteCall('saved')).rejects.toThrow('invalid call deletion confirmation');
  });
});