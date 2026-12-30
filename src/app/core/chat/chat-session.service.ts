import { Injectable } from '@angular/core';

import { api } from '../api';
import { AnyRecord, AvatarConfigurationError, AvatarEmotionFields, AvatarEmotionState, AvatarRenderState, ChatMessage, DeletedCall, Health, Session, readAvatarConfiguration, readSpeechAssignment } from '../models';
import { formatLatency } from '../scenario-utils';
import { writeScenarioWorkbook } from '../workbook.util';
import type { BuilderLaunchInput } from '../scenario/builder-launch';
import {
  assertReadyV5Session,
  caseIdFromV5,
  firstV5SessionPayload,
  nextV5SessionPayload,
  safeScenarioForBrowser,
  v5StagesFromScenario,
  v5TurnPayload,
} from './v5-case-contract';

const STORAGE_KEY = 'imitate.chatSession';
const SESSION_INDEX_STORAGE_KEY = 'imitate.chatSessionsByScenario';
const EMOTION_KEYS = ['joy', 'trust', 'fear', 'surprise', 'sadness', 'disgust', 'anger', 'anticipation'] as const;
const AVATAR_RENDERER_AVAILABILITY = ['loading', 'ready', 'unavailable', 'error'] as const;

type EmotionKey = (typeof EMOTION_KEYS)[number];
type AvatarRendererAvailability = (typeof AVATAR_RENDERER_AVAILABILITY)[number];

const PREPARATION_POLL_MS = 500;
const PREPARATION_TIMEOUT_MS = 10 * 60 * 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function clampEmotionScore(value: unknown): number | undefined {
  if (typeof value !== 'number' || Number.isNaN(value)) return undefined;
  return Math.max(0, Math.min(1, value));
}

function clean(value: unknown): string {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function avatarRendererAvailability(value: unknown): AvatarRendererAvailability | undefined {
  const normalized = clean(value).toLowerCase();
  return AVATAR_RENDERER_AVAILABILITY.find((item) => item === normalized);
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => globalThis.setTimeout(resolve, milliseconds));
}

function preparationError(value: unknown): string {
  if (typeof value === 'string' && value.trim()) return value;
  if (isRecord(value)) return String(value['message'] || value['error'] || 'v5 session preparation failed');
  return 'v5 session preparation failed';
}

function isUnsupportedPolicyReviewError(error: unknown): boolean {
  if (!isRecord(error)) return false;
  return error['status'] === 409 && error['code'] === 'unsupported_policy_review';
}

interface PersistedChatSession {
  scenario: AnyRecord | null;
  session: Session | null;
  messages: ChatMessage[];
  health: Health;
  status: string;
}

type PersistedChatSessionIndex = Record<string, PersistedChatSession>;

/**
 * Holds the active chat session state so it survives navigation between the
 * scenario studio (/scenario) and the chat runtime (/chat), which are
 * separate routed components/instances, as well as a full page refresh
 * (state is mirrored to sessionStorage so it can be restored on reload).
 */
@Injectable({ providedIn: 'root' })
export class ChatSessionService {
  scenario: AnyRecord | null = null;
  session: Session | null = null;
  messages: ChatMessage[] = [];
  health: Health = { ok: false, sessions: 0 };
  input = '';
  busy = false;
  error = '';
  status = '';

  constructor() {
    this.restore();
  }

  get hasActiveSession(): boolean {
    return this.session !== null;
  }

  get hasNextStage(): boolean {
    return Boolean(this.session && (this.session.stageIndex || 0) + 1 < (this.session.stageCount || 1));
  }

  get nextStageLabel(): string {
    if (!this.hasNextStage || !this.scenario || !this.session) return '';
    const next = v5StagesFromScenario(this.scenario)[(this.session.stageIndex || 0) + 1];
    return next?.roleLabel || '';
  }

  private readEmotionState(source: unknown): AvatarEmotionState | undefined {
    if (!isRecord(source)) return undefined;

    const candidates = [
      source['emotionState'],
      source['emotion_state'],
      source['emotionScores'],
      source['emotion_scores'],
      source['plutchikEmotions'],
      source['plutchik_emotions'],
      source,
    ];

    for (const candidate of candidates) {
      if (!isRecord(candidate)) continue;

      const emotionState: AvatarEmotionState = {};
      let found = false;

      for (const key of EMOTION_KEYS) {
        const score = clampEmotionScore(candidate[key]);
        if (score === undefined) continue;
        emotionState[key] = score;
        found = true;
      }

      if (found) return emotionState;
    }

    return undefined;
  }

  private readEmotionFields(source: AnyRecord): AvatarEmotionFields {
    const emotionState = this.readEmotionState(source);
    const fields: AvatarEmotionFields = emotionState ? { emotionState } : {};
    const dominant = source['dominantEmotion'];
    if (dominant === null || EMOTION_KEYS.includes(dominant)) fields.dominantEmotion = dominant;

    const expression = source['avatarExpression'];
    if (isRecord(expression)) {
      const { emotion, intensity, reason, intensityHeld } = expression;
      if ((emotion === null || EMOTION_KEYS.some(key => key === emotion))
          && typeof intensity === 'number' && intensity >= 0 && intensity <= 1
          && (reason === 'dominant' || reason === 'held' || reason === 'unsupported' || reason === 'neutral')
          && typeof intensityHeld === 'boolean') {
        fields.avatarExpression = { emotion: emotion as EmotionKey | null, intensity, reason, intensityHeld };
      }
    }
    return fields;
  }

  private readAvatarState(source: unknown): AvatarRenderState | undefined {
    if (!isRecord(source)) return undefined;

    const candidates = [
      source['avatarState'],
      source['avatar_state'],
      source['avatarRenderState'],
      source['avatar_render_state'],
      source,
    ];

    for (const candidate of candidates) {
      if (!isRecord(candidate)) continue;
      const availability = avatarRendererAvailability(
        candidate['availability'] || candidate['renderStatus'] || candidate['render_status'] || candidate['status'],
      );
      const speaking = typeof candidate['speaking'] === 'boolean' ? candidate['speaking'] : undefined;
      const listening = typeof candidate['listening'] === 'boolean' ? candidate['listening'] : undefined;
      const expression = clean(candidate['expression'] || candidate['expression_state']);
      const provider = clean(candidate['provider'] || candidate['renderer']);
      const message = clean(candidate['message'] || candidate['error_message']);

      if (availability || speaking !== undefined || listening !== undefined || expression || provider || message) {
        return {
          ...(availability ? { availability } : {}),
          ...(speaking !== undefined ? { speaking } : {}),
          ...(listening !== undefined ? { listening } : {}),
          ...(expression ? { expression } : {}),
          ...(provider ? { provider } : {}),
          ...(message ? { message } : {}),
        };
      }
    }

    return undefined;
  }

  private restore(): void {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const persisted = JSON.parse(raw) as PersistedChatSession;
      this.scenario = persisted.scenario;
      this.session = persisted.session;
      this.messages = persisted.messages || [];
      this.health = persisted.health || { ok: false, sessions: 0 };
      this.status = persisted.status || '';
      this.persist();
      if (this.session?.session_id) void this.restoreTranscript(this.session.session_id);
    } catch {
      sessionStorage.removeItem(STORAGE_KEY);
    }
  }

  private async restoreTranscript(sessionId: string): Promise<void> {
    try {
      const result = await api(`/sessions/${encodeURIComponent(sessionId)}`);
      if (this.session?.session_id !== sessionId) return;
      this.session = {
        ...this.session,
        speechAssignment: readSpeechAssignment(result['speechAssignment']),
        avatarConfiguration: readAvatarConfiguration(result['avatarConfiguration']),
        ...this.readEmotionFields(result),
      };
      this.messages = this.readTranscript(result['messages']);
      this.persist();
    } catch (err) {
      if ((err as Error & { status?: number }).status === 404) this.reset();
      else if (err instanceof AvatarConfigurationError) this.error = err.message;
    }
  }

  private readTranscript(value: unknown): ChatMessage[] {
    const messages = Array.isArray(value) ? value : [];
    return messages
      .filter((item): item is AnyRecord => isRecord(item) && typeof item['message'] === 'string')
      .map((item) => ({
        role: Number(item['message_type']) === 0 ? 'trainee' : 'avatar',
        text: String(item['message']),
        ...(typeof item['id'] === 'number' ? { id: item['id'] } : {}),
        ...(typeof item['created_at'] === 'string' ? { createdAt: item['created_at'] } : {}),
        ...this.readEmotionFields(item),
        ...this.readReplyNotice(item),
      }));
  }

  private readReplyNotice(value: AnyRecord): Pick<ChatMessage, 'replyNotice'> {
    const notice = value['replyNotice'];
    return notice === 'model_refusal' || notice === 'content_filtered' || notice === 'detail_filtered'
      ? { replyNotice: notice } : {};
  }

  private sessionSnapshot(scenario: AnyRecord | null, session: Session | null): PersistedChatSession | null {
    if (!session) return null;
    return {
      scenario: scenario ? safeScenarioForBrowser(scenario) : null,
      session,
      messages: this.messages,
      health: this.health,
      status: this.status,
    };
  }

  private sessionIndex(): PersistedChatSessionIndex {
    try {
      const raw = sessionStorage.getItem(SESSION_INDEX_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return isRecord(parsed) ? parsed as PersistedChatSessionIndex : {};
    } catch {
      sessionStorage.removeItem(SESSION_INDEX_STORAGE_KEY);
      return {};
    }
  }

  private restoreSavedSession(scenarioId: string): boolean {
    const saved = this.sessionIndex()[scenarioId];
    if (!saved?.session?.session_id) return false;
    this.scenario = saved.scenario;
    this.session = saved.session;
    this.messages = saved.messages || [];
    this.health = saved.health || { ok: false, sessions: 0 };
    this.status = saved.status || '';
    return true;
  }

  private persist(): void {
    if (!this.session) {
      sessionStorage.removeItem(STORAGE_KEY);
      return;
    }
    const persisted = this.sessionSnapshot(this.scenario, this.session);
    if (!persisted) return;
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(persisted));
    const scenarioId = String(this.session.scenario_id || '').trim();
    if (!scenarioId) return;
    const index = this.sessionIndex();
    index[scenarioId] = persisted;
    sessionStorage.setItem(SESSION_INDEX_STORAGE_KEY, JSON.stringify(index));
  }

  async startSession(scenario: AnyRecord): Promise<boolean> {
    const scenarioId = String(scenario['scenario_id'] || scenario['scenarioId'] || '').trim();
    if (scenarioId && await this.restoreSessionForScenario(scenarioId)) return true;

    this.busy = true;
    this.error = '';
    this.messages = [];
    try {
      const result = await this.prepareSession(firstV5SessionPayload(scenario));
      this.installPreparedSession(result, scenario, 0);
      const healthResult = await api('/health').catch(() => null);
      if (healthResult) this.health = healthResult as Health;
      this.persist();
      return true;
    } catch (err) {
      this.error = (err as Error).message;
      return false;
    } finally {
      this.busy = false;
    }
  }

  async startBuilderSession(input: BuilderLaunchInput): Promise<boolean> {
    if (this.busy) {
      this.error = 'Another chat operation is in progress. Wait for it to finish before starting a new chat.';
      return false;
    }
    this.busy = true;
    this.error = '';
    this.status = 'Preparing the scenario and stage personas for a new chat...';
    try {
      const started = await api('/scenarios/launch', { method: 'POST', body: JSON.stringify(input) });
      const launchScenario: unknown = started['launchScenario'];
      if (!isRecord(launchScenario) || !Array.isArray(launchScenario['v5Stages'])
        || launchScenario['v5Stages'].length !== input.personas.length
        || !launchScenario['v5Stages'].every(stage => isRecord(stage)
          && typeof stage['id'] === 'string' && Boolean(stage['id'])
          && ['complainant', 'witness', 'subject'].includes(String(stage['roleKey']))
          && typeof stage['roleLabel'] === 'string' && isRecord(stage['persona']))) {
        throw new Error('Chat preparation did not return valid stage configuration.');
      }
      const result = await this.waitForPreparedSession(started);
      this.installPreparedSession(result, launchScenario, 0);
      this.persist();
      return true;
    } catch (err) {
      this.error = err instanceof Error ? err.message : 'Unable to prepare a new chat. Please retry.';
      this.status = 'Chat preparation failed.';
      return false;
    } finally {
      this.busy = false;
    }
  }

  async restoreSessionForScenario(scenarioId: string): Promise<boolean> {
    if (!scenarioId || (this.session?.scenario_id !== scenarioId && !this.restoreSavedSession(scenarioId))) {
      return false;
    }
    const existingSessionId = this.session?.session_id;
    if (!existingSessionId) return false;
      this.busy = true;
      this.error = '';
      try {
        await this.restoreTranscript(existingSessionId);
        return this.session?.session_id === existingSessionId;
      } finally {
        this.busy = false;
      }
  }

  async advanceToNextStage(): Promise<boolean> {
    if (!this.hasNextStage || !this.scenario || !this.session || this.busy) return false;
    const stages = v5StagesFromScenario(this.scenario);
    const nextIndex = (this.session.stageIndex || 0) + 1;
    const nextStage = stages[nextIndex];
    const previousSessionId = this.session.session_id;
    this.busy = true;
    this.error = '';
    try {
      const result = await this.prepareSession(nextV5SessionPayload(
        this.session.caseId || '',
        nextStage,
        this.scenario['rolePersonas'] || {},
      ));
      this.installPreparedSession(result, this.scenario, nextIndex);
      await api(`/sessions/${previousSessionId}`, { method: 'DELETE' }).catch((err) => {
        if ((err as Error & { status?: number }).status !== 404) {
          console.warn('[ChatSessionService.advanceToNextStage] previous session cleanup failed', err);
        }
      });
      this.persist();
      return true;
    } catch (err) {
      this.error = (err as Error).message;
      return false;
    } finally {
      this.busy = false;
    }
  }

  async sendTurn(): Promise<void> {
    const text = this.input.trim();
    if (!text || !this.session?.session_id || this.busy) return;
    this.input = '';
    this.busy = true;
    this.error = '';
    this.messages = [...this.messages, { role: 'trainee', text }];
    try {
      const result = await api(`/sessions/${this.session.session_id}/turns`, {
        method: 'POST',
        body: JSON.stringify(v5TurnPayload(this.session, text)),
      });
      const emotion = this.readEmotionFields(result);
      const avatarState = this.readAvatarState(result);
      if (this.session && (emotion.emotionState || avatarState)) {
        this.session = { ...this.session, ...emotion, ...(avatarState ? { avatarState } : {}) };
      }
      this.messages = [
        ...this.messages,
        {
          role: 'avatar',
          text: result['avatar'] || 'No response returned.',
          ...(typeof result['avatarMessageId'] === 'number' ? { id: result['avatarMessageId'] } : {}),
          createdAt: new Date().toISOString(),
          latencyMs: result['latency_ms'],
          fallback: result['fallback'],
          ...this.readReplyNotice(result),
          ...emotion,
          ...(avatarState ? { avatarState } : {}),
        },
      ];
      this.persist();
    } catch (err) {
      this.error = (err as Error).message;
    } finally {
      this.busy = false;
    }
  }

  private async prepareSession(payload: AnyRecord): Promise<AnyRecord> {
    const started = await api('/session-preparations', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return this.waitForPreparedSession(started);
  }

  private async waitForPreparedSession(started: AnyRecord): Promise<AnyRecord> {
    const startedAt = performance.now();
    const preparationId = String(started['preparation_id'] || '').trim();
    if (!preparationId) throw new Error('v5 did not return a session preparation ID.');

    let preparation = started;
    while (performance.now() - startedAt < PREPARATION_TIMEOUT_MS) {
      const status = String(preparation['status'] || '').toLowerCase();
      const elapsedSeconds = Math.max(1, Math.round((performance.now() - startedAt) / 1000));
      this.status = `Preparing v5 case · ${elapsedSeconds}s elapsed`;
      if (status === 'ready') {
        const result = isRecord(preparation['result']) ? preparation['result'] as AnyRecord : {};
        assertReadyV5Session(result);
        return result;
      }
      if (status === 'error') throw new Error(preparationError(preparation['error']));
      await delay(PREPARATION_POLL_MS);
      preparation = await api(`/session-preparations/${encodeURIComponent(preparationId)}`);
    }
    throw new Error('v5 session preparation timed out after 10 minutes.');
  }

  private installPreparedSession(result: AnyRecord, launchScenario: AnyRecord, stageIndex: number): void {
    assertReadyV5Session(result);
    const stages = v5StagesFromScenario(launchScenario);
    const stage = stages[stageIndex];
    const packet = isRecord(result['scenario_packet']) ? result['scenario_packet'] as AnyRecord : {};
    const browserScenario = safeScenarioForBrowser({
      ...packet,
      rolePersonas: launchScenario['rolePersonas'] || packet['rolePersonas'] || {},
      v5Stages: stages,
    });
    const emotion = this.readEmotionFields(result);
    const avatarState = this.readAvatarState(result);
    const scenarioId = String(packet['scenario_id'] || '').trim();
    if (!scenarioId) throw new Error('v5 did not return a scenario ID.');
    this.scenario = browserScenario;
    this.session = {
      session_id: String(result['session_id']),
      scenario_id: scenarioId,
      avatar: String(result['avatar'] || ''),
      latency_ms: Number(result['latency_ms'] || 0),
      fallback: Boolean(result['fallback']),
      caseId: caseIdFromV5(result),
      roleKey: stage.roleKey,
      stageId: stage.id,
      stageIndex,
      stageCount: stages.length,
      speechAssignment: readSpeechAssignment(result['speechAssignment']),
      avatarConfiguration: readAvatarConfiguration(result['avatarConfiguration']),
      savedScenarioId: String(result['savedScenarioId'] || launchScenario['builderScenarioId'] || ''),
      ...emotion,
      ...(avatarState ? { avatarState } : {}),
    };
    this.messages = result['resumed'] === true
      ? this.readTranscript(result['messages'])
      : [{
        role: 'avatar',
        text: result['avatar'] || 'No response returned.',
        ...(typeof result['avatarMessageId'] === 'number' ? { id: result['avatarMessageId'] } : {}),
        createdAt: new Date().toISOString(),
        latencyMs: result['latency_ms'],
        fallback: result['fallback'],
        ...this.readReplyNotice(result),
        ...emotion,
        ...(avatarState ? { avatarState } : {}),
      }];
    this.status = `${stage.roleLabel} chat ready · ${formatLatency(result['latency_ms'])}`;
  }

  async exportScenarioExcel(): Promise<void> {
    if (!this.scenario) return;
    this.busy = true;
    this.error = '';
    try {
      await writeScenarioWorkbook(this.scenario, this.messages, this.session || undefined);
      this.status = 'Scenario export created';
    } catch (err) {
      this.error = (err as Error).message;
    } finally {
      this.busy = false;
    }
  }

  async endSession(): Promise<boolean> {
    const sessionId = this.session?.session_id;
    if (!sessionId) {
      this.reset();
      return true;
    }

    this.busy = true;
    this.error = '';
    try {
      await api(`/sessions/${sessionId}`, { method: 'DELETE' });
      this.reset();
      return true;
    } catch (err) {
      if ((err as Error & { status?: number }).status === 404) {
        this.reset();
        return true;
      }
      this.error = (err as Error).message;
      return false;
    } finally {
      this.busy = false;
    }
  }

  async endSessionWithReview(): Promise<string> {
    const sessionId = this.session?.session_id || '';
    const caseId = this.session?.caseId || '';
    if (!sessionId || !caseId || this.busy) return '';

    this.busy = true;
    this.error = '';
    this.status = 'Reviewing the saved conversation against service policy...';
    try {
      const review = await api('/reviews/generate', {
        method: 'POST',
        body: JSON.stringify({ caseId, sessionId }),
      });
      const reportId = String(review['report_id'] || review['reportId'] || '').trim();
      if (!reportId) throw new Error('v5 did not return a review report ID.');
      await api(`/sessions/${sessionId}`, { method: 'DELETE' }).catch((err) => {
        if ((err as Error & { status?: number }).status !== 404) {
          console.warn('[ChatSessionService.endSessionWithReview] live session cleanup failed', err);
        }
      });
      this.reset();
      return reportId;
    } catch (err) {
      if (isUnsupportedPolicyReviewError(err)) {
        await api(`/sessions/${sessionId}`, { method: 'DELETE' }).catch((cleanupErr) => {
          if ((cleanupErr as Error & { status?: number }).status !== 404) {
            console.warn('[ChatSessionService.endSessionWithReview] live session cleanup failed', cleanupErr);
          }
        });
        this.reset();
        this.status = 'Session ended. Policy review is not available because this scenario has no mapped service policy corpus.';
        return '';
      }
      this.error = (err as Error).message;
      return '';
    } finally {
      this.busy = false;
    }
  }

  forgetDeletedCall(deleted: DeletedCall): void {
    const matches = (session: Session | null) => Boolean(session && (
      session.savedScenarioId === deleted.scenarioId || session.scenario_id === deleted.scenarioId
      || deleted.sessionIds.includes(session.session_id) || deleted.caseIds.includes(session.caseId || '')
    ));
    const index = this.sessionIndex();
    for (const [id, saved] of Object.entries(index)) {
      if (id === deleted.scenarioId || matches(saved.session)) delete index[id];
    }
    sessionStorage.setItem(SESSION_INDEX_STORAGE_KEY, JSON.stringify(index));
    if (matches(this.session)) this.reset();
  }

  reset(): void {
    const scenarioId = String(this.session?.scenario_id || '').trim();
    if (scenarioId) {
      const index = this.sessionIndex();
      delete index[scenarioId];
      sessionStorage.setItem(SESSION_INDEX_STORAGE_KEY, JSON.stringify(index));
    }
    this.scenario = null;
    this.session = null;
    this.messages = [];
    this.input = '';
    this.error = '';
    this.status = '';
    sessionStorage.removeItem(STORAGE_KEY);
  }
}
