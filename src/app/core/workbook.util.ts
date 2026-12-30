import { selectedList, sourceLabel, sourceReference, exportScenarioFilename } from './scenario-utils';
import { scenarioDomainView } from './scenario-domain';
import { AnyRecord, ChatMessage, Session } from './models';
import { EMOTIONS } from './scenario/case-emotion';
import type { EmotionScores, EmotionState } from './scenario/case-emotion';

export interface ScenarioReviewSnapshot {
  participants: Array<{
    role: string;
    displayName: string;
    persona: Record<string, string>;
    state: EmotionState | null;
    manualOverride: EmotionScores | null;
    unappliedNotes: Record<string, string> | null;
  }>;
}

interface WorkbookRow {
  kind?: 'title' | 'section' | 'boxed';
  group?: 'scenario' | 'persona' | 'summary';
  cells: [string, string];
}

function wrappedLineCount(value: string, width: number): number {
  return value
    .split('\n')
    .reduce((total, line) => total + Math.max(1, Math.ceil(line.length / width)), 0);
}

export async function writeScenarioWorkbook(
  scenario: AnyRecord,
  messages: ChatMessage[] = [],
  session?: Session,
  reviewSnapshot?: ScenarioReviewSnapshot,
): Promise<void> {
  const { default: XLSX } = await import('xlsx-js-style');
  const authoring = scenario['authoring'] || {};
  const payload = authoring.payload || {};
  const sourceContext = authoring.sourceContext || {};
  const isSourceLibraryScenario = (payload.sourceScenarioMode || '') === 'manual' || authoring.generatedBy === 'source-library';
  const sourceScenario = isSourceLibraryScenario ? sourceContext.scenario || {} : {};
  const persona = scenario['persona'] || {};
  const focusTitles = selectedList(payload.competencyFocuses || [], '');
  const focusText = focusTitles.join(', ') || String(payload.competencyFocus || '').trim() || 'None';
  const factorText = selectedList(payload.scenarioFactors || [], payload.otherFactor).join(', ') || 'None';
  const complexityText = selectedList(payload.scenarioComplexities || [], payload.otherComplexity).join(', ') || 'None';
  const domain = scenarioDomainView(scenario);
  const personaDetails = [
    persona.style ? `Style: ${persona.style}` : '',
    persona.emotional_state ? `Emotional start: ${persona.emotional_state}` : '',
    persona.trust_level ? `Trust level: ${persona.trust_level}` : '',
    persona.communication_style ? `Communication: ${persona.communication_style}` : '',
    persona.primary_concern ? `Primary concern: ${persona.primary_concern}` : '',
    persona.notes ? `Persona notes: ${persona.notes}` : '',
    persona.behavior_notes ? `Behavior notes: ${persona.behavior_notes}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  const sourceText =
    isSourceLibraryScenario && (String(sourceScenario.scenario_text || '').trim() || String(sourceScenario.curriculum_scenario_id || '').trim())
      ? [sourceLabel(sourceScenario, []), sourceScenario.scenario_text, sourceContext.reference || sourceReference(sourceScenario)].filter(Boolean).join('\n')
      : '';
  const inContextPersonaSummary =
    authoring.inContextPersonaSummary ||
    [scenario['role'], persona.style, persona.emotional_state, persona.trust_level, persona.communication_style, persona.primary_concern].filter(Boolean).join(' / ');

  const rows: WorkbookRow[] = [
    { kind: 'title', cells: ['Scenario Record', ''] },
    { kind: 'section', group: 'scenario', cells: ['Scenario Selections', ''] },
    { group: 'scenario', cells: ['Chatbot Role', scenario['role'] || ''] },
    { group: 'scenario', cells: ['Competency Focus', focusText] },
    { group: 'scenario', cells: ['Scenario Factors', factorText] },
    { group: 'scenario', cells: ['Scenario Complexities', complexityText] },
    { group: 'scenario', cells: ['Other Details', payload.otherDetails || 'None'] },
    { kind: 'section', group: 'scenario', cells: ['Domain Context', ''] },
    { group: 'scenario', cells: ['Operating Context', domain.operatingContext || 'General workplace'] },
    ...(domain.serviceBranch ? ([{ group: 'scenario', cells: ['Service Branch', domain.serviceBranch] }] as WorkbookRow[]) : []),
    ...(domain.organization ? ([{ group: 'scenario', cells: ['Organization', domain.organization] }] as WorkbookRow[]) : []),
    ...(domain.organizationalUnit ? ([{ group: 'scenario', cells: ['Organizational Unit', domain.organizationalUnit] }] as WorkbookRow[]) : []),
    ...(domain.setting ? ([{ group: 'scenario', cells: ['Setting', domain.setting] }] as WorkbookRow[]) : []),
    ...(domain.workActivity ? ([{ group: 'scenario', cells: ['Work Activity', domain.workActivity] }] as WorkbookRow[]) : []),
    ...(domain.institutionalProcess ? ([{ group: 'scenario', cells: ['Institutional Process', domain.institutionalProcess] }] as WorkbookRow[]) : []),
    ...(domain.operationalNeed ? ([{ group: 'scenario', cells: ['Operational Need', domain.operationalNeed] }] as WorkbookRow[]) : []),
    ...domain.participants.map((participant) => ({
      group: 'scenario' as const,
      cells: [
        `${participant.role} Identity`,
        [
          participant.displayName,
          [participant.rankTitle, participant.payGrade].filter(Boolean).join(' / '),
          participant.dutyPosition || participant.position,
        ]
          .filter(Boolean)
          .join(' - '),
      ] as [string, string],
    })),
    ...domain.participants.flatMap((participant) => {
      const intake = participant.intake;
      if (!intake) return [];
      return [
        ['Service branch', intake.serviceBranch], ['Unit', intake.unit], ['Location', intake.location],
        ['Duty status', intake.dutyStatus], [intake.nameTableSex ? 'Sex (name-table default)' : 'Sex', intake.sex], ['Race / ethnicity', intake.raceEthnicity],
        [intake.syntheticEmail ? 'Email (fictional)' : 'Email', intake.email],
        [intake.syntheticPhone ? 'Phone (fictional)' : 'Phone', intake.phone],
      ].map(([label, value]) => ({ group: 'scenario' as const,
        cells: [`${participant.role} - ${label}`, value || 'Not specified'] as [string, string] }));
    }),
    ...(domain.terminology.length
      ? ([{ group: 'scenario', cells: ['Domain Terminology', domain.terminology.join(', ')] }] as WorkbookRow[])
      : []),
    ...(domain.knowledgeVersion ? ([{ group: 'scenario', cells: ['Domain Knowledge Version', domain.knowledgeVersion] }] as WorkbookRow[]) : []),
    ...(isSourceLibraryScenario ? ([{ group: 'scenario', cells: ['Source Curriculum Scenario', sourceText] }] as WorkbookRow[]) : []),
    { kind: 'section', group: 'persona', cells: ['Avatar Persona', ''] },
    { group: 'persona', cells: ['Chatbot Character', scenario['avatar_name'] || ''] },
    { group: 'persona', cells: ['Persona Inputs', personaDetails] },
    { kind: 'section', group: 'summary', cells: ['Generated Scenario', ''] },
    { group: 'summary', kind: 'boxed', cells: ['Scenario Title', scenario['title'] || ''] },
    { group: 'summary', cells: ['Scenario Summary', scenario['summary'] || ''] },
    { group: 'summary', cells: ['In-Context Persona Summary', inContextPersonaSummary] },
  ];

  const worksheet = XLSX.utils.aoa_to_sheet(rows.map((row) => row.cells));
  worksheet['!cols'] = [{ wch: 32 }, { wch: 92 }];
  worksheet['!rows'] = rows.map((row) => {
    if (row.kind === 'title') return { hpt: 28 };
    if (row.kind === 'section') return { hpt: 22 };
    const lineCount = Math.max(
      wrappedLineCount(row.cells[0], 30),
      wrappedLineCount(row.cells[1], 88),
    );
    return { hpt: Math.min(180, Math.max(22, 7 + lineCount * 15)) };
  });
  worksheet['!merges'] = rows
    .map((row, index) => (row.kind === 'title' || row.kind === 'section' ? { s: { r: index, c: 0 }, e: { r: index, c: 1 } } : null))
    .filter((value): value is { s: { r: number; c: number }; e: { r: number; c: number } } => Boolean(value));
  worksheet['!pageSetup'] = { orientation: 'landscape', fitToWidth: 1, fitToHeight: 0 };
  worksheet['!margins'] = { left: 0.3, right: 0.3, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 };

  const groupColors: Record<string, { label: string; value: string }> = {
    scenario: { label: 'EAF7FB', value: 'F6FCFE' },
    persona: { label: 'FCEAEA', value: 'FFF7F7' },
    summary: { label: 'EAF7EC', value: 'F7FFF8' },
  };

  rows.forEach((row, rowIndex) => {
    for (let colIndex = 0; colIndex < 2; colIndex += 1) {
      const ref = XLSX.utils.encode_cell({ r: rowIndex, c: colIndex });
      if (!worksheet[ref]) worksheet[ref] = { t: 's', v: '' };
      const colors = groupColors[row.group || 'scenario'] || groupColors['scenario'];
      const baseStyle = {
        alignment: { vertical: 'top', wrapText: true },
        border: {
          top: { style: 'thin', color: { rgb: 'D9E1E5' } },
          bottom: { style: 'thin', color: { rgb: 'D9E1E5' } },
          left: { style: 'thin', color: { rgb: 'D9E1E5' } },
          right: { style: 'thin', color: { rgb: 'D9E1E5' } },
        },
      };
      if (row.kind === 'title') {
        worksheet[ref].s = {
          ...baseStyle,
          fill: { fgColor: { rgb: '078DA2' } },
          font: { color: { rgb: 'FFFFFF' }, bold: true, sz: 16 },
        };
      } else if (row.kind === 'section') {
        worksheet[ref].s = {
          ...baseStyle,
          alignment: { vertical: 'center', wrapText: true },
          fill: { fgColor: { rgb: colors.label } },
          font: { color: { rgb: '1E5660' }, bold: true, sz: 12 },
        };
      } else if (row.kind === 'boxed') {
        worksheet[ref].s = {
          ...baseStyle,
          fill: { fgColor: { rgb: colIndex === 0 ? colors.label : colors.value } },
          font: { color: { rgb: '374451' }, bold: true },
        };
      } else {
        worksheet[ref].s = {
          ...baseStyle,
          fill: { fgColor: { rgb: colIndex === 0 ? colors.label : colors.value } },
          font: { color: { rgb: '374451' }, bold: colIndex === 0 },
        };
      }
    }
  });

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Scenario Record');
  if (reviewSnapshot) {
    const reviewRows: string[][] = [['Current Review', '']];
    for (const person of reviewSnapshot.participants) {
      reviewRows.push(
        ['Participant', person.displayName || 'Name not provided'],
        ['Role', person.role === 'Subject' ? 'Alleged offender' : person.role],
        ...Object.entries(person.persona)
          .filter(([key, value]) => value && !['key', 'notes', 'behavior_notes'].includes(key))
          .map(([key, value]) => [key.replaceAll('_', ' '), value]),
        ['Applied persona notes', person.persona['notes'] || 'None'],
        ['Applied behavior notes', person.persona['behavior_notes'] || 'None'],
      );
      for (const [key, value] of Object.entries(person.unappliedNotes || {})) {
        reviewRows.push([key === 'notes' ? 'Unapplied persona notes' : 'Unapplied behavior notes', value || 'Cleared draft']);
      }
      const scores = person.manualOverride || person.state?.scores;
      reviewRows.push(
        ['Starting state', person.state?.reason || 'Starting state not available.'],
        ['Strengths source', person.manualOverride ? 'Manual strengths' : person.state ? 'Current assessment' : 'Not available'],
      );
      if (scores) {
        reviewRows.push(...EMOTIONS.map(({ key, label }) => [label, `${Math.round(scores[key] * 100)}%`]));
      }
      reviewRows.push([]);
    }
    const reviewSheet = XLSX.utils.aoa_to_sheet(reviewRows);
    reviewSheet['!cols'] = [{ wch: 32 }, { wch: 92 }];
    reviewRows.forEach((row, rowIndex) => row.forEach((_value, colIndex) => {
      const cell = reviewSheet[XLSX.utils.encode_cell({ r: rowIndex, c: colIndex })];
      if (cell) cell.s = { alignment: { vertical: 'top', wrapText: true }, font: { bold: colIndex === 0 } };
    }));
    XLSX.utils.book_append_sheet(workbook, reviewSheet, 'Current Review');
  }
  if (messages.length) {
    const transcriptRows = [
      ['Session ID', session?.session_id || ''],
      ['Case ID', session?.caseId || ''],
      ['Role', scenario['role'] || ''],
      ['Avatar', scenario['avatar_name'] || ''],
      [],
      ['Message', 'Speaker', 'Text', 'Latency (ms)', 'Fallback'],
      ...messages.map((message, index) => [
        index + 1,
        message.role === 'avatar' ? scenario['avatar_name'] || 'Avatar' : 'Trainee',
        message.text,
        message.latencyMs ?? '',
        message.fallback === undefined ? '' : message.fallback ? 'Yes' : 'No',
      ]),
    ];
    const transcriptSheet = XLSX.utils.aoa_to_sheet(transcriptRows);
    transcriptSheet['!cols'] = [{ wch: 12 }, { wch: 24 }, { wch: 100 }, { wch: 16 }, { wch: 12 }];
    XLSX.utils.book_append_sheet(workbook, transcriptSheet, 'Transcript');
  }
  XLSX.writeFile(workbook, exportScenarioFilename(scenario));
}
