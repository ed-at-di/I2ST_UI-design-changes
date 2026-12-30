import { Injectable } from '@angular/core';
import { api } from '../api';
import { SCENE_BUILDER_VERSION, SCENE_FIELDS, SceneCatalog } from './scene-selection';

export interface DomainProfile {
  id: string;
  label: string;
  description: string;
  serviceBranch: string;
  settings: string[];
  activities: string[];
  processes: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && Boolean(value.trim());
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isText);
}

@Injectable({ providedIn: 'root' })
export class DomainCatalogService {
  buildingBlocks?: SceneCatalog;

  async list(): Promise<DomainProfile[]> {
    this.buildingBlocks = undefined;
    const response = await api('/catalog/ui');
    const rows: unknown = response['domainProfiles'];
    if (!Array.isArray(rows)) throw new Error('The domain catalog returned an invalid response. Please retry.');
    const profiles: DomainProfile[] = [];
    for (const row of rows) {
      if (!isRecord(row) || !isText(row['id']) || !isText(row['label'])
        || !isText(row['short_description']) || !isTextList(row['setting_types'])
        || !isTextList(row['activity_types']) || !isTextList(row['process_terms'])
        || (row['service_branch'] !== undefined && !isText(row['service_branch']))
        || profiles.some(profile => profile.id === row['id'])) {
        throw new Error('The domain catalog returned an invalid profile. Please retry.');
      }
      profiles.push({
        id: row['id'], label: row['label'], description: row['short_description'],
        serviceBranch: typeof row['service_branch'] === 'string' ? row['service_branch'] : '',
        settings: row['setting_types'], activities: row['activity_types'], processes: row['process_terms'],
      });
    }
    const catalog = response['scenarioBuilder'];
    if (catalog !== undefined) {
      if (!isRecord(catalog) || catalog['version'] !== SCENE_BUILDER_VERSION
        || !isText(catalog['catalogVersion']) || !isTextList(catalog['profileIds'])
        || !catalog['profileIds'].includes('military-navy') || !isRecord(catalog['tables'])) {
        throw new Error('The Navy building-block catalog is invalid. Please retry.');
      }
      const tables = catalog['tables'];
      for (const table of ['compatibility_edges', 'occupational_families', ...SCENE_FIELDS.map(field => field.table)]) {
        const records = tables[table];
        if (!Array.isArray(records) || !records.length || records.some(row => !isRecord(row) || !isText(row['id'])
          || (table !== 'compatibility_edges' && !isText(row['label'])))) {
          throw new Error('The Navy building-block options are invalid. Please retry.');
        }
      }
      for (const edge of tables['compatibility_edges'] as Record<string, unknown>[]) {
        if (edge['service_id'] !== 'navy' || !isText(edge['occupation_family_id'])
          || !(tables['occupational_families'] as Record<string, unknown>[]).some(row => row['id'] === edge['occupation_family_id'])
          || SCENE_FIELDS.some(field => !isTextList(edge[field.edge]) || !(edge[field.edge] as string[]).length
            || (edge[field.edge] as string[]).some(id => !(tables[field.table] as Record<string, unknown>[]).some(row => row['id'] === id)))) {
          throw new Error('The Navy building-block relationships are invalid. Please retry.');
        }
      }
      this.buildingBlocks = catalog as unknown as SceneCatalog;
    }
    return profiles;
  }
}
