import type { SceneCatalog, SceneDraft, SceneSelection } from './scenario/scene-selection';
import type { ParticipantIntakeView } from './scenario-domain';

export interface ScenarioStage {
  id: string;
  name: string;
  chatbotRole: string;
  chatbotRoleOther: string;
  chatbotBehaviorNotes: string;
  personaStyle: string;
  personaStyleOther: string;
  personaEmotionalState: string;
  personaEmotionalStateOther: string;
  personaTrustLevel: string;
  personaTrustLevelOther: string;
  personaCommunicationStyle: string;
  personaCommunicationStyleOther: string;
  personaPrimaryConcern: string;
  personaPrimaryConcernOther: string;
  personaNotes: string;
}

export interface EvaluationDecisionPoint {
  cue: string;
  learnerBehavior: string;
  consequence: string;
}

export interface EvaluationSuccessCriterion {
  description: string;
  kpa: string;
}

export interface FormState {
  participantSelections?: Record<string, { sex?: string; raceEthnicity?: string }>;
  participantSelectionOrigins?: Record<string, { sex?: 'manual' | 'randomized'; raceEthnicity?: 'manual' | 'randomized' }>;
  scenarioBuilderVersion?: string;
  sceneSelection?: SceneSelection;
  sceneDraft?: SceneDraft;
  sourceScenarioMode: 'auto' | 'manual';
  sourceSelectionType: 'assigned' | 'template';
  curriculumScenarioId: string;
  ownScenarioId: string;
  templateScenarioId: string;
  domainProfileId: string;
  chatbotRole: string;
  chatbotRoleOther: string;
  competencyFocus: string;
  competencyFocuses: string[];
  performanceObjective: string;
  scenarioFactors: string[];
  scenarioComplexities: string[];
  otherFactor: string;
  otherComplexity: string;
  scenarioSetting: string;
  scenarioBackground: string;
  scenarioTrigger: string;
  scenarioChallenge: string;
  chatbotBehaviorNotes: string;
  otherDetails: string;
  decisionPoints: EvaluationDecisionPoint[];
  successCriteria: EvaluationSuccessCriterion[];
  evidenceMethods: string[];
  evidenceOther: string;
  criticalErrors: string[];
  debriefQuestions: string[];
  stageCount: number;
  stages: ScenarioStage[];
  personaStyle: string;
  personaStyleOther: string;
  personaEmotionalState: string;
  personaEmotionalStateOther: string;
  personaTrustLevel: string;
  personaTrustLevelOther: string;
  personaCommunicationStyle: string;
  personaCommunicationStyleOther: string;
  personaPrimaryConcern: string;
  personaPrimaryConcernOther: string;
  personaNotes: string;
  difficulty: string;
}

// The catalog, scenario, session, and message payloads all originate from a
// dynamic JSON API (chatbot backend). Keeping these loosely typed mirrors the
// original React app's use of plain JS objects for the same data.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyRecord = Record<string, any>;

export interface CurriculumScenarioRow extends AnyRecord {
  curriculum_scenario_id: string;
  category?: string;
  subcategory?: string;
  scenario_text?: string;
  source_page?: string;
  item_number?: string;
}

export interface Catalog {
  scenarioBuilder?: SceneCatalog;
  curriculumScenarios: CurriculumScenarioRow[];
  assignedScenarios?: CurriculumScenarioRow[];
  scenarios: AnyRecord[];
  personas: AnyRecord[];
  domainProfiles?: AnyRecord[];
  counts: Record<string, number>;
}

export interface Health {
  ok: boolean;
  sessions: number;
}

export interface AvatarEmotionState {
  joy?: number;
  trust?: number;
  fear?: number;
  surprise?: number;
  sadness?: number;
  disgust?: number;
  anger?: number;
  anticipation?: number;
}

export interface AvatarEmotionFields {
  emotionState?: AvatarEmotionState;
  dominantEmotion?: keyof AvatarEmotionState | null;
  avatarExpression?: {
    emotion: keyof AvatarEmotionState | null;
    intensity: number;
    reason: 'dominant' | 'held' | 'unsupported' | 'neutral';
    intensityHeld: boolean;
  };
}

export type AvatarRendererAvailability = 'loading' | 'ready' | 'unavailable' | 'error';

export interface AvatarRenderState {
  availability?: AvatarRendererAvailability;
  speaking?: boolean;
  listening?: boolean;
  expression?: string;
  provider?: string;
  message?: string;
}

export interface ChatMessage extends AvatarEmotionFields {
  id?: number;
  role: 'avatar' | 'trainee';
  text: string;
  createdAt?: string;
  latencyMs?: number;
  fallback?: boolean;
  replyNotice?: 'model_refusal' | 'content_filtered' | 'detail_filtered';
  avatarState?: AvatarRenderState;
}

export interface DeletedCall {
  scenarioId: string;
  sessionIds: string[];
  caseIds: string[];
}

export interface SpeechAssignment {
  assignmentId?: number | null;
  gender: 'Male' | 'Female';
  voiceName: string;
}

export interface SpeechAudioPayload {
  audioURL: string;
  gender: 'male' | 'female';
  voice: string;
}

export interface CharacterAppearance {
  gender: 'MALE' | 'FEMALE' | null;
  skinTone: 'LIGHT' | 'DARK' | null;
  eyeColor: 'BROWN' | 'BLUE' | null;
  skinAge: 'YOUNG' | 'OLD' | null;
}

export interface AvatarAttributes extends CharacterAppearance {
  branchRank: string | null;
}

export const UNITY_RENDER_DEFAULTS = {
  gender: 'MALE', branchRank: 'NONE', skinTone: 'LIGHT', eyeColor: 'BROWN', skinAge: 'YOUNG',
} as const;

export function isCharacterAppearance(value: unknown): value is CharacterAppearance {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const appearance = value as Record<string, unknown>;
  return Object.keys(appearance).every(key => ['gender', 'skinTone', 'eyeColor', 'skinAge'].includes(key))
    && (appearance['gender'] === null || appearance['gender'] === 'MALE' || appearance['gender'] === 'FEMALE')
    && (appearance['skinTone'] === null || appearance['skinTone'] === 'LIGHT' || appearance['skinTone'] === 'DARK')
    && (appearance['eyeColor'] === null || appearance['eyeColor'] === 'BROWN' || appearance['eyeColor'] === 'BLUE')
    && (appearance['skinAge'] === null || appearance['skinAge'] === 'YOUNG' || appearance['skinAge'] === 'OLD');
}

export interface AvatarConfiguration {
  version: 1;
  scenarioId: string;
  roleKey: string;
  displayName: string;
  personaKey: string;
  identity: { serviceBranch: string; rankTitle: string; payGrade: string };
  attributes: AvatarAttributes;
  unresolvedAttributes: string[];
  notices: string[];
}

export class AvatarConfigurationError extends Error {
  constructor() {
    super('The session avatar configuration is invalid.');
  }
}

export function readAvatarConfiguration(value: unknown): AvatarConfiguration | undefined {
  if (value === undefined || value === null) return undefined;
  const invalid = () => new AvatarConfigurationError();
  if (typeof value !== 'object') throw invalid();
  const config = value as Record<string, unknown>;
  const raw = config['attributes'];
  const identity = config['identity'];
  if (config['version'] !== 1 || typeof config['scenarioId'] !== 'string'
    || typeof config['roleKey'] !== 'string' || typeof config['displayName'] !== 'string'
    || typeof config['personaKey'] !== 'string'
    || !raw || typeof raw !== 'object' || !identity || typeof identity !== 'object') throw invalid();
  const attrs = raw as Record<string, unknown>;
  const person = identity as Record<string, unknown>;
  const gender = attrs['gender'];
  const branchRank = attrs['branchRank'];
  const skinTone = attrs['skinTone'];
  const eyeColor = attrs['eyeColor'];
  const skinAge = attrs['skinAge'];
  const notices = config['notices'];
  if ((gender !== null && gender !== 'MALE' && gender !== 'FEMALE')
    || (branchRank !== null && (typeof branchRank !== 'string' || !branchRank.trim()))
    || (skinTone !== null && skinTone !== 'LIGHT' && skinTone !== 'DARK')
    || (eyeColor !== null && eyeColor !== 'BROWN' && eyeColor !== 'BLUE')
    || (skinAge !== null && skinAge !== 'YOUNG' && skinAge !== 'OLD')
    || typeof person['serviceBranch'] !== 'string' || typeof person['rankTitle'] !== 'string'
    || typeof person['payGrade'] !== 'string'
    || !Array.isArray(notices) || !notices.every((item): item is string => typeof item === 'string')) throw invalid();
  const attributes: AvatarAttributes = { gender, branchRank, skinTone, eyeColor, skinAge };
  return {
    version: 1, scenarioId: config['scenarioId'], roleKey: config['roleKey'],
    displayName: config['displayName'], personaKey: config['personaKey'],
    identity: { serviceBranch: person['serviceBranch'], rankTitle: person['rankTitle'], payGrade: person['payGrade'] },
    attributes,
    unresolvedAttributes: Object.entries(attributes).filter(([, item]) => item === null).map(([field]) => field),
    notices,
  };
}

export function readSpeechAssignment(value: unknown): SpeechAssignment | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const assignment = value as Record<string, unknown>;
  if (!['Male', 'Female'].includes(String(assignment['gender']))
    || typeof assignment['voiceName'] !== 'string' || !assignment['voiceName'].startsWith('en-US-')) return undefined;
  return { gender: assignment['gender'] as 'Male' | 'Female', voiceName: assignment['voiceName'],
    ...(typeof assignment['assignmentId'] === 'number' ? { assignmentId: assignment['assignmentId'] } : {}) };
}

export interface Session extends AnyRecord, AvatarEmotionFields {
  session_id: string;
  scenario_id: string;
  avatar?: string;
  latency_ms?: number;
  avatarState?: AvatarRenderState;
  caseId?: string;
  roleKey?: string;
  stageIndex?: number;
  stageCount?: number;
  speechAssignment?: SpeechAssignment;
  avatarConfiguration?: AvatarConfiguration;
  savedScenarioId?: string;
}

export interface ImitateUser extends AnyRecord {
  id: string | number;
  username: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  access_level?: string;
  organization_id?: string | number;
  job_title?: string;
  last_login?: string;
  agreed_to_lic?: boolean;
  is_enabled?: boolean;
  classId?: string | number;
  classIds?: (string | number)[];
}

export type I2stRoleKey = 'developer' | 'instructor' | 'trainee' | 'admin';

export interface I2stAuthorization {
  role: I2stRoleKey;
  displayName: string;
  capabilities: string[];
}

export interface AuthoringContext {
  source: 'imitate';
  user: {
    id: string | number;
    username: string;
    organizationId?: string | number;
    classIds: (string | number)[];
  };
  ratingSystem: {
    id: number;
    name: string;
    isActive: boolean;
    isPublished: boolean;
  };
}

export interface ScenarioPreview {
  chatbotRole: string;
  competencyFocus: string;
  scenarioFactors: string;
  scenarioComplexities: string;
  sourceScenario: string;
  avatarName: string;
  personaDetails: string;
  otherDetails: string;
  scenarioTitle: string;
  scenarioSummary: string;
  inContextPersonaSummary: string;
  operatingContext: string;
  serviceBranch: string;
  setting: string;
  settingIsSelected?: boolean;
  workActivity: string;
  deadline: string;
  organization: string;
  organizationalUnit: string;
  institutionalProcess: string;
  participants: Array<{
    role: string;
    displayName: string;
    sourceDescription?: string;
    sourceOrigin?: string;
    trainingOrigins?: Record<string, string>;
    rankTitle: string;
    payGrade: string;
    personnelCategory?: string;
    dutyPosition: string;
    position: string;
    intake?: ParticipantIntakeView;
  }>;
  terminology: string[];
}

export interface RatingSystemKpa extends AnyRecord {
  id: number;
  rating_system_id: number;
  title: string;
  description?: string;
  color?: string;
  kpa_order?: number;
  order?: number;
  weight?: number | null;
  behaviors?: RatingSystemBehavior[];
}

export interface RatingSystemBehavior extends AnyRecord {
  id: number;
  title: string;
  description?: string;
  kpa_id?: number;
  type?: string;
  color?: string;
  rate_anchors?: RatingRateAnchor[];
}

export interface RatingRateAnchor extends AnyRecord {
  score: number;
  description?: string;
}

export interface RatingSystem extends AnyRecord {
  id: number;
  name: string;
  description: string;
  rating_scale: number;
  created: number;
  isPublished: boolean;
  isActive: boolean;
  kpas: RatingSystemKpa[];
  contains_zero?: boolean;
  contains_half_points?: boolean;
  has_weighted_kpas?: boolean;
  smart_visualization?: boolean;
}

export interface CreatedScenarioRecord extends AnyRecord {
  id: string;
  scenario_id?: string;
  createdAt: string;
  preview: ScenarioPreview;
  ratingSystem: RatingSystem | null;
  scenario: AnyRecord;
}

export interface PageableResponse<T> {
  total_count: number;
  count: number;
  data: T;
}
