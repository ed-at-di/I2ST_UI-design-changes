import { describe, expect, it } from 'vitest';

import {
  scenarioDomainView,
  supportsMilitaryKnowledgeV2,
  supportsScenarioKnowledgeCatalog,
} from './scenario-domain';

describe('scenario domain helpers', () => {
  it('recognizes only the profiles supported by each knowledge catalog', () => {
    expect(supportsMilitaryKnowledgeV2(' military-army ')).toBe(true);
    expect(supportsMilitaryKnowledgeV2('military-air-force')).toBe(false);
    expect(supportsScenarioKnowledgeCatalog('military-air-force')).toBe(true);
    expect(supportsScenarioKnowledgeCatalog('unknown-profile')).toBe(false);
  });

  it('projects shareable domain details and participant identities', () => {
    const view = scenarioDomainView({
      domainProfile: {
        id: 'military-navy',
        label: 'Military - Navy',
        service_branch: 'United States Navy',
        knowledge_version: 'v2',
      },
      domainContext: {
        organization: 'Surface force',
        organizational_unit: 'Engineering department',
        setting: 'Machinery room',
        work_activity: 'Readiness inspection',
        institutional_process: 'Command review',
        participant_positions: { complainant: 'Watch supervisor' },
        participant_identities: {
          complainant: {
            display_name: 'Jordan Blake',
            rank_title: 'Petty Officer',
            pay_grade: 'E-5',
            personnel_category: 'enlisted',
            duty_position: 'Engineering watch supervisor',
          },
        },
        terminology: [' engineering  ', '', 42],
      },
      preview: { setting: 'Engineering control station', deadline: 'Complete before watch turnover' },
    });

    expect(view).toMatchObject({
      profileId: 'military-navy',
      operatingContext: 'Military - Navy',
      serviceBranch: 'United States Navy',
      setting: 'Engineering control station',
      operationalNeed: 'Complete before watch turnover',
      terminology: ['engineering', '42'],
    });
    expect(view.participants).toMatchObject([{
      role: 'Complainant',
      displayName: 'Jordan Blake',
      rankTitle: 'Petty Officer',
      payGrade: 'E-5',
      personnelCategory: 'enlisted',
      dutyPosition: 'Engineering watch supervisor',
      position: 'Watch supervisor',
    }]);
  });

  it('uses authoring payload context when generated domain data is absent', () => {
    const view = scenarioDomainView({
      authoring: {
        payload: {
          domainProfileId: 'general-workplace',
          domainProfile: { label: 'General workplace' },
          domainContext: { service_branch: 'Civilian' },
        },
      },
    });

    expect(view.profileId).toBe('general-workplace');
    expect(view.operatingContext).toBe('General workplace');
    expect(view.serviceBranch).toBe('Civilian');
    expect(view.participants).toEqual([]);
  });

  it('uses finalized public preview names while retaining domain rank fallbacks', () => {
    const input = {
      domainContext: { participant_identities: { witness: { pay_grade: 'E-7', rank_title: 'Chief Petty Officer' } } },
      preview: { participantIdentities: { witness: { display_name: 'Luann Strode' } },
        participantPositions: { witness: 'administrative leading petty officer' },
        organization: 'shore command', organizationalUnit: 'administrative office', institutionalProcess: 'correspondence routing' },
      caseBible: { private_notes: 'Must never be projected' },
    };
    const before = JSON.stringify(input);
    const view = scenarioDomainView(input);
    expect(view.participants).toMatchObject([{ role: 'Witness', displayName: 'Luann Strode', payGrade: 'E-7',
      rankTitle: 'Chief Petty Officer', dutyPosition: '', position: 'administrative leading petty officer' }]);
    expect(view.organization).toBe('shore command');
    expect(JSON.stringify(view)).not.toContain('Must never be projected');
    expect(JSON.stringify(input)).toBe(before);
  });

  it('projects stable intake values without inventing demographics or exposing private fields', () => {
    const view = scenarioDomainView({ domainContext: {
      service_branch: 'United States Navy', organizational_unit: 'Personnel office', setting: 'Review desk',
      participant_identities: { complainant: { display_name: 'Jordan Blake', duty_status: 'Active',
        email: 'jordan.blake.complainant@navy-training.example.com', phone: '202-555-0142',
        email_origin: 'synthetic-training', phone_origin: 'synthetic-training', secret_motive: 'PRIVATE' } },
    } });
    expect(view.participants[0].intake).toEqual({ serviceBranch: 'United States Navy', unit: 'Personnel office',
      location: 'Review desk', dutyStatus: 'Active', sex: '', sexOrigin: '', nameTableSex: false, raceEthnicity: '',
      email: 'jordan.blake.complainant@navy-training.example.com', phone: '202-555-0142',
      syntheticEmail: true, syntheticPhone: true, syntheticName: false, syntheticDutyStatus: false });
    expect(JSON.stringify(view)).not.toContain('PRIVATE');
    const old = scenarioDomainView({ domainContext: { participant_identities: { witness: { display_name: 'Existing Person' } } } });
    expect(old.participants[0].intake).toMatchObject({ dutyStatus: '', email: '', phone: '', sex: '', raceEthnicity: '' });
  });

  it('shows a name-table default only when the case explicitly supplies its provenance', () => {
    const input = { domainContext: { participant_identities: {
      complainant: { display_name: 'Mary Test', sex: 'Female', sex_origin: 'name-table-default' },
      witness: { display_name: 'John Test', sex: 'Female' },
      subject: { display_name: 'Jordan Test' },
    } } };
    const people = scenarioDomainView(input).participants;
    expect(people[0].intake).toMatchObject({ sex: 'Female', nameTableSex: true });
    expect(people[1].intake).toMatchObject({ sex: 'Female', nameTableSex: false });
    expect(people[2].intake).toMatchObject({ sex: '', nameTableSex: false });
  });

  it('distinguishes source-stated sex from a fictional casting suggestion', () => {
    const view = scenarioDomainView({
      sourceAnalysis: { people: [
        { role: 'complainant', origin: 'source-supported', facts: [{ field: 'sex', value: 'Female' }] },
        { role: 'witness', origin: 'fictional-training-suggestion', facts: [] },
      ] },
      participantRoles: ['complainant', 'witness'],
      domainContext: { participant_identities: {
        complainant: { display_name: 'Source Person', sex: 'Female' },
        witness: { display_name: 'Training Person', sex: 'Male', sex_origin: 'fictional-training',
          training_origins: { sex: 'fictional-training' } },
      } },
    });

    expect(view.participants[0].intake).toMatchObject({ sex: 'Female', sexOrigin: 'source-stated' });
    expect(view.participants[1].intake).toMatchObject({ sex: 'Male', sexOrigin: 'fictional-training' });
    expect(view.participants.map(person => person.sourceOrigin)).toEqual([
      'source-supported', 'fictional-training-suggestion']);
  });
});
