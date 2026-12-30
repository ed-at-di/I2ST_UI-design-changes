import { Injectable } from '@angular/core';

import { api } from '../api';
import { AnyRecord, CreatedScenarioRecord, DeletedCall, ScenarioStage } from '../models';
import { assertAcceptedV5Scenario, v5RoleKey, withV5StageContract } from '../chat/v5-case-contract';

function isRecord(value: unknown): value is AnyRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stageArrayFromPayload(payload: AnyRecord): ScenarioStage[] {
  return Array.isArray(payload['stages']) ? payload['stages'] as ScenarioStage[] : [];
}

function withSavedStageContract(
  generatedScenario: AnyRecord,
  savedScenario: AnyRecord,
  record: CreatedScenarioRecord,
): AnyRecord {
  const savedStages = Array.isArray(savedScenario['v5Stages'])
    ? savedScenario['v5Stages']
    : Array.isArray(generatedScenario['v5Stages'])
      ? generatedScenario['v5Stages']
      : [];
  const savedAuthoring = isRecord(savedScenario['authoring']) ? savedScenario['authoring'] : {};
  const generatedRolePersonas = isRecord(generatedScenario['rolePersonas']) ? generatedScenario['rolePersonas'] : {};
  const savedRolePersonas = isRecord(savedScenario['rolePersonas']) ? savedScenario['rolePersonas'] : {};
  const authoringRolePersonas = isRecord(savedAuthoring['rolePersonas']) ? savedAuthoring['rolePersonas'] : {};
  const multiLevel = isRecord(savedScenario['multiLevel']) ? savedScenario['multiLevel'] : {};
  const multiLevelRolePersonas = isRecord(multiLevel['rolePersonas']) ? multiLevel['rolePersonas'] : {};
  const rolePersonas = {
    ...generatedRolePersonas,
    ...multiLevelRolePersonas,
    ...authoringRolePersonas,
    ...savedRolePersonas,
  };

  if (savedStages.length) return { ...generatedScenario, v5Stages: savedStages, rolePersonas };

  const roleLabel = String(record.preview?.chatbotRole || savedScenario['role'] || generatedScenario['role'] || '').trim();
  const roleKey = v5RoleKey(roleLabel);
  if (!roleKey) {
    throw new Error('This assigned scenario does not have a supported saved interview role.');
  }
  const persona = isRecord(rolePersonas[roleKey])
    ? rolePersonas[roleKey]
    : isRecord(savedScenario['persona'])
      ? savedScenario['persona']
      : isRecord(generatedScenario['persona'])
        ? generatedScenario['persona']
        : null;
  if (!persona) throw new Error('This assigned scenario is missing its saved interview persona.');

  const stage = { id: `saved-${roleKey}`, roleKey, roleLabel, persona };
  return {
    ...generatedScenario,
    v5Stages: [stage],
    rolePersonas: { ...rolePersonas, [roleKey]: persona },
  };
}

/**
 * Persists completed ("Live Chat") scenarios via the chatbot backend's
 * `/chatbot/created-scenarios` getter/setter API so they can be listed on
 * the home page across sessions.
 */
@Injectable({ providedIn: 'root' })
export class CreatedScenariosService {
  async list(): Promise<CreatedScenarioRecord[]> {
    const response = await api('/scenarios/source/non-curriculum');
    return (response['data'] as CreatedScenarioRecord[]) || [];
  }

  async create(record: Omit<CreatedScenarioRecord, 'id' | 'createdAt'>): Promise<CreatedScenarioRecord> {
    return (await api('/created-scenarios', {
      method: 'POST',
      body: JSON.stringify(record),
    })) as CreatedScenarioRecord;
  }

  async update(id: string, record: Omit<CreatedScenarioRecord, 'id' | 'createdAt'>): Promise<CreatedScenarioRecord> {
    return (await api(`/created-scenarios/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(record),
    })) as CreatedScenarioRecord;
  }

  async deleteCall(id: string): Promise<DeletedCall> {
    const result = await api(`/created-scenarios/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (result['scenarioId'] !== id || !Array.isArray(result['sessionIds']) || !Array.isArray(result['caseIds'])
      || !result['sessionIds'].every((value: unknown) => typeof value === 'string')
      || !result['caseIds'].every((value: unknown) => typeof value === 'string')) {
      throw new Error('The server returned an invalid call deletion confirmation. Refresh the list before retrying.');
    }
    return { scenarioId: id, sessionIds: result['sessionIds'], caseIds: result['caseIds'] };
  }

  async resolveLaunchScenario(record: CreatedScenarioRecord): Promise<AnyRecord> {
    const databaseScenarioId = String(record.scenario_id || '').trim();
    if (!databaseScenarioId) {
      throw new Error('This scenario is missing its database scenario ID and cannot be launched.');
    }
    const sourceScenario = isRecord(record?.scenario) ? record.scenario : {};
    const scenario: AnyRecord = {
      ...sourceScenario,
      scenario_id: databaseScenarioId,
      scenarioId: databaseScenarioId,
      savedScenarioId: databaseScenarioId,
    };

    try {
      assertAcceptedV5Scenario(scenario);
      return scenario;
    } catch {
      // Saved records often omit full case-bible material for storage size.
      // Re-generate from authoring payload before starting durable v5 chat.
    }

    const authoring = isRecord(scenario['authoring']) ? scenario['authoring'] : {};
    const nestedAuthoring = isRecord(authoring['authoring']) ? authoring['authoring'] : null;
    const payload = isRecord(authoring['payload']) ? authoring['payload'] : nestedAuthoring;
    const generationPayload = payload ? payload : { scenario };
    const generated = await api('/scenarios/generate', {
      method: 'POST',
      body: JSON.stringify(generationPayload),
    });
    const generatedScenario = {
      ...generated,
      scenario_id: databaseScenarioId,
      scenarioId: databaseScenarioId,
      savedScenarioId: databaseScenarioId,
    };
    const stages = stageArrayFromPayload(payload || {});
    const stagedScenario = stages.length
      ? withV5StageContract(generatedScenario, stages)
      : withSavedStageContract(generatedScenario, scenario, record);
    const launchScenario = stagedScenario;
    assertAcceptedV5Scenario(launchScenario);
    return launchScenario;
  }
}
