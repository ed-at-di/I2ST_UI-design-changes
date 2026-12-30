import { describe, expect, it } from 'vitest';

import { firstV5SessionPayload, nextV5SessionPayload } from './v5-case-contract';

const stages = [
  { id: 'stage-1', roleKey: 'complainant', roleLabel: 'Complainant', persona: { style: 'Reserved' } },
  { id: 'stage-2', roleKey: 'subject', roleLabel: 'Alleged offender', persona: { style: 'Guarded' } },
] as const;

describe('v5 prepared-case session handoff', () => {
  it('starts the first role from the exact prepared packet with expansion disabled', () => {
    const scenario = {
      scenario_id: 'prepared-case-1', title: 'Accepted case', caseBible: { source_truth: { incident: 'fixed' } },
      v5Stages: stages, rolePersonas: { complainant: stages[0].persona, subject: stages[1].persona },
    };

    expect(firstV5SessionPayload(scenario)).toEqual({
      scenario,
      caseLifecycleRole: 'complainant',
      caseLifecycleStageId: 'stage-1',
      rolePersonas: scenario.rolePersonas,
      persistCaseLifecycle: true,
      scenarioExpansion: 'off',
    });
  });

  it('starts a later role from the same case id without sending the scenario for re-authoring', () => {
    const rolePersonas = { complainant: stages[0].persona, subject: stages[1].persona };

    expect(nextV5SessionPayload('case-lifecycle-1', stages[1], rolePersonas)).toEqual({
      caseId: 'case-lifecycle-1',
      caseLifecycleRole: 'subject',
      caseLifecycleStageId: 'stage-2',
      rolePersona: stages[1].persona,
      rolePersonas,
      persistCaseLifecycle: true,
      scenarioExpansion: 'off',
    });
  });
});
