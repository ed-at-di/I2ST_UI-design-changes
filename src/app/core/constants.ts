import { FormState, ScenarioStage } from './models';
import { EMOTION_OPTIONS } from './scenario/case-emotion';

export const API_BASE = '/chatbot';

export const CHATBOT_ROLES = ['Complainant', 'Witness', 'Subject', 'Other'];

export interface CompetencyOption {
  title: string;
  details: string[];
}

export const COMPETENCY_OPTIONS: CompetencyOption[] = [
  { title: 'Empathy & Support', details: ['Empathy & Reassurance', 'Active Listening', 'Crisis Management'] },
  {
    title: 'Communication Skills',
    details: ['Clarity of Communication', 'Non-Verbal Communication', 'Questioning Technique', 'Professionalism & Composure'],
  },
  { title: 'Credibility & Problem-Solving', details: ['Resolution & Procedural Competency', 'Documenting Information'] },
];

export const FACTOR_OPTIONS = [
  'Race/Ethnicity',
  'Sex',
  'Religion',
  'Sexual Orientation',
  'Disability-Based',
  'Age',
  'National Origin',
  'Pregnancy/Parental Issue',
  'Military/Veteran Status',
  'Other',
];

export const COMPLEXITY_OPTIONS = [
  'Maximized Emotional Intensity',
  'Organizational and Systemic Challenges',
  'Ethical Dilemmas and Ambiguity',
  'Other',
];

export const PERSONA_STYLE_OPTIONS = [
  'Frustrated Skeptic',
  'Reluctant Witness',
  'Defensive Respondent',
  'Anxious Reporter',
  'Over-Explaining Narrator',
  'Cautious Professional',
  'Other',
];

export const PERSONA_EMOTIONAL_STATE_OPTIONS = [...EMOTION_OPTIONS, 'Other'];

export const PERSONA_TRUST_LEVEL_OPTIONS = ['Low trust', 'Mixed trust', 'Cautiously cooperative', 'High trust but worried', 'Other'];

export const PERSONA_COMMUNICATION_STYLE_OPTIONS = [
  'Direct and brief',
  'Detailed and narrative',
  'Hesitant and careful',
  'Emotional and urgent',
  'Formal and guarded',
  'Other',
];

export const PERSONA_PRIMARY_CONCERN_OPTIONS = [
  'Being dismissed',
  'Retaliation',
  'Privacy and confidentiality',
  'Fair process',
  'Being blamed',
  'Immediate safety',
  'Other',
];

export const EVIDENCE_OPTIONS = [
  'System-recorded transcript',
  'Observation checklist / rubric',
  'Recorded learner decision',
  'Written or verbal reflection',
  'Discussion response',
  'Other',
];

export function emptyScenarioStage(index: number): ScenarioStage {
  return {
    id: `stage-${index + 1}`,
    name: `Stage ${index + 1}`,
    chatbotRole: '',
    chatbotRoleOther: '',
    chatbotBehaviorNotes: '',
    personaStyle: '',
    personaStyleOther: '',
    personaEmotionalState: '',
    personaEmotionalStateOther: '',
    personaTrustLevel: '',
    personaTrustLevelOther: '',
    personaCommunicationStyle: '',
    personaCommunicationStyleOther: '',
    personaPrimaryConcern: '',
    personaPrimaryConcernOther: '',
    personaNotes: '',
  };
}

const DEFAULT_STAGE: ScenarioStage = {
  ...emptyScenarioStage(0),
  chatbotRole: 'Complainant',
  personaStyle: 'Frustrated Skeptic',
  personaEmotionalState: 'Frustrated',
  personaTrustLevel: 'Low trust',
  personaCommunicationStyle: 'Direct and brief',
  personaPrimaryConcern: 'Being dismissed',
};

export const DEFAULT_FORM: FormState = {
  sourceScenarioMode: 'auto',
  sourceSelectionType: 'assigned',
  curriculumScenarioId: '',
  ownScenarioId: '',
  templateScenarioId: '',
  domainProfileId: 'general-workplace',
  chatbotRole: 'Complainant',
  chatbotRoleOther: '',
  competencyFocus: 'Empathy & Support',
  competencyFocuses: ['Empathy & Support'],
  performanceObjective: '',
  scenarioFactors: ['Sexual Orientation', 'Pregnancy/Parental Issue'],
  scenarioComplexities: ['Maximized Emotional Intensity'],
  otherFactor: '',
  otherComplexity: '',
  scenarioSetting: '',
  scenarioBackground: '',
  scenarioTrigger: '',
  scenarioChallenge: '',
  chatbotBehaviorNotes: '',
  otherDetails: '',
  decisionPoints: [{ cue: '', learnerBehavior: '', consequence: '' }],
  successCriteria: [
    { description: '', kpa: '' },
    { description: '', kpa: '' },
  ],
  evidenceMethods: ['System-recorded transcript'],
  evidenceOther: '',
  criticalErrors: [''],
  debriefQuestions: ['', ''],
  stageCount: 1,
  stages: [DEFAULT_STAGE],
  personaStyle: 'Frustrated Skeptic',
  personaStyleOther: '',
  personaEmotionalState: 'Frustrated',
  personaEmotionalStateOther: '',
  personaTrustLevel: 'Low trust',
  personaTrustLevelOther: '',
  personaCommunicationStyle: 'Direct and brief',
  personaCommunicationStyleOther: '',
  personaPrimaryConcern: 'Being dismissed',
  personaPrimaryConcernOther: '',
  personaNotes: '',
  difficulty: 'Expert',
};

export const NEW_SCENARIO_FORM: FormState = {
  sourceScenarioMode: 'auto',
  sourceSelectionType: 'assigned',
  curriculumScenarioId: '',
  ownScenarioId: '',
  templateScenarioId: '',
  domainProfileId: 'general-workplace',
  chatbotRole: '',
  chatbotRoleOther: '',
  competencyFocus: '',
  competencyFocuses: [],
  performanceObjective: '',
  scenarioFactors: [],
  scenarioComplexities: [],
  otherFactor: '',
  otherComplexity: '',
  scenarioSetting: '',
  scenarioBackground: '',
  scenarioTrigger: '',
  scenarioChallenge: '',
  chatbotBehaviorNotes: '',
  otherDetails: '',
  decisionPoints: [{ cue: '', learnerBehavior: '', consequence: '' }],
  successCriteria: [
    { description: '', kpa: '' },
    { description: '', kpa: '' },
  ],
  evidenceMethods: ['System-recorded transcript'],
  evidenceOther: '',
  criticalErrors: [''],
  debriefQuestions: ['', ''],
  stageCount: 1,
  stages: [emptyScenarioStage(0)],
  personaStyle: '',
  personaStyleOther: '',
  personaEmotionalState: '',
  personaEmotionalStateOther: '',
  personaTrustLevel: '',
  personaTrustLevelOther: '',
  personaCommunicationStyle: '',
  personaCommunicationStyleOther: '',
  personaPrimaryConcern: '',
  personaPrimaryConcernOther: '',
  personaNotes: '',
  difficulty: 'Expert',
};
