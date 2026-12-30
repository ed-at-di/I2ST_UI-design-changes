import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { AuthService } from '@/core/auth/auth.service';
import { EXISTING_WIZARD_STEPS, MockupStage, PERSONA_FIELDS, WIZARD_STEPS } from './create-new.options';
import { PublicScenarioDraft, isPublicScenarioDraft } from '@/core/scenario/evaluation-authoring.service';
import { BuildingBlockValues, SCENE_FIELDS, SceneSelection, isBuildingBlockValues } from '@/core/scenario/scene-selection';
import { isCharacterAppearance } from '@/core/models';

export interface ScenarioDraftState {
  launchKey?: string;
  launchInputSignature?: string;
  creationMethod?: 'template' | 'scratch' | '';
  visitedSteps?: number[];
  copyName?: string;
  savedCopySignature?: string;
  sourceId: string;
  objective: string;
  kpa: string;
  rubricId?: number | null;
  behaviors: string[];
  domain: string;
  domainProfileId: string;
  stages: MockupStage[];
  selectedFactors: string[];
  selectedComplexities: string[];
  otherFactor: string;
  otherComplexity: string;
  otherDetails: string;
  decisionPoints: Array<{ cue: string; learnerBehavior: string; consequence: string }>;
  generated: boolean;
  activeStageIndex: number;
  evaluation?: { scenario: PublicScenarioDraft; inputSignature: string };
  sceneChoices?: SceneSelection;
  sceneSelection?: SceneSelection;
  extractedSceneSelection?: SceneSelection;
  sceneSourceId?: string;
  buildingBlockValues?: BuildingBlockValues;
  decisionMapInputSignature?: string;
  structureInputSignature?: string;
}

export interface ScenarioDraft {
  version: 1;
  workflowVersion?: 2 | 3 | 4;
  mode: 'new' | 'existing';
  step: number;
  title: string;
  role: string;
  state: ScenarioDraftState;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string');
}

function validDraft(value: unknown): value is ScenarioDraft {
  if (!record(value) || value['version'] !== 1 || !['new', 'existing'].includes(String(value['mode']))
    || !Number.isInteger(value['step']) || typeof value['step'] !== 'number'
    || (value['workflowVersion'] !== undefined && ![2, 3, 4].includes(Number(value['workflowVersion'])))
    || (value['workflowVersion'] !== undefined && typeof value['workflowVersion'] !== 'number')
    || value['step'] < (value['workflowVersion'] === 3 || value['workflowVersion'] === 4 ? (value['mode'] === 'new' ? 1 : 0)
      : value['workflowVersion'] === 2 || value['mode'] === 'new' ? 0 : -1)
    || value['step'] > (value['workflowVersion'] === 4 ? 6 : value['workflowVersion'] !== undefined ? 5 : 4)
    || typeof value['title'] !== 'string' || typeof value['role'] !== 'string' || !record(value['state'])) return false;
  const state = value['state'];
  return (state['creationMethod'] === undefined || (typeof state['creationMethod'] === 'string'
    && ['', 'template', 'scratch'].includes(state['creationMethod'])))
    && ['copyName', 'savedCopySignature', 'launchInputSignature'].every(key => state[key] === undefined || typeof state[key] === 'string')
    && (state['launchKey'] === undefined || (typeof state['launchKey'] === 'string' && /^[a-f0-9]{32}$/.test(state['launchKey'])))
    && (state['visitedSteps'] === undefined || (Array.isArray(state['visitedSteps'])
      && state['visitedSteps'].every(step => Number.isInteger(step) && typeof step === 'number'
        && step >= 0 && step <= (value['workflowVersion'] === 4 ? 6 : 5))))
    && ['sourceId', 'objective', 'kpa', 'domain', 'domainProfileId', 'otherFactor', 'otherComplexity', 'otherDetails']
    .every(key => typeof state[key] === 'string')
    && ['decisionMapInputSignature', 'structureInputSignature'].every(key => state[key] === undefined || typeof state[key] === 'string')
    && ['behaviors', 'selectedFactors', 'selectedComplexities'].every(key => strings(state[key]))
    && (state['rubricId'] === undefined || state['rubricId'] === null
      || (typeof state['rubricId'] === 'number' && Number.isSafeInteger(state['rubricId']) && state['rubricId'] > 0))
    && typeof state['generated'] === 'boolean'
    && (state['sceneSourceId'] === undefined || typeof state['sceneSourceId'] === 'string')
    && (state['buildingBlockValues'] === undefined || isBuildingBlockValues(state['buildingBlockValues']))
    && ['sceneChoices', 'sceneSelection', 'extractedSceneSelection'].every(key => {
      const selection = state[key];
      return selection === undefined || (record(selection) && typeof selection['catalogVersion'] === 'string'
        && Object.entries(selection).every(([field, value]) => typeof value === 'string'
          && ['catalogVersion', 'bundleId', ...SCENE_FIELDS.map(item => item.key)].includes(field)));
    })
    && (state['evaluation'] === undefined || (record(state['evaluation'])
      && isPublicScenarioDraft(state['evaluation']['scenario']) && typeof state['evaluation']['inputSignature'] === 'string'))
    && Array.isArray(state['stages']) && state['stages'].length >= 1 && state['stages'].length <= 3
    && state['stages'].every(stage => record(stage)
      && (stage['sex'] === undefined || ['', 'Male', 'Female'].includes(String(stage['sex'])))
      && (stage['voicePresentation'] === undefined || ['Male', 'Female'].includes(String(stage['voicePresentation'])))
      && (stage['appearance'] === undefined || isCharacterAppearance(stage['appearance']))
      && ['role', 'otherRole', 'behaviorNotes', 'personaNotes'].every(key => typeof stage[key] === 'string')
      && ['traits', 'otherTraits'].every(key => {
        const traits = stage[key];
        return record(traits) && PERSONA_FIELDS.every(field => typeof traits[field.key] === 'string');
      }))
    && typeof state['activeStageIndex'] === 'number' && Number.isInteger(state['activeStageIndex'])
    && state['activeStageIndex'] >= 0 && state['activeStageIndex'] < state['stages'].length
    && Array.isArray(state['decisionPoints']) && state['decisionPoints'].length <= 6
    && state['decisionPoints'].every(point => record(point)
      && ['cue', 'learnerBehavior', 'consequence'].every(key => typeof point[key] === 'string'));
}

@Injectable({ providedIn: 'root' })
export class ScenarioDraftService {
  readonly progress = new BehaviorSubject<{ mode: 'new' | 'existing'; visitedSteps: number[] } | null>(null);
  constructor(private readonly auth: AuthService) {}

  private get key(): string {
    const userId = this.auth.currentUser?.id;
    if (userId === undefined || userId === null) throw new Error('Sign in again to access your local scenario draft.');
    return `i2st.scenario-draft.v1:${encodeURIComponent(String(userId))}`;
  }

  read(): ScenarioDraft | null {
    try {
      const saved = localStorage.getItem(this.key);
      if (!saved) return null;
      const draft: unknown = JSON.parse(saved);
      if (!validDraft(draft)) throw new Error('The saved draft is invalid or from an unsupported version.');
      return this.migrate(draft);
    } catch (error) {
      console.error('[ScenarioDraftService.read] Unable to restore local draft', error);
      throw new Error('Unable to restore your local scenario draft. Delete the local draft on Home to start again.');
    }
  }

  save(draft: ScenarioDraft): void {
    try {
      localStorage.setItem(this.key, JSON.stringify(draft));
    } catch (error) {
      console.error('[ScenarioDraftService.save] Unable to save local draft', error);
      throw new Error('Your scenario could not be saved locally. Allow browser storage and free up space before leaving or refreshing.');
    }
  }

  clear(): void {
    try {
      localStorage.removeItem(this.key);
    } catch (error) {
      console.error('[ScenarioDraftService.clear] Unable to delete local draft', error);
      throw new Error('Unable to delete your local draft. Allow browser storage and retry.');
    }
  }

  route(draft: ScenarioDraft): string {
    draft = this.migrate(draft);
    const steps = draft.mode === 'existing' ? EXISTING_WIZARD_STEPS : WIZARD_STEPS;
    return `/scenario/${draft.mode}/${steps[draft.step - (draft.mode === 'new' ? 1 : 0)].key}`;
  }

  stepLabel(draft: ScenarioDraft): string {
    draft = this.migrate(draft);
    const steps = draft.mode === 'existing' ? EXISTING_WIZARD_STEPS : WIZARD_STEPS;
    const index = draft.step - (draft.mode === 'new' ? 1 : 0);
    return `Step ${index + 1} of ${steps.length} \u00b7 ${steps[index].label}`;
  }

  private migrate(draft: ScenarioDraft): ScenarioDraft {
    const stages = draft.state.stages.map(stage => {
      const { sex: _sex, ...current } = stage as MockupStage & { sex?: 'Male' | 'Female' | '' };
      return current;
    });
    const state = { ...draft.state, stages };
    if (draft.workflowVersion === 4) return { ...draft, state };
    const v3Step = draft.workflowVersion === 3 ? draft.step : draft.workflowVersion === 2
      ? draft.step === 0 ? 1 : draft.step === 1 ? (draft.mode === 'existing' ? 0 : 1) : draft.step
      : draft.step === -1 ? 0 : draft.step + 1;
    const step = v3Step >= 2 ? v3Step + 1 : v3Step;
    const v3VisitedSteps = state.visitedSteps
      || Array.from({ length: v3Step - (draft.mode === 'new' ? 1 : 0) + 1 }, (_, index) => index + (draft.mode === 'new' ? 1 : 0));
    const visitedSteps = v3VisitedSteps.map(visitedStep => visitedStep >= 2 ? visitedStep + 1 : visitedStep);
    return {
      ...draft, workflowVersion: 4, step,
      state: {
        ...state,
        creationMethod: state.creationMethod || (draft.mode === 'existing' ? 'template' : 'scratch'),
        visitedSteps,
        decisionMapInputSignature: '',
        structureInputSignature: '',
      },
    };
  }
}
