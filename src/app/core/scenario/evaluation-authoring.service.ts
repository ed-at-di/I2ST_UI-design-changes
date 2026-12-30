import { Injectable } from '@angular/core';
import { api } from '../api';
import { BUILDING_BLOCK_KEYS, BuildingBlockValues, SceneChoiceKey, SceneSelection, isBuildingBlockValues } from './scene-selection';

export interface DecisionPoint { cue: string; learnerBehavior: string; consequence: string; }
export interface PublicScenarioDraft { id: string; title: string; summary: string; publicFacts: string[]; }
export interface KpaSelection {
  id: number;
  title: string;
  behaviors: Array<{ id: string; title: string; description: string }>;
}
interface GroupedAssessment {
  ratingSystemId: number;
  ratingSystemName: string;
  kpas: KpaSelection[];
  kpaId?: never;
  kpaTitle?: never;
  behaviors?: never;
}
interface LegacyAssessment {
  ratingSystemId: number;
  kpaId: number;
  kpaTitle: string;
  behaviors: KpaSelection['behaviors'];
  ratingSystemName?: never;
  kpas?: never;
}
interface EvaluationContext {
  mode: 'new' | 'existing';
  curriculumScenarioId: string;
  domainProfileId: string;
  performanceObjective: string;
  roles: string[];
  scenarioFactors: string[];
  scenarioComplexities: string[];
  otherDetails: string;
  decisionPoints: DecisionPoint[];
  sceneSelection?: SceneSelection;
  buildingBlockValues?: BuildingBlockValues;
}
export type EvaluationInput = EvaluationContext & (GroupedAssessment | LegacyAssessment);
export type StructureInput = Omit<EvaluationContext, 'decisionPoints'> & Partial<GroupedAssessment | LegacyAssessment> & {
  decisionPoints?: DecisionPoint[];
};

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function text(value: unknown): value is string { return typeof value === 'string' && Boolean(value.trim()); }
export function isPublicScenarioDraft(value: unknown): value is PublicScenarioDraft {
  return record(value) && text(value['id']) && text(value['title']) && text(value['summary'])
    && Array.isArray(value['publicFacts']) && value['publicFacts'].length > 0 && value['publicFacts'].every(text)
    && Object.keys(value).every(key => ['id', 'title', 'summary', 'publicFacts'].includes(key));
}
function isDecisionPoint(value: unknown): value is DecisionPoint {
  return record(value) && text(value['cue']) && text(value['learnerBehavior']) && text(value['consequence']);
}

@Injectable({ providedIn: 'root' })
export class EvaluationAuthoringService {
  async structure(input: StructureInput, target: SceneChoiceKey | 'all'): Promise<BuildingBlockValues> {
    const response = await this.requestStructure(input, target);
    return this.structureValues(response['buildingBlockValues'], target);
  }

  async planStructure(input: StructureInput): Promise<{ sceneSelection: SceneSelection; buildingBlockValues: BuildingBlockValues }> {
    const response = await this.requestStructure(input, 'all', true);
    const selection: unknown = response['sceneSelection'];
    if (!record(selection) || !text(selection['catalogVersion'])
      || !BUILDING_BLOCK_KEYS.every(key => text(selection[key]))) {
      throw new Error('Structure generation returned an invalid workplace selection. Please retry.');
    }
    return {
      sceneSelection: {
        catalogVersion: selection['catalogVersion'],
        ...Object.fromEntries(BUILDING_BLOCK_KEYS.map(key => [key, selection[key]])),
      },
      buildingBlockValues: this.structureValues(response['buildingBlockValues'], 'all'),
    };
  }

  private requestStructure(input: StructureInput, target: SceneChoiceKey | 'all', selectScene = false) {
    return api('/scenarios/evaluation/structure', {
      method: 'POST', body: JSON.stringify({ evaluation: input, target, ...(selectScene ? { selectScene } : {}) }),
    });
  }

  private structureValues(values: unknown, target: SceneChoiceKey | 'all'): BuildingBlockValues {
    const keys = target === 'all' ? BUILDING_BLOCK_KEYS : [target];
    if (!isBuildingBlockValues(values) || Object.keys(values).length !== keys.length
      || !keys.every(key => Boolean(values[key]?.trim()))) {
      throw new Error('Structure generation returned invalid building blocks. Your values are unchanged; please retry.');
    }
    return values;
  }

  async scenario(input: EvaluationInput): Promise<PublicScenarioDraft> {
    const response = await api('/scenarios/evaluation/scenario', { method: 'POST', body: JSON.stringify(input) });
    const scenario: unknown = response['scenario'];
    if (!isPublicScenarioDraft(scenario)) throw new Error('Scenario generation returned an invalid draft. Please retry.');
    return scenario;
  }

  async decisions(input: EvaluationInput): Promise<DecisionPoint[]> {
    const response = await api('/scenarios/evaluation/decision-map', {
      method: 'POST', body: JSON.stringify(input),
    });
    const points: unknown = response['decisionPoints'];
    if (!Array.isArray(points) || points.length < 1 || points.length > 6 || !points.every(isDecisionPoint)) {
      throw new Error('Decision-map generation returned an invalid draft. Please retry.');
    }
    return points;
  }
}
