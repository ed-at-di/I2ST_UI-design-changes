import { describe, expect, it } from 'vitest';

import {
  exportScenarioFilename,
  firstSource,
  formValue,
  previewFromFormOrScenario,
  selectedList,
  slug,
  sourceLabel,
  sourceReference,
} from './scenario-utils';

describe('scenario utilities', () => {
  it('creates safe, readable filenames and slugs', () => {
    expect(slug('  Leadership / Conduct: Review!  ')).toBe('leadership-conduct-review');
    expect(slug('***', 'untitled')).toBe('untitled');
    expect(exportScenarioFilename({ title: 'A/B report' })).toMatch(/^i2st-scenario-record-a-b-report-\d{8}-\d{6}\.xlsx$/);
  });

  it('resolves source labels and references using explicit values before catalog fallbacks', () => {
    const source = { curriculum_scenario_id: 'row-2', category: 'Conduct', subcategory: 'Conflict', source_page: '17' };
    const rows = [
      { curriculum_scenario_id: 'row-1', category: 'Conduct', subcategory: 'Conflict' },
      source,
    ];

    expect(sourceLabel(source, rows)).toBe('Conduct - Conflict - Scenario 2');
    expect(sourceLabel({ ...source, title: 'Named scenario' }, rows)).toBe('Named scenario');
    expect(sourceReference(source)).toBe('SJT curriculum PDF · row-2 · page 17');
    expect(sourceReference({ reference: '  Official reference  ' })).toBe('Official reference');
  });

  it('finds the selected source across curriculum and assigned scenarios', () => {
    const assigned = { curriculum_scenario_id: 'assigned-1' };
    const catalog = { curriculumScenarios: [{ curriculum_scenario_id: 'template-1' }], assignedScenarios: [assigned] };

    expect(firstSource(catalog as never, { curriculumScenarioId: 'assigned-1' } as never)).toBe(assigned);
    expect(firstSource(catalog as never, { curriculumScenarioId: '' } as never)).toBeNull();
  });

  it('uses custom Other values while preserving meaningful selections', () => {
    expect(formValue({ role: 'Other', roleOther: 'Mediator' }, 'role', 'roleOther')).toBe('Mediator');
    expect(selectedList(['Conflict', 'Other'], 'Escalation risk')).toEqual(['Conflict', 'Escalation risk']);
  });

  it('builds a preview from scenario content while retaining selected form context', () => {
    const form = {
      competencyFocuses: ['Communication'],
      scenarioFactors: ['Other'],
      otherFactor: 'Power imbalance',
      scenarioComplexities: [],
      otherComplexity: '',
      sourceScenarioMode: 'manual',
      personaStyle: 'Calm',
      personaStyleOther: '',
      personaEmotionalState: 'Concerned',
      personaEmotionalStateOther: '',
      personaTrustLevel: 'Guarded',
      personaTrustLevelOther: '',
      personaCommunicationStyle: 'Direct',
      personaCommunicationStyleOther: '',
      personaPrimaryConcern: 'Retaliation',
      personaPrimaryConcernOther: '',
      personaNotes: '',
      chatbotBehaviorNotes: '',
      otherDetails: 'Interview in private',
      chatbotRole: 'Supervisor',
      chatbotRoleOther: '',
    };
    const preview = previewFromFormOrScenario({
      title: 'Workplace concern',
      role: 'Supervisor',
      persona: { style: 'Calm' },
      authoring: {
        payload: { sourceScenarioMode: 'manual' },
        sourceContext: { scenario: { title: 'Source report', scenario_text: 'A reported incident', reference: 'Case 12' } },
      },
    }, form as never, null);

    expect(preview).toMatchObject({
      chatbotRole: 'Supervisor',
      scenarioTitle: 'Workplace concern',
      scenarioFactors: 'Power imbalance',
      otherDetails: 'Interview in private',
      sourceScenario: 'Source report\nA reported incident\nCase 12',
    });
    expect(preview.personaDetails).toContain('Style: Calm');
    expect(preview.personaDetails).toContain('Emotional start: Concerned');
  });
});