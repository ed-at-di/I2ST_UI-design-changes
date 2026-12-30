import { CommonModule } from '@angular/common';
import { Component, DestroyRef, DoCheck, ElementRef, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AlertTriangle, ArrowLeft, ArrowRight, CalendarDays, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clock3, Copy, Dices, Download, FileSpreadsheet, Layers3, LucideAngularModule, Pencil, Play, Plus, Save, Search, Sparkles, Trash2, UserRound, Video, X } from 'lucide-angular';
import * as XLSX from 'xlsx-js-style';
import { CurriculumScenariosService, CurriculumSource } from '@/core/scenario/curriculum-scenarios.service';
import { KpaBehavior, KpaCatalogService, KpaOption, RubricOption } from '@/core/scenario/kpa-catalog.service';
import { DomainCatalogService, DomainProfile } from '@/core/scenario/domain-catalog.service';
import { BuildingBlockValues, SCENE_FIELDS, SceneCatalog, SceneChoiceKey, SceneSelection, sceneOptions, sceneSelectionValid } from '@/core/scenario/scene-selection';
import { DecisionPoint, EvaluationAuthoringService, EvaluationInput, KpaSelection, PublicScenarioDraft } from '@/core/scenario/evaluation-authoring.service';
import { PersonaAuthoringService, PersonaTraits } from '@/core/scenario/persona-authoring.service';
import { ChatSessionService } from '@/core/chat/chat-session.service';
import { BuilderLaunchInput } from '@/core/scenario/builder-launch';
import { CharacterAppearance, UNITY_RENDER_DEFAULTS } from '@/core/models';
import { v5RoleKey } from '@/core/chat/v5-case-contract';
import { InfoNoteComponent } from './info-note.component';
import { ScenarioDraft, ScenarioDraftService, ScenarioDraftState } from './scenario-draft.service';
import { APPEARANCE_FIELDS, COMPLEXITIES, EXISTING_WIZARD_STEPS, FACTORS, MILITARY_FACTORS, MockupStage, PERSONA_FIELDS, ROLES, WIZARD_STEPS, emptyAppearance, emptyStage } from './create-new.options';

const NAVY_DOMAIN_PROFILE_ID = 'military-navy';
const REVIEW_STEP = 6;

@Component({
  selector: 'app-create-new-page',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, InfoNoteComponent],
  templateUrl: './create-new-page.component.html',
  styleUrl: './create-new-page.component.css',
})
export class CreateNewPageComponent implements OnInit, DoCheck, OnDestroy {
  readonly icons = { AlertTriangle, ArrowLeft, ArrowRight, CalendarDays, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clock3, Copy, Dices, Download, FileSpreadsheet, Layers3, Pencil, Play, Plus, Save, Search, Sparkles, Trash2, UserRound, Video, X };
  get steps() { return this.existingMode ? EXISTING_WIZARD_STEPS : WIZARD_STEPS; }
  sources: CurriculumSource[] = [];
  sourcesLoading = false;
  sourcesError = '';
  private readonly curriculumScenarios = inject(CurriculumScenariosService);
  sourceId = '';
  private readonly kpaCatalog = inject(KpaCatalogService);
  rubrics: RubricOption[] = [];
  rubricId: number | null = null;
  kpas: KpaOption[] = [];
  kpasLoading = false;
  kpasError = '';
  behaviorGroups: Array<{ kpa: KpaOption; behaviors: KpaBehavior[] }> = [];
  assessmentWarning = '';
  behaviorsLoading = false;
  behaviorsError = '';
  private behaviorRequest = 0;
  private catalogRequest = 0;
  get selectedRubric(): RubricOption | undefined { return this.rubrics.find(option => option.id === this.rubricId); }
  get availableBehaviors(): KpaBehavior[] {
    return this.behaviorGroups.flatMap(group => group.behaviors.map(behavior => ({
      ...behavior, id: `${group.kpa.id}:${behavior.id}`,
    })));
  }
  removeDecision(index: number): void {
    if (this.evaluationBusy || this.personaBusy || this.decisionPoints.length <= 1) return;
    this.decisionPoints.splice(index, 1);
    this.saveDraft();
  }
  get selectedKpas(): KpaSelection[] {
    return this.behaviorGroups.map(group => ({
      id: group.kpa.id, title: group.kpa.title,
      behaviors: group.behaviors.filter(behavior => this.behaviors.includes(`${group.kpa.id}:${behavior.id}`))
        .map(({ id, title, description }) => ({ id, title, description })),
    })).filter(group => group.behaviors.length > 0);
  }
  assessmentSearch = '';
  expandedFocus = '';
  get focusAreas(): Array<{ id: string; title: string; details: string[] }> {
    return this.behaviorGroups.map(group => ({
      id: group.kpa.key, title: group.kpa.title, details: group.behaviors.map(behavior => `${group.kpa.id}:${behavior.id}`),
    }));
  }
  get filteredFocusAreas() {
    const search = this.assessmentSearch.trim().toLowerCase();
    return this.focusAreas.filter(area => !search || area.title.toLowerCase().includes(search)
      || area.details.some(id => this.behaviorTitle(id).toLowerCase().includes(search)));
  }
  focusExpanded(id: string): boolean { return Boolean(this.assessmentSearch.trim()) || this.expandedFocus === id; }
  selectedFocusCount(details: string[]): number { return details.filter(id => this.behaviors.includes(id)).length; }
  get selectedBehaviorTitles(): string[] { return this.availableBehaviors.filter(behavior => this.behaviors.includes(behavior.id)).map(behavior => behavior.title); }
  behaviorTitle(id: string): string { return this.availableBehaviors.find(behavior => behavior.id === id)?.title || ''; }
  behaviorDescription(id: string): string { return this.availableBehaviors.find(behavior => behavior.id === id)?.description || ''; }
  behaviorAnchors(id: string) { return this.availableBehaviors.find(behavior => behavior.id === id)?.rateAnchors || []; }
  readonly roles = ROLES;
  private readonly domainCatalog = inject(DomainCatalogService);
  domainProfiles: DomainProfile[] = [];
  domainsLoading = false;
  domainsError = '';
  domainProfileId = NAVY_DOMAIN_PROFILE_ID;
  get civilianProfiles(): DomainProfile[] { return this.domainProfiles.filter(profile => !profile.serviceBranch && profile.id !== 'military-service'); }
  get branches(): DomainProfile[] { return this.domainProfiles.filter(profile => Boolean(profile.serviceBranch)); }
  get navyProfileAvailable(): boolean { return this.branches.some(profile => profile.id === NAVY_DOMAIN_PROFILE_ID); }
  get selectedDomain(): DomainProfile | undefined { return this.domainProfiles.find(profile => profile.id === this.domainProfileId); }
  get branch(): string { return this.selectedDomain?.serviceBranch || ''; }
  readonly buildingBlockFields: Array<{ key: SceneChoiceKey; label: string; description: string }> = [
    { key: 'bundleId', label: 'Work Area', description: 'The type of work, such as personnel services or logistics' },
    ...SCENE_FIELDS.map((field, index) => ({
      key: field.key,
      label: field.label.replace(/\b\w/g, letter => letter.toUpperCase()),
      description: [
        'The place where the work happens',
        'The task someone is carrying out',
        'The wider workflow that the task belongs to',
        'What makes the work time-sensitive or difficult',
        'Who passes the work to whom, and for what purpose',
      ][index],
    })),
  ];
  sceneCatalog?: SceneCatalog;
  sceneChoices?: SceneSelection;
  sceneSelection?: SceneSelection;
  extractedSceneSelection?: SceneSelection;
  sceneSourceId = '';
  sceneLoading = false;
  sceneError = '';
  buildingBlockValues: BuildingBlockValues = {};
  generatingStructure = false;
  structureError = '';
  private structureScheduled = false;
  private structureAttemptContext = '';
  private structureInputSignature = '';
  get structureBusy(): boolean { return this.generatingStructure; }
  get structureComplete(): boolean {
    return sceneSelectionValid(this.sceneCatalog, this.sceneSelection)
      && this.buildingBlockFields.every(field => Boolean(this.buildingBlockValues[field.key]?.trim()))
      && this.structureInputSignature === this.structureContext;
  }
  private get structureContext(): string {
    return JSON.stringify({
      catalogVersion: this.sceneCatalog?.catalogVersion,
      extractedSceneSelection: this.usesTemplate ? this.extractedSceneSelection : undefined,
      decisionMapInput: this.decisionMapInputSignature, decisionPoints: this.acceptedDecisionPoints,
    });
  }
  get structureReady(): boolean {
    return !this.structureDisabledReason;
  }
  get structureDisabledReason(): string {
    if (this.structureBusy || this.evaluationBusy || this.personaBusy || this.launching) return 'Wait for the current generation or preparation to finish.';
    if (this.domainsLoading || this.sceneLoading) return 'Wait for the Navy catalog and source building blocks to finish loading.';
    if (this.domainsError || this.sceneError) return 'Resolve the Navy catalog or building-block error below before generating.';
    if (!this.decisionMapReady) return 'Generate and accept the practice opportunities before generating workplace details.';
    if (this.domainProfileId !== NAVY_DOMAIN_PROFILE_ID || !this.navyProfileAvailable
      || !this.sceneCatalog) return 'Load the Navy catalog before generating workplace details.';
    if (this.usesTemplate && (this.sourcesLoading || this.sourcesError || !this.source
      || this.sceneSourceId !== this.sourceId)) return 'Select a source scenario and wait for its building blocks to load.';
    return '';
  }
  private sceneRequest = 0;
  readonly factors = FACTORS;
  get visibleFactors(): string[] { return this.domain === 'Military' ? MILITARY_FACTORS : this.factors; }
  readonly complexities = COMPLEXITIES;
  readonly personaFields = PERSONA_FIELDS;
  readonly appearanceFields = APPEARANCE_FIELDS;
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  readonly existingMode = this.route.snapshot?.data['creationMode'] === 'existing';
  creationMethod: 'template' | 'scratch' | '' = this.existingMode ? 'template' : 'scratch';
  get usesTemplate(): boolean { return this.creationMethod === 'template'; }
  get methodComplete(): boolean {
    return this.creationMethod === 'scratch' || (this.usesTemplate && Boolean(this.source)
      && !this.sourcesLoading && !this.sourcesError && !this.sceneLoading && !this.sceneError
      && this.sceneSourceId === this.sourceId);
  }
  get routeBase(): string { return this.existingMode ? '/scenario/existing' : '/scenario/new'; }
  get firstStep(): number { return this.existingMode ? 0 : 1; }
  get source() { return this.sources.find(source => source.id === this.sourceId); }
  @ViewChild('previewBody') previewBody?: ElementRef<HTMLElement>;
  @ViewChild('saveDialog') saveDialog?: ElementRef<HTMLDialogElement>;
  saveName = '';
  get saveNameValid(): boolean { return Boolean(this.saveName.trim() && (!this.usesTemplate || this.saveName.trim() !== this.source?.title.trim())); }
  get reviewTitle(): string { return this.savedCopySignature ? this.copyName.trim() : `${this.source?.title || this.generatedScenario?.title || 'Scenario draft'} (edited)`; }
  step = this.firstStep;
  visitedSteps = new Set<number>();
  inLobby = false;
  readonly today = new Date().getDate();
  copyName = '';
  savedCopySignature = '';
  get copySignature(): string {
    const stages = this.stages.map(stage => {
      const content = { ...stage };
      delete content.voicePresentation;
      return content;
    });
    return JSON.stringify({ name: this.copyName.trim(), inputs: this.evaluationSignature, scenario: this.generatedScenario, stages });
  }
  get copySaved(): boolean { return Boolean(this.savedCopySignature && this.savedCopySignature === this.copySignature); }
  get copyNameValid(): boolean { return Boolean(this.copyName.trim() && (!this.usesTemplate || (this.source && this.copyName.trim() !== this.source.title.trim()))); }
  get performanceObjective(): string {
    return this.objective.trim() || (this.selectedKpas.length
      ? `Demonstrate ${this.selectedKpas.map(kpa => `${kpa.title}: ${kpa.behaviors.map(behavior => behavior.title).join(', ')}`).join('; ')}.` : '');
  }
  activeStageIndex = 0;
  objective = '';
  kpa = '';
  behaviors: string[] = [];
  domain = 'Military';
  stages: MockupStage[] = [{ ...emptyStage(), role: 'Complainant' }];
  selectedFactors: string[] = [];
  selectedComplexities: string[] = [];
  otherFactor = '';
  otherComplexity = '';
  otherDetails = '';
  decisionPoints: DecisionPoint[] = [{ cue: '', learnerBehavior: '', consequence: '' }];
  private decisionMapGeneratedSignature = '';
  generatedScenario: PublicScenarioDraft | null = null;
  generationSignature = '';
  generatingScenario = false;
  generatingDecisions = false;
  generationError = '';
  decisionError = '';
  private readonly evaluation = inject(EvaluationAuthoringService);
  private readonly personaAuthoring = inject(PersonaAuthoringService);
  readonly chat = inject(ChatSessionService);
  launching = false;
  launchError = '';
  private launchedSignature = '';
  private launchedSessionId = '';
  get launchReady(): boolean {
    return this.generated && this.personasComplete && this.kpaComplete && this.detailsComplete
      && !this.evaluationBusy && !this.personaBusy && !this.launching && !this.chat.busy
      && this.methodComplete && this.stageRolesComplete;
  }
  private get launchSignature(): string {
    return JSON.stringify({ evaluation: this.evaluationSignature, scenario: this.generatedScenario, stages: this.stages, copyName: this.copyName });
  }
  generatingPersonaIndex: number | null = null;
  private personaError = '';
  private personaErrorStage: MockupStage | null = null;
  get personaBusy(): boolean { return this.generatingPersonaIndex !== null; }
  get activePersonaBusy(): boolean { return this.generatingPersonaIndex === this.activeStageIndex; }
  get activePersonaError(): string { return this.personaErrorStage === this.activeStage ? this.personaError : ''; }
  private destroyed = false;
  get evaluationBusy(): boolean { return this.generatingScenario || this.generatingDecisions; }
  get generated(): boolean {
    return Boolean(this.generatedScenario && this.generationSignature === this.evaluationSignature
      && this.decisionMapReady && this.detailsComplete);
  }
  get decisionMapReady(): boolean {
    return this.decisionPoints.length >= 1 && this.decisionPoints.length <= 6
      && this.decisionPoints.every(point => Boolean(point.cue.trim() && point.learnerBehavior.trim() && point.consequence.trim()))
      && this.decisionMapGeneratedSignature === this.decisionMapInputSignature;
  }
  get decisionMapCanGenerate(): boolean {
    return !this.evaluationBusy && !this.personaBusy && !this.launching
      && this.methodComplete && this.kpaComplete && Boolean(this.selectedRubric)
      && (this.usesTemplate || Boolean(this.selectionValues(this.selectedFactors, this.otherFactor).length))
      && (!this.selectedFactors.includes('Other') || Boolean(this.otherFactor.trim()))
      && (!this.selectedComplexities.includes('Other') || Boolean(this.otherComplexity.trim()))
      && !this.hasUnfinishedDecisions;
  }
  private get decisionMapInputSignature(): string {
    return JSON.stringify({
      mode: this.usesTemplate ? 'existing' : 'new',
      sourceId: this.usesTemplate ? this.sourceId : '',
      domainProfileId: this.domainProfileId,
      objective: this.performanceObjective,
      rubricId: this.rubricId,
      rubricName: this.selectedRubric?.name || '',
      kpas: this.selectedKpas,
      factors: this.selectionValues(this.selectedFactors, this.otherFactor),
      complexities: this.selectionValues(this.selectedComplexities, this.otherComplexity),
      otherDetails: this.otherDetails,
    });
  }
  private get decisionMapRequestSignature(): string {
    return JSON.stringify({ input: this.decisionMapInputSignature, decisionPoints: this.decisionPoints });
  }
  private get evaluationSignature(): string {
    return JSON.stringify({
      sourceId: this.usesTemplate ? this.sourceId : '', objective: this.objective, rubricId: this.rubricId,
      behaviors: this.behaviors, domainProfileId: this.domainProfileId,
      sceneSelection: this.sceneSelection,
      buildingBlockValues: this.buildingBlockValues,
      factors: this.selectedFactors,
      complexities: this.selectedComplexities, otherFactor: this.otherFactor,
      otherComplexity: this.otherComplexity, otherDetails: this.otherDetails,
      decisionMapInput: this.decisionMapInputSignature, decisionPoints: this.decisionPoints,
      structureInput: this.structureContext,
    });
  }
  private get authoringSignature(): string {
    return JSON.stringify({ scenario: this.evaluationSignature, roles: this.stages.map(stage => this.roleName(stage)) });
  }
  exportError = '';
  draftError = '';
  private readonly drafts = inject(ScenarioDraftService);
  private lastSaved = '';
  private restoreFailed = false;
  private restoredStep: number | null = null;
  private draftTitle = '';
  private launchKey = crypto.randomUUID().replace(/-/g, '');
  private launchInputSignature = '';

  constructor() {
    try {
      const draft = this.drafts.read();
      if (draft && draft.mode === (this.existingMode ? 'existing' : 'new')) {
        const state = draft.state;
        this.launchKey = state.launchKey || this.launchKey;
        this.launchInputSignature = state.launchInputSignature || '';
        this.creationMethod = state.creationMethod ?? (this.existingMode ? 'template' : 'scratch');
        this.sourceId = state.sourceId;
        this.objective = state.objective;
        this.kpa = state.kpa;
        this.rubricId = state.rubricId ?? null;
        this.behaviors = state.behaviors;
        this.domain = 'Military';
        this.domainProfileId = NAVY_DOMAIN_PROFILE_ID;
        this.stages = state.stages;
        this.selectedFactors = [...new Set(state.selectedFactors.map(value => value === 'Race/Ethnicity' ? 'Race' : value))];
        this.selectedComplexities = state.selectedComplexities;
        this.otherFactor = state.otherFactor;
        this.otherComplexity = state.otherComplexity;
        this.otherDetails = state.otherDetails;
        this.sceneChoices = state.sceneChoices;
        this.sceneSelection = state.sceneSelection;
        this.buildingBlockValues = state.buildingBlockValues || {};
        this.extractedSceneSelection = state.extractedSceneSelection;
        this.sceneSourceId = state.sceneSourceId || '';
        this.decisionPoints = state.decisionPoints;
        this.decisionMapGeneratedSignature = state.decisionMapInputSignature || '';
        this.structureInputSignature = state.structureInputSignature || '';
        this.generatedScenario = state.evaluation?.scenario || null;
        this.generationSignature = state.evaluation?.inputSignature || '';
        this.activeStageIndex = state.activeStageIndex;
        this.visitedSteps = new Set(state.visitedSteps || []);
        this.copyName = state.copyName || '';
        this.savedCopySignature = state.savedCopySignature || '';
        this.restoredStep = draft.step;
        this.draftTitle = draft.title;
      }
    } catch (error) {
      this.restoreFailed = true;
      this.draftError = error instanceof Error ? error.message : 'Unable to restore your local scenario draft.';
    }
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
      const lobby = params.get('step') === 'lobby';
      const requested = this.steps.findIndex(item => item.key === params.get('step'));
      const target = lobby ? REVIEW_STEP : requested < 0 ? this.firstStep : requested + this.firstStep;
      const incomplete = [this.methodComplete, this.kpaComplete, this.decisionMapReady, this.detailsComplete,
        this.generated, this.personasComplete && this.stageRolesComplete && this.generated]
        .slice(this.firstStep).findIndex(complete => !complete);
      const firstIncomplete = incomplete < 0 ? REVIEW_STEP : incomplete + this.firstStep;
      this.step = this.visitedSteps.has(target) || (this.restoredStep !== null && target <= this.restoredStep)
        ? target : Math.min(target, firstIncomplete);
      this.inLobby = lobby && this.step === REVIEW_STEP;
      this.visitedSteps.add(this.step);
      this.drafts.progress.next({ mode: this.existingMode ? 'existing' : 'new', visitedSteps: [...this.visitedSteps] });
      if ((!lobby && requested < 0) || target !== this.step) {
        void this.router.navigateByUrl(`${this.routeBase}/${this.steps[this.step - this.firstStep].key}`, { replaceUrl: true });
      }

      this.scrollPreview();
    });
  }

  ngOnInit(): void {
    if (this.usesTemplate) void this.loadSources();
    void this.loadKpas();
    void this.loadDomains();
  }

  ngDoCheck(): void {
    this.saveDraft();
    if (!this.destroyed && this.step === 3 && !this.structureComplete && !this.structureScheduled
      && this.kpaComplete && this.structureReady
      && (!this.structureError || this.structureAttemptContext !== this.structureContext)) {
      this.structureScheduled = true;
      queueMicrotask(() => {
        this.structureScheduled = false;
        if (!this.destroyed && this.step === 3 && !this.structureComplete && this.kpaComplete && this.structureReady) {
          void this.generateStructure();
        }
      });
    }
  }
  ngOnDestroy(): void { this.destroyed = true; this.saveDraft(); }

  private saveDraft(): boolean {
    if (this.restoreFailed) return false;
    const state: ScenarioDraftState = {
      launchKey: this.launchKey, launchInputSignature: this.launchInputSignature,
      creationMethod: this.creationMethod,
      visitedSteps: [...this.visitedSteps], copyName: this.copyName, savedCopySignature: this.savedCopySignature,
      sourceId: this.sourceId, objective: this.objective, kpa: this.kpa, rubricId: this.rubricId, behaviors: this.behaviors,
      domain: this.domain, domainProfileId: this.domainProfileId, stages: this.stages,
      selectedFactors: this.selectedFactors, selectedComplexities: this.selectedComplexities,
      otherFactor: this.otherFactor, otherComplexity: this.otherComplexity, otherDetails: this.otherDetails,
      sceneChoices: this.sceneChoices, sceneSelection: this.sceneSelection,
      buildingBlockValues: this.buildingBlockValues,
      extractedSceneSelection: this.extractedSceneSelection, sceneSourceId: this.sceneSourceId,
      decisionPoints: this.decisionPoints, generated: this.generated, activeStageIndex: this.activeStageIndex,
      decisionMapInputSignature: this.decisionMapGeneratedSignature,
      structureInputSignature: this.structureInputSignature,
      ...(this.generatedScenario ? { evaluation: { scenario: this.generatedScenario, inputSignature: this.generationSignature } } : {}),
    };
    const draft: ScenarioDraft = {
      version: 1, workflowVersion: 4, mode: this.existingMode ? 'existing' : 'new',
      step: this.step, title: (this.copySaved ? this.copyName.trim() : '') || this.generatedScenario?.title || this.source?.title || (this.existingMode && this.sourceId ? this.draftTitle : '') || this.title,
      role: this.roleName(this.stages[0]) || 'Scenario', state,
    };
    const serialized = JSON.stringify(draft);
    if (serialized === this.lastSaved && !this.draftError) return true;
    try {
      this.drafts.save(draft);
      this.lastSaved = serialized;
      this.draftError = '';
      return true;
    } catch (error) {
      this.draftError = error instanceof Error ? error.message : 'Unable to save your local scenario draft.';
      return false;
    }
  }

  async loadDomains(): Promise<void> {
    this.domainsLoading = true;
    this.domainsError = '';
    try {
      this.domainProfiles = await this.domainCatalog.list();
      this.sceneCatalog = this.domainCatalog.buildingBlocks;
      if (!this.sceneCatalog) throw new Error('The Navy building-block catalog is unavailable. Please retry.');
      this.migrateLegacyBuildingBlockChoices();
      if (this.sceneChoices?.catalogVersion !== this.sceneCatalog.catalogVersion) {
        this.sceneChoices = { catalogVersion: this.sceneCatalog.catalogVersion };
        this.sceneSelection = undefined;
        this.buildingBlockValues = {};
        if (this.extractedSceneSelection?.catalogVersion !== this.sceneCatalog.catalogVersion) {
          this.extractedSceneSelection = undefined;
          this.sceneSourceId = '';
        }
      }
      if (this.usesTemplate && this.source && !this.sceneLoading && this.sceneSourceId !== this.sourceId) {
        await this.selectSource(this.sourceId);
      }
      this.domain = 'Military';
      this.domainProfileId = this.navyProfileAvailable ? NAVY_DOMAIN_PROFILE_ID : '';
    } catch (error) {
      console.error('[CreateNewPage.loadDomains] Unable to load domain catalog', error);
      this.domainsError = error instanceof Error ? error.message : 'Unable to load the domain catalog. Please retry.';
    } finally {
      this.domainsLoading = false;
    }
  }

  private migrateLegacyBuildingBlockChoices(): void {
    if (!this.sceneCatalog || !this.sceneChoices) return;
    const legacy = this.buildingBlockFields.filter(field => Boolean(this.sceneChoices?.[field.key]));
    if (!legacy.length) return;
    if (this.sceneChoices.catalogVersion === this.sceneCatalog.catalogVersion) {
      const migrated = { ...this.buildingBlockValues };
      for (const field of legacy) {
        if (migrated[field.key]) continue;
        const id = this.sceneChoices[field.key];
        const label = sceneOptions(this.sceneCatalog, { catalogVersion: this.sceneCatalog.catalogVersion }, field.key)
          .find(option => option.id === id)?.label;
        if (label) migrated[field.key] = label;
      }
      this.buildingBlockValues = migrated;
    }
    this.sceneChoices = { catalogVersion: this.sceneCatalog.catalogVersion };
    this.sceneSelection = undefined;
  }

  selectDomain(_domain: string): void {
    this.domain = 'Military';
    this.domainProfileId = this.navyProfileAvailable ? NAVY_DOMAIN_PROFILE_ID : '';
    this.generationError = '';
  }

  selectDomainProfile(_id: string): void {
    this.domain = 'Military';
    this.domainProfileId = this.navyProfileAvailable ? NAVY_DOMAIN_PROFILE_ID : '';
    this.generationError = '';
  }

  async loadKpas(): Promise<void> {
    const request = ++this.catalogRequest;
    ++this.behaviorRequest;
    this.kpasLoading = true;
    this.kpasError = '';
    this.behaviorsLoading = false;
    this.behaviorGroups = [];
    try {
      const [rubrics, kpas] = await Promise.all([this.kpaCatalog.rubrics(), this.kpaCatalog.list()]);
      if (request !== this.catalogRequest || this.destroyed) return;
      this.rubrics = rubrics;
      this.kpas = kpas;
      if (this.kpa) {
        const legacy = this.kpas.find(option => option.key === this.kpa);
        if (legacy && this.rubrics.some(rubric => rubric.id === legacy.ratingSystemId)) {
          this.rubricId = legacy.ratingSystemId;
          this.behaviors = this.behaviors.map(id => `${legacy.id}:${id}`);
        } else {
          this.rubricId = null;
          this.behaviors = [];
          this.assessmentWarning = 'The saved KPA is no longer available. Choose a rubric and review its behaviors.';
        }
        this.kpa = '';
      }
      if (this.rubricId !== null && !this.selectedRubric) {
        this.rubricId = null;
        this.behaviors = [];
        this.assessmentWarning = 'The saved rubric is no longer available. Choose another rubric.';
      }
      if (this.selectedRubric) await this.loadBehaviors();
    } catch (error) {
      if (request !== this.catalogRequest || this.destroyed) return;
      console.error('[CreateNewPage.loadKpas] Unable to load KPAs', error);
      this.kpasError = error instanceof Error ? error.message : 'Unable to load rubrics. Please retry.';
    } finally {
      if (request === this.catalogRequest) this.kpasLoading = false;
    }
  }

  async selectRubric(id: number | null): Promise<void> {
    this.rubricId = id;
    this.kpa = '';
    this.behaviors = [];
    this.assessmentWarning = '';
    this.assessmentSearch = '';
    this.expandedFocus = '';
    this.generationError = '';
    await this.loadBehaviors();
  }

  async loadBehaviors(): Promise<void> {
    const request = ++this.behaviorRequest;
    this.behaviorsError = '';
    this.behaviorsLoading = false;
    this.behaviorGroups = [];
    const selected = this.selectedRubric;
    if (!selected) return;
    this.behaviorsLoading = true;
    try {
      const groups = await Promise.all(this.kpas.filter(kpa => kpa.ratingSystemId === selected.id).map(async kpa => ({
        kpa, behaviors: await this.kpaCatalog.behaviors(kpa),
      })));
      if (request !== this.behaviorRequest || this.destroyed) return;
      this.behaviorGroups = groups;
      const validIds = new Set(this.availableBehaviors.map(behavior => behavior.id));
      if (this.behaviors.some(id => !validIds.has(id))) {
        this.behaviors = this.behaviors.filter(id => validIds.has(id));
        this.assessmentWarning = 'Some saved behaviors are no longer available. Review and adjust your assessment choices before continuing.';
      }
    } catch (error) {
      if (request !== this.behaviorRequest || this.destroyed) return;
      console.error('[CreateNewPage.loadBehaviors] Unable to load rubric behaviors', error);
      this.behaviorsError = error instanceof Error ? error.message : 'Unable to load rubric behaviors. Please retry.';
    } finally {
      if (request === this.behaviorRequest) this.behaviorsLoading = false;
    }
  }

  async loadSources(): Promise<void> {
    this.sourcesLoading = true;
    this.sourcesError = '';
    try {
      this.sources = await this.curriculumScenarios.list();
      if (this.source && this.sceneSourceId !== this.sourceId) await this.selectSource(this.sourceId);
    } catch (error) {
      console.error('[CreateNewPage.loadSources] Unable to load curriculum scenarios', error);
      this.sourcesError = error instanceof Error ? error.message : 'Unable to load the scenario library. Please retry.';
    } finally {
      this.sourcesLoading = false;
    }
  }

  async selectCreationMethod(method: 'template' | 'scratch'): Promise<void> {
    if (this.evaluationBusy || this.personaBusy || this.structureBusy || this.sceneLoading || this.sourcesLoading) return;
    this.creationMethod = method;
    this.generationError = '';
    if (method === 'template') {
      await this.loadSources();
    } else {
      this.sourceId = '';
      this.sceneSourceId = '';
      this.extractedSceneSelection = undefined;
      this.sceneSelection = undefined;
      this.sceneError = '';
      this.decisionMapGeneratedSignature = '';
      this.structureInputSignature = '';
    }
    this.saveDraft();
  }

  async selectSource(id: string): Promise<void> {
    if (id !== this.sourceId || !this.copyName) {
      const source = this.sources.find(source => source.id === id);
      this.copyName = source ? `${source.title} (Copy)` : '';
      this.savedCopySignature = '';
    }
    this.sourceId = id;
    const request = ++this.sceneRequest;
    this.sceneLoading = true;
    this.sceneError = '';
    this.extractedSceneSelection = undefined;
    this.sceneSelection = undefined;
    this.buildingBlockValues = {};
    this.structureError = '';
    this.sceneSourceId = '';
    this.decisionMapGeneratedSignature = '';
    this.structureInputSignature = '';
    try {
      const extracted = await this.curriculumScenarios.buildingBlocks(id);
      if (this.destroyed || request !== this.sceneRequest) return;
      if (this.sceneCatalog && extracted.catalogVersion !== this.sceneCatalog.catalogVersion) {
        throw new Error('The Navy catalog changed. Reload the building blocks and retry.');
      }
      this.extractedSceneSelection = extracted;
      this.sceneSourceId = id;
    } catch (error) {
      if (this.destroyed || request !== this.sceneRequest) return;
      this.sceneError = error instanceof Error ? error.message : 'Unable to extract the source building blocks. Please retry.';
    } finally {
      if (request === this.sceneRequest) this.sceneLoading = false;
    }
  }

  buildingBlockValue(key: SceneChoiceKey): string {
    return this.buildingBlockValues[key]
      || this.buildingBlockFields.find(field => field.key === key)?.description || '';
  }

  private buildingBlockExportValue(key: SceneChoiceKey): string {
    const authoredValue = this.buildingBlockValues[key];
    if (authoredValue) return authoredValue;
    const id = this.sceneSelection?.[key];
    if (id && this.sceneCatalog && this.sceneSelection) {
      return sceneOptions(this.sceneCatalog, this.sceneSelection, key).find(option => option.id === id)?.label
        || this.buildingBlockValue(key);
    }
    return this.buildingBlockValue(key);
  }

  async generateStructure(): Promise<void> {
    if (this.structureBusy || this.evaluationBusy || this.personaBusy || this.launching) return;
    this.structureError = '';
    const signature = this.structureContext;
    this.structureAttemptContext = signature;
    try {
      if (!this.structureReady) throw new Error(this.structureDisabledReason);
      if (!this.decisionMapReady) throw new Error('Generate and accept the practice opportunities before workplace details.');
      const input = this.authoringInput();
      if (this.structureInputSignature !== signature || !sceneSelectionValid(this.sceneCatalog, this.sceneSelection)) {
        input.sceneSelection = this.usesTemplate ? this.extractedSceneSelection : undefined;
        input.buildingBlockValues = undefined;
      }
      this.generatingStructure = true;
      const planned = await this.evaluation.planStructure(input);
      if (this.destroyed) return;
      if (signature !== this.structureContext) throw new Error('Scenario context changed during preparation. Please retry.');
      if (!sceneSelectionValid(this.sceneCatalog, planned.sceneSelection)) {
        throw new Error('Workplace generation returned incompatible building blocks. Please retry.');
      }
      this.sceneSelection = planned.sceneSelection;
      this.buildingBlockValues = planned.buildingBlockValues;
      this.structureInputSignature = signature;
      this.saveDraft();
    } catch (error) {
      if (this.destroyed) return;
      console.error('[CreateNewPage.generateStructure] Unable to generate building blocks', error);
      this.structureError = error instanceof Error ? error.message : 'Unable to prepare scenario context. Please retry.';
    } finally {
      this.generatingStructure = false;
    }
  }

  get activeStage(): MockupStage { return this.stages[this.activeStageIndex]; }
  get activeAppearance(): CharacterAppearance {
    return this.activeStage.appearance ?? (this.activeStage.appearance = emptyAppearance());
  }
  useDefaultAppearance(): void {
    this.activeStage.appearance = {
      gender: UNITY_RENDER_DEFAULTS.gender, skinTone: UNITY_RENDER_DEFAULTS.skinTone,
      eyeColor: UNITY_RENDER_DEFAULTS.eyeColor, skinAge: UNITY_RENDER_DEFAULTS.skinAge,
    };
  }
  appearanceValues(stage: MockupStage): string[] {
    return this.appearanceFields.map(field => field.options.find(option => option.value === stage.appearance?.[field.key])?.label || 'Unspecified');
  }
  appearanceSummary(stage: MockupStage): string {
    const values = this.appearanceValues(stage);
    return this.appearanceFields.map((field, index) => `${field.label}: ${values[index]}`).join(' · ');
  }
  get focusTitles(): string[] { return this.focusAreas.filter(area => area.details.some(detail => this.behaviors.includes(detail))).map(area => area.title); }
  get kpaComplete(): boolean {
    return Boolean(this.selectedRubric && !this.kpasLoading && !this.kpasError && !this.assessmentWarning
      && !this.behaviorsLoading && !this.behaviorsError && this.behaviors.length && this.behaviors.length <= 100
      && this.behaviors.every(id => this.availableBehaviors.some(behavior => behavior.id === id)));
  }
  get detailsComplete(): boolean {
    const profiles = this.domain === 'Military' ? this.branches : this.domain === 'Civilian' ? this.civilianProfiles : [];
    return Boolean(this.decisionMapReady && !this.domainsLoading && !this.domainsError && profiles.some(profile => profile.id === this.domainProfileId)
      && !this.sceneLoading && !this.sceneError && !this.structureBusy && !this.structureError && this.structureComplete && sceneSelectionValid(this.sceneCatalog, this.sceneSelection)
      && (!this.usesTemplate || this.sceneSourceId === this.sourceId)
      && (this.usesTemplate || this.selectedFactors.length)
      && (!this.selectedFactors.includes('Other') || this.otherFactor.trim())
      && (!this.selectedComplexities.includes('Other') || this.otherComplexity.trim()));
  }
  get personasComplete(): boolean { return this.stages.every(stage => this.personaComplete(stage)); }
  get stageRolesComplete(): boolean {
    const roles = this.stages.map(stage => this.roleName(stage).trim());
    return this.stages[0].role === 'Complainant' && roles.every(Boolean) && new Set(roles).size === roles.length;
  }
  get canAdvance(): boolean {
    return !this.evaluationBusy && !this.personaBusy && !this.structureBusy
      && !this.launching && [this.methodComplete, this.kpaComplete, this.decisionMapReady, this.detailsComplete,
        this.generated && !this.generationError && this.kpaComplete && this.detailsComplete && this.methodComplete,
        this.personasComplete && this.stageRolesComplete && this.generated, true][this.step];
  }
  get title(): string { return (this.savedCopySignature ? this.copyName.trim() : '') || this.generatedScenario?.title || 'Scenario Preview'; }
  get mappedDecisions(): number { return this.decisionPoints.filter(point => point.cue.trim() && point.learnerBehavior.trim() && point.consequence.trim()).length; }
  get hasDecisionMapDraft(): boolean { return this.decisionPoints.some(point => Boolean(point.cue.trim() || point.learnerBehavior.trim() || point.consequence.trim())); }
  get hasUnfinishedDecisions(): boolean {
    return this.decisionPoints.some(point => Boolean(point.cue.trim() || point.learnerBehavior.trim() || point.consequence.trim())
      && !(point.cue.trim() && point.learnerBehavior.trim() && point.consequence.trim()));
  }
  removeUnfinishedDecisions(): void {
    this.decisionPoints = this.decisionPoints.filter(point => point.cue.trim() && point.learnerBehavior.trim() && point.consequence.trim());
    this.decisionError = '';
    this.saveDraft();
  }
  get structure(): Array<{ label: string; value: string }> {
    return this.buildingBlockFields.map(field => ({ label: field.label, value: this.buildingBlockValue(field.key) }));
  }
  get summary(): string {
    return this.generatedScenario?.summary || (this.usesTemplate ? this.source?.text : '') || 'Complete the scenario builder to generate a summary here.';
  }

  roleName(stage: MockupStage): string { return stage.role === 'Other' ? stage.otherRole : stage.role; }
  personaComplete(stage: MockupStage): boolean {
    return Boolean(this.roleName(stage).trim()
      && this.personaFields.every(field => (stage.traits[field.key] === 'Other' ? stage.otherTraits[field.key] : stage.traits[field.key]).trim()));
  }
  personaValues(stage: MockupStage): string[] {
    return this.personaFields.map(field => stage.traits[field.key] === 'Other' ? stage.otherTraits[field.key] : stage.traits[field.key]).filter(Boolean);
  }
  personaValue(stage: MockupStage, key: keyof MockupStage['traits']): string {
    return stage.traits[key] === 'Other' ? stage.otherTraits[key] : stage.traits[key];
  }
  selectionValues(values: string[], other: string): string[] { return values.map(value => value === 'Other' ? other.trim() : value).filter(Boolean); }
  toggle(values: string[], value: string): void {
    if (values === this.behaviors) this.assessmentWarning = '';
    const index = values.indexOf(value);
    if (index >= 0) values.splice(index, 1);
    else values.push(value);
  }
  toggleFocus(details: string[]): void {
    this.assessmentWarning = '';
    if (details.every(detail => this.behaviors.includes(detail))) this.behaviors = this.behaviors.filter(detail => !details.includes(detail));
    else this.behaviors = [...new Set([...this.behaviors, ...details])];
  }
  focusSelected(details: string[]): boolean { return details.length > 0 && details.every(detail => this.behaviors.includes(detail)); }
  focusPartial(details: string[]): boolean { return details.some(detail => this.behaviors.includes(detail)) && !this.focusSelected(details); }
  roleInUse(role: string, index: number): number { return role === 'Other' ? -1 : this.stages.findIndex((stage, i) => i !== index && stage.role === role); }
  addStage(): void {
    if (this.stages.length >= 3 || this.personaBusy || this.evaluationBusy || this.launching) return;
    const role = ['Subject', 'Witness'].find(role => !this.stages.some(stage => stage.role === role)) || '';
    this.stages.push({ ...emptyStage(), role });
    this.activeStageIndex = this.stages.length - 1;
  }
  removeStage(index: number): void {
    if (this.stages.length <= 1 || index === 0 || this.personaBusy || this.evaluationBusy || this.launching) return;
    this.stages.splice(index, 1);
    this.activeStageIndex = Math.min(this.activeStageIndex, this.stages.length - 1);
  }
  randomizeCharacteristics(): void {
    const choices = this.visibleFactors.filter(value => value !== 'Other');
    const first = Math.floor(Math.random() * choices.length);
    const second = (first + 1 + Math.floor(Math.random() * (choices.length - 1))) % choices.length;
    this.selectedFactors = [choices[first], choices[second]];
    this.selectedComplexities = [this.complexities[Math.floor(Math.random() * (this.complexities.length - 1))]];
  }
  randomizePersona(): void {
    if (this.personaBusy || this.evaluationBusy) return;
    for (const field of this.personaFields) {
      this.activeStage.traits[field.key] = field.options[Math.floor(Math.random() * field.options.length)];
      this.activeStage.otherTraits[field.key] = '';
    }
    this.personaErrorStage = this.activeStage;
    this.personaError = '';
    this.saveDraft();
  }
  private personaSignature(stage: MockupStage): string {
    return JSON.stringify({ evaluation: this.authoringSignature, scenario: this.generatedScenario, stage });
  }
  private async ensureVoicePresentations(): Promise<void> {
    const evaluation = this.evaluationInput(true);
    for (const [index, stage] of this.stages.entries()) {
      if (stage.voicePresentation) continue;
      const signature = this.personaSignature(stage);
      const traits: PersonaTraits = { ...stage.traits };
      for (const field of this.personaFields) {
        traits[field.key] = stage.traits[field.key] === 'Other' ? stage.otherTraits[field.key].trim() : stage.traits[field.key];
      }
      const persona = await this.personaAuthoring.generate({
        evaluation, scenario: this.generatedScenario!, stageIndex: index,
        traits, behaviorNotes: stage.behaviorNotes, personaNotes: stage.personaNotes,
      });
      if (this.destroyed) return;
      if (this.stages[index] !== stage || signature !== this.personaSignature(stage)) {
        throw new Error('Character inputs changed while assigning a voice. Review the current selections and try again.');
      }
      stage.voicePresentation = persona.voicePresentation;
      if (!this.saveDraft()) throw new Error('The automatic voice assignment could not be saved locally. Free browser storage and retry before starting chat.');
    }
  }
  async generatePersona(): Promise<void> {
    if (this.personaBusy || this.evaluationBusy) return;
    const stage = this.activeStage;
    const index = this.activeStageIndex;
    const signature = this.personaSignature(stage);
    this.personaErrorStage = stage;
    this.personaError = '';
    this.generatingPersonaIndex = index;
    try {
      if (!this.generated || !this.generatedScenario) throw new Error('Generate an up-to-date scenario on Scenario Summary before generating a persona.');
      if (!this.stageRolesComplete) throw new Error('Choose distinct stage roles with Complainant in Stage 1 before generating a persona.');
      if (this.personaFields.some(field => stage.traits[field.key] === 'Other' && !stage.otherTraits[field.key].trim())) {
        throw new Error('Complete custom persona selections or clear them before generating.');
      }
      const traits: PersonaTraits = { ...stage.traits };
      for (const field of this.personaFields) {
        traits[field.key] = stage.traits[field.key] === 'Other' ? stage.otherTraits[field.key] : stage.traits[field.key];
      }
      const persona = await this.personaAuthoring.generate({
        evaluation: this.evaluationInput(true), scenario: this.generatedScenario, stageIndex: index,
        traits, behaviorNotes: stage.behaviorNotes, personaNotes: stage.personaNotes,
      });
      if (this.destroyed) return;
      if (this.stages[index] !== stage || signature !== this.personaSignature(stage)) {
        throw new Error('Inputs changed while generating this persona. Generate again to use the current selections.');
      }
      for (const field of this.personaFields) {
        const value = persona.traits[field.key];
        const known = value !== 'Other' && field.options.includes(value);
        stage.traits[field.key] = known ? value : 'Other';
        stage.otherTraits[field.key] = known ? '' : value;
      }
      stage.behaviorNotes = persona.behaviorNotes;
      stage.personaNotes = persona.personaNotes;
      stage.voicePresentation = persona.voicePresentation;
      this.saveDraft();
    } catch (error) {
      if (this.destroyed) return;
      console.error('[CreateNewPage.generatePersona] Unable to generate persona', error);
      this.personaErrorStage = stage;
      this.personaError = error instanceof Error ? error.message : 'Unable to generate this persona. Your selections are unchanged; please retry.';
    } finally {
      this.generatingPersonaIndex = null;
    }
  }
  addDecision(): void { if (this.decisionPoints.length < 6) this.decisionPoints.push({ cue: '', learnerBehavior: '', consequence: '' }); }
  private authoringInput(includeWorkplaceContext = true) {
    const mode: EvaluationInput['mode'] = this.usesTemplate ? 'existing' : 'new';
    const workplaceContext = includeWorkplaceContext
      ? { sceneSelection: this.sceneSelection, buildingBlockValues: this.buildingBlockValues }
      : {};
    return {
      mode, curriculumScenarioId: this.usesTemplate ? this.sourceId : '',
      domainProfileId: this.domainProfileId, performanceObjective: this.performanceObjective,
      ratingSystemId: this.selectedRubric?.id, ratingSystemName: this.selectedRubric?.name || '',
      kpas: this.selectedKpas,
      roles: [],
      scenarioFactors: this.selectionValues(this.selectedFactors, this.otherFactor),
      scenarioComplexities: this.selectionValues(this.selectedComplexities, this.otherComplexity),
      otherDetails: this.otherDetails, ...workplaceContext,
      decisionPoints: this.acceptedDecisionPoints,
    };
  }

  private get acceptedDecisionPoints(): DecisionPoint[] {
    return this.decisionPoints.filter(point => point.cue.trim() && point.learnerBehavior.trim() && point.consequence.trim());
  }

  private decisionMapInput(): EvaluationInput {
    if (!this.methodComplete || !this.kpaComplete) {
      throw new Error('Complete the source and assessment before generating practice opportunities.');
    }
    if (!this.usesTemplate && !this.selectionValues(this.selectedFactors, this.otherFactor).length) {
      throw new Error('Choose at least one scenario factor before generating practice opportunities.');
    }
    if (!this.selectedRubric) throw new Error('Choose an assessment rubric before generating practice opportunities.');
    if (this.hasUnfinishedDecisions) {
      throw new Error('Complete or remove partially filled practice opportunities before regenerating.');
    }
    const rubric = this.selectedRubric;
    if (!rubric) throw new Error('Choose an assessment rubric before generating practice opportunities.');
    return {
      ...this.authoringInput(false), ratingSystemId: rubric.id, ratingSystemName: rubric.name,
      decisionPoints: this.decisionMapReady ? this.acceptedDecisionPoints : [],
    };
  }

  private evaluationInput(includeInterviewRoles = false): EvaluationInput {
    if (!this.kpaComplete || !this.decisionMapReady || !this.detailsComplete || !this.selectedRubric || !this.methodComplete) {
      throw new Error('Complete Assessment, Practice Opportunities, Scenario Builder, and the creation method before generating scenario content.');
    }
    const roles = includeInterviewRoles ? this.stages.map(stage => this.roleName(stage).trim()) : [];
    if (roles.some(role => !role)) throw new Error('Choose a role for every configured stage before generating.');
    if (new Set(roles).size !== roles.length) throw new Error('Choose distinct stage roles before generating.');
    return {
      ...this.authoringInput(), ratingSystemId: this.selectedRubric.id,
      roles, decisionPoints: this.acceptedDecisionPoints,
    };
  }

  async generateDecisionDraft(): Promise<void> {
    if (this.evaluationBusy || this.personaBusy) return;
    this.decisionError = '';
    this.generatingDecisions = true;
    const signature = this.decisionMapRequestSignature;
    try {
      const points = await this.evaluation.decisions(this.decisionMapInput());
      if (this.destroyed) return;
      if (signature !== this.decisionMapRequestSignature) throw new Error('Inputs changed while generating the practice opportunities. Generate again to use the current selections.');
      this.decisionPoints = points;
      this.decisionMapGeneratedSignature = this.decisionMapInputSignature;
      this.saveDraft();
    } catch (error) {
      if (this.destroyed) return;
      console.error('[CreateNewPage.generateDecisionDraft] Unable to generate decision map', error);
      this.decisionError = error instanceof Error ? error.message : 'Unable to generate practice opportunities. Please retry.';
    } finally {
      this.generatingDecisions = false;
    }
  }

  async generateScenario(): Promise<void> {
    if (this.evaluationBusy || this.personaBusy) return;
    this.generationError = '';
    this.generatingScenario = true;
    const signature = this.evaluationSignature;
    try {
      const scenario = await this.evaluation.scenario(this.evaluationInput());
      if (this.destroyed) return;
      if (signature !== this.evaluationSignature) throw new Error('Inputs changed while generating the scenario. Generate again to use the current selections.');
      this.generatedScenario = scenario;
      this.generationSignature = this.evaluationSignature;
      this.saveDraft();
    } catch (error) {
      if (this.destroyed) return;
      console.error('[CreateNewPage.generateScenario] Unable to generate scenario', error);
      this.generationError = error instanceof Error ? error.message : 'Unable to generate the scenario. Please retry.';
    } finally {
      this.generatingScenario = false;
    }
  }
  async launchChat(): Promise<void> {
    if (this.launching) return;
    this.launchError = '';
    this.launching = true;
    try {
      if (!this.generated || !this.generatedScenario || !this.personasComplete) {
        throw new Error('Generate an up-to-date scenario and complete every stage persona before starting chat.');
      }
      if (!this.stageRolesComplete) throw new Error('Choose distinct stage roles with Complainant in Stage 1 before starting chat.');
      if (this.evaluationBusy || this.personaBusy || this.chat.busy) {
        throw new Error('Wait for the current operation to finish before starting chat.');
      }
      await this.ensureVoicePresentations();
      if (this.destroyed) return;
      const input: BuilderLaunchInput = {
        launchKey: this.launchKey,
        evaluation: this.evaluationInput(true), scenario: { ...this.generatedScenario, title: this.title },
        avatarConfigurations: Object.fromEntries(this.stages.map(stage => [
          v5RoleKey(this.roleName(stage)), { ...emptyAppearance(), ...stage.appearance },
        ])),
        personas: this.stages.map(stage => {
          if (!stage.voicePresentation) throw new Error('A synthetic voice presentation could not be assigned. Please retry.');
          const traits: PersonaTraits = { ...stage.traits };
          for (const field of this.personaFields) {
            traits[field.key] = stage.traits[field.key] === 'Other' ? stage.otherTraits[field.key].trim() : stage.traits[field.key];
          }
          return { traits, behaviorNotes: stage.behaviorNotes, personaNotes: stage.personaNotes,
            voicePresentation: stage.voicePresentation };
        }),
      };
      const inputSignature = JSON.stringify({ ...input, launchKey: undefined });
      if (this.launchInputSignature && this.launchInputSignature !== inputSignature) {
        this.launchKey = crypto.randomUUID().replace(/-/g, '');
        input.launchKey = this.launchKey;
      }
      this.launchInputSignature = inputSignature;
      const builderSignature = this.launchSignature;
      const signature = JSON.stringify(input);
      if (!this.saveDraft()) throw new Error('The call setup could not be saved locally. Free browser storage and retry before starting chat.');
      if (this.launchedSignature !== signature || this.launchedSessionId !== this.chat.session?.session_id) {
        if (!await this.chat.startBuilderSession(input)) throw new Error(this.chat.error || 'Unable to prepare chat. Please retry.');
        this.launchedSignature = signature;
        this.launchedSessionId = this.chat.session?.session_id || '';
      }
      if (this.destroyed) return;
      if (builderSignature !== this.launchSignature) {
        throw new Error('The builder changed while preparing chat. Review the current selections and start again; the previous preparation was not opened.');
      }
      const scenarioId = this.chat.session?.scenario_id;
      if (!scenarioId) throw new Error('Chat preparation completed without a scenario ID. Please retry.');
      if (!await this.router.navigateByUrl(`/chat/${encodeURIComponent(scenarioId)}`)) {
        throw new Error('The chat is ready, but navigation failed. Select Start Chat to try opening it again.');
      }
      this.drafts.clear();
    } catch (error) {
      if (this.destroyed) return;
      console.error('[CreateNewPage.launchChat] Unable to start chat', error);
      this.launchError = error instanceof Error ? error.message : 'Unable to start chat. Your draft is unchanged; please retry.';
    } finally {
      this.launching = false;
    }
  }
  navigate(direction: -1 | 1): void {
    if (this.launching) return;
    if (direction === 1 && !this.canAdvance) return;
    const next = Math.max(this.firstStep, Math.min(REVIEW_STEP, this.step + direction));
    void this.router.navigateByUrl(`${this.routeBase}/${this.steps[next - this.firstStep].key}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  selectStage(index: number): void { this.activeStageIndex = index; this.scrollPreview(); }
  editStep(step: number): void {
    if (!this.launching && this.visitedSteps.has(step)) {
      void this.router.navigateByUrl(`${this.routeBase}/${this.steps[step - this.firstStep].key}`);
    }
  }
  openSaveDialog(): void {
    this.saveName = this.reviewTitle;
    this.saveDialog?.nativeElement.showModal();
  }
  confirmSave(): void {
    if (!this.saveNameValid) {
      this.draftError = 'Enter a scenario name that is different from the original.';
      return;
    }
    if (this.saveCopy(this.saveName.trim())) this.saveDialog?.nativeElement.close();
  }
  saveCopy(name = this.copyName): boolean {
    const previousName = this.copyName;
    this.copyName = name.trim();
    if (!this.copyNameValid) {
      this.draftError = this.copyName ? 'Enter a name that is different from the original scenario.' : 'Enter a scenario name to save.';
      this.copyName = previousName;
      return false;
    }
    const previous = this.savedCopySignature;
    this.savedCopySignature = this.copySignature;
    if (!this.saveDraft()) {
      this.savedCopySignature = previous;
      this.copyName = previousName;
      return false;
    }
    return true;
  }
  async openCallLobby(): Promise<void> {
    this.launchError = '';
    if (!this.launchReady) {
      this.launchError = 'Complete the current scenario and every character persona before continuing.';
      return;
    }
    if (!this.saveDraft()) return;
    try {
      if (!await this.router.navigateByUrl(`${this.routeBase}/lobby`)) throw new Error('Unable to open the call lobby. Please retry.');
    } catch (error) {
      console.error('[CreateNewPage.openCallLobby] Unable to open call lobby', error);
      this.launchError = error instanceof Error ? error.message : 'Unable to open the call lobby. Please retry.';
    }
  }
  private scrollPreview(): void {
    requestAnimationFrame(() => {
      const body = this.previewBody?.nativeElement;
      if (!body) return;
      body.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    });
  }
  exportScenario(): void {
    this.exportError = '';
    try {
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
        [this.generated ? 'Backend-authored public scenario draft - not prepared for chat' : 'Builder draft - generation required'],
        ['Generated Scenario ID', this.generatedScenario?.id || ''],
        ['Title', this.title], ['Source', this.source?.title || 'Create from selected building blocks'],
        ['Source Text', this.source?.text || ''], ['Source Reference', this.source?.reference || ''],
        ['Performance Objective', this.performanceObjective], ['Rubric', this.selectedRubric?.name || ''],
        ['Rubric ID', this.selectedRubric?.id || ''], ['Rating System ID', this.selectedRubric?.id || ''],
        ['KPA IDs', this.selectedKpas.map(kpa => kpa.id).join(', ')],
        ['Focus Areas', this.focusTitles.join(', ')], ['Behaviors', this.selectedBehaviorTitles.join(', ')],
        ['Behavior IDs', this.selectedKpas.flatMap(kpa => kpa.behaviors.map(behavior => behavior.id)).join(', ')],
        ['Domain', this.domain], ['Branch', this.branch],
        ['Domain Profile', this.selectedDomain?.label || ''], ['Domain Profile ID', this.domainProfileId],
        ...this.buildingBlockFields.map(field => [field.label, this.buildingBlockExportValue(field.key)]),
        ['Factors', this.selectionValues(this.selectedFactors, this.otherFactor).join(', ')],
        ['Complexities', this.selectionValues(this.selectedComplexities, this.otherComplexity).join(', ')],
        ['Other Details', this.otherDetails], ['Summary', this.summary],
        ...(this.generatedScenario?.publicFacts || []).map(fact => ['Public Fact', fact]),
      ]), 'Scenario');
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
        ['Rubric ID', 'Rubric', 'KPA ID', 'KPA', 'Behavior ID', 'Behavior'],
        ...this.selectedKpas.flatMap(kpa => kpa.behaviors.map(behavior => [
          this.selectedRubric?.id || '', this.selectedRubric?.name || '', kpa.id, kpa.title, behavior.id, behavior.title,
        ])),
      ]), 'Assessment');
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(this.decisionPoints), 'Decision Map');
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
        ['Stage', 'Role', ...this.personaFields.map(field => field.label), 'Chatbot Behavior Notes', 'Persona Notes',
          ...this.appearanceFields.map(field => field.label)],
        ...this.stages.map((stage, i) => [i + 1, this.roleName(stage), ...this.personaFields.map(field => this.personaValue(stage, field.key)), stage.behaviorNotes,
          stage.personaNotes, ...this.appearanceValues(stage)]),
      ]), 'Personas');
      XLSX.writeFile(workbook, 'scenario-draft.xlsx');
    } catch (error) {
      console.error('[CreateNewPage.exportScenario] Export failed', error);
      this.exportError = 'Unable to export the scenario. Please try again.';
    }
  }
}
