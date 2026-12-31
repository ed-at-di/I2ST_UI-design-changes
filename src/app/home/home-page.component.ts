import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { ArrowRight, Library, LogOut, LucideAngularModule, Play, Plus, Trash2 } from 'lucide-angular';

import { AuthService } from '../core/auth/auth.service';
import { ChatSessionService } from '../core/chat/chat-session.service';
import { CreatedScenariosService } from '../core/scenario/created-scenarios.service';
import { CreatedScenarioRecord } from '../core/models';
import appVersionConfig from '../config/app-version.json';
import { ScenarioDraft, ScenarioDraftService } from '../scenario/create-new/scenario-draft.service';

@Component({
  selector: 'app-home-page',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  templateUrl: './home-page.component.html',
  styleUrl: './home-page.component.css',
})
export class HomePageComponent implements OnInit {
  readonly icons = { ArrowRight, Library, LogOut, Play, Plus, Trash2 };
  readonly appVersion = appVersionConfig.version;
  readonly user = {
    role: 'Training Participant',
    team: 'Joint Training Team',
  };
  createdScenarios: CreatedScenarioRecord[] = [];
  launchingScenarioId: string | null = null;
  deletingScenarioId: string | null = null;
  loading = true;
  error = '';
  draft: ScenarioDraft | null = null;
  draftError = '';

  constructor(
    private readonly router: Router,
    private readonly authService: AuthService,
    private readonly chatSession: ChatSessionService,
    private readonly createdScenariosService: CreatedScenariosService,
    private readonly drafts: ScenarioDraftService
  ) {}

  get userDisplayName(): string {
    const { first_name: firstName, last_name: lastName, username } = this.authService.currentUser || {};
    return [firstName, lastName].filter(Boolean).join(' ') || username || 'Name';
  }

  get userRoleDisplay(): string {
    return this.authService.authorization?.displayName || this.user.role;
  }

  get sampleReviewAvailable(): boolean { return Boolean(this.authService.currentUser?.['previewStats']); }
  openSampleReview(): void { void this.router.navigateByUrl('/review/sample'); }

  get isAdmin(): boolean {
    return this.authService.authorization?.role === 'admin';
  }

  async onAdminDelete(record: CreatedScenarioRecord): Promise<void> {
    if (!this.isAdmin || this.launchingScenarioId || this.deletingScenarioId) return;
    const name = record.preview.scenarioTitle || this.sourceSummary(record);
    if (!window.confirm(`Permanently delete "${name}" and all its call attempts, transcripts, reviews and linked database records? This cannot be undone.`)) return;
    this.deletingScenarioId = record.id;
    this.error = '';
    let removed = false;
    try {
      const deleted = await this.createdScenariosService.deleteCall(record.id);
      removed = true;
      this.createdScenarios = this.createdScenarios.filter(item => item.id !== record.id);
      this.chatSession.forgetDeletedCall(deleted);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to delete the call. Please retry.';
      this.error = removed ? `The call was deleted, but local session cleanup failed. Refresh this page. ${message}` : message;
    } finally {
      this.deletingScenarioId = null;
    }
  }

  get stats(): Array<{ value: string; label: string }> {
    const sample = this.authService.currentUser?.['previewStats'];
    return [
      { value: String(this.createdScenarios.length), label: 'Scenarios Created' },
      { value: sample?.['completed'] ?? 'WIP', label: 'Chats Completed' },
      { value: sample?.['duration'] ?? 'WIP', label: 'Avg. Session Length' },
      { value: sample?.['weekly'] ?? 'WIP', label: 'Sessions This Week' },
    ];
  }

  ngOnInit(): void {
    try {
      this.draft = this.drafts.read();
    } catch (error) {
      this.draftError = error instanceof Error ? error.message : 'Unable to restore your local scenario draft.';
    }
    this.loadCreatedScenarios();
  }

  get draftStepLabel(): string { return this.draft ? this.drafts.stepLabel(this.draft) : ''; }

  resumeDraft(): void {
    if (this.draft) void this.router.navigateByUrl(this.drafts.route(this.draft));
  }

  deleteDraft(): boolean {
    try {
      this.drafts.clear();
      this.draft = null;
      this.draftError = '';
      return true;
    } catch (error) {
      this.draftError = error instanceof Error ? error.message : 'Unable to delete your local scenario draft.';
      return false;
    }
  }

  async loadCreatedScenarios(): Promise<void> {
    this.loading = true;
    this.error = '';
    try {
      this.createdScenarios = await this.createdScenariosService.list();
    } catch (err) {
      this.error = (err as Error).message || 'Unable to load existing scenarios.';
    } finally {
      this.loading = false;
    }
  }

  personaSummary(record: CreatedScenarioRecord): string {
    const lines = (record.preview?.personaDetails || '').split('\n').filter(Boolean);
    return lines
      .slice(0, 2)
      .map((line) => line.replace(/^[^:]+:\s*/, '').trim())
      .filter(Boolean)
      .join(' - ');
  }

  sourceSummary(record: CreatedScenarioRecord): string {
    const firstLine = (record.preview?.sourceScenario || '').split('\n')[0] || '';
    const label = firstLine.replace(/\s*-\s*Scenario\s*\d*\s*$/i, '').trim();
    return label || record.preview?.scenarioTitle || 'Generated scenario';
  }

  onCreateNewScenario(): void {
    if (!this.deleteDraft()) return;
    this.router.navigateByUrl('/scenario/new/kpa-focus');
  }

  onCreateFromExisting(): void {
    if (!this.deleteDraft()) return;
    this.router.navigateByUrl('/scenario/existing/source');
  }

  async onLogout(): Promise<void> {
    await this.chatSession.endSession();
    await this.authService.logout();
    this.chatSession.reset();
    await this.router.navigateByUrl('/login');
  }

  async onLaunchScenario(record: CreatedScenarioRecord): Promise<void> {
    if (this.launchingScenarioId || this.deletingScenarioId) return;

    this.launchingScenarioId = record.id;
    this.error = '';
    try {
      const scenario = await this.createdScenariosService.resolveLaunchScenario(record);
      if (!await this.chatSession.startSession(scenario)) {
        throw new Error(this.chatSession.error || 'Unable to start this scenario. Please retry.');
      }
      const scenarioId = String(this.chatSession.session?.scenario_id || '').trim();
      if (!scenarioId) throw new Error('Chat preparation completed without a scenario ID. Please retry.');
      if (!await this.router.navigateByUrl(`/chat/${encodeURIComponent(scenarioId)}`)) {
        throw new Error('The chat is ready, but navigation failed. Select Launch Call to try opening it again.');
      }
    } catch (err) {
      this.error = err instanceof Error ? err.message : 'Unable to launch this scenario. Please retry.';
    } finally {
      this.launchingScenarioId = null;
    }
  }

}
