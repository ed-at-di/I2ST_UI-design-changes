import { SceneCatalog, SCENE_BUILDER_VERSION, SCENE_FIELDS } from './scene-selection';

// Minimal test-only catalog: two incompatible occupational bundles.
export function sceneCatalogFixture(): SceneCatalog {
  const tables: SceneCatalog['tables'] = { compatibility_edges: [], occupational_families: [] };
  for (const family of ['a', 'b']) {
    tables['occupational_families'].push({ id: family, label: `Family ${family}` });
    const edge: Record<string, unknown> = { id: `bundle-${family}`, service_id: 'navy', occupation_family_id: family };
    for (const field of SCENE_FIELDS) {
      const id = `${family}-${field.table}`;
      (tables[field.table] ||= []).push({ id, label: id, service_id: 'navy' });
      edge[field.edge] = [id];
    }
    tables['compatibility_edges'].push(edge as SceneCatalog['tables'][string][number]);
  }
  return { version: SCENE_BUILDER_VERSION, profileIds: ['military-navy'], catalogVersion: 'test-version', tables };
}
