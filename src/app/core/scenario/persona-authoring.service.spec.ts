import '@angular/compiler';
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../api', () => ({ api: vi.fn() }));
import { api } from '../api';
import { PersonaAuthoringService, PersonaInput } from './persona-authoring.service';

const traits = { style: 'Reserved observer', emotion: 'Guarded', trust: 'Mixed trust', communication: 'Direct', concern: 'Fair process' };
const persona = { traits, behaviorNotes: 'Speak carefully.', personaNotes: '', voicePresentation: 'Female' as const };
const input: PersonaInput = {
  evaluation: {
    mode: 'new', curriculumScenarioId: '', domainProfileId: 'general-workplace',
    performanceObjective: 'Clarify facts.', ratingSystemId: 10, kpaId: 1, kpaTitle: 'Communication',
    behaviors: [{ id: '101', title: 'Listen', description: '' }], roles: ['Witness'],
    scenarioFactors: ['Age'], scenarioComplexities: [], otherDetails: '', decisionPoints: [],
  },
  scenario: { id: 'evaluation-1', title: 'Discussion', summary: 'A pending change.', publicFacts: ['A change was requested.'] },
  stageIndex: 0, traits, behaviorNotes: '', personaNotes: '',
};
beforeEach(() => { vi.mocked(api).mockReset(); });

describe('PersonaAuthoringService', () => {
  it('posts the selected stage and public scenario through the authenticated helper', async () => {
    vi.mocked(api).mockResolvedValue({ persona });
    await expect(new PersonaAuthoringService().generate(input)).resolves.toEqual(persona);
    expect(api).toHaveBeenCalledWith('/scenarios/persona', { method: 'POST', body: JSON.stringify(input) });
  });

  it.each([
    {}, { persona: null }, { persona: { ...persona, traits: null } },
    { persona: { ...persona, traits: { ...traits, style: '' } } },
    { persona: { ...persona, traits: { ...traits, style: 'x'.repeat(201) } } },
    { persona: { ...persona, traits: { ...traits, privateMemory: 'Forbidden' } } },
    { persona: { ...persona, privateMemory: 'Forbidden' } },
    { persona: { ...persona, behaviorNotes: null } },
    { persona: { ...persona, personaNotes: 'x'.repeat(4001) } },
    { persona: { ...persona, voicePresentation: 'Unknown' } },
  ])('rejects invalid or nonconfiguration responses: %j', async response => {
    vi.mocked(api).mockResolvedValue(response);
    await expect(new PersonaAuthoringService().generate(input)).rejects.toThrow('invalid draft');
  });

  it('surfaces provider and authentication failures without mock output', async () => {
    vi.mocked(api).mockRejectedValue(new Error('Authentication required'));
    await expect(new PersonaAuthoringService().generate(input)).rejects.toThrow('Authentication required');
  });
});
