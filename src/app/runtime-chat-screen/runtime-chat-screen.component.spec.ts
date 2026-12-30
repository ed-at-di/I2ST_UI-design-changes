import '@angular/compiler';

import { ElementRef, SimpleChange } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SpeechToTextService } from '../core/chat/speech-to-text.service';
import { TextToSpeechService } from '../core/chat/text-to-speech.service';
import { AvatarConfiguration, ChatMessage } from '../core/models';
import { RuntimeChatScreenComponent } from './runtime-chat-screen.component';

const appearance: AvatarConfiguration = {
  version: 1, scenarioId: 'scenario', roleKey: 'witness', displayName: 'Alex', personaKey: 'careful',
  identity: { serviceBranch: 'Army', rankTitle: 'Sergeant', payGrade: 'E-5' },
  attributes: { gender: 'FEMALE', branchRank: 'ARMY_SERGEANT', skinTone: 'DARK', eyeColor: 'BROWN', skinAge: 'OLD' },
  unresolvedAttributes: [], notices: [],
};

describe('RuntimeChatScreenComponent', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps response notices out of avatar playback', () => {
    const speak = vi.fn();
    const component = new RuntimeChatScreenComponent(
      { speak } as unknown as TextToSpeechService,
      {} as SpeechToTextService,
    );
    component.messages = [{ role: 'avatar', text: 'Legacy fallback', replyNotice: 'model_refusal' }];

    component.ngOnChanges({ messages: new SimpleChange([], component.messages, false) });

    expect(speak).not.toHaveBeenCalled();
    expect(component.replyNoticeText('model_refusal')).toContain('declined');
    expect(component.replyNoticeText('content_filtered')).toContain('content filter');
    expect(component.replyNoticeText('detail_filtered')).toContain('who was present');
  });

  it('binds the Unity speech bridge to the current session and removes it on teardown', () => {
    const remove = vi.fn();
    const installUnityBridge = vi.fn().mockReturnValue(remove);
    const component = new RuntimeChatScreenComponent(
      { installUnityBridge, stop: vi.fn() } as unknown as TextToSpeechService,
      { stop: vi.fn() } as unknown as SpeechToTextService,
    );
    component.session = { session_id: 'first', scenario_id: 'scenario' };
    component.ngOnInit();
    const currentSession = installUnityBridge.mock.calls[0][0];
    expect(currentSession()).toBe('first');
    component.session = { session_id: 'second', scenario_id: 'scenario' };
    expect(currentSession()).toBe('second');
    component.ngOnDestroy();
    expect(remove).toHaveBeenCalledOnce();
  });

  it('loads Unity and follows the saved expression through a near tie, switch, and clear', async () => {
    const component = new RuntimeChatScreenComponent(
      { stop: vi.fn(), speak: vi.fn() } as unknown as TextToSpeechService,
      { stop: vi.fn() } as unknown as SpeechToTextService,
    );
    component.messages = [{ role: 'avatar', text: 'Hello', emotionState: { fear: .4, joy: .2 } }];
    const canvas = {} as HTMLCanvasElement;
    component.unityCanvas = new ElementRef(canvas);
    const instance = { SendMessage: vi.fn(), Quit: vi.fn().mockResolvedValue(undefined) };
    const createUnityInstance = vi.fn().mockResolvedValue(instance);
    const script = { src: '', onload: () => {} };
    const addEventListener = vi.fn();
    const removeEventListener = vi.fn();
    const appendChild = vi.fn(() => script.onload());
    vi.stubGlobal('window', { createUnityInstance });
    vi.stubGlobal('document', {
      createElement: vi.fn(() => script),
      defaultView: { addEventListener, removeEventListener },
      body: { appendChild },
    });

    component.ngAfterViewInit();
    await vi.waitFor(() => expect(component.unityLoaded).toBe(true));

    expect(addEventListener.mock.calls.map(([eventName]) => eventName)).toEqual([
      'keydown', 'keypress', 'keyup',
    ]);
    expect(addEventListener.mock.invocationCallOrder[2]).toBeLessThan(appendChild.mock.invocationCallOrder[0]);
    expect(script.src).toBe('/unity/Build/AvatarWebGL.loader.js');
    expect(appendChild).toHaveBeenCalledWith(script);
    expect(createUnityInstance).toHaveBeenCalledOnce();
    expect(createUnityInstance).toHaveBeenCalledWith(
      canvas,
      {
        dataUrl: '/unity/Build/AvatarWebGL.data.unityweb',
        frameworkUrl: '/unity/Build/AvatarWebGL.framework.js.unityweb',
        codeUrl: '/unity/Build/AvatarWebGL.wasm.unityweb',
        companyName: 'Unity',
        productName: 'WebGL Player',
        productVersion: '1.0',
      },
      expect.any(Function),
    );
    expect(component.unityError).toBe('');
    expect(component.unityStatus).toBe('Avatar ready');
    expect(component.avatarConfigured).toBe(true);
    expect(component.avatarConfigurationNotice).toContain('unavailable');
    expect(instance.SendMessage).toHaveBeenCalledWith('Player', 'ModifyAvatarJSON', JSON.stringify({
      gender: 'MALE', branchRank: 'NONE', skinTone: 'LIGHT', eyeColor: 'BROWN', skinAge: 'YOUNG',
    }));
    expect(instance.SendMessage).not.toHaveBeenCalledWith('Player', 'SpeakText', expect.anything());
    const expressions = () => instance.SendMessage.mock.calls.filter(([, method]) => method === 'PlayEmotionJSON');
    expect(expressions()).toEqual([['Player', 'PlayEmotionJSON', '{"animation":"Fear","intensity":0.4}']]);

    component.session = { session_id: 'first', scenario_id: 'scenario', roleKey: 'witness', avatarConfiguration: appearance };
    component.ngOnChanges({ session: new SimpleChange(null, component.session, true) });
    expect(component.avatarConfigured).toBe(true);
    expect(instance.SendMessage).toHaveBeenCalledWith('Player', 'ModifyAvatarJSON', JSON.stringify(appearance.attributes));
    const modifications = () => instance.SendMessage.mock.calls.filter(([, method]) => method === 'ModifyAvatarJSON');
    component.ngOnChanges({ session: new SimpleChange(component.session, { ...component.session }, false) });
    expect(modifications()).toHaveLength(2);
    // Applying a new model reapplies its current expression once.
    expect(expressions()).toHaveLength(2);

    let previous = component.messages;
    component.messages = [...previous, { role: 'avatar', text: 'I can tell you more.', emotionState: { trust: .42, fear: .41 },
      dominantEmotion: 'trust', avatarExpression: { emotion: 'fear', intensity: .4, reason: 'held', intensityHeld: true } }];
    component.ngOnChanges({ messages: new SimpleChange(previous, component.messages, false) });
    expect(component.currentEmotion).toBe('Trust');
    expect(component.expressionNote).toBe('Avatar holding Fear at 40% · Highest score Trust');
    expect(component.wheelScores?.fear).toBe(.41);
    expect(expressions()).toHaveLength(2);

    previous = component.messages;
    component.messages = [...previous, { role: 'avatar', text: 'I am ready.', emotionState: { trust: .6, fear: .3 },
      dominantEmotion: 'trust', avatarExpression: { emotion: 'trust', intensity: .6, reason: 'dominant', intensityHeld: false } }];
    component.ngOnChanges({ messages: new SimpleChange(previous, component.messages, false) });
    expect(expressions().at(-1)).toEqual(['Player', 'PlayEmotionJSON', '{"animation":"Trust","intensity":0.6}']);

    previous = component.messages;
    component.messages = [...previous, { role: 'avatar', text: 'What happens now?', emotionState: { anticipation: .7, trust: .4 },
      dominantEmotion: 'anticipation', avatarExpression: { emotion: null, intensity: 0, reason: 'unsupported', intensityHeld: false } }];
    component.ngOnChanges({ messages: new SimpleChange(previous, component.messages, false) });
    expect(component.currentEmotion).toBe('Anticipation');
    expect(component.expressionNote).toBe('Avatar neutral · Anticipation has no animation');
    expect(expressions()).toHaveLength(4);
    expect(expressions().at(-1)).toEqual(['Player', 'PlayEmotionJSON', '{"animation":"Trust","intensity":0}']);

    const oldSession = component.session;
    component.session = {
      session_id: 'second', scenario_id: 'scenario', roleKey: 'subject',
      avatarConfiguration: { ...appearance, roleKey: 'subject',
        attributes: { ...appearance.attributes, gender: 'MALE', branchRank: 'NONE' },
        notices: ['Rank insignia is unavailable.'] },
    };
    component.ngOnChanges({ session: new SimpleChange(oldSession, component.session, false) });
    expect(modifications()).toHaveLength(3);
    expect(JSON.parse(modifications().at(-1)![2] as string).gender).toBe('MALE');
    expect(component.avatarConfigurationNotice).toContain('Rank insignia');

    component.session = { ...component.session, avatarConfiguration: {
      ...component.session.avatarConfiguration!, attributes: { ...appearance.attributes, skinTone: null },
    } };
    component.ngOnChanges({ session: new SimpleChange(oldSession, component.session, false) });
    expect(component.avatarConfigured).toBe(true);
    expect(component.avatarConfigurationNotice).toContain('skinTone');
    expect(component.avatarConfigurationNotice).toContain('not confirmed character traits');
    expect(modifications()).toHaveLength(4);
    expect(JSON.parse(modifications().at(-1)![2] as string)).toMatchObject({
      gender: 'FEMALE', branchRank: 'ARMY_SERGEANT', skinTone: 'LIGHT',
    });
    expect(component.session.avatarConfiguration?.attributes.skinTone).toBeNull();
    component.ngOnDestroy();
    expect(removeEventListener.mock.calls.map(([eventName]) => eventName)).toEqual([
      'keydown', 'keypress', 'keyup',
    ]);
  });

  it('keeps absent emotions distinct from zero strengths', () => {
    const component = new RuntimeChatScreenComponent(
      {} as TextToSpeechService,
      {} as SpeechToTextService,
    );
    expect(component.wheelScores).toBeNull();
    expect(component.currentEmotion).toBeNull();
    component.session = { session_id: 'test', scenario_id: 'test', emotionState: { joy: 0 } };
    expect(component.wheelScores?.joy).toBe(0);
    expect(component.currentEmotion).toBeNull();
  });

  it('displays the live call schedule and active stage without changing its order', () => {
    const component = new RuntimeChatScreenComponent(
      {} as TextToSpeechService,
      {} as SpeechToTextService,
    );
    component.scenario = {
      title: 'Workplace inquiry',
      v5Stages: [
        { id: 'first', roleKey: 'complainant', roleLabel: 'Complainant', persona: {} },
        { id: 'second', roleKey: 'witness', roleLabel: 'Witness', persona: {} },
      ],
    };
    component.session = { session_id: 'call', scenario_id: 'scenario', stageIndex: 1, stageCount: 2 };

    expect(component.calls.map(call => call.roleLabel)).toEqual(['Complainant', 'Witness']);
    expect(component.activeStageIndex).toBe(1);
    expect(component.scenarioTitle).toBe('Workplace inquiry');
  });

  it('keeps legacy calls visible without inventing role labels for other stages', () => {
    const component = new RuntimeChatScreenComponent(
      {} as TextToSpeechService,
      {} as SpeechToTextService,
    );
    component.scenario = { role: 'Witness', avatar_name: 'Alex' };
    component.session = { session_id: 'call', scenario_id: 'scenario', stageIndex: 1, stageCount: 3 };

    expect(component.calls.map(call => call.roleLabel)).toEqual(['Character', 'Witness', 'Character']);
    expect(component.scenarioTitle).toBe('Alex');
  });

  it('opens independent panels without replacing call identity or stopping live audio', () => {
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => callback());
    const stop = vi.fn();
    const component = new RuntimeChatScreenComponent({ stop } as unknown as TextToSpeechService, {} as SpeechToTextService);
    component.scenario = { role: 'Witness', avatar_name: 'Actual prepared name' };
    expect(component.showDetails).toBe(false);
    component.setDetails(true);
    component.showMind = false;
    component.setDetails(false);
    component.setDetails(true);
    expect(component.showMind).toBe(false);
    expect(component.showTranscript).toBe(true);
    expect(component.calls[0].characterName).toBe('Actual prepared name');
    expect(stop).not.toHaveBeenCalled();
  });

  it('uses the latest avatar scores before session scores and preserves percentages', () => {
    const component = new RuntimeChatScreenComponent(
      {} as TextToSpeechService,
      {} as SpeechToTextService,
    );
    component.session = { session_id: 'test', scenario_id: 'test', emotionState: { joy: .8 } };
    expect(component.currentEmotion).toBe('Joy');
    component.messages = [{ role: 'avatar', text: 'Hello', emotionState: { fear: .4, joy: .2 } }];
    expect(component.currentEmotion).toBe('Fear');
    expect(component.wheelScores).toEqual({
      joy: .2, trust: 0, fear: .4, surprise: 0, sadness: 0, disgust: 0, anger: 0, anticipation: 0,
    });
  });

  it('speaks only newly appended avatar turns', () => {
    const speak = vi.fn();
    const component = new RuntimeChatScreenComponent(
      { speak } as unknown as TextToSpeechService,
      {} as SpeechToTextService,
    );
    const opening: ChatMessage = { role: 'avatar', text: 'How can I help?' };
    component.session = { session_id: 'call', scenario_id: 'scenario',
      speechAssignment: { gender: 'Male', voiceName: 'en-US-BrandonNeural' } };

    component.messages = [opening];
    component.ngOnChanges({ messages: new SimpleChange([], component.messages, true) });

    component.messages = [...component.messages, { role: 'trainee', text: 'Tell me what happened.' }];
    component.ngOnChanges({ messages: new SimpleChange([opening], component.messages, false) });

    expect(speak).not.toHaveBeenCalled();

    component.messages = [...component.messages, { role: 'avatar', text: 'I was concerned about the meeting.' }];
    component.ngOnChanges({ messages: new SimpleChange([], component.messages, false) });

    expect(speak).toHaveBeenCalledOnce();
    expect(speak).toHaveBeenCalledWith(component.messages.at(-1), 'call');
  });

  it('cancels the previous call audio before replaying a different assigned voice', () => {
    const speech = { speak: vi.fn(), stop: vi.fn(), setEnabled: vi.fn() };
    const component = new RuntimeChatScreenComponent(speech as unknown as TextToSpeechService, {} as SpeechToTextService);
    const previous = { session_id: 'old', scenario_id: 'scenario' };
    component.session = { session_id: 'new', scenario_id: 'scenario',
      speechAssignment: { gender: 'Female', voiceName: 'en-US-AshleyNeural' } };
    component.ngOnChanges({ session: new SimpleChange(previous, component.session, false) });
    expect(speech.stop).toHaveBeenCalledOnce();
    const message: ChatMessage = { id: 12, role: 'avatar', text: 'Hello' };
    component.replayAvatar(message);
    expect(speech.speak).toHaveBeenCalledWith(message, 'new');
  });

  it.each([
    { key: 'Enter', shiftKey: false, isComposing: false, sends: true },
    { key: 'Enter', shiftKey: true, isComposing: false, sends: false },
    { key: 'Enter', shiftKey: false, isComposing: true, sends: false },
    { key: 'a', shiftKey: false, isComposing: false, sends: false },
  ])('preserves composer keyboard behavior for $key, shift=$shiftKey, composing=$isComposing', ({ sends, ...keys }) => {
    const component = new RuntimeChatScreenComponent(
      {} as TextToSpeechService,
      {} as SpeechToTextService,
    );
    const send = vi.spyOn(component.sendTurn, 'emit');
    const preventDefault = vi.fn();
    component.session = { session_id: 'call', scenario_id: 'scenario' };
    component.input = 'Reviewed response';

    component.onComposerKeydown({ ...keys, preventDefault } as KeyboardEvent);

    expect(send).toHaveBeenCalledTimes(sends ? 1 : 0);
    expect(preventDefault).toHaveBeenCalledTimes(sends ? 1 : 0);
  });

  it.each(['starting', 'recording'])('stops %s capture before sending and preserves the reviewed draft', state => {
    const stop = vi.fn();
    const component = new RuntimeChatScreenComponent(
      {} as TextToSpeechService, { stop } as unknown as SpeechToTextService,
    );
    component.session = { session_id: 'call', scenario_id: 'scenario' };
    component.input = 'Reviewed response';
    component.listening = state === 'recording';
    component.startingListening = state === 'starting';
    component.sendTurn.subscribe(() => {
      expect(stop).toHaveBeenCalledOnce();
      expect(component.listening).toBe(false);
      expect(component.startingListening).toBe(false);
      expect(component.input).toBe('Reviewed response');
    });
    const send = vi.spyOn(component.sendTurn, 'emit');
    component.onSubmit();
    expect(send).toHaveBeenCalledOnce();
  });

  it.each(['edit', 'busy', 'session', 'end', 'destroy'])('stops capture on %s', action => {
    const stop = vi.fn();
    const component = new RuntimeChatScreenComponent(
      { stop: vi.fn() } as unknown as TextToSpeechService, { stop } as unknown as SpeechToTextService,
    );
    component.listening = true;
    component.session = { session_id: 'call', scenario_id: 'scenario' };
    if (action === 'edit') component.onInputChange('Edited text');
    if (action === 'busy') {
      component.busy = true;
      component.ngOnChanges({ busy: new SimpleChange(false, true, false) });
    }
    if (action === 'session') {
      component.ngOnChanges({ session: new SimpleChange({ session_id: 'old' }, component.session, false) });
    }
    if (action === 'end') {
      component.endSession.subscribe(() => expect(stop).toHaveBeenCalledOnce());
      component.onEndSession();
    }
    if (action === 'destroy') component.ngOnDestroy();
    expect(stop).toHaveBeenCalledOnce();
    if (action !== 'destroy') expect(component.listening).toBe(false);
  });

  it('cancels microphone startup and keeps unsupported-browser text input available', () => {
    const stop = vi.fn();
    const component = new RuntimeChatScreenComponent(
      {} as TextToSpeechService, { stop, supported: false } as unknown as SpeechToTextService,
    );
    component.session = { session_id: 'call', scenario_id: 'scenario' };
    component.startingListening = true;
    component.toggleListening();
    expect(stop).toHaveBeenCalledOnce();
    expect(component.startingListening).toBe(false);
    component.toggleListening();
    expect(component.voiceError).toContain('continue typing');
    component.onInputChange('Typed response');
    const send = vi.spyOn(component.sendTurn, 'emit');
    component.onSubmit();
    expect(send).toHaveBeenCalledOnce();
  });

  it('does not send an empty draft, an inactive session, or while busy', () => {
    const component = new RuntimeChatScreenComponent({} as TextToSpeechService, {} as SpeechToTextService);
    const send = vi.spyOn(component.sendTurn, 'emit');
    component.input = 'Response';
    component.onSubmit();
    component.session = { session_id: 'call', scenario_id: 'scenario' };
    component.busy = true;
    component.onSubmit();
    component.busy = false;
    component.input = '   ';
    component.onSubmit();
    expect(send).not.toHaveBeenCalled();
  });

});
