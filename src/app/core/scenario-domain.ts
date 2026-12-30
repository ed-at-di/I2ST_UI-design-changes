type JsonRecord = Record<string, unknown>;

export interface ParticipantIntakeView {
  serviceBranch: string;
  unit: string;
  location: string;
  dutyStatus: string;
  sex: string;
  sexOrigin: string;
  nameTableSex: boolean;
  raceEthnicity: string;
  email: string;
  phone: string;
  syntheticEmail: boolean;
  syntheticPhone: boolean;
  syntheticName?: boolean;
  syntheticDutyStatus?: boolean;
}

export interface ScenarioParticipantIdentityView {
  role: string;
  displayName: string;
  sourceDescription?: string;
  sourceOrigin?: string;
  rankTitle: string;
  payGrade: string;
  personnelCategory: string;
  dutyPosition: string;
  position: string;
  trainingOrigins?: Record<string, string>;
  intake?: ParticipantIntakeView;
}

export interface ScenarioDomainView {
  profileId: string;
  operatingContext: string;
  serviceBranch: string;
  organization: string;
  organizationalUnit: string;
  setting: string;
  workActivity: string;
  institutionalProcess: string;
  operationalNeed: string;
  knowledgeVersion: string;
  participants: ScenarioParticipantIdentityView[];
  terminology: string[];
}

function record(value: unknown): JsonRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : {};
}

function value(...candidates: unknown[]): string {
  for (const candidate of candidates) {
    const cleaned = String(candidate || '').replace(/\s+/g, ' ').trim();
    if (cleaned) return cleaned;
  }
  return '';
}

const MILITARY_KNOWLEDGE_V2_PROFILES = new Set(['military-army', 'military-navy']);
const SCENARIO_KNOWLEDGE_CATALOG_PROFILES = new Set([
  'general-workplace',
  'military-service',
  'va-civilian',
  'military-army',
  'military-navy',
  'military-marine-corps',
  'military-air-force',
  'military-space-force',
  'military-coast-guard',
]);

export function supportsMilitaryKnowledgeV2(profileId: unknown): boolean {
  return MILITARY_KNOWLEDGE_V2_PROFILES.has(value(profileId));
}

export function supportsScenarioKnowledgeCatalog(profileId: unknown): boolean {
  return SCENARIO_KNOWLEDGE_CATALOG_PROFILES.has(value(profileId));
}

/**
 * Projects the shareable operating context returned by v5. This is the single
 * UI boundary for review and export; role-private Case Bible memory stays in v5.
 */
export function scenarioDomainView(scenarioValue: unknown): ScenarioDomainView {
  const scenario = record(scenarioValue);
  const authoring = record(scenario['authoring']);
  const payload = record(authoring['payload']);
  const preview = record(scenario['preview']);
  const profile = Object.keys(record(scenario['domainProfile'])).length
    ? record(scenario['domainProfile'])
    : record(payload['domainProfile']);
  const context = Object.keys(record(scenario['domainContext'])).length
    ? record(scenario['domainContext'])
    : record(payload['domainContext']);
  const participantPositions = { ...record(context['participant_positions']), ...record(preview['participantPositions']) };
  const participantIdentities = record(context['participant_identities']);
  const previewIdentities = record(preview['participantIdentities']);
  const analysis = record(scenario['sourceAnalysis']);
  const sourcePeople: JsonRecord[] = Array.isArray(analysis['people']) ? analysis['people'].map(record) : [];
  const participants = ['complainant', 'witness', 'subject']
    .map((role) => {
      const identity = { ...record(participantIdentities[role]), ...record(previewIdentities[role]) };
      const sourcePerson = sourcePeople.find(person => person['role'] === role);
      const sourceSex = Array.isArray(sourcePerson?.['facts']) && sourcePerson['facts'].some((fact) =>
        record(fact)['field'] === 'sex');
      return {
        role: role.charAt(0).toUpperCase() + role.slice(1),
        displayName: value(identity['display_name']),
        sourceDescription: value(sourcePerson?.['description']),
        sourceOrigin: value(sourcePerson?.['origin']),
        rankTitle: value(identity['rank_title']),
        payGrade: value(identity['pay_grade']),
        personnelCategory: value(identity['personnel_category']),
        dutyPosition: value(identity['duty_position']),
        position: value(participantPositions[role]),
        trainingOrigins: Object.fromEntries(Object.entries(record(identity['training_origins']))
          .filter(([, origin]) => typeof origin === 'string')) as Record<string, string>,
        intake: {
          serviceBranch: value(identity['service_branch'], preview['serviceBranch'], context['service_branch'], profile['service_branch']),
          unit: value(identity['unit'], preview['organizationalUnit'], context['organizational_unit'], context['organization']),
          location: value(identity['location'], preview['setting'], context['setting']),
          dutyStatus: value(identity['duty_status']),
          sex: value(identity['sex']),
          sexOrigin: sourceSex ? 'source-stated' : value(identity['sex_origin'], record(identity['training_origins'])['sex']),
          nameTableSex: identity['sex_origin'] === 'name-table-default',
          raceEthnicity: value(identity['race_ethnicity']),
          email: value(identity['email']),
          phone: value(identity['phone']),
          syntheticEmail: identity['email_origin'] === 'synthetic-training',
          syntheticPhone: identity['phone_origin'] === 'synthetic-training',
          syntheticName: identity['display_name_origin'] === 'synthetic-training',
          syntheticDutyStatus: identity['duty_status_origin'] === 'synthetic-training',
        },
      };
    })
    .filter((participant) => participant.displayName || participant.rankTitle || participant.payGrade || participant.dutyPosition || participant.position
      || (Array.isArray(scenario['participantRoles']) && scenario['participantRoles'].includes(participant.role.toLowerCase())));
  const terminology = Array.isArray(context['terminology'])
    ? context['terminology'].map((item) => value(item)).filter(Boolean)
    : [];

  return {
    profileId: value(profile['id'], context['profile_id'], payload['domainProfileId']),
    operatingContext: value(preview['operatingContext'], profile['label'], context['profile_label']),
    serviceBranch: value(preview['serviceBranch'], context['service_branch'], profile['service_branch']),
    organization: value(preview['organization'], context['organization']),
    organizationalUnit: value(preview['organizationalUnit'], context['organizational_unit']),
    setting: value(preview['setting'], context['setting']),
    workActivity: value(preview['workActivity'], context['work_activity']),
    institutionalProcess: value(preview['institutionalProcess'], context['institutional_process']),
    operationalNeed: value(preview['deadline']),
    knowledgeVersion: value(profile['knowledge_version']),
    participants,
    terminology,
  };
}
