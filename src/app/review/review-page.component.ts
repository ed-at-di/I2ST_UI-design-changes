import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ArrowLeft, BookOpenCheck, ChevronDown, ChevronRight, Download, MessageSquareText, ShieldAlert, TrendingDown, TrendingUp, LucideAngularModule } from 'lucide-angular';

import { AnyRecord } from '../core/models';
import { PolicyReviewService } from '../core/review/policy-review.service';

@Component({
  selector: 'app-review-page',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  templateUrl: './review-page.component.html',
  styleUrl: './review-page.component.css',
})
export class ReviewPageComponent implements OnInit {
  readonly icons = { ArrowLeft, BookOpenCheck, ChevronDown, ChevronRight, Download, MessageSquareText, ShieldAlert, TrendingDown, TrendingUp };
  chartArea = '';
  rankOrder = 'asc';
  timelineArea = '';
  timelineBehavior = '';
  includeUnrated = false;
  readonly palette = ['#147f96', '#7959ab', '#cb6a27', '#32805b', '#4769b0'];
  events: { row: AnyRecord; links: { area: AnyRecord; behavior: AnyRecord }[] }[] = [];
  loading = true;
  error = '';
  envelope: AnyRecord = {};
  activeTab: 'assessment' | 'policy' | 'limits' = 'policy';
  highlightedRowId = '';
  selectedCallId: string | null = null;
  expanded = new Set<string>();
  selectedKpaId: string | null = null;
  selectedBehaviorId: string | null = null;
  selectedExcerpt: AnyRecord | null = null;
  evidenceError = '';
  exportError = '';

  constructor(
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly reviews: PolicyReviewService,
  ) {}

  async ngOnInit(): Promise<void> {
    const reportId = String(this.route.snapshot.paramMap.get('reportId') || '').trim();
    if (!reportId) {
      this.error = 'Review report ID is missing.';
      this.loading = false;
      return;
    }
    try {
      this.envelope = await this.reviews.get(reportId);
      if (this.assessmentComplete || this.assessmentKpas.length) this.activeTab = 'assessment';
      this.events = this.transcript.map(row => ({
        row, links: this.assessmentKpas.flatMap(area => (area['behaviors'] || [])
          .filter((behavior: AnyRecord) => this.matchesBehaviorEvidence(behavior, row))
          .map((behavior: AnyRecord) => ({ area, behavior })))
      }));
      const first = this.assessmentKpas.find(k => k['behaviors']?.length);
      if (first) {
        this.selectKpa(String(first['id']));
        this.selectedBehaviorId = String(first['behaviors'][0]['id']);
        this.checkEvidence();
      }
    } catch (err) {
      this.error = (err as Error).message;
    } finally {
      this.loading = false;
    }
  }

  get report(): AnyRecord {
    return this.envelope['report'] || {};
  }

  get scenario(): AnyRecord {
    return this.report['scenario'] || {};
  }

  get policy(): AnyRecord {
    return this.report['policy_analysis'] || {};
  }

  get transcript(): AnyRecord[] {
    const stages = this.report['transcript']?.['stages'];
    if (Array.isArray(stages)) return stages.flatMap((stage: AnyRecord) => stage['rows'] || []);
    return this.report['transcript']?.['rows'] || [];
  }

  get assessment(): AnyRecord {
    return this.report['rubric_assessment'] || {};
  }

  get assessmentKpas(): AnyRecord[] {
    return this.assessment['kpas'] || [];
  }

  get assessmentComplete(): boolean {
    return this.assessment['status'] === 'complete';
  }

  get calls(): Array<{ id: string; label: string; role: string; rows: AnyRecord[] }> {
    const stages = this.report['transcript']?.['stages'];
    if (Array.isArray(stages)) return stages.map((stage: AnyRecord, index: number) => ({
      id: String(stage['stage_id']), label: `Call ${index + 1}`,
      role: String(stage['role_key'] || ''), rows: stage['rows'] || [],
    }));
    return this.transcript.length ? [{ id: '', label: 'Call 1', role: String(this.scenario['role'] || ''), rows: this.transcript }] : [];
  }

  get activeCall() { return this.calls.find(call => call.id === this.selectedCallId); }
  get visibleTranscript(): AnyRecord[] { return this.activeCall ? this.activeCall.rows : this.transcript; }
  get selectedKpa(): AnyRecord | undefined { return this.assessmentKpas.find(kpa => String(kpa['id']) === this.selectedKpaId); }
  get selectedBehavior(): AnyRecord | undefined {
    return this.selectedKpa?.['behaviors']?.find((behavior: AnyRecord) => String(behavior['id']) === this.selectedBehaviorId);
  }
  get chartItems(): AnyRecord[] { return this.selectedKpa?.['behaviors'] || this.assessmentKpas; }
  get selectedAnchor(): string {
    const behavior = this.selectedBehavior;
    return behavior?.['rate_anchors']?.find((anchor: AnyRecord) => anchor['rate'] === behavior['score'])?.['description'] || '';
  }
  get selectedEvidence(): AnyRecord[] {
    const behavior = this.selectedBehavior;
    return behavior ? this.transcript.filter(row => this.matchesBehaviorEvidence(behavior, row)) : [];
  }
  get rankedBehaviors(): AnyRecord[] {
    return this.assessmentKpas.flatMap(kpa => (kpa['behaviors'] || []).map((behavior: AnyRecord) => ({ ...behavior, kpaId: String(kpa['id']) })))
      .filter(behavior => this.hasBehaviorScore(behavior) && behavior['maximum'] > 0)
      .sort((a, b) => b['score'] / b['maximum'] - a['score'] / a['maximum']);
  }
  get strength(): AnyRecord | undefined { return this.rankedBehaviors[0]; }
  get opportunity(): AnyRecord | undefined { return this.rankedBehaviors.at(-1); }
  get linkedBehaviors(): Array<{ kpaId: string; behavior: AnyRecord }> {
    return this.selectedExcerpt ? this.assessmentKpas.flatMap(kpa => (kpa['behaviors'] || [])
      .filter((behavior: AnyRecord) => this.matchesBehaviorEvidence(behavior, this.selectedExcerpt!))
      .map((behavior: AnyRecord) => ({ kpaId: String(kpa['id']), behavior }))) : [];
  }

  get overall(): AnyRecord { return this.assessment['overall'] || {}; }
  get scale(): number {
    return this.overall['maximum'] || this.assessment['rubric']?.['rating_scale']
      || this.assessmentKpas.find(k => k['maximum'])?.['maximum'] || 0;
  }
  get ticks(): number[] {
    const steps = Number.isInteger(this.scale) && this.scale <= 10 ? this.scale : 5;
    return steps > 0 ? Array.from({length: steps + 1}, (_, i) => +(this.scale * (steps-i) / steps).toFixed(2)) : [];
  }
  areaColor(area: AnyRecord): string {
    return area['color'] || this.palette[this.assessmentKpas.indexOf(area) % this.palette.length];
  }
  get plottedArea(): AnyRecord | undefined {
    return this.assessmentKpas.find(k => String(k['id']) === this.chartArea);
  }
  get bars(): AnyRecord[] {
    return this.plottedArea ? this.plottedArea['behaviors'] || [] : this.assessmentKpas;
  }
  behaviorKey(_index: number, entry: {behavior: AnyRecord}): AnyRecord { return entry.behavior; }
  get leaders() {
    const direction = this.rankOrder === 'asc' ? 1 : -1;
    return this.assessmentKpas.flatMap(area => ((area['behaviors'] || []) as AnyRecord[])
      .filter(b => this.hasBehaviorScore(b)).map(behavior => ({area,behavior})))
      .sort((a,b) => direction * (a.behavior['score'] - b.behavior['score'])
        || String(a.behavior['id']).localeCompare(String(b.behavior['id']), 'en', {numeric:true}))
      .slice(0,3);
  }
  chooseBar(bar: AnyRecord): void {
    if (this.plottedArea) this.showLinkedBehavior(this.chartArea, bar);
    else {
      this.chartArea = String(bar['id']);
      this.selectKpa(this.chartArea);
      this.activeTab = 'assessment';
    }
  }
  get timelineOptions(): AnyRecord[] {
    return this.assessmentKpas.find(k => String(k['id']) === this.timelineArea)?.['behaviors'] || [];
  }
  eventKey(_index: number, event: {row: AnyRecord}): AnyRecord { return event.row; }

  get timeline() {
    return this.events.map(event => ({row:event.row, unrated:!event.links.length, links:event.links.filter(link =>
      (!this.timelineArea || String(link.area['id']) === this.timelineArea)
      && (!this.timelineBehavior || String(link.behavior['id']) === this.timelineBehavior))}))
      .filter(event => event.links.length || (this.includeUnrated && event.unrated));
  }
  jump(row: AnyRecord, area?: AnyRecord, behavior?: AnyRecord): void {
    this.selectCall(null);
    if (area && behavior) {
      this.activeTab = 'assessment';
      this.selectKpa(String(area['id']));
      this.selectedBehaviorId = String(behavior['id']);
      this.checkEvidence();
    }
    this.showTurn(row['turn'], row['speaker'], row['stage_id']);
  }

  toggleKpa(id: string): void {
    if (this.expanded.has(id)) {
      this.expanded.delete(id);
      if (this.selectedKpaId === id) this.selectKpa(null);
    } else this.expanded.add(id);
  }

  inspect(kpa: AnyRecord, behavior: AnyRecord): void {
    if (this.selectedKpa !== kpa) this.selectKpa(String(kpa['id']));
    this.selectedCallId = null;
    this.selectChartItem(behavior);
  }

  needsPractice(b: AnyRecord): boolean {
    return this.hasBehaviorScore(b) && (b['status'] === 'not_demonstrated'
      || (typeof b['maximum'] === 'number' && b['maximum'] > 0 && b['score'] < b['maximum']));
  }

  outcome(b: AnyRecord): string {
    if (!this.hasBehaviorScore(b)) return this.behaviorStatus(b);
    if (b['status'] === 'not_demonstrated') return 'Missed opportunity';
    if (this.needsPractice(b)) return b['status'] === 'demonstrated' ? 'Demonstrated · Room to improve' : 'Room to improve';
    return this.behaviorStatus(b);
  }

  callLabel(row: AnyRecord): string {
    const call = this.calls.find(c => c.id === row['stage_id']);
    return [call?.label, row['speaker'] === 'trainee' ? 'You' : call?.role || row['role_key'] || 'Character'].filter(Boolean).join(' · ');
  }

  selectCall(id: string | null): void {
    this.selectedCallId = id;
    this.selectedExcerpt = null;
    this.selectedBehaviorId = null;
    this.highlightedRowId = '';
    this.evidenceError = '';
  }

  selectKpa(id: string | null): void {
    if (id !== null) this.expanded.add(id);
    this.selectedKpaId = id;
    this.selectedBehaviorId = null;
    this.selectedExcerpt = null;
    this.highlightedRowId = '';
    this.evidenceError = '';
  }

  selectChartItem(item: AnyRecord): void {
    if (!this.selectedKpa) {
      this.selectKpa(String(item['id']));
      return;
    }
    this.selectedBehaviorId = this.selectedBehaviorId === String(item['id']) ? null : String(item['id']);
    this.selectedExcerpt = null;
    this.highlightedRowId = '';
    this.evidenceError = '';
    const first = this.selectedEvidence[0];
    if (first) {
      this.highlightedRowId = this.turnElementId(first['turn'], first['speaker'], first['stage_id']);
      const row = document.getElementById(this.highlightedRowId);
      const panel = row?.closest?.('.reviewTranscript');
      if (panel && row) panel.scrollTop += row.getBoundingClientRect().top - panel.getBoundingClientRect().top - 18;
    }
    this.checkEvidence();
  }

  private checkEvidence(): void {
    const behavior = this.selectedBehavior;
    if (behavior && this.hasBehaviorScore(behavior) && (behavior['evidence'] || []).some((citation: AnyRecord) =>
      !this.selectedEvidence.some(row => this.matchesCitation(citation, row)))) {
      this.evidenceError = 'Some saved citations do not match an exact transcript response and are not displayed.';
    }
  }

  selectExcerpt(row: AnyRecord): void {
    if (row['speaker'] !== 'trainee') return;
    this.selectedExcerpt = this.selectedExcerpt === row ? null : row;
    this.selectedBehaviorId = null;
    this.highlightedRowId = '';
    this.evidenceError = '';
  }

  showLinkedBehavior(kpaId: string, behavior: AnyRecord): void {
    this.selectCall(null);
    this.selectKpa(kpaId);
    this.activeTab = 'assessment';
    this.selectChartItem(behavior);
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => document.querySelector('.criterion[aria-expanded="true"]')?.scrollIntoView({block:'center'}));
    }
  }

  private matchesBehaviorEvidence(behavior: AnyRecord, row: AnyRecord): boolean {
    return this.hasBehaviorScore(behavior)
      && (behavior['evidence'] || []).some((citation: AnyRecord) => this.matchesCitation(citation, row));
  }

  private matchesCitation(citation: AnyRecord, row: AnyRecord): boolean {
    if (citation['turn'] !== row['turn'] || citation['speaker'] !== row['speaker'] || citation['quote'] !== row['text']) return false;
    if (citation['stage_id']) return citation['stage_id'] === row['stage_id'];
    return this.transcript.filter(candidate => candidate['turn'] === citation['turn']
      && candidate['speaker'] === citation['speaker'] && candidate['text'] === citation['quote']).length === 1;
  }

  hasBehaviorScore(behavior: AnyRecord): boolean {
    return !['insufficient_opportunity', 'not_evaluated'].includes(behavior['status'])
      && typeof behavior['score'] === 'number' && Number.isFinite(behavior['score']);
  }

  behaviorStatus(behavior: AnyRecord): string {
    switch (behavior['status']) {
      case 'demonstrated': return 'Demonstrated';
      case 'not_demonstrated': return 'Not demonstrated';
      case 'insufficient_opportunity': return 'Insufficient opportunity';
      default: return this.hasBehaviorScore(behavior) ? 'Assessed' : 'Not evaluated';
    }
  }

  rowHighlighted(row: AnyRecord): boolean {
    return this.selectedExcerpt === row || Boolean(this.selectedBehavior && this.matchesBehaviorEvidence(this.selectedBehavior, row))
      || this.highlightedRowId === this.turnElementId(row['turn'], row['speaker'], row['stage_id']);
  }

  scoreLabel(score: unknown): string {
    return typeof score === 'number' && Number.isFinite(score) ? score.toFixed(1) : 'Not evaluated';
  }

  exportTranscript(): void {
    this.exportError = '';
    try {
      const transcript = this.calls.map(call => `${call.label}: ${call.role}\n\n${call.rows.map(row => `${row['speaker'] === 'trainee' ? 'You' : call.role || 'Character'}: ${row['text']}`).join('\n\n')}`).join('\n\n---\n\n');
      const url = URL.createObjectURL(new Blob([`${this.scenario['title'] || 'Scenario review'}\nAfter Action Review\n\n${transcript}`], { type: 'text/plain;charset=utf-8' }));
      try {
        const link = document.createElement('a');
        link.href = url;
        link.download = 'i2st-review-transcript.txt';
        link.click();
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch (error) {
      console.error('[ReviewPage.exportTranscript] Unable to export transcript', error);
      this.exportError = 'Unable to download the transcript. Please retry.';
    }
  }

  scorePercent(score: unknown, maximum: unknown): number {
    const value = Number(score);
    const limit = Number(maximum);
    if (!Number.isFinite(value) || !Number.isFinite(limit) || limit <= 0) return 0;
    return Math.max(0, Math.min(100, (value / limit) * 100));
  }

  get facets(): AnyRecord[] {
    return this.policy['facets'] || [];
  }

  get questions(): AnyRecord[] {
    return this.policy['questions'] || [];
  }

  get sources(): AnyRecord[] {
    return this.policy['source_register'] || [];
  }

  get priorities(): AnyRecord[] {
    return this.policy['learner_priorities'] || [];
  }

  get limits(): Array<{ label: string; text: string }> {
    return Object.entries(this.report['system_limits'] || {}).map(([label, text]) => ({
      label: label.replaceAll('_', ' '),
      text: String(text),
    }));
  }

  evidenceFor(question: AnyRecord): AnyRecord[] {
    return question['evidence'] || [];
  }

  sourcesFor(question: AnyRecord): AnyRecord[] {
    const ids = new Set(question['source_ids'] || []);
    return this.sources.filter((source) => ids.has(source['id']));
  }

  turnElementId(turn: number, speaker: string, stageId = ''): string {
    const stage = stageId ? `-${stageId}` : '';
    return `review-turn${stage}-${turn}-${speaker}`;
  }

  showTurn(turn: number, speaker: string, stageId = ''): void {
    if (!stageId) {
      const matchingRows = this.transcript.filter((row) => row['turn'] === turn && row['speaker'] === speaker);
      if (matchingRows.length > 1) {
        this.evidenceError = 'This citation is missing a call identity and matches multiple responses.';
        return;
      }
      stageId = String(matchingRows[0]?.['stage_id'] || '');
    }
    this.selectedCallId = null;
    this.highlightedRowId = this.turnElementId(turn, speaker, stageId);
    const target = this.highlightedRowId;
    const reveal = () => document.getElementById(target)?.scrollIntoView({ behavior: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(reveal);
    else reveal();
  }

  goHome(): void {
    void this.router.navigateByUrl('/home');
  }
}
