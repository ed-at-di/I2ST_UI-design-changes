import type { EvaluationInput, PublicScenarioDraft } from './evaluation-authoring.service';
import type { PersonaDraft } from './persona-authoring.service';
import type { CharacterAppearance } from '../models';
import type { V5RoleKey } from '../chat/v5-case-contract';

export interface BuilderLaunchInput {
  evaluation: EvaluationInput;
  scenario: PublicScenarioDraft;
  personas: PersonaDraft[];
  avatarConfigurations?: Partial<Record<V5RoleKey, CharacterAppearance>>;
  launchKey: string;
}
