import { Injectable } from '@angular/core';
import { api } from '../api';
import { EvaluationInput, PublicScenarioDraft } from './evaluation-authoring.service';

export interface PersonaTraits {
  style: string;
  emotion: string;
  trust: string;
  communication: string;
  concern: string;
}
export interface PersonaDraft {
  traits: PersonaTraits;
  behaviorNotes: string;
  personaNotes: string;
  voicePresentation: 'Male' | 'Female';
}
export interface PersonaInput extends Omit<PersonaDraft, 'voicePresentation'> {
  evaluation: EvaluationInput;
  scenario: PublicScenarioDraft;
  stageIndex: number;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function isPersonaDraft(value: unknown): value is PersonaDraft {
  if (!record(value) || !record(value['traits'])
    || !Object.keys(value).every(key => ['traits', 'behaviorNotes', 'personaNotes', 'voicePresentation'].includes(key))) return false;
  const traits = value['traits'];
  const keys = ['style', 'emotion', 'trust', 'communication', 'concern'];
  return Object.keys(traits).every(key => keys.includes(key))
    && keys.every(key => typeof traits[key] === 'string' && traits[key].trim().length > 0 && traits[key].length <= 200)
    && ['behaviorNotes', 'personaNotes'].every(key => typeof value[key] === 'string' && value[key].length <= 4000)
    && ['Male', 'Female'].includes(String(value['voicePresentation']));
}

@Injectable({ providedIn: 'root' })
export class PersonaAuthoringService {
  async generate(input: PersonaInput): Promise<PersonaDraft> {
    const response = await api('/scenarios/persona', { method: 'POST', body: JSON.stringify(input) });
    const persona: unknown = response['persona'];
    if (!isPersonaDraft(persona)) throw new Error('Persona generation returned an invalid draft. Your selections are unchanged; please retry.');
    return persona;
  }
}
