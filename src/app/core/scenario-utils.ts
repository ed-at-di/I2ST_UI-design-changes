import { COMPETENCY_OPTIONS } from './constants';
import { AnyRecord, Catalog, CurriculumScenarioRow, FormState, ScenarioPreview } from './models';
import { scenarioDomainView } from './scenario-domain';

export function formatLatency(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '';
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function clean(value: unknown): string {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

export function slug(value: unknown, fallback = 'scenario'): string {
  const out = clean(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return out || fallback;
}

export function timestampForFilename(date: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('');
}

export function exportScenarioFilename(scenario: AnyRecord): string {
  const titleSlug = slug(scenario['title']).slice(0, 72).replace(/-+$/g, '') || 'scenario';
  return `i2st-scenario-record-${titleSlug}-${timestampForFilename()}.xlsx`;
}

export function arrayToggle(values: string[], value: string): string[] {
  return values.includes(value) ? values.filter((item) => item !== value) : [...values, value];
}

export function selectedCompetencies(form: FormState): string[] {
  return Array.isArray(form.competencyFocuses) ? form.competencyFocuses : form.competencyFocus ? [form.competencyFocus] : [];
}

export function competencyDetails(titles: string[]): string[] {
  const out: string[] = [];
  titles.forEach((title) => {
    const option = COMPETENCY_OPTIONS.find((item) => item.title === title);
    (option?.details || []).forEach((detail) => {
      if (!out.includes(detail)) out.push(detail);
    });
  });
  return out;
}

export function sourceReference(source: AnyRecord | null | undefined): string {
  if (!source) return '';
  const reference = clean(source['reference']);
  if (reference) return reference;
  return ['SJT curriculum PDF', source['curriculum_scenario_id'], source['source_page'] ? `page ${source['source_page']}` : '']
    .filter(Boolean)
    .join(' · ');
}

export function sourceLabel(source: AnyRecord | null | undefined, rows: AnyRecord[]): string {
  if (!source) return '';
  const explicitLabel = clean(source['label']);
  if (explicitLabel) return explicitLabel;
  const scenarioRecord = source['scenario'] as AnyRecord | undefined;
  const preview = source['preview'] as AnyRecord | undefined;
  const explicitTitle = clean(source['title']) || clean(scenarioRecord?.['title']) || clean(preview?.['scenarioTitle']);
  if (explicitTitle) return explicitTitle;
  const category = clean(source['category'] || 'Source scenario');
  const subcategory = clean(source['subcategory'] || category);
  const sameType = rows.filter((item) => clean(item['category']) === clean(source['category']) && clean(item['subcategory']) === clean(source['subcategory']));
  const index = sameType.findIndex((item) => item['curriculum_scenario_id'] === source['curriculum_scenario_id']);
  const scenarioNumber = index >= 0 ? index + 1 : source['item_number'] || '';
  return `${category} - ${subcategory} - Scenario ${scenarioNumber}`.trim();
}

export function firstSource(catalog: Catalog, form: FormState): CurriculumScenarioRow | null {
  const curriculumRows = catalog.curriculumScenarios || [];
  const assignedRows = catalog.assignedScenarios || [];
  const mergedRows = [...curriculumRows, ...assignedRows];
  if (!clean(form.curriculumScenarioId)) return null;
  return mergedRows.find((item) => item.curriculum_scenario_id === form.curriculumScenarioId) || null;
}

export function formValue<T extends AnyRecord>(form: T, key: keyof T, otherKey?: keyof T): string {
  const value = clean(form[key]);
  if (value === 'Other' && otherKey) return clean(form[otherKey]) || (key === 'personaStyle' ? 'Other' : '');
  return value;
}

export function selectedList(values: string[], otherValue?: string): string[] {
  return values.map((item) => (item === 'Other' && otherValue ? otherValue : item)).filter(Boolean);
}

export function previewFromFormOrScenario(scenario: AnyRecord | null, form: FormState, source: AnyRecord | null): ScenarioPreview {
  if (!scenario) {
    return {
      chatbotRole: '',
      competencyFocus: '',
      scenarioFactors: '',
      scenarioComplexities: '',
      sourceScenario: '',
      avatarName: '',
      personaDetails: '',
      otherDetails: '',
      scenarioTitle: '',
      scenarioSummary: '',
      inContextPersonaSummary: '',
      operatingContext: '',
      serviceBranch: '',
      setting: '',
      workActivity: '',
      deadline: '',
      organization: '',
      organizationalUnit: '',
      institutionalProcess: '',
      participants: [],
      terminology: [],
    };
  }
  const competencies = selectedCompetencies(form);
  const factorList = selectedList(form.scenarioFactors, form.otherFactor);
  const complexityList = selectedList(form.scenarioComplexities, form.otherComplexity);
  const authoring = scenario['authoring'] || {};
  const persona = scenario['persona'] || {};
  const domain = scenarioDomainView(scenario);
  const sourceMode = authoring.payload?.sourceScenarioMode || form.sourceScenarioMode;
  const authoredSource = sourceMode === 'manual' ? authoring.sourceContext?.scenario : null;
  const previewSource = authoredSource && Object.keys(authoredSource).length ? authoredSource : null;
  const sourceText = previewSource
    ? [sourceLabel(previewSource, []), clean(previewSource.scenario_text), authoring.sourceContext?.reference || sourceReference(previewSource)].filter(Boolean).join('\n')
    : '';
  const personaDetails = [
    `Style: ${persona.style || formValue(form, 'personaStyle', 'personaStyleOther')}`,
    `Emotional start: ${persona.emotional_state || formValue(form, 'personaEmotionalState', 'personaEmotionalStateOther')}`,
    `Trust level: ${persona.trust_level || formValue(form, 'personaTrustLevel', 'personaTrustLevelOther')}`,
    `Communication: ${persona.communication_style || formValue(form, 'personaCommunicationStyle', 'personaCommunicationStyleOther')}`,
    `Primary concern: ${persona.primary_concern || formValue(form, 'personaPrimaryConcern', 'personaPrimaryConcernOther')}`,
    persona.notes || form.personaNotes ? `Persona notes: ${persona.notes || form.personaNotes}` : '',
    persona.behavior_notes || form.chatbotBehaviorNotes ? `Behavior notes: ${persona.behavior_notes || form.chatbotBehaviorNotes}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  const inContextPersonaSummary =
    authoring.inContextPersonaSummary ||
    [
      scenario['role'],
      persona.style || formValue(form, 'personaStyle', 'personaStyleOther'),
      persona.emotional_state || formValue(form, 'personaEmotionalState', 'personaEmotionalStateOther'),
      persona.trust_level || formValue(form, 'personaTrustLevel', 'personaTrustLevelOther'),
      persona.communication_style || formValue(form, 'personaCommunicationStyle', 'personaCommunicationStyleOther'),
      persona.primary_concern || formValue(form, 'personaPrimaryConcern', 'personaPrimaryConcernOther'),
    ]
      .filter(Boolean)
      .join(' / ');

  return {
    chatbotRole: scenario['role'] || formValue(form, 'chatbotRole', 'chatbotRoleOther'),
    competencyFocus: `${competencies.join(', ') || 'None'}\n(${competencyDetails(competencies).join(', ') || 'No details'})`,
    scenarioFactors: factorList.join(', ') || 'None',
    scenarioComplexities: complexityList.join(', ') || 'None',
    sourceScenario: sourceText,
    avatarName: scenario['avatar_name'] || 'Avatar',
    personaDetails,
    otherDetails: form.otherDetails || 'None',
    scenarioTitle: scenario['title'] || `${formValue(form, 'chatbotRole', 'chatbotRoleOther')}: Workplace Concern`,
    scenarioSummary:
      scenario['summary'] ||
      [
        clean(source?.['scenario_text']),
        `Role: ${formValue(form, 'chatbotRole', 'chatbotRoleOther')}.`,
        `Training focus: ${competencies.join(', ') || 'workplace conversation'}.`,
        form.scenarioSetting ? `Setting: ${form.scenarioSetting}.` : '',
        form.scenarioBackground ? `Background: ${form.scenarioBackground}.` : '',
        form.scenarioTrigger ? `Trigger: ${form.scenarioTrigger}.` : '',
        form.scenarioChallenge ? `Challenge: ${form.scenarioChallenge}.` : '',
        `Factors: ${factorList.join(', ') || 'not specified'}.`,
        `Complexities: ${complexityList.join(', ') || 'none selected'}.`,
        form.otherDetails,
      ]
        .filter(Boolean)
        .join(' '),
    inContextPersonaSummary,
    operatingContext: domain.operatingContext,
    serviceBranch: domain.serviceBranch,
    setting: domain.setting,
    settingIsSelected: sourceMode !== 'manual',
    workActivity: domain.workActivity,
    deadline: domain.operationalNeed,
    organization: domain.organization,
    organizationalUnit: domain.organizationalUnit,
    institutionalProcess: domain.institutionalProcess,
    participants: domain.participants,
    terminology: domain.terminology,
  };
}
