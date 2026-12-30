import { EMOTION_OPTIONS } from '@/core/scenario/case-emotion';
import type { CharacterAppearance } from '@/core/models';

export const WIZARD_STEPS = [
  { key: 'kpa-focus', label: 'Assessment' },
  { key: 'decision-map', label: 'Practice Opportunities' },
  { key: 'details', label: 'Scenario Builder' },
  { key: 'evaluation', label: 'Generate Scenario' },
  { key: 'persona', label: 'Characters' },
  { key: 'review', label: 'Review' },
];

export const EXISTING_WIZARD_STEPS = [{ key: 'source', label: 'Source' }, ...WIZARD_STEPS];

export const ROLES = ['Complainant', 'Witness', 'Subject'];
export const FACTORS = ['Race/Ethnicity', 'Sex', 'Religion', 'Sexual Orientation', 'Disability-Based', 'Age', 'National Origin', 'Pregnancy/Parental Issue', 'Military/Veteran Status', 'Other'];
export const MILITARY_FACTORS = ['Race', 'Color', 'Religion', 'Sex', 'National Origin', 'Other'];
export const COMPLEXITIES = ['Maximized Emotional Intensity', 'Organizational and Systemic Challenges', 'Ethical Dilemmas and Ambiguity', 'Other'];
export type PersonaKey = 'style' | 'emotion' | 'trust' | 'communication' | 'concern';
export const PERSONA_FIELDS: ReadonlyArray<{ key: PersonaKey; label: string; options: readonly string[]; info: string }> = [
  { key: 'style', label: 'Persona Style', options: ['Frustrated Skeptic', 'Reluctant Witness', 'Defensive Respondent', 'Anxious Reporter', 'Over-Explaining Narrator', 'Cautious Professional'], info: 'The overall personality and response pattern of the avatar.' },
  { key: 'emotion', label: 'Emotional Start', options: EMOTION_OPTIONS, info: 'How the avatar feels at the start of this stage.' },
  { key: 'trust', label: 'Trust Level', options: ['Low trust', 'Mixed trust', 'Cautiously cooperative', 'High trust but worried'], info: 'How willing the avatar is to trust the learner initially.' },
  { key: 'communication', label: 'Communication', options: ['Direct and brief', 'Detailed and narrative', 'Hesitant and careful', 'Emotional and urgent', 'Formal and guarded'], info: 'How the avatar communicates and shares information.' },
  { key: 'concern', label: 'Preferred Outcome', options: ['Being dismissed', 'Retaliation', 'Privacy and confidentiality', 'Fair process', 'Being blamed', 'Immediate safety'], info: 'The primary concern shaping the avatar\'s responses.' },
];

export const APPEARANCE_FIELDS: ReadonlyArray<{
  key: keyof CharacterAppearance; label: string; options: ReadonlyArray<{ value: string; label: string }>;
}> = [
  { key: 'gender', label: 'Avatar model', options: [{ value: 'MALE', label: 'Male' }, { value: 'FEMALE', label: 'Female' }] },
  { key: 'skinTone', label: 'Skin tone', options: [{ value: 'LIGHT', label: 'Light' }, { value: 'DARK', label: 'Dark' }] },
  { key: 'eyeColor', label: 'Eye color', options: [{ value: 'BROWN', label: 'Brown' }, { value: 'BLUE', label: 'Blue' }] },
  { key: 'skinAge', label: 'Apparent age', options: [{ value: 'YOUNG', label: 'Younger' }, { value: 'OLD', label: 'Older' }] },
];

export function emptyAppearance(): CharacterAppearance {
  return { gender: null, skinTone: null, eyeColor: null, skinAge: null };
}

export interface MockupStage {
  role: string;
  otherRole: string;
  voicePresentation?: 'Male' | 'Female';
  appearance?: CharacterAppearance;
  traits: Record<PersonaKey, string>;
  otherTraits: Record<PersonaKey, string>;
  behaviorNotes: string;
  personaNotes: string;
}

export function emptyStage(): MockupStage {
  return {
    role: '', otherRole: '',
    traits: { style: '', emotion: '', trust: '', communication: '', concern: '' },
    otherTraits: { style: '', emotion: '', trust: '', communication: '', concern: '' },
    behaviorNotes: '', personaNotes: '',
  };
}
