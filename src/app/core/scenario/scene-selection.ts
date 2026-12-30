export const SCENE_BUILDER_VERSION = 'navy-catalog-v1';

export interface SceneSelection {
  catalogVersion: string;
  bundleId?: string;
  settingId?: string;
  activityId?: string;
  processId?: string;
  pressureId?: string;
  handoffId?: string;
}

export interface SceneRecord {
  id: string;
  label?: string;
  service_id?: string;
  occupation_family_id?: string;
  source_ids?: string[];
  [key: string]: unknown;
}

export interface SceneCatalog {
  version: string;
  draftVersion?: string;
  coherenceVersion?: string;
  profileIds: string[];
  catalogVersion: string;
  tables: Record<string, SceneRecord[]>;
}

export interface SceneDraft {
  accepted: boolean;
  reason: string;
  token: string;
  selection: SceneSelection;
  values: Partial<Record<SceneChoiceKey, string>>;
  origins: Partial<Record<SceneChoiceKey, 'user-written' | 'llm-generated' | 'catalog-resolved'>>;
  grounding?: Partial<Record<SceneChoiceKey, {
    source: 'catalog';
    bundleId: string;
    focus: { id: string; kind: string; label: string };
  }>>;
  implicitCatalogAnchor?: { field: Exclude<SceneChoiceKey, 'bundleId'>; bundleId: string };
  changedFields?: SceneChoiceKey[];
  review?: SceneReview;
}

export interface SceneReview {
  outcome: 'coherent' | 'conflicting' | 'needs_clarification';
  issues: Array<{ fields: SceneChoiceKey[]; message: string; suggestion: string }>;
  token?: string;
  expiresAt?: number;
  selection?: SceneSelection;
}

export const SCENE_DRAFT_CONTEXT_FIELDS = ['sceneSelection', 'domainProfileId', 'scenarioFactors', 'scenarioComplexities', 'otherFactor', 'otherComplexity', 'otherDetails'] as const;

export const SCENE_FIELDS = [
  { key: 'settingId', label: 'Setting', table: 'settings', edge: 'setting_ids' },
  { key: 'activityId', label: 'Work activity', table: 'activities', edge: 'activity_ids' },
  { key: 'processId', label: 'Work process', table: 'processes', edge: 'process_ids' },
  { key: 'pressureId', label: 'Operational pressure', table: 'pressures', edge: 'pressure_ids' },
  { key: 'handoffId', label: 'Work handoff', table: 'handoffs', edge: 'handoff_ids' },
] as const;

export type SceneChoiceKey = 'bundleId' | typeof SCENE_FIELDS[number]['key'];
export type BuildingBlockValues = Partial<Record<SceneChoiceKey, string>>;
export const BUILDING_BLOCK_KEYS: SceneChoiceKey[] = ['bundleId', ...SCENE_FIELDS.map(field => field.key)];

export function isBuildingBlockValues(value: unknown): value is BuildingBlockValues {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.entries(value).every(([key, text]) => BUILDING_BLOCK_KEYS.some(field => field === key)
      && typeof text === 'string' && Boolean(text.trim()) && text.length <= 500);
}

export function resolveSceneSelection(catalog: SceneCatalog, manual: SceneSelection,
  extracted: Partial<SceneSelection> = {}, random: () => number = Math.random): SceneSelection | undefined {
  let edges = sceneEdges(catalog, manual);
  if (!edges.length) return undefined;
  const fields: SceneChoiceKey[] = ['bundleId', ...SCENE_FIELDS.map(field => field.key)];
  const automatic: SceneSelection = { ...manual, catalogVersion: catalog.catalogVersion };
  for (const key of fields) {
    if (manual[key] || !extracted[key]) continue;
    const compatible = sceneEdges(catalog, { ...automatic, [key]: extracted[key] });
    if (compatible.length) {
      automatic[key] = extracted[key];
      edges = compatible;
    }
  }
  const edge = edges[Math.floor(random() * edges.length)];
  automatic.bundleId = edge.id;
  for (const field of SCENE_FIELDS) {
    if (automatic[field.key]) continue;
    const ids = edge[field.edge] as string[];
    if (!ids?.length) return undefined;
    automatic[field.key] = ids[Math.floor(random() * ids.length)];
  }
  return automatic;
}

export function sceneEdges(catalog: SceneCatalog, selection: SceneSelection): SceneRecord[] {
  return (catalog.tables['compatibility_edges'] || []).filter(edge =>
    edge.service_id === 'navy'
    && (!selection.bundleId || selection.bundleId === edge.id)
    && SCENE_FIELDS.every(field => !selection[field.key]
      || (Array.isArray(edge[field.edge]) && (edge[field.edge] as string[]).includes(selection[field.key]!))),
  );
}

export function sceneSelectionValid(catalog: SceneCatalog | undefined, selection: SceneSelection | undefined): boolean {
  return !!catalog && catalog.version === SCENE_BUILDER_VERSION
    && catalog.profileIds.includes('military-navy') && !!selection
    && catalog.catalogVersion === selection.catalogVersion
    && sceneEdges(catalog, selection).length > 0;
}

export function changeSceneChoice(selection: SceneSelection, key: SceneChoiceKey, value: string): SceneSelection {
  const next: SceneSelection = { ...selection, [key]: value };
  if (!value || selection[key] === value) return next;
  // Dependent choices are explicit, not silently converted to a different record.
  const index = key === 'bundleId' ? -1 : SCENE_FIELDS.findIndex(field => field.key === key);
  for (const field of SCENE_FIELDS.slice(index + 1)) delete next[field.key];
  return next;
}

export function sceneDraftForClearedSelection(draft: SceneDraft | undefined, selection: SceneSelection): SceneDraft | undefined {
  if (!draft?.accepted || !draft.token || draft.selection.catalogVersion !== selection.catalogVersion) return undefined;
  const fields: SceneChoiceKey[] = ['bundleId', ...SCENE_FIELDS.map(field => field.key)];
  if (fields.some(key => selection[key] && selection[key] !== draft.selection[key])) return undefined;
  // Review verifies the original token and omits cleared values server-side.
  // This is retained authoring input, not compatibility approval for the new selection.
  return draft;
}

export function sceneSelectionForOptions(selection: SceneSelection, key: SceneChoiceKey): SceneSelection {
  const next: SceneSelection = { ...selection, [key]: '' };
  const index = key === 'bundleId' ? -1 : SCENE_FIELDS.findIndex(field => field.key === key);
  for (const field of SCENE_FIELDS.slice(index + 1)) delete next[field.key];
  return next;
}

export function sceneOptions(catalog: SceneCatalog, selection: SceneSelection, key: SceneChoiceKey): SceneRecord[] {
  if (key === 'bundleId') {
    return (catalog.tables['compatibility_edges'] || []).filter(edge => edge.service_id === 'navy').map(edge => ({
      ...edge,
      label: catalog.tables['occupational_families']?.find(row => row.id === edge.occupation_family_id)?.label || edge.id,
    }));
  }
  const field = SCENE_FIELDS.find(item => item.key === key)!;
  const parents = sceneSelectionForOptions(selection, key);
  const ids = new Set(sceneEdges(catalog, parents).flatMap(edge => edge[field.edge] as string[]));
  return (catalog.tables[field.table] || []).filter(row => ids.has(row.id));
}
