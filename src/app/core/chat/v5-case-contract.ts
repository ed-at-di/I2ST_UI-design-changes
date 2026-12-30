import type { AnyRecord, ScenarioStage } from '../models';

export type V5RoleKey = 'complainant' | 'witness' | 'subject';

export interface V5StageContract {
  id: string;
  roleKey: V5RoleKey;
  roleLabel: string;
  persona: AnyRecord;
}

const ROLE_ALIASES: Record<string, V5RoleKey> = {
  complainant: 'complainant',
  'reporting-party': 'complainant',
  'person-raising-concern': 'complainant',
  witness: 'witness',
  collateral: 'witness',
  observer: 'witness',
  subject: 'subject',
  respondent: 'subject',
  'direct-manager': 'subject',
  'complained-about': 'subject',
  'person-complaint-is-about': 'subject',
  'person-the-complaint-is-about': 'subject',
};

function clean(value: unknown): string {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function normalizedLabel(value: unknown): string {
  return clean(value).toLowerCase().replace(/[_\s]+/g, '-').replace(/-+/g, '-');
}

function isRecord(value: unknown): value is AnyRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stageValue(stage: ScenarioStage, key: keyof ScenarioStage, otherKey?: keyof ScenarioStage): string {
  const value = clean(stage[key]);
  return value === 'Other' && otherKey ? clean(stage[otherKey]) || (key === 'personaStyle' ? 'Other' : '') : value;
}

export function v5RoleKey(value: unknown): V5RoleKey | '' {
  const normalized = normalizedLabel(value);
  if (ROLE_ALIASES[normalized]) return ROLE_ALIASES[normalized];
  for (const [alias, roleKey] of Object.entries(ROLE_ALIASES)) {
    if (normalized.startsWith(`${alias}-`)) return roleKey;
  }
  return '';
}

export function buildV5Stages(stages: ScenarioStage[]): V5StageContract[] {
  if (!Array.isArray(stages) || !stages.length) {
    throw new Error('At least one chatbot stage is required before preparing a v5 case.');
  }
  const seen = new Set<V5RoleKey>();
  return stages.map((stage, index) => {
    const roleLabel = stageValue(stage, 'chatbotRole', 'chatbotRoleOther');
    const roleKey = v5RoleKey(roleLabel);
    if (!roleKey) {
      throw new Error(`Stage ${index + 1} uses a role that is not supported by the v5 shared-case lifecycle.`);
    }
    if (seen.has(roleKey)) {
      throw new Error(`The ${roleLabel} role is selected more than once. Each v5 case role must be unique.`);
    }
    seen.add(roleKey);
    return {
      id: clean(stage.id) || `stage-${index + 1}`,
      roleKey,
      roleLabel,
      persona: {
        key: `${roleKey}-persona`,
        style: stageValue(stage, 'personaStyle', 'personaStyleOther'),
        emotional_state: stageValue(stage, 'personaEmotionalState', 'personaEmotionalStateOther'),
        trust_level: stageValue(stage, 'personaTrustLevel', 'personaTrustLevelOther'),
        communication_style: stageValue(stage, 'personaCommunicationStyle', 'personaCommunicationStyleOther'),
        primary_concern: stageValue(stage, 'personaPrimaryConcern', 'personaPrimaryConcernOther'),
        notes: [clean(stage.personaNotes), clean(stage.chatbotBehaviorNotes)].filter(Boolean).join(' '),
      },
    };
  });
}

export function withV5StageContract(scenario: AnyRecord, stages: ScenarioStage[]): AnyRecord {
  const v5Stages = buildV5Stages(stages);
  const rolePersonas = Object.fromEntries(v5Stages.map((stage) => [stage.roleKey, stage.persona]));
  return {
    ...scenario,
    rolePersonas,
    v5Stages,
    authoring: {
      ...(isRecord(scenario['authoring']) ? scenario['authoring'] : {}),
      rolePersonas,
    },
    multiLevel: {
      ...(isRecord(scenario['multiLevel']) ? scenario['multiLevel'] : {}),
      rolePersonas,
    },
  };
}

function validationFromScenario(scenario: AnyRecord): AnyRecord {
  const authoring = isRecord(scenario['authoring']) ? scenario['authoring'] : {};
  return isRecord(scenario['caseBibleValidation'])
    ? scenario['caseBibleValidation']
    : isRecord(authoring['caseBibleValidation'])
      ? authoring['caseBibleValidation']
      : {};
}

function validationIssueText(value: unknown): string {
  const raw = isRecord(value)
    ? value['message'] || value['issue'] || value['detail'] || value['code']
    : value;
  const normalized = clean(raw);
  return normalized.length > 180 ? `${normalized.slice(0, 177)}...` : normalized;
}

export function assertAcceptedV5Scenario(scenario: AnyRecord): void {
  const validation = validationFromScenario(scenario);
  if (clean(validation['validation_status']).toLowerCase() !== 'accepted' || !isRecord(scenario['caseBible'])) {
    const issues = Array.isArray(validation['issues']) ? validation['issues'] : [];
    const details = issues.map(validationIssueText).filter(Boolean).slice(0, 3);
    const remaining = Math.max(issues.length - details.length, 0);
    const detailSuffix = details.length
      ? `: ${details.join('; ')}${remaining ? ` (+${remaining} more)` : ''}`
      : '';
    const suffix = issues.length
      ? ` (${issues.length} preparation checks need attention${detailSuffix})`
      : '';
    throw new Error(`v5 case preparation was not accepted${suffix}. The sparse scenario was not used.`);
  }
}

export function v5StagesFromScenario(scenario: AnyRecord): V5StageContract[] {
  return Array.isArray(scenario['v5Stages']) ? scenario['v5Stages'] as V5StageContract[] : [];
}

export function caseIdFromV5(result: AnyRecord): string {
  const lifecycle = isRecord(result['case_lifecycle'])
    ? result['case_lifecycle']
    : isRecord(result['caseLifecycle'])
      ? result['caseLifecycle']
      : {};
  const record = isRecord(result['case_lifecycle_record']) ? result['case_lifecycle_record'] : {};
  return clean(result['caseId'] || result['case_id'] || lifecycle['case_id'] || record['case_id']);
}

export function assertReadyV5Session(result: AnyRecord): void {
  if (!clean(result['session_id'])) throw new Error('v5 did not return a session ID.');
  const readiness = isRecord(result['case_readiness'])
    ? result['case_readiness']
    : isRecord(result['caseReadiness'])
      ? result['caseReadiness']
      : {};
  if (readiness['ready'] !== true) throw new Error('v5 did not return a ready shared case.');
  if (!caseIdFromV5(result)) throw new Error('v5 did not return a stable case ID.');
  const packet = isRecord(result['scenario_packet']) ? result['scenario_packet'] : {};
  assertAcceptedV5Scenario(packet);
}

export function firstV5SessionPayload(scenario: AnyRecord): AnyRecord {
  const stages = v5StagesFromScenario(scenario);
  if (!stages.length) throw new Error('The scenario does not contain a v5 stage contract.');
  return {
    scenario,
    caseLifecycleRole: stages[0].roleKey,
    caseLifecycleStageId: stages[0].id,
    rolePersonas: scenario['rolePersonas'] || {},
    persistCaseLifecycle: true,
    scenarioExpansion: 'off',
  };
}

export function nextV5SessionPayload(caseId: string, stage: V5StageContract, rolePersonas: AnyRecord): AnyRecord {
  if (!clean(caseId)) throw new Error('A stable v5 case ID is required before starting the next stage.');
  return {
    caseId: clean(caseId),
    caseLifecycleRole: stage.roleKey,
    caseLifecycleStageId: stage.id,
    rolePersona: stage.persona,
    rolePersonas,
    persistCaseLifecycle: true,
    scenarioExpansion: 'off',
  };
}

export function v5TurnPayload(session: AnyRecord, message: string): AnyRecord {
  const stageId = clean(session['stageId'] || session['stage_id']);
  return {
    message: clean(message),
    caseId: clean(session['caseId'] || session['case_id']),
    caseLifecycleRole: clean(session['roleKey'] || session['role_key']),
    ...(stageId ? { caseLifecycleStageId: stageId } : {}),
    persistCaseLifecycle: true,
  };
}

export function safeScenarioForBrowser(scenario: AnyRecord): AnyRecord {
  const authoring = isRecord(scenario['authoring']) ? scenario['authoring'] : {};
  const nestedAuthoring = isRecord(authoring['authoring']) ? authoring['authoring'] : {};
  const authoringPayload = isRecord(authoring['payload']) ? authoring['payload'] : nestedAuthoring;
  const safeAuthoring = {
    ...(Object.keys(authoringPayload).length ? { payload: authoringPayload } : {}),
    ...(isRecord(authoring['sourceContext']) ? { sourceContext: authoring['sourceContext'] } : {}),
    ...(isRecord(authoring['caseBibleValidation']) ? { caseBibleValidation: authoring['caseBibleValidation'] } : {}),
    ...(authoring['caseBibleAuthoringPipeline'] ? { caseBibleAuthoringPipeline: authoring['caseBibleAuthoringPipeline'] } : {}),
  };
  const keys = [
    'scenario_id', 'id', 'title', 'avatar_name', 'avatarName', 'role', 'summary',
    'opening_line', 'openingLine', 'public_facts', 'publicFacts', 'source', 'category',
    'subcategory', 'persona', 'domainProfile', 'domainContext', 'rolePersonas', 'v5Stages',
    'caseBibleValidation', 'caseBibleAuthoringPipeline', 'preview', 'source_scenario',
    'participantRoles', 'participant_name_contract', 'sourceAnalysis', 'sourceTrainingStatus', 'sourceTrainingIssue',
  ];
  const safe = Object.fromEntries(keys.filter((key) => scenario[key] !== undefined).map((key) => [key, scenario[key]]));
  if (Object.keys(safeAuthoring).length) safe['authoring'] = safeAuthoring;
  return safe;
}
