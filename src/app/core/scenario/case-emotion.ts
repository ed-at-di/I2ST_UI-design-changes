import { observeBuilderOperation } from './builder-observation';

export const EMOTIONS = [
  { key: 'joy', label: 'Joy', color: '#d9ac12' },
  { key: 'trust', label: 'Trust', color: '#67a742' },
  { key: 'fear', label: 'Fear', color: '#25876b' },
  { key: 'surprise', label: 'Surprise', color: '#35a8c1' },
  { key: 'sadness', label: 'Sadness', color: '#517ac7' },
  { key: 'disgust', label: 'Disgust', color: '#a366b7' },
  { key: 'anger', label: 'Anger', color: '#d75362' },
  { key: 'anticipation', label: 'Anticipation', color: '#dc9341' },
] as const;
export const EMOTION_OPTIONS = EMOTIONS.map(({ label }) => label);
export type EmotionKey = typeof EMOTIONS[number]['key'];
export type EmotionScores = Record<EmotionKey, number>;
export const INITIAL_EMOTION_RETRY_DELAY_MS = 1500;
export const EMOTION_REQUEST_TIMEOUT_MS = 90000;
export const MANUAL_DESCRIPTION_DELAY_MS = 700;
export interface EmotionState { scores: EmotionScores; reason: string; evidenceIds: string[]; evidenceLevel: 'stated' | 'inferred'; }
export interface EmotionContext { key: string; receipt: Record<string, any>; personas: Record<string, Record<string, string>>; }
export interface EmotionEntry {
  visible: boolean; editing: boolean; personaOpen: boolean;
  appliedNotes: { notes: string; behavior_notes: string }; notesDraftKey: string; notesPending: boolean; applyingNotes: boolean; manualRevision: number;
  baseline?: EmotionState; adjusted?: EmotionState; override?: EmotionScores; baselineReceipt?: Record<string, any>;
  estimatedPersona?: Record<string, string>;
  assessmentTraceId?: string;
  manualDescription?: EmotionState; describingManual: boolean;
  busy: boolean; stale: boolean; error: string; personaKey: string; sequence: number; estimateStarted: boolean;
  initialAttempts: number;
  timer?: ReturnType<typeof setTimeout>; manualTimer?: ReturnType<typeof setTimeout>; pending?: Promise<void>; controller?: AbortController;
}

interface SavedEmotionEntry extends Pick<EmotionEntry, 'visible' | 'appliedNotes' | 'baseline' | 'adjusted' | 'override'
  | 'baselineReceipt' | 'estimatedPersona' | 'assessmentTraceId' | 'manualDescription' | 'stale' | 'error'
  | 'estimateStarted' | 'initialAttempts'> {
  interrupted: boolean;
}
export interface CaseEmotionSnapshot {
  version: 1;
  context: EmotionContext;
  revealStartedAt: number | null;
  entries: Record<string, SavedEmotionEntry>;
}

function isRecord(value: any): value is Record<string, any> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function sameValue(left: any, right: any): boolean {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object'
      || Array.isArray(left) !== Array.isArray(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every(key =>
    Object.prototype.hasOwnProperty.call(right, key) && sameValue(left[key], right[key]));
}
function validScores(value: any): value is EmotionScores {
  return isRecord(value) && Object.keys(value).length === 8 && EMOTIONS.every(({ key }) =>
    typeof value[key] === 'number' && Number.isFinite(value[key]) && value[key] >= 0 && value[key] <= 1);
}
function stringRecord(value: any): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every(item => typeof item === 'string');
}
function signedReceipt(value: any): boolean {
  return isRecord(value) && typeof value['signature'] === 'string' && !!value['signature'].trim()
    && isRecord(value['data']) && Number.isInteger(value['data']['expires']) && value['data']['expires'] > Date.now() / 1000;
}

export function emptyEmotionScores(): EmotionScores {
  return Object.fromEntries(EMOTIONS.map(emotion => [emotion.key, 0])) as EmotionScores;
}
export function validEmotionState(value: any): value is EmotionState {
  return !!value && typeof value.reason === 'string' && value.reason.length > 0 && value.reason.length <= 600
    && ['stated', 'inferred'].includes(value.evidenceLevel)
    && Array.isArray(value.evidenceIds) && value.evidenceIds.length > 0 && value.evidenceIds.every((id: any) => typeof id === 'string')
    && value.scores && Object.keys(value.scores).length === 8 && EMOTIONS.every(({ key }) =>
      typeof value.scores[key] === 'number' && Number.isFinite(value.scores[key]) && value.scores[key] >= 0 && value.scores[key] <= 1);
}
export function emotionSummary(scores: EmotionScores): string {
  return [...EMOTIONS].sort((a, b) => scores[b.key] - scores[a.key]).filter(row => scores[row.key] > 0)
    .slice(0, 3).map(row => `${row.label} ${Math.round(scores[row.key] * 100)}%`).join(', ');
}

/** Authoring-only state, scoped to one accepted case and its signed receipt. */
export class CaseEmotionDrafts {
  private context: EmotionContext | null = null;
  private entries = new Map<string, EmotionEntry>();
  revealStartedAt: number | null = null;
  constructor(private readonly request: (path: string, options: any) => Promise<any>,
    private readonly onChange: () => void = () => {}) {}

  snapshot(context: EmotionContext | null = this.context): CaseEmotionSnapshot | null {
    if (!context || !this.context || context.key !== this.context.key || !sameValue(context.receipt, this.context.receipt)
        || !sameValue(Object.keys(context.personas).sort(), Object.keys(this.context.personas).sort())
        || Object.keys(context.personas).some(role => !sameValue(
          { ...context.personas[role], ...this.entry(role).appliedNotes },
          { ...this.context!.personas[role], ...this.entry(role).appliedNotes }))) return null;
    // Explicitly exclude controllers, timers, promises and request sequencing.
    return JSON.parse(JSON.stringify({ version: 1, context, revealStartedAt: this.revealStartedAt,
      entries: Object.fromEntries(Object.keys(this.context.personas).map(role => {
        const entry = this.entry(role);
        return [role, { visible: entry.visible, appliedNotes: entry.appliedNotes, baseline: entry.baseline,
          adjusted: entry.adjusted, override: entry.override, baselineReceipt: entry.baselineReceipt,
          estimatedPersona: entry.estimatedPersona, assessmentTraceId: entry.assessmentTraceId,
          manualDescription: entry.manualDescription, stale: entry.stale, error: entry.error,
          estimateStarted: entry.estimateStarted, initialAttempts: entry.initialAttempts,
          interrupted: entry.busy || entry.timer !== undefined || entry.manualTimer !== undefined }];
      })),
    }));
  }

  restore(saved: unknown, context: EmotionContext): boolean {
    let snapshot: CaseEmotionSnapshot;
    try {
      snapshot = JSON.parse(JSON.stringify(saved));
      if (!isRecord(snapshot) || snapshot.version !== 1 || !sameValue(snapshot.context, context)
          || !signedReceipt(context.receipt) || typeof context.receipt['data'].user !== 'string'
          || !context.receipt['data'].user || !isRecord(snapshot.entries)
          || !Object.keys(context.personas).length
          || !sameValue(Object.keys(snapshot.entries).sort(), Object.keys(context.personas).sort())
          || !(snapshot.revealStartedAt === null || (Number.isFinite(snapshot.revealStartedAt)
            && snapshot.revealStartedAt! >= 0 && snapshot.revealStartedAt! <= Date.now()))) return false;
      for (const [role, persona] of Object.entries(context.personas)) {
        const entry = snapshot.entries[role];
        if (!stringRecord(persona) || !isRecord(entry)
            || !(['visible', 'stale', 'estimateStarted', 'interrupted'] as const).every(key => typeof entry[key] === 'boolean')
            || typeof entry.error !== 'string' || !Number.isSafeInteger(entry.initialAttempts) || entry.initialAttempts < 0
            || !stringRecord(entry.appliedNotes) || !sameValue(Object.keys(entry.appliedNotes).sort(), ['behavior_notes', 'notes'])
            || !sameValue(entry.appliedNotes, this.notes(entry.appliedNotes))
            || (entry.assessmentTraceId !== undefined && typeof entry.assessmentTraceId !== 'string')
            || (entry.override !== undefined && !validScores(entry.override))) return false;
        if (entry.baseline !== undefined) {
          const receipt = entry.baselineReceipt;
          const data = receipt?.['data'];
          // Browser checks binding/shape/expiry; HMAC verification remains server-side.
          if (!validEmotionState(entry.baseline) || !validEmotionState(entry.adjusted) || !signedReceipt(receipt)
              || data?.version !== 'case-emotion-v2' || data.role !== role || data.user !== context.receipt['data'].user
              || typeof data.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(data.fingerprint)
              || data.expires > context.receipt['data'].expires || !sameValue(data.baseline, entry.baseline)
              || !stringRecord(entry.estimatedPersona) || !entry.estimateStarted || entry.initialAttempts < 1
              || (!entry.stale && !sameValue(entry.estimatedPersona, { ...persona, ...entry.appliedNotes }))) return false;
        } else if (entry.adjusted !== undefined || entry.baselineReceipt !== undefined || entry.estimatedPersona !== undefined
            || entry.manualDescription !== undefined || entry.stale || snapshot.revealStartedAt !== null) return false;
        if (entry.manualDescription !== undefined && (!entry.override || entry.stale
            || !validEmotionState(entry.manualDescription) || !sameValue(entry.manualDescription.scores, entry.override))) return false;
      }
    } catch { return false; }

    this.clear();
    this.context = JSON.parse(JSON.stringify(context));
    this.revealStartedAt = snapshot.revealStartedAt;
    for (const [role, savedEntry] of Object.entries(snapshot.entries)) {
      const entry = this.entry(role);
      entry.visible = savedEntry.visible;
      entry.appliedNotes = this.notes(savedEntry.appliedNotes);
      entry.baseline = savedEntry.baseline;
      entry.adjusted = savedEntry.adjusted;
      entry.override = savedEntry.override;
      entry.baselineReceipt = savedEntry.baselineReceipt;
      entry.estimatedPersona = savedEntry.estimatedPersona;
      entry.assessmentTraceId = savedEntry.assessmentTraceId;
      entry.manualDescription = savedEntry.manualDescription;
      entry.stale = savedEntry.stale;
      entry.initialAttempts = savedEntry.initialAttempts;
      entry.personaKey = JSON.stringify({ ...context.personas[role], ...entry.appliedNotes });
      entry.notesDraftKey = JSON.stringify(this.notes(context.personas[role]));
      entry.notesPending = entry.notesDraftKey !== JSON.stringify(entry.appliedNotes);
      const unfinished = savedEntry.interrupted || entry.stale || (!!entry.override && !entry.manualDescription);
      entry.estimateStarted = savedEntry.estimateStarted || unfinished;
      entry.error = savedEntry.error || (unfinished ? 'The starting-state update was interrupted. Retry to finish; your edits are unchanged.' : '');
    }
    this.onChange();
    return true;
  }

  entry(role: string): EmotionEntry {
    let entry = this.entries.get(role);
    if (!entry) {
      entry = { visible: true, editing: false, personaOpen: false,
        appliedNotes: { notes: '', behavior_notes: '' }, notesDraftKey: '', notesPending: false, applyingNotes: false, manualRevision: 0,
        busy: false, stale: false, error: '', personaKey: '', sequence: 0, estimateStarted: false, initialAttempts: 0, describingManual: false };
      this.entries.set(role, entry);
    }
    return entry;
  }

  clear(): void {
    for (const entry of this.entries.values()) { clearTimeout(entry.timer); clearTimeout(entry.manualTimer); entry.sequence++; entry.controller?.abort(); }
    this.entries.clear();
    this.context = null;
    this.revealStartedAt = null;
    this.onChange();
  }

  get initialReady(): boolean { return this.revealStartedAt !== null; }
  currentState(role: string, context: EmotionContext | null): EmotionState | null {
    const entry = this.entries.get(role);
    const persona = context?.personas[role];
    if (!context || this.context?.key !== context.key || !entry || !persona
        || !sameValue(this.context.receipt, context.receipt)
        || !sameValue(Object.keys(this.context.personas).sort(), Object.keys(context.personas).sort())
        || !(entry.baselineReceipt?.['data']?.['expires'] > Date.now() / 1000)
        || entry.personaKey !== JSON.stringify({ ...persona, ...entry.appliedNotes })
        || entry.busy || entry.stale || entry.error || entry.describingManual
        || entry.timer !== undefined || entry.manualTimer !== undefined) return null;
    return entry.override ? entry.manualDescription || null : entry.adjusted || null;
  }
  get personCount(): number { return Object.keys(this.context?.personas || {}).length; }
  get initialReadyCount(): number {
    return Object.keys(this.context?.personas || {}).filter(role => {
      const entry = this.entries.get(role);
      return entry?.baseline && entry.adjusted && !entry.stale;
    }).length;
  }

  private revealTogether(): void {
    if (!this.initialReady && this.personCount > 0 && this.initialReadyCount === this.personCount
        && Object.keys(this.context!.personas).every(role => !this.entry(role).busy && this.entry(role).timer === undefined)) {
      this.revealStartedAt = Date.now();
    }
  }

  sync(context: EmotionContext): void {
    if (this.context?.key !== context.key
        || !sameValue(this.context.receipt, context.receipt)
        || JSON.stringify(Object.keys(this.context.personas).sort()) !== JSON.stringify(Object.keys(context.personas).sort())) this.clear();
    this.context = context;
    for (const [role, persona] of Object.entries(context.personas)) {
      const entry = this.entry(role);
      const notes = this.notes(persona);
      const notesKey = JSON.stringify(notes);
      const notesChangedDuringApply = entry.applyingNotes && notesKey !== entry.notesDraftKey;
      entry.notesDraftKey = notesKey;
      entry.notesPending = notesKey !== JSON.stringify(entry.appliedNotes);
      const key = JSON.stringify({ ...persona, ...entry.appliedNotes });
      const changed = key !== entry.personaKey;
      const wasPending = entry.busy;
      if (changed || notesChangedDuringApply) {
        entry.personaKey = key;
        entry.sequence++;
        entry.controller?.abort();
        entry.busy = false;
        entry.pending = undefined;
        entry.applyingNotes = false;
        entry.describingManual = false;
        if (changed) entry.manualDescription = undefined;
        this.cancelManualDescription(entry);
        if (changed) entry.stale = !!entry.baseline;
        if (wasPending && !entry.baseline) entry.estimateStarted = false;
        this.cancelScheduled(entry);
      }
      if (!entry.estimateStarted && entry.visible) {
        this.schedule(role, wasPending ? 900 : 0);
      } else if (changed && entry.baseline && entry.visible) {
        this.schedule(role, 900, true);
      } else if (notesChangedDuringApply && entry.override && !entry.manualDescription) {
        // Cancelling unapplied notes must not strand the unchanged manual portrayal.
        this.scheduleManualDescription(role);
      }
    }
    this.onChange();
  }

  private cancelScheduled(entry: EmotionEntry): void {
    clearTimeout(entry.timer);
    entry.timer = undefined;
  }

  private notes(persona: Record<string, string>): { notes: string; behavior_notes: string } {
    return { notes: (persona['notes'] || '').trim(), behavior_notes: (persona['behavior_notes'] || '').trim() };
  }

  private schedule(role: string, delay: number, replaceManual = false): void {
    const entry = this.entry(role);
    if (entry.timer !== undefined) return;
    entry.timer = setTimeout(() => { entry.timer = undefined; void this.estimate(role, { replaceManual }); }, delay);
  }

  setVisible(role: string, visible: boolean): void {
    const entry = this.entry(role);
    entry.visible = visible;
    this.cancelScheduled(entry);
    this.cancelManualDescription(entry);
    if (visible && !entry.estimateStarted) this.schedule(role, 0);
    else if (visible && !entry.baseline && entry.error && entry.initialAttempts < 2) this.schedule(role, INITIAL_EMOTION_RETRY_DELAY_MS);
    else if (visible && entry.stale) void this.refresh(role);
    else if (visible && entry.override && !entry.manualDescription) this.scheduleManualDescription(role);
    this.onChange();
  }

  edit(role: string, key: EmotionKey, value: number): void {
    if (!Number.isFinite(value)) return;
    const entry = this.entry(role);
    entry.manualRevision++;
    entry.override = { ...(entry.override || entry.adjusted?.scores || entry.baseline?.scores || emptyEmotionScores()),
      [key]: Math.min(1, Math.max(0, value)) };
    entry.manualDescription = undefined;
    entry.error = '';
    this.interruptManualDescription(entry);
    this.scheduleManualDescription(role);
    this.onChange();
  }

  reset(role: string): void {
    const entry = this.entry(role);
    this.interruptManualDescription(entry);
    entry.manualRevision++; entry.override = undefined; entry.manualDescription = undefined;
    this.onChange();
  }

  reason(role: string): string {
    const entry = this.entry(role);
    if (entry.stale) return '';
    return entry.override ? entry.manualDescription?.reason || '' : entry.adjusted?.reason || entry.baseline?.reason || '';
  }

  refresh(role: string): Promise<void> {
    const entry = this.entry(role);
    return this.estimate(role, entry.override ? (entry.stale ? {} : { describeManual: true }) : { replaceManual: true });
  }

  private cancelManualDescription(entry: EmotionEntry): void {
    clearTimeout(entry.manualTimer); entry.manualTimer = undefined;
  }

  private interruptManualDescription(entry: EmotionEntry): void {
    this.cancelManualDescription(entry);
    if (!entry.describingManual) return;
    entry.sequence++; entry.controller?.abort(); entry.controller = undefined;
    entry.busy = false; entry.pending = undefined; entry.describingManual = false;
  }

  private scheduleManualDescription(role: string): void {
    const entry = this.entry(role);
    this.cancelManualDescription(entry);
    if (!entry.override || !entry.baseline || !entry.visible || entry.busy || entry.stale) return;
    entry.manualTimer = setTimeout(() => {
      entry.manualTimer = undefined; void this.estimate(role, { describeManual: true });
    }, MANUAL_DESCRIPTION_DELAY_MS);
  }

  applyNotes(role: string): Promise<void> {
    if (!this.entry(role).notesPending) return Promise.resolve();
    this.interruptManualDescription(this.entry(role));
    return this.estimate(role, { applyNotes: true, replaceManual: true });
  }

  scores(role: string): EmotionScores | null {
    const entry = this.entry(role);
    return entry.override || entry.adjusted?.scores || entry.baseline?.scores || null;
  }

  estimate(role: string, options: { applyNotes?: boolean; replaceManual?: boolean; describeManual?: boolean } = {}): Promise<void> {
    const entry = this.entry(role);
    if (entry.busy && entry.pending) return entry.pending;
    const context = this.context;
    if (!context?.receipt || !(role in context.personas)) return Promise.resolve();
    if (options.describeManual && (!entry.override || !entry.baseline)) return Promise.resolve();
    this.cancelScheduled(entry);
    this.cancelManualDescription(entry);
    entry.estimateStarted = true;
    const initial = !entry.baseline;
    if (initial) entry.initialAttempts++;
    const sequence = ++entry.sequence;
    const manualRevision = entry.manualRevision;
    const notes = options.applyNotes ? this.notes(context.personas[role]) : entry.appliedNotes;
    const persona = { ...context.personas[role], ...notes };
    const validBaseline = entry.baselineReceipt?.['data']?.['expires'] > Date.now() / 1000 ? entry.baselineReceipt : undefined;
    if (options.describeManual && !validBaseline) {
      entry.error = 'The starting state expired. Reload this case before updating its description.';
      this.onChange();
      return Promise.resolve();
    }
    const authoredScores = options.describeManual ? { ...entry.override! } : undefined;
    entry.busy = true;
    entry.describingManual = !!options.describeManual;
    entry.applyingNotes = !!options.applyNotes;
    entry.error = '';
    const controller = new AbortController();
    entry.controller = controller;
    this.onChange();
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, EMOTION_REQUEST_TIMEOUT_MS);
    let onAbort!: () => void;
    const interrupted = new Promise<never>((_resolve, reject) => {
      onAbort = () => reject(new Error('The starting-state request was interrupted.'));
      controller.signal.addEventListener('abort', onAbort, { once: true });
    });
    const current = () => this.context?.key === context.key && this.entries.get(role) === entry && sequence === entry.sequence;
    const work = async () => {
      try {
        const requestId = crypto.randomUUID();
        // Stop waiting even if a preflight step or request adapter ignores cancellation.
        const result = await Promise.race([this.request('/scenarios/shared-case/emotions', { method: 'POST', signal: controller.signal,
          headers: { 'X-Builder-Review-Id': requestId }, body: JSON.stringify({
          receipt: context.receipt, role, persona, baselineReceipt: validBaseline,
          previousPersona: validBaseline ? entry.estimatedPersona : undefined,
          authoredScores,
        }) }), interrupted]);
        if (!current()) return;
        if (result.role !== role || result.version !== 'case-emotion-v2') throw new Error('The estimate did not match this person.');
        if (result.status !== 'ready' || !validEmotionState(result.baseline) || !validEmotionState(result.adjusted)
          || !result.baselineReceipt?.signature || !result.baselineReceipt?.data
          || (validBaseline && JSON.stringify(result.baseline) !== JSON.stringify(entry.baseline))) {
          throw new Error('The emotion estimate returned an invalid result.');
        }
        if (authoredScores && EMOTIONS.some(({ key }) => result.adjusted.scores[key] !== authoredScores[key])) {
          throw new Error('The description did not match your selected strengths. Your edits are unchanged.');
        }
        entry.baseline = result.baseline;
        if (authoredScores) {
          if (manualRevision !== entry.manualRevision) return;
          entry.manualDescription = result.adjusted;
        } else {
          entry.adjusted = result.adjusted;
          entry.estimatedPersona = { ...persona };
        }
        entry.baselineReceipt = result.baselineReceipt;
        entry.stale = false;
        entry.assessmentTraceId = requestId + ':ui-acceptance';
        observeBuilderOperation({id: entry.assessmentTraceId, requestId, stage: 'emotion', operation: 'emotion.ui_acceptance',
          purpose: 'Accept the returned state into the participant draft after frontend validation.',
          output: {role, persona, baseline: entry.baseline, adjusted: entry.adjusted, manualDescription: entry.manualDescription},
          mappings: [{from: {kind: 'request', id: requestId, path: '/output/adjusted'}, to: authoredScores ? '/output/manualDescription' : '/output/adjusted', transform: 'validated copy', relation: 'copied'}],
          checks: [{name: 'frontend_emotion_contract', result: 'passed', scope: 'Role, version, state shape, baseline stability and authored-score preservation; not semantic accuracy'}]});
        if (options.applyNotes) {
          entry.appliedNotes = { ...notes };
          entry.notesPending = false;
          entry.personaKey = JSON.stringify(persona);
        }
        // An explicit persona refresh may replace older edits, never edits made while it was pending.
        if (options.replaceManual && manualRevision === entry.manualRevision) {
          entry.override = undefined; entry.manualDescription = undefined;
        }
      } catch (error) {
        if (current()) {
          entry.error = timedOut ? 'The starting-state request timed out. Your case and edits are unchanged.'
            : (error as Error).message || 'The estimate is unavailable. Your edits are unchanged.';
          const status = (error as { status?: number }).status;
          // Recover once from an initial transient/invalid result, never loop or retry authorization errors.
          if (initial && entry.initialAttempts < 2 && entry.visible && !(status && status >= 400 && status < 500)) {
            this.schedule(role, INITIAL_EMOTION_RETRY_DELAY_MS);
          }
        }
      } finally {
        clearTimeout(timeout);
        controller.signal.removeEventListener('abort', onAbort);
        if (current()) {
          entry.busy = false; entry.pending = undefined; entry.applyingNotes = false; entry.controller = undefined; entry.describingManual = false;
          if (!authoredScores && !entry.error && entry.override && !entry.manualDescription) this.scheduleManualDescription(role);
          this.revealTogether();
          this.onChange();
        }
      }
    };
    entry.pending = work();
    return entry.pending;
  }
}
