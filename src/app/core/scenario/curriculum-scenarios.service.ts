import { Injectable } from '@angular/core';
import { api } from '../api';
import { CurriculumScenarioRow } from '../models';
import { sourceLabel, sourceReference } from '../scenario-utils';
import { SCENE_FIELDS, SceneSelection } from './scene-selection';

export interface CurriculumSource {
  id: string;
  title: string;
  text: string;
  reference: string;
}

function isSourceRow(value: unknown): value is CurriculumScenarioRow {
  if (!value || typeof value !== 'object') return false;
  return 'curriculum_scenario_id' in value && typeof value.curriculum_scenario_id === 'string'
    && Boolean(value.curriculum_scenario_id.trim())
    && 'scenario_text' in value && typeof value.scenario_text === 'string'
    && Boolean(value.scenario_text.trim());
}

@Injectable({ providedIn: 'root' })
export class CurriculumScenariosService {
  async buildingBlocks(curriculumScenarioId: string): Promise<SceneSelection> {
    const response = await api('/scenarios/evaluation/building-blocks', {
      method: 'POST', body: JSON.stringify({ curriculumScenarioId }),
    });
    const selection = response['sceneSelection'];
    const keys = ['catalogVersion', 'bundleId', ...SCENE_FIELDS.map(field => field.key)];
    if (!selection || typeof selection !== 'object' || Array.isArray(selection)
      || typeof selection['catalogVersion'] !== 'string'
      || Object.entries(selection).some(([key, value]) => !keys.includes(key) || typeof value !== 'string')) {
      throw new Error('The source building blocks could not be read. Please retry.');
    }
    return selection as SceneSelection;
  }

  async list(): Promise<CurriculumSource[]> {
    const response = await api('/scenarios/source/curriculum');
    const rows: unknown = response['data'];
    if (!Array.isArray(rows) || !rows.every(isSourceRow)) {
      throw new Error('The scenario library returned an invalid response. Please retry.');
    }
    return rows.map(row => ({
      id: row.curriculum_scenario_id,
      title: sourceLabel(row, rows),
      text: row.scenario_text || '',
      reference: sourceReference(row),
    }));
  }
}
