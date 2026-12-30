import '@angular/compiler';
import { DestroyRef, Injector, runInInjectionContext } from '@angular/core';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import * as XLSX from 'xlsx-js-style';
vi.mock('xlsx-js-style', async importOriginal => {
  const actual = await importOriginal<typeof XLSX & { default: typeof XLSX }>();
  return { ...actual.default, ...actual, writeFile: vi.fn() };
});
import { CreateNewPageComponent } from './create-new-page.component';
import { emptyStage, PERSONA_FIELDS } from './create-new.options';
import { EMOTIONS, EMOTION_OPTIONS } from '@/core/scenario/case-emotion';
import { PERSONA_EMOTIONAL_STATE_OPTIONS } from '@/core/constants';
import { CurriculumScenariosService } from '@/core/scenario/curriculum-scenarios.service';
import { KpaBehavior, KpaCatalogService, KpaOption } from '@/core/scenario/kpa-catalog.service';
import { DomainCatalogService, DomainProfile } from '@/core/scenario/domain-catalog.service';
import { sceneCatalogFixture } from '@/core/scenario/scene-selection.fixture';
import { resolveSceneSelection } from '@/core/scenario/scene-selection';
import { ScenarioDraft, ScenarioDraftService } from './scenario-draft.service';
import { EvaluationAuthoringService } from '@/core/scenario/evaluation-authoring.service';
import { PersonaAuthoringService } from '@/core/scenario/persona-authoring.service';
import { ChatSessionService } from '@/core/chat/chat-session.service';

const personaFixture = {
  traits: { style: 'Cautious Professional', emotion: 'Guarded', trust: 'Mixed trust', communication: 'Direct and brief', concern: 'Fair process' },
  behaviorNotes: 'Speak concisely.', personaNotes: 'Concerned about fair handling.',
  voicePresentation: 'Female' as const,
};

const scenarioFixture = { id: 'evaluation-test', title: 'Backend-authored scenario', summary: 'The backend scenario summary.', publicFacts: ['A public scenario fact.'] };
const structureFixture = {
  bundleId: 'Personnel services', settingId: 'Personnel office', activityId: 'Review a request',
  processId: 'Request review', pressureId: 'An approaching deadline', handoffId: 'Transfer to the reviewer',
};
const decisionFixtures = [
  { cue: 'Backend cue one', learnerBehavior: 'Observe behavior one', consequence: 'Evidence one' },
  { cue: 'Backend cue two', learnerBehavior: 'Observe behavior two', consequence: 'Evidence two' },
];

const domainFixtures: DomainProfile[] = [
  { id: 'general-workplace', label: 'General workplace', description: 'A civilian workplace.',
    serviceBranch: '', settings: ['Office'], activities: ['Team meeting'], processes: ['Schedule'] },
  { id: 'va-civilian', label: 'VA civilian workforce', description: 'A VA civilian workplace.',
    serviceBranch: '', settings: ['Clinic'], activities: ['Patient handoff'], processes: ['Patient scheduling'] },
  { id: 'military-service', label: 'Military service', description: 'Generic military context.',
    serviceBranch: '', settings: [], activities: [], processes: [] },
  { id: 'military-army', label: 'Army workplace', description: 'An Army workplace.',
    serviceBranch: 'Army', settings: ['Training area'], activities: ['Equipment recovery'], processes: ['Duty roster'] },
  { id: 'military-navy', label: 'Navy workplace', description: 'A Navy workplace.',
    serviceBranch: 'United States Navy', settings: ['Shipboard engineering space'], activities: ['Readiness inspection'], processes: ['Command review'] },
];

const kpaFixtures: KpaOption[] = [
  { key: '10:1', id: 1, ratingSystemId: 10, title: 'Empathy & Support', description: 'Support the speaker' },
  { key: '10:2', id: 2, ratingSystemId: 10, title: 'Communication Skills', description: '' },
  { key: '11:1', id: 1, ratingSystemId: 11, title: 'Empathy & Support', description: '' },
];
const rubricFixtures = [{ id: 10, name: 'I2ST assessment rubric' }, { id: 11, name: 'Other rubric' }];
const behaviorFixtures: KpaBehavior[] = [
  { id: '101', title: 'Empathy & Reassurance', description: '' },
  { id: '102', title: 'Active Listening', description: '' },
  { id: '103', title: 'Crisis Management', description: '' },
];
const communicationFixtures: KpaBehavior[] = [
  { id: '101', title: 'Clarity', description: '' },
  { id: '201', title: 'Delivery', description: '' },
];
const selectedKpaFixtures = [{ id: 1, title: 'Empathy & Support', behaviors: behaviorFixtures }];

const sourceFixtures = [
  { id: 'database-1', title: 'Library scenario 1', text: 'First source text.', reference: 'Source 1' },
  { id: 'database-2', title: 'Library scenario 2', text: 'Second source text.', reference: 'Source 2' },
];

function plannedStructure(buildingBlockValues = structureFixture, settingId = 'a-settings') {
  const catalog = sceneCatalogFixture();
  const sceneSelection = resolveSceneSelection(catalog, { catalogVersion: catalog.catalogVersion, settingId }, {}, () => 0)!;
  return { sceneSelection, buildingBlockValues };
}

function createComponent(step = 'kpa-focus', existing = false, savedDraft: ScenarioDraft | null = null) {
  vi.stubGlobal('requestAnimationFrame', vi.fn());
  vi.stubGlobal('window', { scrollTo: vi.fn() });
  const params = new BehaviorSubject(convertToParamMap({ step }));
  const router = { navigateByUrl: vi.fn().mockResolvedValue(true) };
  const curriculum = { list: vi.fn().mockResolvedValue(sourceFixtures),
    buildingBlocks: vi.fn().mockResolvedValue({ catalogVersion: 'test-version', settingId: 'a-settings' }) };
  const kpaCatalog = {
    rubrics: vi.fn().mockResolvedValue(rubricFixtures), list: vi.fn().mockResolvedValue(kpaFixtures),
    behaviors: vi.fn().mockImplementation(async (kpa: KpaOption) => kpa.id === 2 ? communicationFixtures : behaviorFixtures),
  };
  const domainCatalog = { list: vi.fn().mockResolvedValue(domainFixtures), buildingBlocks: sceneCatalogFixture() };
  const drafts = { read: vi.fn().mockReturnValue(savedDraft), save: vi.fn(), clear: vi.fn(),
    progress: new BehaviorSubject<{ mode: 'new' | 'existing'; visitedSteps: number[] } | null>(null) };
  const evaluation = { planStructure: vi.fn().mockResolvedValue(plannedStructure()),
    scenario: vi.fn().mockResolvedValue(scenarioFixture), decisions: vi.fn().mockResolvedValue(decisionFixtures.map(point => ({ ...point }))) };
  const personas = { generate: vi.fn().mockResolvedValue(personaFixture) };
  const chat = {
    startBuilderSession: vi.fn().mockResolvedValue(true),
    session: { session_id: 'session-builder', scenario_id: 'builder-chat' },
    busy: false, error: '', status: '',
  };
  const injector = Injector.create({ providers: [
    { provide: ActivatedRoute, useValue: { paramMap: params, snapshot: { data: { creationMode: existing ? 'existing' : 'new' } } } },
    { provide: Router, useValue: router },
    { provide: CurriculumScenariosService, useValue: curriculum },
    { provide: KpaCatalogService, useValue: kpaCatalog },
    { provide: DomainCatalogService, useValue: domainCatalog },
    { provide: ScenarioDraftService, useValue: drafts },
    { provide: EvaluationAuthoringService, useValue: evaluation },
    { provide: PersonaAuthoringService, useValue: personas },
    { provide: ChatSessionService, useValue: chat },
    { provide: DestroyRef, useValue: { onDestroy: () => () => {} } },
  ] });
  const component = runInInjectionContext(injector, () => new CreateNewPageComponent());
  return { component, router, params, curriculum, kpaCatalog, domainCatalog, drafts, evaluation, personas, chat };
}

function completeSetup(component: CreateNewPageComponent): void {
  component.creationMethod = component.existingMode ? 'template' : 'scratch';
  if (component.existingMode) {
    component.sources = sourceFixtures;
    component.sourceId = 'database-1';
  }
  component.objective = 'Ask focused questions and establish rapport.';
  component.kpas = kpaFixtures;
  component.rubrics = rubricFixtures;
  component.rubricId = 10;
  component.behaviorGroups = [{ kpa: kpaFixtures[0], behaviors: behaviorFixtures }];
  component.toggleFocus(component.focusAreas[0].details);
  component.domain = 'Military';
  component.domainProfiles = domainFixtures;
  component.domainProfileId = 'military-navy';
  component.sceneCatalog = sceneCatalogFixture();
  component.sceneChoices = { catalogVersion: 'test-version' };
  component.sceneSelection = resolveSceneSelection(component.sceneCatalog, component.sceneChoices, {}, () => 0);
  component.buildingBlockValues = { ...structureFixture };
  component.sceneSourceId = 'database-1';
  component.stages[0].role = 'Complainant';
  component.selectedFactors = ['Age'];
  component.decisionPoints = decisionFixtures.map(point => ({ ...point }));
  component['decisionMapGeneratedSignature'] = component['decisionMapInputSignature'];
  component['structureInputSignature'] = component['structureContext'];
}

afterEach(() => vi.unstubAllGlobals());

describe('Create New mockup', () => {
  it.each([false, true])('preserves distinct character appearance through persona, draft and launch: existing=%s', async existing => {
    const { component, drafts, chat } = createComponent('kpa-focus', existing);
    completeSetup(component);
    component.randomizePersona();
    component.addStage();
    component.randomizePersona();
    await component.generateScenario();
    expect(component.generated).toBe(true);
    component.useDefaultAppearance();
    const subjectAppearance = { ...component.activeAppearance };
    component.activeStageIndex = 0;
    Object.assign(component.activeAppearance, { gender: 'FEMALE', skinTone: 'DARK', eyeColor: 'BLUE', skinAge: 'OLD' });
    const complainantAppearance = { ...component.activeAppearance };
    component.randomizePersona();
    await component.generatePersona();
    expect(component.activeAppearance).toEqual(complainantAppearance);
    expect(component.generated).toBe(true);
    component.ngDoCheck();
    const saved = drafts.save.mock.lastCall![0];
    const restored = createComponent('persona', existing, saved).component;
    expect(restored.stages.map(stage => stage.appearance)).toEqual([complainantAppearance, subjectAppearance]);
    await component.launchChat();
    expect(component.launchError).toBe('');
    expect(chat.startBuilderSession).toHaveBeenLastCalledWith(expect.objectContaining({
      avatarConfigurations: { complainant: complainantAppearance, subject: subjectAppearance },
      personas: expect.arrayContaining([expect.objectContaining({ voicePresentation: 'Female' })]),
    }));
    const firstLaunchKey = chat.startBuilderSession.mock.lastCall![0].launchKey;
    component.activeAppearance.eyeColor = 'BROWN';
    await component.launchChat();
    expect(component.launchError).toBe('');
    expect(chat.startBuilderSession).toHaveBeenCalledTimes(2);
    expect(chat.startBuilderSession.mock.lastCall![0].launchKey).not.toBe(firstLaunchKey);
  });

  it('shows appearance in summaries and keeps export columns aligned for incomplete personas', () => {
    const { component } = createComponent();
    component.useDefaultAppearance();
    component.activeAppearance.gender = 'FEMALE';
    component.activeAppearance.skinAge = null;
    expect(component.appearanceSummary(component.activeStage)).toContain('Avatar model: Female');
    expect(component.appearanceSummary(component.activeStage)).toContain('Apparent age: Unspecified');
    component.exportScenario();
    const workbook = vi.mocked(XLSX.writeFile).mock.lastCall![0];
    const rows = XLSX.utils.sheet_to_json<string[]>(workbook.Sheets['Personas'], { header: 1 });
    for (const [label, expected] of [['Avatar model', 'Female'], ['Skin tone', 'Light'],
      ['Eye color', 'Brown'], ['Apparent age', 'Unspecified']]) {
      expect(rows[1][rows[0].indexOf(label)]).toBe(expected);
    }
  });

  it('does not expose source participant sex as a character voice selection', async () => {
    const { component } = createComponent('details', true);
    completeSetup(component);
    component.sources = sourceFixtures;
    await component.selectSource('database-1');
    component.addStage();
    expect(component.stages[1].role).toBe('Subject');
    component.stages[1].role = 'Witness';
    await component.selectSource('database-2');
    expect(component.stages.every(stage => !stage.voicePresentation)).toBe(true);
  });

  it('does not launch if its stable retry identity cannot be saved', async () => {
    const { component, drafts, chat } = createComponent();
    completeSetup(component);
    component.randomizePersona();
    await component.generateScenario();
    drafts.save.mockImplementation(() => { throw new Error('Storage full'); });
    await component.launchChat();
    expect(chat.startBuilderSession).not.toHaveBeenCalled();
    expect(component.launchError).toContain('could not be saved locally');
  });

  it('assigns voice presentation automatically and persists it for retry', async () => {
    const { component, drafts, chat } = createComponent();
    completeSetup(component);
    component.randomizePersona();
    await component.generateScenario();
    expect(component.personasComplete).toBe(true);
    expect(component.launchReady).toBe(true);
    await component.launchChat();
    expect(chat.startBuilderSession).toHaveBeenCalledOnce();
    const saved = drafts.save.mock.lastCall![0];
    expect(saved.state.stages[0].voicePresentation).toBe('Female');
    expect(saved.state.launchKey).toMatch(/^[a-f0-9]{32}$/);
    expect(createComponent('persona', false, saved).component.activeStage.voicePresentation).toBe('Female');
    expect(chat.startBuilderSession.mock.lastCall![0].personas[0].voicePresentation).toBe('Female');
  });

  it('uses the emotion wheel labels for emotional-start options', () => {
    const wheelLabels = EMOTIONS.map(({ label }) => label);
    expect(EMOTION_OPTIONS).toEqual(wheelLabels);
    expect(PERSONA_FIELDS.find(({ key }) => key === 'emotion')?.options).toEqual(wheelLabels);
    expect(PERSONA_EMOTIONAL_STATE_OPTIONS).toEqual([...wheelLabels, 'Other']);
  });

  it.each([false, true])('offers no Other character choices and randomizes across every preset in existing=%s', existing => {
    const { component } = createComponent('kpa-focus', existing);
    expect(component.roles).toEqual(['Complainant', 'Witness', 'Subject']);
    for (const field of component.personaFields) expect(field.options).not.toContain('Other');
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.999999);
    try {
      component.randomizePersona();
      for (const field of component.personaFields) {
        expect(component.activeStage.traits[field.key]).toBe(field.options.at(-1));
      }
      random.mockReturnValue(0);
      component.randomizePersona();
      for (const field of component.personaFields) {
        expect(component.activeStage.traits[field.key]).toBe(field.options[0]);
      }
    } finally {
      random.mockRestore();
    }
    const template = readFileSync(new URL('./create-new-page.component.html', import.meta.url), 'utf8');
    expect(template).not.toContain('[(ngModel)]="activeStage.otherRole"');
    expect(template).not.toContain('[(ngModel)]="activeStage.otherTraits[field.key]"');
    expect(template).toContain('*ngIf="activeStage.role === \'Other\'" value="Other" disabled');
    expect(template).toContain('*ngIf="activeStage.traits[field.key] === \'Other\'" value="Other" disabled');
  });

  it('chooses an Existing source before Assessment without changing KPA selections', async () => {
    const { component, curriculum, evaluation, params } = createComponent('source', true);
    completeSetup(component);
    component.sourceId = '';
    component.sceneSourceId = '';
    params.next(convertToParamMap({ step: 'source' }));
    expect(component.step).toBe(0);
    expect(component.canAdvance).toBe(false);
    await component.selectCreationMethod('template');
    expect(curriculum.list).toHaveBeenCalledOnce();
    expect(component.canAdvance).toBe(false);
    expect(curriculum.buildingBlocks).not.toHaveBeenCalled();
    await component.selectSource('database-2');
    expect(component.canAdvance).toBe(true);
    expect(component.rubricId).toBe(10);
    expect(component.behaviors).toEqual(['1:101', '1:102', '1:103']);
    await component.generateDecisionDraft();
    expect(curriculum.buildingBlocks.mock.invocationCallOrder.at(-1))
      .toBeLessThan(evaluation.decisions.mock.invocationCallOrder[0]);
    expect(evaluation.decisions.mock.lastCall?.[0]).not.toHaveProperty('sceneSelection');
    expect(evaluation.decisions.mock.lastCall?.[0]).not.toHaveProperty('buildingBlockValues');
    await component.generateStructure();
    await component.generateScenario();
    expect(evaluation.scenario).toHaveBeenCalledWith(expect.objectContaining({
      mode: 'existing', curriculumScenarioId: 'database-2', decisionPoints: decisionFixtures,
    }));
    expect(component.routeBase).toBe('/scenario/existing');
  });

  it('returns to scratch without sending or resolving the previous template source', async () => {
    const { component, evaluation } = createComponent();
    completeSetup(component);
    await component.selectCreationMethod('template');
    await component.selectSource('database-1');
    component.buildingBlockValues = { settingId: 'Keep my authored setting' };
    await component.selectCreationMethod('scratch');
    expect(component.sourceId).toBe('');
    expect(component.sceneSourceId).toBe('');
    expect(component.extractedSceneSelection).toBeUndefined();
    expect(component.buildingBlockValues.settingId).toBe('Keep my authored setting');
    expect(component.methodComplete).toBe(true);
    await component.generateDecisionDraft();
    await component.generateStructure();
    await component.generateScenario();
    expect(evaluation.scenario).toHaveBeenCalledWith(expect.objectContaining({
      mode: 'new', curriculumScenarioId: '',
    }));
  });

  it('configures optional stages after summary without making the public incident stale', async () => {
    const { component, params, router } = createComponent();
    completeSetup(component);
    await component.generateScenario();
    params.next(convertToParamMap({ step: 'evaluation' }));
    expect(component.step).toBe(4);
    expect(component.canAdvance).toBe(true);
    component.navigate(1);
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('/scenario/new/persona');
    params.next(convertToParamMap({ step: 'persona' }));
    expect(component.step).toBe(5);
    component.addStage();
    component.addStage();
    expect(component.stages.map(stage => stage.role)).toEqual(['Complainant', 'Subject', 'Witness']);
    expect(component.generated).toBe(true);
    expect(component.stageRolesComplete).toBe(true);
    expect(component.canAdvance).toBe(false);
    component.removeStage(0);
    expect(component.stages).toHaveLength(3);
    component.stages.forEach((stage, index) => {
      component.selectStage(index);
      component.randomizePersona();
    });
    expect(component.canAdvance).toBe(true);
    component.navigate(1);
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('/scenario/new/review');
    component.selectedFactors.push('Religion');
    expect(component.generated).toBe(false);
    expect(component.launchReady).toBe(false);
  });

  it('hides structure values and editing controls, with stage setup only on Characters', () => {
    const template = readFileSync(new URL('./create-new-page.component.html', import.meta.url), 'utf8');
    const opportunities = template.split('<h2>Practice Opportunities</h2>')[1].split('<h2>Scenario Builder</h2>')[0];
    expect(opportunities).toContain('generatedInputsSection');
    expect(opportunities).toContain('Practice Opportunities');
    const builder = template.split('<h2>Scenario Builder</h2>')[1].split('<h2>Generate Scenario</h2>')[0];
    expect(builder).toContain('scenarioDomainSection');
    expect(builder).not.toContain('generatedInputsSection');
    expect(builder).not.toContain('Generated Scenario Structure');
    expect(builder).not.toContain('generatedStructureCard');
    expect(builder).not.toContain('editBuildingBlock');
    expect(builder).not.toContain('Generate all');
    expect(builder).toContain('Preparing scenario context automatically...');
    expect(builder).toContain('Retry Context');
    expect(builder).not.toContain('scenarioParticipantGrid');
    expect(template).toContain('scenarioParticipantGrid');
    expect(template).toContain('personaControlGrid');
    expect(template).toContain('Continue to {{ steps[step - firstStep + 1].label }}');
    expect(template).not.toContain('Accept Summary & Continue');
    expect(template).not.toContain('Performance Objective');
    expect(template).not.toContain('Generate Persona');
    expect(template).not.toContain('Creation Method');
  });

  it('blocks generation until assessment and practice opportunities are complete', async () => {
    const { component, evaluation } = createComponent();
    completeSetup(component);
    component.objective = '';
    component.rubricId = null;
    component.behaviors = [];
    component.stages[0].role = '';
    component.selectedFactors = [];
    component.decisionPoints = [{ cue: 'Unfinished decision', learnerBehavior: '', consequence: '' }];
    expect(component.kpaComplete).toBe(false);
    expect(component.detailsComplete).toBe(false);
    expect(component.structureReady).toBe(false);
    expect(component.structureDisabledReason).toContain('practice opportunities');
    await component.generateStructure();
    expect(evaluation.planStructure).not.toHaveBeenCalled();
    expect(component.buildingBlockValues).toEqual(structureFixture);
    await component.generateScenario();
    expect(evaluation.scenario).not.toHaveBeenCalled();
    expect(component.generationError).toContain('Complete Assessment');
  });

  it('explains why block generation is unavailable while Navy context is not ready', () => {
    const { component } = createComponent();
    completeSetup(component);
    component.sceneLoading = true;
    expect(component.structureReady).toBe(false);
    expect(component.structureDisabledReason).toContain('finish loading');
    component.sceneLoading = false;
    component.sceneError = 'Incompatible selection';
    expect(component.structureReady).toBe(false);
    expect(component.structureDisabledReason).toContain('error below');
    component.sceneError = '';
    expect(component.structureReady).toBe(true);
  });

  it('waits for the selected source extraction before enabling block generation', async () => {
    const { component, curriculum } = createComponent('source', true);
    completeSetup(component);
    component.sources = sourceFixtures;
    let finish!: (value: { catalogVersion: string }) => void;
    curriculum.buildingBlocks.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const pending = component.selectSource('database-1');
    expect(component.structureReady).toBe(false);
    expect(component.structureDisabledReason).toContain('finish loading');
    finish({ catalogVersion: 'test-version' });
    await pending;
    await component.generateDecisionDraft();
    expect(component.structureReady).toBe(true);
  });

  it('persists generated context without changing catalog IDs and passes it into scenario generation', async () => {
    const { component, evaluation, drafts } = createComponent();
    completeSetup(component);
    await component.generateScenario();
    expect(component.generated).toBe(true);
    const selection = { ...component.sceneSelection };
    evaluation.planStructure.mockResolvedValue(plannedStructure({ ...structureFixture, settingId: 'An AI-authored chart table' }));
    await component.generateStructure();
    expect(component.sceneSelection).toEqual(selection);
    expect(component.buildingBlockValue('settingId')).toBe('An AI-authored chart table');
    expect(component.generated).toBe(false);
    expect(drafts.save.mock.lastCall?.[0].state.buildingBlockValues).toEqual({ ...structureFixture, settingId: 'An AI-authored chart table' });
    await component.generateScenario();
    expect(evaluation.scenario.mock.lastCall?.[0].buildingBlockValues).toEqual(component.buildingBlockValues);
    expect(component.structure.find(field => field.label === 'Setting')?.value).toBe('An AI-authored chart table');
  });

  it.each([false, true])('automatically generates once on Scenario Builder in existing=%s', async existing => {
    const { component, evaluation } = createComponent(existing ? 'source' : 'kpa-focus', existing);
    completeSetup(component);
    if (existing) {
      component.creationMethod = 'template';
      component.sources = sourceFixtures;
      component.sourceId = 'database-1';
    }
    component.buildingBlockValues = {};
    const selection = { ...component.sceneSelection };
    component.ngDoCheck();
    await Promise.resolve();
    expect(evaluation.planStructure).not.toHaveBeenCalled();
    component.step = 3;
    component.ngDoCheck();
    component.ngDoCheck();
    expect(component.canAdvance).toBe(false);
    await Promise.resolve();
    expect(evaluation.planStructure).toHaveBeenCalledOnce();
    await Promise.resolve();
    expect(component.buildingBlockValues).toEqual(structureFixture);
    expect(component.sceneSelection).toEqual(selection);
    expect(component.canAdvance).toBe(true);
    component.ngDoCheck();
    await Promise.resolve();
    expect(evaluation.planStructure).toHaveBeenCalledOnce();
  });

  it('waits for prerequisites and requires explicit retry after a provider failure', async () => {
    const { component, evaluation } = createComponent();
    completeSetup(component);
    component.step = 3;
    component.buildingBlockValues = {};
    component.domainsLoading = true;
    component.ngDoCheck();
    await Promise.resolve();
    expect(evaluation.planStructure).not.toHaveBeenCalled();
    component.domainsLoading = false;
    evaluation.planStructure.mockRejectedValueOnce(new Error('Provider failed'));
    component.ngDoCheck();
    await Promise.resolve();
    await Promise.resolve();
    expect(component.structureError).toBe('Provider failed');
    expect(component.canAdvance).toBe(false);
    component.ngDoCheck();
    await Promise.resolve();
    expect(evaluation.planStructure).toHaveBeenCalledOnce();
    await component.generateStructure();
    expect(component.structureError).toBe('');
    expect(component.canAdvance).toBe(true);
  });

  it.each(['failure', 'stale', 'destroyed'])('preserves existing values on %s generation', async outcome => {
    const { component, evaluation } = createComponent();
    completeSetup(component);
    component.buildingBlockValues = { settingId: 'Keep my edit' };
    let resolve!: (value: ReturnType<typeof plannedStructure>) => void;
    let reject!: (reason: Error) => void;
    evaluation.planStructure.mockReturnValue(new Promise((done, fail) => { resolve = done; reject = fail; }));
    const pending = component.generateStructure();
    expect(component.structureBusy).toBe(true);
    expect(component.canAdvance).toBe(false);
    if (outcome === 'failure') reject(new Error('Provider failed'));
    else {
      if (outcome === 'stale') component.rubricId = 11;
      else component.ngOnDestroy();
      resolve(plannedStructure());
    }
    await pending;
    expect(component.buildingBlockValues).toEqual({ settingId: 'Keep my edit' });
    expect(component.structureBusy).toBe(false);
    if (outcome !== 'destroyed') expect(component.structureError).toBeTruthy();
  });

  it('allows characteristics to change while automatic context is pending', async () => {
    const { component, evaluation } = createComponent();
    completeSetup(component);
    let finish!: (value: ReturnType<typeof plannedStructure>) => void;
    evaluation.planStructure.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const pending = component.generateStructure();
    component.selectedFactors.push('Religion');
    component.otherDetails = 'Additional incident context';
    finish(plannedStructure());
    await pending;
    expect(component.structureError).toContain('context changed');
    expect(component.structureComplete).toBe(false);
  });

  it('does not request new context for complete restored values or after destruction', async () => {
    const first = createComponent();
    completeSetup(first.component);
    first.component.step = 3;
    first.component.ngDoCheck();
    const saved: ScenarioDraft = structuredClone(first.drafts.save.mock.lastCall![0]);
    const restored = createComponent('details', false, saved);
    await restored.component.loadKpas();
    await restored.component.loadDomains();
    restored.component.ngDoCheck();
    await Promise.resolve();
    expect(restored.evaluation.planStructure).not.toHaveBeenCalled();
    expect(restored.component.buildingBlockValues).toEqual(structureFixture);
    expect(restored.component.canAdvance).toBe(true);
    restored.component.buildingBlockValues = {};
    restored.component.ngDoCheck();
    restored.component.ngOnDestroy();
    await Promise.resolve();
    expect(restored.evaluation.planStructure).not.toHaveBeenCalled();
  });

  it('waits for source extraction and prepares fresh context after a source change', async () => {
    const { component, evaluation } = createComponent('source', true);
    completeSetup(component);
    component.sources = sourceFixtures;
    component.sourceId = 'database-1';
    component.step = 3;
    component.ngDoCheck();
    await Promise.resolve();
    expect(evaluation.planStructure).not.toHaveBeenCalled();
    const selection = component.selectSource('database-2');
    component.ngDoCheck();
    await selection;
    await component.generateDecisionDraft();
    component.ngDoCheck();
    await Promise.resolve();
    await Promise.resolve();
    expect(evaluation.planStructure).toHaveBeenCalledOnce();
    expect(evaluation.planStructure).toHaveBeenCalledWith(expect.objectContaining({
      mode: 'existing', curriculumScenarioId: 'database-2', roles: [],
      sceneSelection: { catalogVersion: 'test-version', settingId: 'a-settings' },
      buildingBlockValues: undefined,
    }));
    expect(component.structureComplete).toBe(true);
  });

  it('restores authored wording independently of automatic catalog grounding', () => {
    const { component, drafts } = createComponent();
    completeSetup(component);
    component.buildingBlockValues = { settingId: 'An edited setting', processId: 'An edited process' };
    component.ngDoCheck();
    const saved = drafts.save.mock.lastCall![0];
    const restored = createComponent('kpa-focus', false, saved).component;
    expect(restored.buildingBlockValues).toEqual(component.buildingBlockValues);
    expect(restored.sceneSelection).toEqual(component.sceneSelection);
  });

  it.each([false, true])('starts a new prepared chat with all resolved stage personas: existing=%s', async existing => {
    const { component, chat, router, drafts, personas } = createComponent('kpa-focus', existing);
    completeSetup(component);
    component.sources = sourceFixtures;
    component.sourceId = 'database-1';
    component.randomizePersona();
    component.addStage();
    component.activeStageIndex = 1;
    component.activeStage.role = 'Subject';
    component.randomizePersona();
    component.activeStage.traits.style = 'Other';
    component.activeStage.otherTraits.style = 'Reserved observer';
    component.activeStage.behaviorNotes = 'Stage two behavior';
    component.activeStage.personaNotes = 'Stage two notes';
    await component.generateScenario();
    component.step = 5;
    if (existing) { component.copyName = 'My saved copy'; component.saveCopy(); }
    expect(component.launchReady).toBe(true);
    await component.launchChat();
    expect(chat.startBuilderSession).toHaveBeenCalledWith({
      launchKey: expect.stringMatching(/^[a-f0-9]{32}$/),
      evaluation: expect.objectContaining({
        mode: existing ? 'existing' : 'new', curriculumScenarioId: existing ? 'database-1' : '',
        roles: ['Complainant', 'Subject'], ratingSystemId: 10,
      }),
      scenario: existing ? { ...scenarioFixture, title: 'My saved copy' } : scenarioFixture,
      avatarConfigurations: {
        complainant: { gender: null, skinTone: null, eyeColor: null, skinAge: null },
        subject: { gender: null, skinTone: null, eyeColor: null, skinAge: null },
      },
      personas: [
        expect.objectContaining({ traits: component.stages[0].traits, voicePresentation: 'Female' }),
        { traits: { ...component.activeStage.traits, style: 'Reserved observer' },
          behaviorNotes: 'Stage two behavior', personaNotes: 'Stage two notes', voicePresentation: 'Female' },
      ],
    });
    expect(personas.generate).toHaveBeenCalledTimes(2);
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('/chat/builder-chat');
    expect(drafts.clear).toHaveBeenCalledOnce();
    expect(component.launchError).toBe('');
    expect(component.launching).toBe(false);
  });

  it('disables Review while preparing, prevents duplicate launches and retains the draft on failure', async () => {
    const { component, chat, router, drafts, personas } = createComponent();
    completeSetup(component);
    component.randomizePersona();
    await component.generateScenario();
    let finish!: (value: boolean) => void;
    chat.startBuilderSession.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const pending = component.launchChat();
      expect(component.launchReady).toBe(false);
      component.navigate(-1);
      await component.launchChat();
      await vi.waitFor(() => expect(chat.startBuilderSession).toHaveBeenCalledOnce());
      expect(router.navigateByUrl).not.toHaveBeenCalledWith('/scenario/new/persona');
      chat.error = 'Case preparation was rejected';
      finish(false);
      await pending;
      expect(component.launchError).toBe(chat.error);
      expect(component.generated).toBe(true);
      expect(component.personasComplete).toBe(true);
      expect(drafts.save).toHaveBeenCalled();
      expect(personas.generate).toHaveBeenCalledOnce();
      await component.launchChat();
      expect(personas.generate).toHaveBeenCalledOnce();
      expect(component.launchError).toBe('');
      expect(router.navigateByUrl).toHaveBeenLastCalledWith('/chat/builder-chat');
    } finally { log.mockRestore(); }
  });

  it('does not queue chat with incomplete personas or stale Evaluation output', async () => {
    const { component, chat } = createComponent();
    completeSetup(component);
    await component.generateScenario();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await component.launchChat();
      expect(component.launchError).toContain('every stage persona');
      component.randomizePersona();
      component.objective = 'Updated objective';
      await component.launchChat();
      expect(component.launchError).toContain('up-to-date scenario');
      expect(chat.startBuilderSession).not.toHaveBeenCalled();
    } finally { log.mockRestore(); }
  });

  it('reopens the prepared chat without duplicating preparation when navigation fails', async () => {
    const { component, chat, router, drafts } = createComponent();
    completeSetup(component);
    component.randomizePersona();
    await component.generateScenario();
    router.navigateByUrl.mockResolvedValueOnce(false);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await component.launchChat();
      expect(component.launchError).toContain('navigation failed');
      expect(drafts.clear).not.toHaveBeenCalled();
      await component.launchChat();
      expect(chat.startBuilderSession).toHaveBeenCalledOnce();
      expect(drafts.clear).toHaveBeenCalledOnce();
      expect(component.launchError).toBe('');
    } finally { log.mockRestore(); }
  });

  it('does not navigate after leaving the builder during preparation', async () => {
    const { component, chat, router } = createComponent();
    completeSetup(component);
    component.randomizePersona();
    await component.generateScenario();
    let finish!: (value: boolean) => void;
    chat.startBuilderSession.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const pending = component.launchChat();
    component.ngOnDestroy();
    finish(true);
    await pending;
    expect(router.navigateByUrl).not.toHaveBeenCalledWith('/chat/builder-chat');
  });

  it('does not open a prepared chat after relevant inputs change during preparation', async () => {
    const { component, chat, router } = createComponent();
    completeSetup(component);
    component.randomizePersona();
    await component.generateScenario();
    let finish!: (value: boolean) => void;
    chat.startBuilderSession.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const pending = component.launchChat();
      await vi.waitFor(() => expect(chat.startBuilderSession).toHaveBeenCalledOnce());
      component.activeStage.personaNotes = 'Updated notes';
      finish(true);
      await pending;
      expect(component.launchError).toContain('builder changed');
      expect(router.navigateByUrl).not.toHaveBeenCalledWith('/chat/builder-chat');
    } finally { log.mockRestore(); }
  });

  it.each([false, true])('authors and persists the selected stage with resolved custom traits: existing=%s', async existing => {
    const { component, personas, drafts } = createComponent('kpa-focus', existing);
    completeSetup(component);
    component.sources = sourceFixtures;
    component.sourceId = 'database-1';
    component.addStage();
    component.activeStageIndex = 1;
    component.activeStage.role = 'Other';
    component.activeStage.otherRole = 'Supervisor';
    component.activeStage.traits.style = 'Other';
    component.activeStage.otherTraits.style = 'Reserved observer';
    component.activeStage.behaviorNotes = 'Keep answers concise.';
    component.activeStage.personaNotes = 'Worried about the process.';
    await component.generateScenario();
    personas.generate.mockResolvedValueOnce({
      ...personaFixture, traits: { ...personaFixture.traits, style: 'Thoughtful observer' },
    });
    await component.generatePersona();
    expect(personas.generate).toHaveBeenCalledWith({
      evaluation: expect.objectContaining({
        mode: existing ? 'existing' : 'new', curriculumScenarioId: existing ? 'database-1' : '',
        roles: ['Complainant', 'Supervisor'], kpas: selectedKpaFixtures,
      }),
      scenario: scenarioFixture, stageIndex: 1,
      traits: { style: 'Reserved observer', emotion: '', trust: '', communication: '', concern: '' },
      behaviorNotes: 'Keep answers concise.', personaNotes: 'Worried about the process.',
    });
    expect(component.stages[0].traits.style).toBe('');
    expect(component.activeStage.traits.style).toBe('Other');
    expect(component.activeStage.otherTraits.style).toBe('Thoughtful observer');
    expect(component.activeStage.traits.emotion).toBe('Other');
    expect(component.activeStage.otherTraits.emotion).toBe('Guarded');
    expect(component.activeStage.behaviorNotes).toBe(personaFixture.behaviorNotes);
    expect(component.activeStage.voicePresentation).toBe('Female');
    expect(component.generated).toBe(true);
    expect(component.personaComplete(component.activeStage)).toBe(true);
    component.step = 5;
    component.ngDoCheck();
    const saved: ScenarioDraft = drafts.save.mock.calls.at(-1)![0];
    const restored = createComponent('persona', existing, structuredClone(saved));
    expect(restored.component.steps[restored.component.step - restored.component.firstStep].key).toBe('persona');
    expect(restored.component.activeStageIndex).toBe(1);
    expect(restored.component.activeStage).toEqual(component.activeStage);
  });

  it('keeps pending generation tied to its stage when switching tabs and prevents duplicate actions', async () => {
    const { component, personas } = createComponent();
    completeSetup(component);
    component.addStage();
    component.stages[1].role = 'Witness';
    await component.generateScenario();
    component.activeStageIndex = 0;
    component.step = 5;
    let finish!: (value: typeof personaFixture) => void;
    personas.generate.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const pending = component.generatePersona();
    expect(component.activePersonaBusy).toBe(true);
    expect(component.canAdvance).toBe(false);
    component.activeStageIndex = 1;
    expect(component.activePersonaBusy).toBe(false);
    component.randomizePersona();
    await component.generatePersona();
    expect(personas.generate).toHaveBeenCalledOnce();
    finish(personaFixture);
    await pending;
    expect(component.stages[0].behaviorNotes).toBe(personaFixture.behaviorNotes);
    expect(component.stages[1].traits.style).toBe('');
    expect(component.personaBusy).toBe(false);
  });

  it.each(['scenario', 'notes', 'roles', 'destroyed'])('discards late persona results after %s changes', async change => {
    const { component, personas } = createComponent();
    completeSetup(component);
    component.addStage();
    component.stages[1].role = 'Witness';
    await component.generateScenario();
    const stage = component.activeStage;
    let finish!: (value: typeof personaFixture) => void;
    personas.generate.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const pending = component.generatePersona();
      if (change === 'scenario') component.objective = 'Updated objective';
      if (change === 'notes') stage.behaviorNotes = 'Author edit during request';
      if (change === 'roles') component.stages[0].role = 'Subject';
      if (change === 'destroyed') component.ngOnDestroy();
      finish(personaFixture);
      await pending;
      expect(stage.traits.style).toBe('');
      expect(component.personaBusy).toBe(false);
      if (change !== 'destroyed') expect(component.activePersonaError).toContain('Inputs changed');
    } finally { log.mockRestore(); }
  });

  it('retains existing persona input on failure and permits a retry', async () => {
    const { component, personas } = createComponent();
    completeSetup(component);
    await component.generateScenario();
    component.activeStage.traits.style = 'Cautious Professional';
    component.activeStage.behaviorNotes = 'Author notes';
    const original = structuredClone(component.activeStage);
    personas.generate.mockRejectedValueOnce(new Error('Provider unavailable'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await component.generatePersona();
      expect(component.activePersonaError).toBe('Provider unavailable');
      expect(component.activeStage).toEqual(original);
      expect(component.personaBusy).toBe(false);
      await component.generatePersona();
      expect(component.activePersonaError).toBe('');
      expect(component.activeStage.traits).toEqual({ ...personaFixture.traits, emotion: 'Other' });
      expect(component.activeStage.otherTraits.emotion).toBe('Guarded');
    } finally { log.mockRestore(); }
  });

  it('rejects missing/stale scenarios and incomplete custom selections without an API call', async () => {
    const { component, personas } = createComponent();
    completeSetup(component);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await component.generatePersona();
      expect(component.activePersonaError).toContain('up-to-date scenario');
      await component.generateScenario();
      component.activeStage.traits.style = 'Other';
      await component.generatePersona();
      expect(component.activePersonaError).toContain('custom persona');
      expect(personas.generate).not.toHaveBeenCalled();
      component.objective = 'Changed objective';
      await component.generatePersona();
      expect(component.activePersonaError).toContain('up-to-date scenario');
    } finally { log.mockRestore(); }
  });

  it('randomizes only the active traits locally, preserving notes and other stages', () => {
    const { component, personas } = createComponent();
    component.addStage();
    component.activeStageIndex = 1;
    component.activeStage.behaviorNotes = 'Retain behavior';
    component.activeStage.personaNotes = 'Retain persona';
    component.activeStage.otherTraits.style = 'Old custom choice';
    component.randomizePersona();
    expect(personas.generate).not.toHaveBeenCalled();
    expect(component.stages[0].traits.style).toBe('');
    expect(component.activeStage.otherTraits.style).toBe('');
    expect(component.activeStage.behaviorNotes).toBe('Retain behavior');
    expect(component.activeStage.personaNotes).toBe('Retain persona');
    for (const field of component.personaFields) {
      expect(field.options).toContain(component.activeStage.traits[field.key]);
      expect(component.activeStage.traits[field.key]).not.toBe('Other');
    }
  });

  it('generates Existing from its source without inventing hidden scenario factors', async () => {
    const { component, evaluation } = createComponent('source', true);
    completeSetup(component);
    await component.loadSources();
    component.selectedFactors = [];
    component.selectedComplexities = [];
    await component.generateDecisionDraft();
    await component.generateStructure();
    expect(component.detailsComplete).toBe(true);
    await component.generateScenario();
    expect(evaluation.scenario).toHaveBeenCalledWith(expect.objectContaining({
      mode: 'existing', curriculumScenarioId: 'database-1', scenarioFactors: [], scenarioComplexities: [],
    }));
    expect(component.generated).toBe(true);
  });

  it('generates accepted opportunities before details, scenario, and persona requests', async () => {
    const { component, evaluation, personas } = createComponent();
    completeSetup(component);
    component.buildingBlockValues = {};
    component['structureInputSignature'] = '';
    await component.generateDecisionDraft();
    await component.generateStructure();
    await component.generateScenario();
    await component.generatePersona();

    const decisionOrder = evaluation.decisions.mock.invocationCallOrder[0];
    const structureOrder = evaluation.planStructure.mock.invocationCallOrder[0];
    const scenarioOrder = evaluation.scenario.mock.invocationCallOrder[0];
    const personaOrder = personas.generate.mock.invocationCallOrder[0];
    expect(decisionOrder).toBeLessThan(structureOrder);
    expect(structureOrder).toBeLessThan(scenarioOrder);
    expect(scenarioOrder).toBeLessThan(personaOrder);
    expect(evaluation.planStructure.mock.lastCall?.[0].decisionPoints).toEqual(decisionFixtures);
    expect(evaluation.scenario.mock.lastCall?.[0].decisionPoints).toEqual(decisionFixtures);
    expect(personas.generate.mock.lastCall?.[0].evaluation.decisionPoints).toEqual(decisionFixtures);
    expect(evaluation.decisions.mock.lastCall?.[0]).not.toHaveProperty('scenario');
    expect(evaluation.decisions.mock.lastCall?.[0]).not.toHaveProperty('sceneSelection');
    expect(evaluation.decisions.mock.lastCall?.[0]).not.toHaveProperty('buildingBlockValues');
    expect(evaluation.decisions.mock.lastCall?.[0].roles).toEqual([]);
    expect(component.generated).toBe(true);
  });

  it.each([false, true])('sends the selected objective, identities, roles, factors and decisions to real authoring: existing=%s', async existing => {
    const { component, evaluation } = createComponent('kpa-focus', existing);
    completeSetup(component);
    component.sources = sourceFixtures;
    component.sourceId = 'database-1';
    component.otherDetails = 'Retain source uncertainty';
    await component.generateDecisionDraft();
    component.stages[0].role = 'Other';
    component.stages[0].otherRole = 'Supervisor';
    component.decisionPoints = [{ cue: 'Custom cue', learnerBehavior: 'Custom behavior', consequence: 'Evidence' }];
    await component.generateStructure();
    await component.generateScenario();
    expect(evaluation.scenario).toHaveBeenCalledWith({
      mode: existing ? 'existing' : 'new', curriculumScenarioId: existing ? 'database-1' : '',
      domainProfileId: 'military-navy', performanceObjective: component.objective,
      ratingSystemId: 10, ratingSystemName: 'I2ST assessment rubric',
      kpas: selectedKpaFixtures, roles: [], scenarioFactors: ['Age'],
      scenarioComplexities: [], otherDetails: 'Retain source uncertainty', decisionPoints: component.decisionPoints,
      sceneSelection: component.sceneSelection,
      buildingBlockValues: structureFixture,
    });
    expect(component.title).toBe(scenarioFixture.title);
    expect(component.summary).toBe(scenarioFixture.summary);
    expect(component.generated).toBe(true);
    await component.generateDecisionDraft();
    expect(evaluation.decisions.mock.lastCall?.[0].decisionPoints).toEqual([
      { cue: 'Custom cue', learnerBehavior: 'Custom behavior', consequence: 'Evidence' },
    ]);
    expect(component.decisionPoints).toEqual(decisionFixtures);
    expect(component.generated).toBe(false);
  });

  it('gates Next and duplicate actions while generating, and rejects stale results', async () => {
    const { component, evaluation } = createComponent();
    completeSetup(component);
    component.step = 4;
    let finish!: (value: typeof scenarioFixture) => void;
    evaluation.scenario.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const pending = component.generateScenario();
    expect(component.generatingScenario).toBe(true);
    expect(component.canAdvance).toBe(false);
    await component.generateScenario();
    await component.generateDecisionDraft();
    expect(evaluation.scenario).toHaveBeenCalledOnce();
    expect(evaluation.decisions).not.toHaveBeenCalled();
    component.objective = 'Changed objective';
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    finish(scenarioFixture);
    await pending;
    expect(component.generatedScenario).toBeNull();
    expect(component.generationError).toContain('Inputs changed');
    expect(component.generatingScenario).toBe(false);
    await component.generateDecisionDraft();
    await component.generateStructure();
    await component.generateScenario();
    expect(component.generationError).toBe('');
    expect(component.canAdvance).toBe(true);
    component.decisionPoints[0].cue = 'An edited cue';
    expect(component.generated).toBe(false);
    expect(component.canAdvance).toBe(false);
    log.mockRestore();
  });

  it('preserves editable decisions on errors and refuses incomplete input without API calls', async () => {
    const { component, evaluation } = createComponent();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await component.generateScenario();
    expect(component.generationError).toContain('Complete Assessment');
    expect(evaluation.scenario).not.toHaveBeenCalled();
    completeSetup(component);
    component.decisionPoints[0] = { cue: 'Partial cue', learnerBehavior: '', consequence: '' };
    await component.generateScenario();
    expect(component.generationError).toContain('Complete Assessment');
    expect(evaluation.scenario).not.toHaveBeenCalled();
    component.decisionPoints = decisionFixtures.map(point => ({ ...point }));
    evaluation.decisions.mockRejectedValueOnce(new Error('Provider unavailable'));
    await component.generateDecisionDraft();
    expect(component.decisionError).toBe('Provider unavailable');
    expect(component.decisionPoints).toEqual(decisionFixtures);
    expect(component.generatingDecisions).toBe(false);
    evaluation.scenario.mockRejectedValueOnce(new Error('Sign in again'));
    await component.generateScenario();
    expect(component.generationError).toBe('Sign in again');
    expect(component.generated).toBe(false);
    log.mockRestore();
  });

  it('does not save or apply a response after the builder was destroyed', async () => {
    const { component, evaluation, drafts } = createComponent();
    completeSetup(component);
    let finish!: (value: typeof scenarioFixture) => void;
    evaluation.scenario.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const pending = component.generateScenario();
    component.ngOnDestroy();
    const savedCount = drafts.save.mock.calls.length;
    finish(scenarioFixture);
    await pending;
    expect(component.generatedScenario).toBeNull();
    expect(drafts.save).toHaveBeenCalledTimes(savedCount);
  });

  it('does not treat an old mockup generated flag as a backend result on restore', () => {
    const first = createComponent();
    first.component.ngDoCheck();
    const saved: ScenarioDraft = structuredClone(first.drafts.save.mock.calls[0][0]);
    saved.state.generated = true;
    const restored = createComponent('evaluation', false, saved);
    expect(restored.component.generated).toBe(false);
    expect(restored.component.generatedScenario).toBeNull();
  });

  it.each([false, true])('restores all draft inputs and the Scenario Builder route before catalogs load: existing=%s', async existing => {
    const first = createComponent('kpa-focus', existing);
    completeSetup(first.component);
    first.component.sources = sourceFixtures;
    first.component.sourceId = 'database-1';
    first.component.step = 3;
    first.component.otherDetails = 'Keep this text after refresh.';
    first.component.addStage();
    first.component.stages[1].role = 'Witness';
    first.component.activeStageIndex = 1;
    first.component.randomizePersona();
    await first.component.generateDecisionDraft();
    await first.component.generateStructure();
    await first.component.generateScenario();
    first.component.ngDoCheck();
    const draft: ScenarioDraft = first.drafts.save.mock.calls.at(-1)![0];
    const restoredDraft = structuredClone(draft);
    restoredDraft.state.domain = 'Civilian';
    restoredDraft.state.domainProfileId = 'general-workplace';
    const refreshed = createComponent('details', existing, restoredDraft);
    expect(refreshed.component.step).toBe(3);
    expect(refreshed.router.navigateByUrl).not.toHaveBeenCalled();
    expect(refreshed.component.otherDetails).toBe('Keep this text after refresh.');
    expect(refreshed.component.stages).toEqual(first.component.stages);
    expect(refreshed.component.activeStageIndex).toBe(1);
    expect(refreshed.component.decisionPoints).toEqual(first.component.decisionPoints);
    expect(refreshed.component.domain).toBe('Military');
    expect(refreshed.component.domainProfileId).toBe('military-navy');
    expect(refreshed.component.sourceId).toBe('database-1');
    expect(refreshed.component.behaviors).toEqual(['1:101', '1:102', '1:103']);
    await refreshed.component.loadKpas();
    expect(refreshed.kpaCatalog.behaviors).toHaveBeenCalledWith(kpaFixtures[0]);
    expect(refreshed.component.behaviors).toEqual(['1:101', '1:102', '1:103']);
    await refreshed.component.loadDomains();
    if (existing) await refreshed.component.loadSources();
    expect(refreshed.component.kpaComplete).toBe(true);
    expect(refreshed.component.detailsComplete).toBe(true);
    expect(refreshed.component.generated).toBe(true);
  });

  it('saves nested edits and navigation without redundant storage writes', () => {
    const { component, drafts } = createComponent();
    component.ngDoCheck();
    component.ngDoCheck();
    expect(drafts.save).toHaveBeenCalledOnce();
    component.stages[0].traits.style = 'A custom trait';
    component.objective = 'Objective';
    component.ngDoCheck();
    expect(drafts.save).toHaveBeenCalledTimes(2);
    component.step = 1;
    component.ngDoCheck();
    expect(drafts.save.mock.calls.at(-1)?.[0].step).toBe(1);
    component.otherDetails = 'Last edit';
    component.ngOnDestroy();
    expect(drafts.save.mock.calls.at(-1)?.[0].state.otherDetails).toBe('Last edit');
  });

  it('does not restore the other creation mode or bypass unvisited steps', () => {
    const first = createComponent();
    first.component.ngDoCheck();
    const draft: ScenarioDraft = first.drafts.save.mock.calls[0][0];
    const otherMode = createComponent('details', true, draft);
    expect(otherMode.component.step).toBe(0);
    const unvisited = createComponent('review', false, draft);
    expect(unvisited.component.step).toBe(1);
  });

  it('shows storage failures and retries saving without marking failed writes as saved', () => {
    const { component, drafts } = createComponent();
    drafts.save.mockImplementationOnce(() => { throw new Error('Storage full'); });
    component.ngDoCheck();
    expect(component.draftError).toBe('Storage full');
    component.ngDoCheck();
    expect(drafts.save).toHaveBeenCalledTimes(2);
    expect(component.draftError).toBe('');
  });

  it('keeps restored selections on behavior lookup failure and retry', async () => {
    const first = createComponent();
    completeSetup(first.component);
    await first.component.generateScenario();
    first.component.step = 4;
    first.component.ngDoCheck();
    const saved: ScenarioDraft = structuredClone(first.drafts.save.mock.calls.at(-1)![0]);
    const { component, kpaCatalog, router } = createComponent('evaluation', false, saved);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    kpaCatalog.behaviors.mockRejectedValueOnce(new Error('Temporary outage'));
    await component.loadKpas();
    expect(component.steps[component.step - component.firstStep].key).toBe('evaluation');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(component.behaviors).toEqual(saved.state.behaviors);
    await component.loadBehaviors();
    expect(component.behaviorsError).toBe('');
    expect(component.behaviors).toEqual(saved.state.behaviors);
    await component.loadDomains();
    expect(component.generated).toBe(true);
    log.mockRestore();
  });

  it('selects an Existing source before Assessment and preserves it through Review', async () => {
    const { component, router, params } = createComponent('source', true);
    expect(component.steps.map(step => step.label)).toEqual(['Source', 'Assessment', 'Practice Opportunities', 'Scenario Builder', 'Generate Scenario', 'Characters', 'Review']);
    expect(component.step).toBe(0);
    expect(component.canAdvance).toBe(false);
    router.navigateByUrl.mockClear();
    component.navigate(1);
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    await component.loadSources();
    expect(component.sourceId).toBe('');
    expect(component.copyName).toBe('');
    completeSetup(component);
    await component.selectSource(component.sources[1].id);
    expect(component.canAdvance).toBe(true);
    component.navigate(1);
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('/scenario/existing/kpa-focus');
    params.next(convertToParamMap({ step: 'kpa-focus' }));
    expect(component.step).toBe(1);
    await component.selectSource(component.sources[1].id);
    component.navigate(-1);
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('/scenario/existing/source');
    expect(component.source?.text).toBe(component.sources[1].text);
    await component.selectSource(component.sourceId);
    await component.generateDecisionDraft();
    await component.generateStructure();
    await component.generateScenario();
    component.randomizePersona();
    params.next(convertToParamMap({ step: 'review' }));
    expect(component.step).toBe(6);
    expect(component.steps[component.step - component.firstStep].label).toBe('Review');
    expect(component.summary).toBe(scenarioFixture.summary);
  });

  it('only loads the library for Create from Existing on initialization', async () => {
    const fresh = createComponent();
    fresh.component.ngOnInit();
    expect(fresh.curriculum.list).not.toHaveBeenCalled();
    const existing = createComponent('source', true);
    existing.component.ngOnInit();
    expect(existing.curriculum.list).toHaveBeenCalledOnce();
    await Promise.resolve();
    expect(existing.component.sources).toEqual(sourceFixtures);
  });

  it('blocks Next while loading, shows errors, and supports retry without mock fallback', async () => {
    const { component, curriculum } = createComponent('source', true);
    component.step = 0;
    let resolve!: (value: typeof sourceFixtures) => void;
    curriculum.list.mockReturnValueOnce(new Promise(done => { resolve = done; }));
    const loading = component.loadSources();
    expect(component.sourcesLoading).toBe(true);
    expect(component.canAdvance).toBe(false);
    resolve(sourceFixtures);
    await loading;
    await component.selectSource('database-1');
    expect(component.canAdvance).toBe(true);
    curriculum.list.mockRejectedValueOnce(new Error('Library unavailable'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await component.loadSources();
    expect(component.sourcesError).toBe('Library unavailable');
    expect(component.sourcesLoading).toBe(false);
    expect(component.canAdvance).toBe(false);
    expect(log).toHaveBeenCalled();
    await component.loadSources();
    expect(component.sourcesError).toBe('');
    expect(component.canAdvance).toBe(true);
    log.mockRestore();
  });

  it('keeps an empty library empty and blocks progression', async () => {
    const { component, curriculum } = createComponent('source', true);
    curriculum.list.mockResolvedValueOnce([]);
    await component.loadSources();
    expect(component.sources).toEqual([]);
    expect(component.sourcesError).toBe('');
    expect(component.canAdvance).toBe(false);
  });

  it('redirects existing deep links to Source before Assessment', () => {
    const { component, router } = createComponent('review', true);
    expect(component.step).toBe(0);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/scenario/existing/source', { replaceUrl: true });
  });

  it('starts with SAMPLE six New steps and blocks incomplete navigation', () => {
    const { component, router } = createComponent();
    expect(component.steps.map(step => step.label)).toEqual(['Assessment', 'Practice Opportunities', 'Scenario Builder', 'Generate Scenario', 'Characters', 'Review']);
    expect(component.canAdvance).toBe(false);
    component.navigate(1);
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('selects and deselects full focus areas while preserving individual selections', () => {
    const { component } = createComponent();
    completeSetup(component);
    component.behaviors = [];
    component.toggleFocus(component.focusAreas[0].details);
    expect(component.focusSelected(component.focusAreas[0].details)).toBe(true);
    component.toggle(component.behaviors, '1:102');
    expect(component.focusPartial(component.focusAreas[0].details)).toBe(true);
    expect(component.focusTitles).toEqual(['Empathy & Support']);
    expect(component.selectedBehaviorTitles).toEqual(['Empathy & Reassurance', 'Crisis Management']);
    component.toggleFocus(component.focusAreas[0].details);
    component.toggleFocus(component.focusAreas[0].details);
    expect(component.behaviors).toEqual([]);
  });

  it('loads rubrics in both modes, starts unchecked, and clears incompatible choices when switching', async () => {
    for (const existing of [false, true]) {
      const { component, kpaCatalog } = createComponent(existing ? 'source' : 'kpa-focus', existing);
      await component.loadKpas();
      expect(kpaCatalog.list).toHaveBeenCalledOnce();
      expect(component.kpas).toEqual(kpaFixtures);
      expect(component.rubrics).toEqual(rubricFixtures);
      await component.selectRubric(10);
      component.objective = 'Practice listening';
      expect(component.behaviors).toEqual([]);
      expect(component.kpaComplete).toBe(false);
      expect(component.focusAreas.map(area => area.title)).toEqual(['Empathy & Support', 'Communication Skills']);
      component.focusAreas.forEach(area => component.toggleFocus(area.details));
      expect(component.behaviors).toEqual(['1:101', '1:102', '1:103', '2:101', '2:201']);
      expect(component.kpaComplete).toBe(true);
      component.generatedScenario = scenarioFixture;
      kpaCatalog.behaviors.mockResolvedValueOnce([{ id: '201', title: 'Clarity', description: '' }]);
      await component.selectRubric(11);
      expect(kpaCatalog.behaviors).toHaveBeenLastCalledWith(kpaFixtures[2]);
      expect(component.behaviors).toEqual([]);
      expect(component.generated).toBe(false);
      expect(component.kpaComplete).toBe(false);
      component.toggleFocus(component.focusAreas[0].details);
      expect(component.kpaComplete).toBe(true);
      expect(component.behaviorTitle('1:201')).toBe('Clarity');
    }
  });

  it('ignores stale behavior responses after changing rubric', async () => {
    const { component, kpaCatalog } = createComponent();
    await component.loadKpas();
    let finish!: (value: KpaBehavior[]) => void;
    kpaCatalog.behaviors.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const oldRequest = component.selectRubric(10);
    expect(component.behaviorsLoading).toBe(true);
    kpaCatalog.behaviors.mockResolvedValueOnce([{ id: '201', title: 'New selection', description: '' }]);
    await component.selectRubric(11);
    finish(behaviorFixtures);
    await oldRequest;
    expect(component.rubricId).toBe(11);
    expect(component.availableBehaviors.map(behavior => behavior.id)).toEqual(['1:201']);
    expect(component.behaviors).toEqual([]);
    expect(component.behaviorsLoading).toBe(false);
  });

  it.each([
    [false, 10], [true, 10], [false, 11], [true, 11],
  ] as const)('carries rubric and selected KPAs through generation, persona, export, and launch: existing=%s rubric=%s', async (existing, rubricId) => {
    const { component, evaluation, personas, chat, drafts } = createComponent('kpa-focus', existing);
    completeSetup(component);
    component.sources = sourceFixtures;
    component.sourceId = 'database-1';
    await component.selectRubric(rubricId);
    component.objective = '';
    component.focusAreas.forEach(area => component.toggleFocus(area.details));
    const kpas = rubricId === 10
      ? [...selectedKpaFixtures, { id: 2, title: 'Communication Skills', behaviors: communicationFixtures }]
      : selectedKpaFixtures;
    const rubricName = rubricFixtures.find(rubric => rubric.id === rubricId)!.name;
    expect(component.selectedKpas).toEqual(kpas);
    expect(component.focusTitles).toEqual(kpas.map(kpa => kpa.title));
    expect(component.selectedRubric).toEqual({ id: rubricId, name: rubricName });
    expect(component.performanceObjective).toContain('Empathy & Support: Empathy & Reassurance');
    const assessment = { ratingSystemId: rubricId, ratingSystemName: rubricName, kpas };
    component.ngDoCheck();
    expect(drafts.save.mock.lastCall![0].state).toEqual(expect.objectContaining({
      rubricId, kpa: '', behaviors: component.behaviors,
    }));
    await component.generateDecisionDraft();
    await component.generateStructure();
    expect(evaluation.planStructure).toHaveBeenLastCalledWith(expect.objectContaining({
      ...assessment, decisionPoints: decisionFixtures,
    }));
    await component.generateScenario();
    expect(evaluation.scenario).toHaveBeenLastCalledWith(expect.objectContaining(assessment));
    expect(evaluation.scenario.mock.lastCall?.[0]).not.toHaveProperty('kpaId');
    expect(evaluation.decisions).toHaveBeenLastCalledWith(expect.objectContaining({
      ...assessment, decisionPoints: [],
    }));
    await component.generateScenario();
    await component.generatePersona();
    expect(personas.generate).toHaveBeenLastCalledWith(expect.objectContaining({
      evaluation: expect.objectContaining(assessment),
    }));
    component.exportScenario();
    const workbook = vi.mocked(XLSX.writeFile).mock.lastCall![0];
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets['Assessment'], { header: 1 });
    expect(rows).toHaveLength(1 + kpas.reduce((count, kpa) => count + kpa.behaviors.length, 0));
    for (const kpa of kpas) {
      for (const behavior of kpa.behaviors) {
        expect(rows).toContainEqual([rubricId, rubricName, kpa.id, kpa.title, behavior.id, behavior.title]);
      }
    }
    const scenarioRows = XLSX.utils.sheet_to_json(workbook.Sheets['Scenario'], { header: 1 });
    expect(scenarioRows).toContainEqual(['Rubric', rubricName]);
    expect(scenarioRows).toContainEqual(['Rating System ID', rubricId]);
    if (existing) {
      component.copyName = 'Whole rubric scenario copy';
      component.saveCopy();
    }
    await component.launchChat();
    expect(chat.startBuilderSession).toHaveBeenLastCalledWith(expect.objectContaining({
      evaluation: expect.objectContaining(assessment),
    }));
  });

  it('scopes matching behavior IDs to their KPA and maintains independent mixed states', async () => {
    const { component } = createComponent();
    await component.loadKpas();
    await component.selectRubric(10);
    component.toggle(component.behaviors, '1:101');
    expect(component.focusPartial(component.focusAreas[0].details)).toBe(true);
    expect(component.focusPartial(component.focusAreas[1].details)).toBe(false);
    expect(component.selectedKpas).toEqual([{ ...selectedKpaFixtures[0], behaviors: [behaviorFixtures[0]] }]);
    component.toggleFocus(component.focusAreas[1].details);
    component.toggleFocus(component.focusAreas[0].details);
    expect(component.selectedKpas).toHaveLength(2);
    component.toggleFocus(component.focusAreas[1].details);
    expect(component.selectedKpas).toEqual(selectedKpaFixtures);
  });

  it('ignores a stale response when switching away and back to the same rubric', async () => {
    const { component, kpaCatalog } = createComponent();
    await component.loadKpas();
    let finish!: (value: KpaBehavior[]) => void;
    kpaCatalog.behaviors.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const pending = component.selectRubric(10);
    await component.selectRubric(11);
    await component.selectRubric(10);
    component.toggleFocus(component.focusAreas[0].details);
    finish([{ id: '999', title: 'Stale', description: '' }]);
    await pending;
    expect(component.behaviors).toEqual(['1:101', '1:102', '1:103']);
    expect(component.availableBehaviors.some(behavior => behavior.id === '1:999')).toBe(false);
  });

  it('migrates a legacy single-KPA draft without selecting the rest of its rubric', async () => {
    const first = createComponent();
    completeSetup(first.component);
    first.component.ngDoCheck();
    const saved: ScenarioDraft = structuredClone(first.drafts.save.mock.lastCall![0]);
    delete saved.state.rubricId;
    saved.state.kpa = '10:1';
    saved.state.behaviors = ['102'];
    const { component } = createComponent('kpa-focus', false, saved);
    await component.loadKpas();
    expect(component.rubricId).toBe(10);
    expect(component.kpa).toBe('');
    expect(component.behaviors).toEqual(['1:102']);
    expect(component.selectedKpas).toEqual([{ ...selectedKpaFixtures[0], behaviors: [behaviorFixtures[1]] }]);
    expect(component.focusAreas).toHaveLength(2);
    expect(component.kpaComplete).toBe(true);
    await component.loadKpas();
    expect(component.behaviors).toEqual(['1:102']);
  });

  it('restores a multi-KPA draft and requires review when a saved behavior disappears', async () => {
    const first = createComponent();
    completeSetup(first.component);
    await first.component.selectRubric(10);
    first.component.focusAreas.forEach(area => first.component.toggleFocus(area.details));
    first.component.ngDoCheck();
    const saved: ScenarioDraft = structuredClone(first.drafts.save.mock.lastCall![0]);
    const { component, kpaCatalog } = createComponent('kpa-focus', false, saved);
    await component.loadKpas();
    expect(component.behaviors).toEqual(saved.state.behaviors);
    expect(component.selectedKpas).toHaveLength(2);
    kpaCatalog.behaviors.mockResolvedValueOnce([behaviorFixtures[0]]);
    await component.loadBehaviors();
    expect(component.assessmentWarning).toContain('no longer available');
    expect(component.kpaComplete).toBe(false);
    expect(component.behaviors).not.toContain('1:102');
    component.toggleFocus(component.focusAreas[1].details);
    expect(component.assessmentWarning).toBe('');
    expect(component.kpaComplete).toBe(true);
  });

  it('does not expose partially loaded groups or allow more than 100 selected behaviors', async () => {
    const { component, kpaCatalog } = createComponent();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await component.loadKpas();
    kpaCatalog.behaviors.mockRejectedValueOnce(new Error('One group failed'));
    await component.selectRubric(10);
    expect(component.focusAreas).toEqual([]);
    expect(component.kpaComplete).toBe(false);
    await component.loadBehaviors();
    expect(component.focusAreas).toHaveLength(2);
    const many = Array.from({ length: 101 }, (_, index) => ({ id: String(index + 1), title: `Behavior ${index}`, description: '' }));
    component.behaviorGroups = [{ kpa: kpaFixtures[0], behaviors: many }];
    component.toggleFocus(component.focusAreas[0].details);
    expect(component.behaviors).toHaveLength(101);
    expect(component.kpaComplete).toBe(false);
    component.toggle(component.behaviors, '1:101');
    expect(component.kpaComplete).toBe(true);
    log.mockRestore();
  });

  it('uses rubric options rather than a hard-coded optgroup in the Assessment template', () => {
    const template = readFileSync(new URL('./create-new-page.component.html', import.meta.url), 'utf8');
    expect(template).toContain('let option of rubrics');
    expect(template).toContain('[ngValue]="option.id"');
    expect(template).toContain('{{ option.name }}');
    expect(template).not.toContain('<optgroup');
    expect(template).not.toContain('selectKpa(');
  });

  it.each([false, true])('offers every organization rubric, even without KPA rows: existing=%s', async existing => {
    const { component, kpaCatalog } = createComponent(existing ? 'source' : 'kpa-focus', existing);
    const organizationRubrics = [
      ...rubricFixtures, { id: 20, name: 'Organization communication rubric' },
      { id: 30, name: 'Organization communication rubric' },
    ];
    kpaCatalog.rubrics.mockResolvedValue(organizationRubrics);
    await component.loadKpas();
    expect(component.rubrics).toEqual(organizationRubrics);
    expect(component.rubricId).toBeNull();
    for (const rubric of organizationRubrics) {
      await component.selectRubric(rubric.id);
      expect(component.selectedRubric).toEqual(rubric);
      expect(component.behaviors).toEqual([]);
      expect(component.kpaComplete).toBe(false);
    }
    expect(component.focusAreas).toEqual([]);
    expect(component.behaviorsError).toBe('');
  });

  it.each([false, true])('uses only the returned non-default organization catalog: existing=%s', async existing => {
    for (const organization of ['A', 'B']) {
      const { component, kpaCatalog } = createComponent(existing ? 'source' : 'kpa-focus', existing);
      const rubric = { id: organization === 'A' ? 20 : 30, name: `Organization ${organization} rubric` };
      const kpa = { ...kpaFixtures[0], key: `${rubric.id}:1`, ratingSystemId: rubric.id };
      kpaCatalog.rubrics.mockResolvedValue([rubric]);
      kpaCatalog.list.mockResolvedValue([kpa]);
      await component.loadKpas();
      expect(component.rubrics).toEqual([rubric]);
      expect(component.rubricId).toBeNull();
      await component.selectRubric(rubric.id);
      expect(kpaCatalog.behaviors).toHaveBeenCalledOnce();
      expect(kpaCatalog.behaviors).toHaveBeenCalledWith(kpa);
      component.toggleFocus(component.focusAreas[0].details);
      expect(component.kpaComplete).toBe(true);
      expect(component.selectedRubric).toEqual(rubric);
    }
  });

  it.each([false, true])('clears an unavailable saved rubric rather than replacing it with another organization rubric: existing=%s', async existing => {
    const first = createComponent('kpa-focus', existing);
    completeSetup(first.component);
    first.component.ngDoCheck();
    const saved: ScenarioDraft = structuredClone(first.drafts.save.mock.lastCall![0]);
    const { component, kpaCatalog, evaluation, drafts } = createComponent('kpa-focus', existing, saved);
    const rubric = { id: 30, name: 'New organization rubric' };
    kpaCatalog.rubrics.mockResolvedValue([rubric]);
    await component.loadKpas();
    expect(component.rubrics).toEqual([rubric]);
    expect(component.rubricId).toBeNull();
    expect(component.selectedRubric).toBeUndefined();
    expect(component.behaviors).toEqual([]);
    expect(component.assessmentWarning).toContain('saved rubric is no longer available');
    expect(component.kpaComplete).toBe(false);
    expect(kpaCatalog.behaviors).not.toHaveBeenCalled();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await component.generateScenario();
    expect(evaluation.scenario).not.toHaveBeenCalled();
    component.ngDoCheck();
    expect(drafts.save.mock.lastCall![0].state).toEqual(expect.objectContaining({ rubricId: null, behaviors: [] }));
    log.mockRestore();
  });

  it.each([false, true])('does not substitute a default rubric for an empty organization catalog: existing=%s', async existing => {
    const { component, kpaCatalog } = createComponent(existing ? 'source' : 'kpa-focus', existing);
    kpaCatalog.rubrics.mockResolvedValue([]);
    await component.loadKpas();
    expect(component.rubrics).toEqual([]);
    expect(component.rubricId).toBeNull();
    expect(component.kpasError).toBe('');
    expect(component.kpaComplete).toBe(false);
    expect(kpaCatalog.behaviors).not.toHaveBeenCalled();
  });

  it('blocks stale assessment options when the rubric lookup fails and preserves choices on retry', async () => {
    const { component, kpaCatalog } = createComponent();
    await component.loadKpas();
    await component.selectRubric(11);
    component.toggleFocus(component.focusAreas[0].details);
    const selected = [...component.behaviors];
    expect(component.kpaComplete).toBe(true);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    kpaCatalog.rubrics.mockRejectedValueOnce(new Error('Rubric catalog unavailable'));
    const pending = component.loadKpas();
    expect(component.kpasLoading).toBe(true);
    expect(component.kpaComplete).toBe(false);
    await pending;
    expect(component.kpasError).toBe('Rubric catalog unavailable');
    expect(component.focusAreas).toEqual([]);
    expect(component.kpaComplete).toBe(false);
    expect(component.behaviors).toEqual(selected);
    expect(kpaCatalog.list).toHaveBeenCalledTimes(2);
    await component.loadKpas();
    expect(component.kpasError).toBe('');
    expect(component.behaviors).toEqual(selected);
    expect(component.rubricId).toBe(11);
    expect(component.kpaComplete).toBe(true);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it.each(['success', 'failure'] as const)('ignores a stale catalog %s after the latest organization lookup completes', async outcome => {
    const { component, kpaCatalog } = createComponent();
    let finish!: (value: typeof rubricFixtures) => void;
    let fail!: (reason: Error) => void;
    kpaCatalog.rubrics.mockReturnValueOnce(new Promise((resolve, reject) => { finish = resolve; fail = reject; }));
    const oldRequest = component.loadKpas();
    const currentRubrics = [{ id: 30, name: 'Current organization rubric' }];
    kpaCatalog.rubrics.mockResolvedValueOnce(currentRubrics);
    kpaCatalog.list.mockResolvedValueOnce([]);
    await component.loadKpas();
    expect(component.kpasLoading).toBe(false);
    if (outcome === 'success') finish(rubricFixtures);
    else fail(new Error('Stale lookup failure'));
    await oldRequest;
    expect(component.rubrics).toEqual(currentRubrics);
    expect(component.kpas).toEqual([]);
    expect(component.kpasError).toBe('');
    expect(component.kpasLoading).toBe(false);
    expect(component.kpaComplete).toBe(false);
  });

  it('shows catalog and behavior errors, blocks Next, and supports retry', async () => {
    const { component, kpaCatalog } = createComponent();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    kpaCatalog.list.mockRejectedValueOnce(new Error('IMITATE unavailable'));
    await component.loadKpas();
    expect(component.kpasError).toBe('IMITATE unavailable');
    expect(component.kpaComplete).toBe(false);
    await component.loadKpas();
    expect(component.kpasError).toBe('');
    kpaCatalog.behaviors.mockRejectedValueOnce(new Error('Behavior lookup failed'));
    await component.selectRubric(10);
    expect(component.behaviorsError).toBe('Behavior lookup failed');
    expect(component.availableBehaviors).toEqual([]);
    expect(component.kpaComplete).toBe(false);
    await component.selectRubric(10);
    expect(component.behaviorsError).toBe('');
    expect(component.availableBehaviors.map(behavior => behavior.id)).toEqual(['1:101', '1:102', '1:103', '2:101', '2:201']);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('keeps empty catalogs empty and rejects behavior IDs outside the selected KPA', async () => {
    const { component, kpaCatalog } = createComponent();
    kpaCatalog.list.mockResolvedValueOnce([]);
    await component.loadKpas();
    expect(component.kpas).toEqual([]);
    expect(component.focusAreas).toEqual([]);
    completeSetup(component);
    component.behaviors = ['unrelated-id'];
    expect(component.kpaComplete).toBe(false);
    kpaCatalog.behaviors.mockResolvedValue([]);
    await component.selectRubric(10);
    expect(component.focusAreas.every(area => !area.details.length)).toBe(true);
    expect(component.focusSelected([])).toBe(false);
    expect(component.kpaComplete).toBe(false);
  });

  it('exports KPA labels and stable rating-system, KPA, and behavior IDs', () => {
    const { component } = createComponent();
    completeSetup(component);
    component.exportScenario();
    const calls = vi.mocked(XLSX.writeFile).mock.calls;
    const workbook = calls[calls.length - 1][0];
    const rows = XLSX.utils.sheet_to_json<string[]>(workbook.Sheets['Scenario'], { header: 1 });
    expect(rows).toContainEqual(['Rubric', 'I2ST assessment rubric']);
    expect(rows).toContainEqual(['Rubric ID', 10]);
    expect(rows).toContainEqual(['KPA IDs', '1']);
    expect(rows).toContainEqual(['Rating System ID', 10]);
    expect(rows).toContainEqual(['Behavior IDs', '101, 102, 103']);
    expect(rows).toContainEqual(['Behaviors', 'Empathy & Reassurance, Active Listening, Crisis Management']);
  });

  it('retains form data across routed steps and requires a backend scenario before Chatbot', async () => {
    const { component, router, params } = createComponent();
    completeSetup(component);
    component.navigate(1);
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('/scenario/new/decision-map');
    params.next(convertToParamMap({ step: 'decision-map' }));
    expect(component.step).toBe(2);
    component.navigate(1);
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('/scenario/new/details');
    params.next(convertToParamMap({ step: 'details' }));
    expect(component.step).toBe(3);
    await component.generateStructure();
    component.navigate(1);
    params.next(convertToParamMap({ step: 'evaluation' }));
    expect(component.step).toBe(4);
    expect(component.canAdvance).toBe(false);
    await component.generateScenario();
    expect(component.canAdvance).toBe(true);
    expect(component.summary).toBe(scenarioFixture.summary);
    component.navigate(1);
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('/scenario/new/persona');
  });

  it.each(['source', 'invalid', 'review'])('redirects an empty deep link %s to the first step', step => {
    const { component, router } = createComponent(step);
    expect(component.step).toBe(1);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/scenario/new/kpa-focus', { replaceUrl: true });
  });

  it('limits stages to three, preserves stage-owned traits, and clamps a removed active stage', () => {
    const { component } = createComponent();
    component.addStage();
    component.addStage();
    component.addStage();
    expect(component.stages).toHaveLength(3);
    component.stages[0].role = 'Witness';
    expect(component.roleInUse('Witness', 1)).toBe(0);
    expect(component.roleInUse('Other', 1)).toBe(-1);
    component.stages[1].role = 'Subject';
    component.activeStageIndex = 1;
    component.randomizePersona();
    expect(component.personaComplete(component.stages[1])).toBe(true);
    expect(component.personaComplete(component.stages[0])).toBe(false);
    component.activeStageIndex = 2;
    component.removeStage(2);
    expect(component.activeStageIndex).toBe(1);
    expect(component.personaComplete(component.activeStage)).toBe(true);
    component.removeStage(1);
    component.removeStage(0);
    expect(component.stages).toHaveLength(1);
  });

  it('locks the domain to Navy while requiring nonempty custom selections', async () => {
    const { component } = createComponent();
    completeSetup(component);
    component.selectDomain('Military');
    expect(component.domain).toBe('Military');
    expect(component.domainProfileId).toBe('military-navy');
    component.selectDomainProfile('military-army');
    expect(component.domainProfileId).toBe('military-navy');
    expect(component.branch).toBe('United States Navy');
    expect(component.detailsComplete).toBe(true);
    component.selectedFactors = ['Other'];
    expect(component.detailsComplete).toBe(false);
    component.otherFactor = 'A custom issue';
    await component.generateDecisionDraft();
    await component.generateStructure();
    expect(component.detailsComplete).toBe(true);
    component.activeStage.role = 'Other';
    expect(component.detailsComplete).toBe(true);
    expect(component.stageRolesComplete).toBe(false);
    component.activeStage.otherRole = 'Supervisor';
    component.randomizePersona();
    component.activeStage.traits.style = 'Other';
    expect(component.personasComplete).toBe(false);
    component.activeStage.otherTraits.style = 'Reserved';
    expect(component.personasComplete).toBe(true);
    expect(component.personaValues(component.activeStage)).toContain('Reserved');
  });

  it.each([false, true])('loads backend domains in creation mode existing=%s', async existing => {
    const { component, domainCatalog } = createComponent(existing ? 'source' : 'kpa-focus', existing);
    component.ngOnInit();
    expect(domainCatalog.list).toHaveBeenCalledOnce();
    expect(component.domainsLoading).toBe(true);
    await Promise.resolve();
    expect(component.domainProfiles).toEqual(domainFixtures);
    expect(component.civilianProfiles.map(profile => profile.id)).toEqual(['general-workplace', 'va-civilian']);
    expect(component.branches.map(profile => profile.id)).toEqual(['military-army', 'military-navy']);
    expect(component.domain).toBe('Military');
    expect(component.domainProfileId).toBe('military-navy');
  });

  it('uses the locked Navy profile in context, preview and export', async () => {
    const { component } = createComponent();
    completeSetup(component);
    component.selectDomainProfile('military-army');
    expect(component.structure).toEqual([
      { label: 'Work Area', value: structureFixture.bundleId },
      { label: 'Setting', value: structureFixture.settingId },
      { label: 'Work Activity', value: structureFixture.activityId },
      { label: 'Work Process', value: structureFixture.processId },
      { label: 'Operational Pressure', value: structureFixture.pressureId },
      { label: 'Work Handoff', value: structureFixture.handoffId },
    ]);
    await component.generateScenario();
    expect(component.summary).toBe(scenarioFixture.summary);
    component.exportScenario();
    const workbook = vi.mocked(XLSX.writeFile).mock.calls.at(-1)![0];
    const rows = XLSX.utils.sheet_to_json<string[]>(workbook.Sheets['Scenario'], { header: 1 });
    expect(rows).toContainEqual(['Domain Profile ID', 'military-navy']);
    expect(rows).toContainEqual(['Domain Profile', 'Navy workplace']);
    expect(rows).toContainEqual(['Setting', structureFixture.settingId]);
  });

  it('rejects attempts to switch to Civilian or another military profile', async () => {
    const { component } = createComponent();
    completeSetup(component);
    await component.generateScenario();
    component.selectDomain('Civilian');
    expect(component.domain).toBe('Military');
    expect(component.domainProfileId).toBe('military-navy');
    component.selectDomainProfile('general-workplace');
    expect(component.domainProfileId).toBe('military-navy');
    expect(component.detailsComplete).toBe(true);
    component.selectDomainProfile('not-in-catalog');
    expect(component.domainProfileId).toBe('military-navy');
    expect(component.generated).toBe(true);
    const template = readFileSync(new URL('./create-new-page.component.html', import.meta.url), 'utf8');
    expect(template).toContain("option === 'Civilian' || (option === 'Military' && !navyProfileAvailable)");
    expect(template).toContain("option.id !== 'military-navy'");
    expect(template).toContain('Civilian and non-Navy military contexts are temporarily unavailable.');
  });

  it('gates Details during loading and errors, and retries without losing valid choices', async () => {
    const { component, domainCatalog } = createComponent();
    completeSetup(component);
    component.step = 3;
    let resolve!: (value: DomainProfile[]) => void;
    domainCatalog.list.mockReturnValueOnce(new Promise(done => { resolve = done; }));
    const loading = component.loadDomains();
    expect(component.canAdvance).toBe(false);
    resolve(domainFixtures);
    await loading;
    expect(component.canAdvance).toBe(true);
    domainCatalog.list.mockRejectedValueOnce(new Error('Catalog unavailable'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await component.loadDomains();
    expect(component.domainsError).toBe('Catalog unavailable');
    expect(component.canAdvance).toBe(false);
    expect(log).toHaveBeenCalled();
    await component.loadDomains();
    expect(component.domainsError).toBe('');
    expect(component.domainProfileId).toBe('military-navy');
    expect(component.canAdvance).toBe(true);
    log.mockRestore();
  });

  it('clears removed profiles and handles empty catalogs without mock defaults', async () => {
    const { component, domainCatalog } = createComponent();
    completeSetup(component);
    await component.generateScenario();
    domainCatalog.list.mockResolvedValueOnce([]);
    await component.loadDomains();
    expect(component.domainProfiles).toEqual([]);
    expect(component.domainProfileId).toBe('');
    expect(component.generated).toBe(false);
    expect(component.detailsComplete).toBe(false);
    expect(component.domainsError).toBe('');
  });

  it('keeps generated context out of the editor without catalog dropdowns or invented ranks', () => {
    const { component } = createComponent();
    completeSetup(component);
    component.domainProfiles = [{ ...domainFixtures.find(profile => profile.id === 'military-navy')!, settings: [], activities: [], processes: [] }];
    expect(component.structure.map(field => field.value)).toEqual(Object.values(structureFixture));
    const template = readFileSync(new URL('./create-new-page.component.html', import.meta.url), 'utf8');
    expect(template).not.toContain('Generated Scenario Structure');
    expect(template).not.toContain('<select [attr.aria-label]="field.label"');
    expect(template).not.toContain('Generate all');
    expect(template).not.toContain('editBuildingBlock(field.key)');
    expect(template).not.toContain('Automatic</option>');
    expect(template).not.toContain('assignedDomainTitle');
    expect(template).not.toContain('rank(i)');
  });

  it.each(['automatic', 'manual', 'mixed'])('generates all six grounded blocks with %s editable text', async mode => {
    const { component, evaluation } = createComponent();
    completeSetup(component);
    const authored = Object.fromEntries(component.buildingBlockFields.map((field, index) => [field.key, `Edited ${field.label}`]));
    component.buildingBlockValues = mode === 'manual' ? authored : mode === 'mixed' ? { settingId: authored['settingId'] } : {};
    const resolved = { ...component.sceneSelection };
    if (!component.structureComplete) await component.generateStructure();
    await component.generateScenario();
    expect(evaluation.scenario).toHaveBeenCalledWith(expect.objectContaining({
      sceneSelection: resolved, buildingBlockValues: component.buildingBlockValues,
    }));
    expect(component.sceneSelection).toEqual(resolved);
    expect(component.structure.every(field => field.value)).toBe(true);
  });

  it('retains source fields without choosing a workplace and rejects stale source responses', async () => {
    const { component, curriculum } = createComponent('source', true);
    completeSetup(component);
    component.sources = sourceFixtures;
    let finish!: (value: { catalogVersion: string; settingId: string }) => void;
    curriculum.buildingBlocks.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const pending = component.selectSource('database-1');
    expect(component.sceneLoading).toBe(true);
    expect(component.detailsComplete).toBe(false);
    curriculum.buildingBlocks.mockResolvedValueOnce({ catalogVersion: 'test-version', settingId: 'b-settings' });
    await component.selectSource('database-2');
    finish({ catalogVersion: 'test-version', settingId: 'a-settings' });
    await pending;
    expect(component.sceneSourceId).toBe('database-2');
    expect(component.extractedSceneSelection?.settingId).toBe('b-settings');
    expect(component.sceneSelection).toBeUndefined();
    expect(component.sceneChoices).toEqual({ catalogVersion: 'test-version' });
  });

  it.each(['automatic', 'manual', 'mixed'])('refreshes workplace and scenario context after %s text edits', async mode => {
    const { component, evaluation } = createComponent();
    completeSetup(component);
    component.otherDetails = 'The schedule request is still pending.';
    component.selectedComplexities = ['Ethical Dilemmas and Ambiguity'];
    await component.generateDecisionDraft();
    const authored = Object.fromEntries(component.buildingBlockFields.map((field, index) => [field.key, `Manual ${index + 1}`]));
    component.buildingBlockValues = mode === 'manual' ? authored : mode === 'mixed' ? { activityId: authored['activityId'] } : {};
    const resolved = { ...component.sceneSelection };
    if (!component.structureComplete) await component.generateStructure();
    expect(evaluation.planStructure).toHaveBeenCalledWith(expect.objectContaining({
      sceneSelection: undefined, buildingBlockValues: undefined, decisionPoints: decisionFixtures,
    }));
    await component.generateScenario();
    expect(evaluation.scenario).toHaveBeenCalledWith(expect.objectContaining({
      sceneSelection: resolved, performanceObjective: component.objective, kpas: selectedKpaFixtures,
      roles: [], scenarioFactors: ['Age'], scenarioComplexities: ['Ethical Dilemmas and Ambiguity'],
      otherDetails: component.otherDetails,
    }));
    expect(component.sceneSelection).toEqual(resolved);
    expect(component.buildingBlockFields.every(field => component.buildingBlockValue(field.key))).toBe(true);
    expect(component.buildingBlockValues).toEqual(structureFixture);
  });

  it('migrates legacy catalog overrides into editable wording when a draft is restored', async () => {
    const first = createComponent();
    completeSetup(first.component);
    first.component.buildingBlockValues = {};
    first.component.sceneChoices = { catalogVersion: 'test-version', bundleId: 'bundle-b' };
    first.component.sceneSelection = resolveSceneSelection(first.component.sceneCatalog!,
      first.component.sceneChoices, {}, () => 0.99);
    first.component.ngDoCheck();
    const saved: ScenarioDraft = structuredClone(first.drafts.save.mock.calls.at(-1)![0]);
    const restored = createComponent('kpa-focus', false, saved);
    await restored.component.loadDomains();
    expect(restored.component.buildingBlockValues.bundleId).toBe('Family b');
    expect(restored.component.sceneSelection).toBeUndefined();
    expect(restored.component.sceneChoices).toEqual({ catalogVersion: 'test-version' });
    expect(restored.component.sceneError).toBe('');
  });

  it('can edit all six fields as text without changing automatic catalog grounding', async () => {
    const { component, evaluation } = createComponent();
    completeSetup(component);
    const selection = { ...component.sceneSelection };
    const values = Object.fromEntries(component.buildingBlockFields.map((field, index) => [field.key, `Instructor text ${index + 1}`]));
    component.buildingBlockValues = values;
    expect(component.detailsComplete).toBe(true);
    await component.generateScenario();
    expect(evaluation.scenario).toHaveBeenCalledWith(expect.objectContaining({
      sceneSelection: selection, buildingBlockValues: values,
    }));
  });

  it('generates editable decision points and bounds additions to six', async () => {
    const { component } = createComponent();
    completeSetup(component);
    await component.generateDecisionDraft();
    expect(component.mappedDecisions).toBe(2);
    for (let i = 0; i < 10; i++) component.addDecision();
    expect(component.decisionPoints).toHaveLength(6);
    component.decisionPoints[0].cue = '';
    expect(component.mappedDecisions).toBe(1);
  });

  it('randomizes valid unique characteristics and creates independent empty stages', () => {
    const { component } = createComponent();
    for (let i = 0; i < 20; i++) {
      component.randomizeCharacteristics();
      expect(new Set(component.selectedFactors).size).toBe(2);
      expect(component.selectedFactors).not.toContain('Other');
      expect(component.selectedComplexities).not.toContain('Other');
    }
    const first = emptyStage();
    const second = emptyStage();
    first.traits.style = 'Reserved';
    expect(second.traits.style).toBe('');
  });

  it('binds Review to the lobby and reserves private preparation for Join without form submission', () => {
    const template = readFileSync(new URL('./create-new-page.component.html', import.meta.url), 'utf8');
    const launchButton = template.match(/<button[^>]*\(click\)="openCallLobby\(\)"[^>]*>/)?.[0];
    expect(launchButton).toBeDefined();
    expect(launchButton).toContain('type="button"');
    expect(launchButton).toContain('!launchReady');
    expect(template).toContain('(click)="launchChat()"');
    expect(launchButton).not.toContain('routerLink');
    expect(template).not.toContain('<form');
  });

  it('derives the authoring objective from Assessment without a separate required field', async () => {
    const { component, evaluation } = createComponent();
    completeSetup(component);
    component.objective = '';
    expect(component.kpaComplete).toBe(true);
    await component.generateDecisionDraft();
    await component.generateStructure();
    await component.generateScenario();
    expect(evaluation.scenario).toHaveBeenCalledWith(expect.objectContaining({
      performanceObjective: 'Demonstrate Empathy & Support: Empathy & Reassurance, Active Listening, Crisis Management.',
    }));
    component.exportScenario();
    const workbook = vi.mocked(XLSX.writeFile).mock.lastCall![0];
    expect(XLSX.utils.sheet_to_json<string[]>(workbook.Sheets['Scenario'], { header: 1 }))
      .toContainEqual(['Performance Objective', component.performanceObjective]);
  });

  it('publishes visited steps and reopens them without exposing unvisited preview sections', async () => {
    const { component, params, drafts, router } = createComponent();
    expect([...component.visitedSteps]).toEqual([1]);
    completeSetup(component);
    params.next(convertToParamMap({ step: 'decision-map' }));
    params.next(convertToParamMap({ step: 'details' }));
    params.next(convertToParamMap({ step: 'kpa-focus' }));
    expect(drafts.progress.value).toEqual({ mode: 'new', visitedSteps: [1, 2, 3] });
    component.editStep(2);
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('/scenario/new/decision-map');
    component.editStep(6);
    expect(router.navigateByUrl).not.toHaveBeenCalledWith('/scenario/new/review');
    const template = readFileSync(new URL('./create-new-page.component.html', import.meta.url), 'utf8');
    expect(template).toContain('visitedSteps.has');
  });

  it('opens the lobby without preparing a private case and only prepares it on Join', async () => {
    const { component, chat, router } = createComponent();
    completeSetup(component);
    component.randomizePersona();
    await component.generateScenario();
    await component.openCallLobby();
    expect(chat.startBuilderSession).not.toHaveBeenCalled();
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('/scenario/new/lobby');
    await component.launchChat();
    expect(chat.startBuilderSession).toHaveBeenCalledOnce();
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('/chat/builder-chat');
  });

  it('saves Existing copy naming locally, preserves the source and invalidates the marker after edits', async () => {
    const { component, drafts, router, chat } = createComponent('source', true);
    completeSetup(component);
    await component.loadSources();
    await component.selectSource('database-1');
    await component.generateDecisionDraft();
    await component.generateStructure();
    component.randomizePersona();
    await component.generateScenario();
    component.copyName = sourceFixtures[0].title;
    component.saveCopy();
    expect(component.copySaved).toBe(false);
    expect(component.draftError).toContain('different');
    component.copyName = 'My local copy';
    component.saveCopy();
    expect(component.copySaved).toBe(true);
    expect(drafts.save.mock.lastCall?.[0].title).toBe('My local copy');
    expect(component.source?.title).toBe('Library scenario 1');
    expect(chat.startBuilderSession).not.toHaveBeenCalled();
    await component.openCallLobby();
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('/scenario/existing/lobby');
    component.activeStage.behaviorNotes = 'Updated notes';
    expect(component.copySaved).toBe(false);
    await component.openCallLobby();
    expect(component.launchError).toBe('');
    expect(component.title).toBe('My local copy');
  });

  it('does not mark a copy saved or enter the lobby when local storage fails', async () => {
    const { component, drafts, router } = createComponent('source', true);
    completeSetup(component);
    component.sources = sourceFixtures;
    component.sourceId = 'database-1';
    component.copyName = 'Another name';
    component.randomizePersona();
    await component.generateScenario();
    drafts.save.mockImplementation(() => { throw new Error('Storage full'); });
    component.saveCopy();
    expect(component.copySaved).toBe(false);
    expect(component.draftError).toBe('Storage full');
    await component.openCallLobby();
    expect(router.navigateByUrl).not.toHaveBeenCalledWith('/scenario/existing/lobby');
  });

  it('allows Existing to join without an optional named save and preserves the generated title', async () => {
    const { component, chat } = createComponent('source', true);
    completeSetup(component);
    await component.loadSources();
    await component.generateDecisionDraft();
    await component.generateStructure();
    component.randomizePersona();
    await component.generateScenario();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await component.launchChat();
    expect(chat.startBuilderSession).toHaveBeenCalledWith(expect.objectContaining({
      scenario: expect.objectContaining({ title: scenarioFixture.title }),
    }));
    expect(component.launchError).toBe('');
    log.mockRestore();
  });

  it.each([false, true])('searches and expands live KPA groups without changing scoped selections: existing=%s', existing => {
    const { component } = createComponent(existing ? 'source' : 'kpa-focus', existing);
    completeSetup(component);
    component.behaviorGroups.push({ kpa: kpaFixtures[1], behaviors: communicationFixtures });
    const selected = [...component.behaviors];
    component.assessmentSearch = ' CLARITY ';
    expect(component.filteredFocusAreas.map(area => area.id)).toEqual(['10:2']);
    expect(component.focusExpanded('10:2')).toBe(true);
    component.assessmentSearch = 'no matching behavior';
    expect(component.filteredFocusAreas).toEqual([]);
    component.assessmentSearch = '';
    component.expandedFocus = '10:1';
    expect(component.focusExpanded('10:1')).toBe(true);
    expect(component.focusExpanded('10:2')).toBe(false);
    expect(component.behaviors).toEqual(selected);
  });

  it('keeps catalog rating anchors out of backend authoring inputs', async () => {
    const { component, evaluation } = createComponent();
    completeSetup(component);
    component.behaviorGroups = component.behaviorGroups.map(group => ({
      ...group,
      behaviors: group.behaviors.map(behavior => ({
        ...behavior, rateAnchors: [{ rate: 4, description: 'Encourages detail.' }],
      })),
    }));
    expect(component.behaviorAnchors('1:101')).toEqual([{ rate: 4, description: 'Encourages detail.' }]);
    await component.generateScenario();
    expect(evaluation.scenario).toHaveBeenCalledWith(expect.objectContaining({ kpas: selectedKpaFixtures }));
    expect(component.selectedKpas[0].behaviors[0]).not.toHaveProperty('rateAnchors');
  });

  it('names New drafts locally without regenerating and keeps the dialog open on storage failure', async () => {
    const { component, drafts } = createComponent();
    completeSetup(component);
    await component.generateScenario();
    const close = vi.fn();
    component.saveDialog = { nativeElement: { close } } as unknown as typeof component.saveDialog;
    component.saveName = 'My named scenario';
    component.confirmSave();
    expect(component.title).toBe('My named scenario');
    expect(component.generated).toBe(true);
    expect(component.generatedScenario).toEqual(scenarioFixture);
    expect(drafts.save.mock.lastCall?.[0].title).toBe('My named scenario');
    expect(close).toHaveBeenCalledOnce();
    drafts.save.mockImplementation(() => { throw new Error('Storage full'); });
    component.saveName = 'Unsaved name';
    component.confirmSave();
    expect(close).toHaveBeenCalledOnce();
    expect(component.title).toBe('My named scenario');
    expect(component.draftError).toBe('Storage full');
  });

  it.each([false, true])('surfaces lobby navigation failure: rejected=%s', async rejected => {
    const { component, router } = createComponent();
    completeSetup(component);
    component.randomizePersona();
    await component.generateScenario();
    if (rejected) router.navigateByUrl.mockRejectedValueOnce(new Error('Navigation rejected'));
    else router.navigateByUrl.mockResolvedValueOnce(false);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await component.openCallLobby();
    expect(component.launchError).toContain(rejected ? 'Navigation rejected' : 'Unable to open');
    log.mockRestore();
  });

  it('offers explicit recovery for unfinished legacy decisions without dropping completed mappings', async () => {
    const { component, evaluation } = createComponent();
    completeSetup(component);
    component.decisionPoints = [...decisionFixtures, { cue: 'Unfinished legacy cue', learnerBehavior: '', consequence: '' }];
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await component.generateScenario();
    expect(component.generationError).toContain('Complete Assessment');
    expect(evaluation.scenario).not.toHaveBeenCalled();
    expect(component.hasUnfinishedDecisions).toBe(true);
    component.removeUnfinishedDecisions();
    expect(component.decisionPoints).toEqual(decisionFixtures);
    await component.generateScenario();
    expect(component.generated).toBe(true);
    log.mockRestore();
  });
});
