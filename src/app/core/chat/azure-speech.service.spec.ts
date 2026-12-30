import '@angular/compiler';
import { NgZone } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { AzureSpeechService } from './azure-speech.service';
import { SpeechToTextService } from './speech-to-text.service';
import { ChatSessionService } from './chat-session.service';
import { TextToSpeechService } from './text-to-speech.service';
import { RuntimeChatScreenComponent } from '../../runtime-chat-screen/runtime-chat-screen.component';

vi.mock('../api', () => ({ api: vi.fn() }));
const mocks = vi.hoisted(() => ({
  recognizers: [] as Array<{
    recognizing: Function; recognized: Function; canceled: Function; sessionStarted: Function; sessionStopped: Function;
    startContinuousRecognitionAsync: ReturnType<typeof vi.fn>;
    stopContinuousRecognitionAsync: ReturnType<typeof vi.fn>;
    authorizationToken: string; close: ReturnType<typeof vi.fn>;
  }>,
  synthesizers: [] as Array<{
    speakSsmlAsync: ReturnType<typeof vi.fn>; getVoicesAsync: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
  }>,
  players: [] as Array<{ onAudioEnd: Function; close: ReturnType<typeof vi.fn>; pause: ReturnType<typeof vi.fn> }>,
  configs: [] as Array<{ authorizationToken: string; speechRecognitionLanguage: string }>,
}));
vi.mock('microsoft-cognitiveservices-speech-sdk', () => ({
  SpeechConfig: {
    fromEndpoint: vi.fn(() => {
      const config = { authorizationToken: '', speechRecognitionLanguage: '' };
      mocks.configs.push(config);
      return config;
    }),
  },
  AudioConfig: { fromDefaultMicrophoneInput: vi.fn(), fromSpeakerOutput: vi.fn() },
  SpeechRecognizer: vi.fn().mockImplementation(() => {
    const recognizer = {
      recognizing: () => {}, recognized: () => {}, canceled: () => {}, sessionStarted: () => {}, sessionStopped: () => {},
      startContinuousRecognitionAsync: vi.fn(), stopContinuousRecognitionAsync: vi.fn(), close: vi.fn(), authorizationToken: '',
    };
    mocks.recognizers.push(recognizer);
    return recognizer;
  }),
  SpeechSynthesizer: vi.fn().mockImplementation(() => {
    const synthesizer = {
      getVoicesAsync: vi.fn().mockResolvedValue({
        reason: 3, voices: [{ shortName: 'en-US-JennyNeural', locale: 'en-US' }],
      }),
      speakSsmlAsync: vi.fn(), close: vi.fn(),
    };
    mocks.synthesizers.push(synthesizer);
    return synthesizer;
  }),
  SpeakerAudioDestination: vi.fn().mockImplementation(() => {
    const player = { onAudioEnd: () => {}, close: vi.fn(), pause: vi.fn() };
    mocks.players.push(player);
    return player;
  }),
  ResultReason: { NoMatch: 0, RecognizedSpeech: 1, SynthesizingAudioCompleted: 2, VoicesListRetrieved: 3 },
  SpeechSynthesisOutputFormat: { Audio24Khz48KBitRateMonoMp3: 4 },
  CancellationReason: { Error: 1 },
}));

const zone = { run: (callback: () => unknown) => callback() } as NgZone;

describe('Azure speech services', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    Object.values(mocks).forEach((items) => items.splice(0));
    vi.stubGlobal('navigator', { language: 'en-US', mediaDevices: { getUserMedia: vi.fn() } });
    vi.stubGlobal('window', { SpeechSDK: await import('microsoft-cognitiveservices-speech-sdk') });
    vi.stubGlobal('Audio', vi.fn());
    vi.stubGlobal('localStorage', { getItem: vi.fn(), setItem: vi.fn() });
    vi.stubGlobal('sessionStorage', { getItem: vi.fn(), setItem: vi.fn() });
    vi.mocked(api).mockResolvedValue({
      token: 'temporary-token', endpoint: 'wss://fixture.cognitiveservices.azure.com', expiresInSeconds: 600,
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('uses the authenticated API and endpoint-based authorization without a subscription key', async () => {
    const { config } = await new AzureSpeechService().configuration();
    expect(api).toHaveBeenCalledWith('/speech/token', { method: 'POST' });
    expect(config.authorizationToken).toBe('temporary-token');
    expect(config.speechRecognitionLanguage).toBe('en-US');
    vi.mocked(api).mockResolvedValue({});
    await expect(new AzureSpeechService().configuration()).rejects.toThrow('valid Azure Speech credentials');
  });

  it('loads one local browser bundle for concurrent requests and retries a failed load', async () => {
    const sdk = await import('microsoft-cognitiveservices-speech-sdk');
    vi.stubGlobal('window', {});
    const scripts: Array<{ src: string; async: boolean; onload: () => void; onerror: () => void }> = [];
    vi.stubGlobal('document', {
      createElement: () => {
        const script = { src: '', async: false, onload: () => {}, onerror: () => {} };
        scripts.push(script);
        return script;
      },
      head: { appendChild: vi.fn() },
    });
    const service = new AzureSpeechService();
    const failed = service.configuration();
    const rejected = expect(failed).rejects.toThrow('could not be loaded');
    scripts[0].onerror();
    await rejected;
    const first = service.configuration();
    const second = service.configuration();
    expect(scripts).toHaveLength(2);
    expect(scripts[1].src).toBe('/azure-speech/microsoft.cognitiveservices.speech.sdk.bundle-min.js');
    Object.assign(window, { SpeechSDK: sdk });
    scripts[1].onload();
    await expect(first).resolves.toHaveProperty('config');
    await expect(second).resolves.toHaveProperty('config');
  });

  it('preserves initial input and interim/final transcripts and closes the microphone', async () => {
    const service = new SpeechToTextService(zone, new AzureSpeechService());
    const transcript = vi.fn();
    const stopped = vi.fn();
    const started = vi.fn();
    expect(service.start('Existing', transcript, vi.fn(), stopped, started)).toBe(true);
    expect(service.starting).toBe(true);
    expect(service.listening).toBe(false);
    expect(service.start('', transcript, vi.fn(), stopped)).toBe(false);
    await vi.waitFor(() => expect(mocks.recognizers).toHaveLength(1));
    const recognition = mocks.recognizers[0];
    recognition.sessionStarted();
    expect(started).toHaveBeenCalledOnce();
    expect(service.starting).toBe(false);
    expect(service.listening).toBe(true);
    recognition.recognizing(null, { result: { text: 'hello' } });
    recognition.recognized(null, { result: { text: 'hello.', reason: 1 } });
    recognition.recognizing(null, { result: { text: 'More' } });
    expect(transcript.mock.calls.map(([text]) => text)).toEqual(['Existing hello', 'Existing hello.', 'Existing hello. More']);
    recognition.sessionStopped();
    expect(stopped).toHaveBeenCalledOnce();
    expect(recognition.close).toHaveBeenCalledOnce();
    expect(service.listening).toBe(false);
  });

  it('retains the draft on unrecognized speech and allows a clean retry', async () => {
    const service = new SpeechToTextService(zone, new AzureSpeechService());
    const transcript = vi.fn();
    const error = vi.fn();
    service.start('Existing draft', transcript, error, vi.fn());
    await vi.waitFor(() => expect(mocks.recognizers).toHaveLength(1));
    const previous = mocks.recognizers[0];
    previous.recognized(null, { result: { reason: 0 } });
    expect(error).toHaveBeenCalledWith(expect.stringContaining('No speech could be recognized'));
    expect(transcript).not.toHaveBeenCalled();
    expect(previous.close).toHaveBeenCalledOnce();
    expect(service.starting).toBe(false);
    expect(service.start('Existing draft', transcript, error, vi.fn())).toBe(true);
    await vi.waitFor(() => expect(mocks.recognizers).toHaveLength(2));
    previous.recognized(null, { result: { text: 'Late result', reason: 1 } });
    mocks.recognizers[1].recognized(null, { result: { text: 'New words', reason: 1 } });
    expect(transcript).toHaveBeenCalledOnce();
    expect(transcript).toHaveBeenCalledWith('Existing draft New words');
    service.stop();
  });

  it('finishes the final phrase before review and sends it through the existing turn workflow', async () => {
    const service = new SpeechToTextService(zone, new AzureSpeechService());
    const chat = new ChatSessionService();
    chat.session = { session_id: 'call', scenario_id: 'scenario' };
    const component = new RuntimeChatScreenComponent(
      { stop: vi.fn() } as unknown as TextToSpeechService, service,
    );
    component.session = chat.session;
    component.inputChange.subscribe(value => { chat.input = value; });
    let response: Promise<void> | undefined;
    component.sendTurn.subscribe(() => { response = chat.sendTurn(); });
    component.toggleListening();
    await vi.waitFor(() => expect(mocks.recognizers).toHaveLength(1));
    const recognition = mocks.recognizers[0];
    recognition.sessionStarted();
    recognition.recognizing(null, { result: { text: 'Tell me' } });
    component.toggleListening();
    component.toggleListening();
    expect(service.stopping).toBe(true);
    expect(recognition.stopContinuousRecognitionAsync).toHaveBeenCalledOnce();
    expect(recognition.close).not.toHaveBeenCalled();
    component.onSubmit();
    expect(chat.messages).toEqual([]);
    recognition.recognized(null, { result: { text: 'Tell me what happened.', reason: 1 } });
    recognition.stopContinuousRecognitionAsync.mock.calls[0][0]();
    expect(recognition.close).toHaveBeenCalledOnce();
    expect(component.listening).toBe(false);
    expect(service.stopping).toBe(false);
    expect(chat.input).toBe('Tell me what happened.');
    expect(chat.messages).toEqual([]);
    vi.mocked(api).mockResolvedValueOnce({ avatar: 'I can explain.' });
    component.onSubmit();
    await response;
    expect(chat.messages).toEqual([
      expect.objectContaining({ role: 'trainee', text: 'Tell me what happened.' }),
      expect.objectContaining({ role: 'avatar', text: 'I can explain.' }),
    ]);
  });

  it.each(['failure', 'timeout'])('keeps the draft and allows retry after finalization %s', async mode => {
    vi.useFakeTimers();
    const service = new SpeechToTextService(zone, new AzureSpeechService());
    const transcript = vi.fn();
    const error = vi.fn();
    const stopped = vi.fn();
    service.start('', transcript, error, stopped);
    await vi.waitFor(() => expect(mocks.recognizers).toHaveLength(1));
    const recognition = mocks.recognizers[0];
    recognition.sessionStarted();
    recognition.recognizing(null, { result: { text: 'Available draft' } });
    service.finish();
    if (mode === 'failure') recognition.stopContinuousRecognitionAsync.mock.calls[0][1]();
    else await vi.advanceTimersByTimeAsync(10_000);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('could not finish'));
    expect(stopped).toHaveBeenCalledOnce();
    expect(recognition.close).toHaveBeenCalledOnce();
    expect(service.stopping).toBe(false);
    recognition.recognized(null, { result: { text: 'Late phrase', reason: 1 } });
    expect(transcript).toHaveBeenCalledOnce();
    expect(transcript).toHaveBeenCalledWith('Available draft');
    expect(service.start('Available draft', transcript, error, stopped)).toBe(true);
    service.stop();
  });

  it('cancels finalization on editing and ignores late completion and timeout callbacks', async () => {
    vi.useFakeTimers();
    const service = new SpeechToTextService(zone, new AzureSpeechService());
    const error = vi.fn();
    const stopped = vi.fn();
    const transcript = vi.fn();
    service.start('', transcript, error, stopped);
    await vi.waitFor(() => expect(mocks.recognizers).toHaveLength(1));
    const recognition = mocks.recognizers[0];
    recognition.sessionStarted();
    service.finish();
    service.stop();
    recognition.recognized(null, { result: { text: 'Late phrase', reason: 1 } });
    recognition.stopContinuousRecognitionAsync.mock.calls[0][0]();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(transcript).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    expect(stopped).not.toHaveBeenCalled();
    expect(recognition.close).toHaveBeenCalledOnce();
    expect(service.stopping).toBe(false);
  });

  it('reports microphone startup failure and ignores late events after stopping', async () => {
    const service = new SpeechToTextService(zone, new AzureSpeechService());
    const transcript = vi.fn();
    const error = vi.fn();
    const started = vi.fn();
    service.start('', transcript, error, vi.fn(), started);
    await vi.waitFor(() => expect(mocks.recognizers).toHaveLength(1));
    const recognition = mocks.recognizers[0];
    recognition.startContinuousRecognitionAsync.mock.calls[0][1]('Permission denied');
    expect(error).toHaveBeenCalledWith(expect.stringContaining('Allow microphone access'));
    expect(service.starting).toBe(false);
    recognition.sessionStarted();
    recognition.recognizing(null, { result: { text: 'Late words' } });
    recognition.recognized(null, { result: { text: 'Late words', reason: 1 } });
    expect(started).not.toHaveBeenCalled();
    expect(transcript).not.toHaveBeenCalled();
    expect(service.listening).toBe(false);
    expect(service.start('', transcript, error, vi.fn())).toBe(true);
    service.stop();
  });

  it.each([false, true])('submits speech through the normal chat workflow and receives a response (edited: %s)', async edited => {
    const service = new SpeechToTextService(zone, new AzureSpeechService());
    const chat = new ChatSessionService();
    chat.session = { session_id: 'call', scenario_id: 'scenario', caseId: 'case', roleKey: 'witness' };
    const component = new RuntimeChatScreenComponent(
      { stop: vi.fn() } as unknown as TextToSpeechService, service,
    );
    component.session = chat.session;
    component.inputChange.subscribe(value => { chat.input = value; });
    let response: Promise<void> | undefined;
    component.sendTurn.subscribe(() => { response = chat.sendTurn(); });
    component.toggleListening();
    expect(component.startingListening).toBe(true);
    expect(component.listening).toBe(false);
    await vi.waitFor(() => expect(mocks.recognizers).toHaveLength(1));
    const recognition = mocks.recognizers[0];
    recognition.sessionStarted();
    expect(component.listening).toBe(true);
    recognition.recognized(null, { result: { text: 'Tell me what happened', reason: 1 } });
    expect(component.input).toBe('Tell me what happened');
    expect(chat.messages).toEqual([]);
    const text = edited ? 'Tell me what happened next.' : 'Tell me what happened';
    if (edited) {
      component.onInputChange(text);
      expect(recognition.close).toHaveBeenCalledOnce();
      recognition.recognized(null, { result: { text: 'Do not append this', reason: 1 } });
    }
    expect(chat.input).toBe(text);
    vi.mocked(api).mockResolvedValueOnce({ avatar: 'I can explain.', avatarMessageId: 12 });
    component.onSubmit();
    await response;
    expect(recognition.close).toHaveBeenCalledOnce();
    recognition.recognized(null, { result: { text: 'Do not repopulate the draft', reason: 1 } });
    expect(component.input).toBe(text);
    expect(chat.input).toBe('');
    expect(api).toHaveBeenLastCalledWith('/sessions/call/turns', {
      method: 'POST',
      body: expect.any(String),
    });
    const turnRequest = vi.mocked(api).mock.calls.find(([path]) => path === '/sessions/call/turns');
    expect(JSON.parse(String(turnRequest?.[1]?.body))).toMatchObject({
      message: text, caseId: 'case', caseLifecycleRole: 'witness',
    });
    expect(chat.messages).toEqual([
      expect.objectContaining({ role: 'trainee', text }),
      expect.objectContaining({ role: 'avatar', text: 'I can explain.', id: 12 }),
    ]);
    expect(chat.input).toBe('');
    expect(component.listening).toBe(false);
  });

  it('renews recognition tokens before expiry and stops on renewal failure', async () => {
    vi.useFakeTimers();
    const service = new SpeechToTextService(zone, new AzureSpeechService());
    const error = vi.fn();
    service.start('', vi.fn(), error, vi.fn());
    await vi.waitFor(() => expect(mocks.recognizers).toHaveLength(1));
    vi.mocked(api).mockResolvedValue({ token: 'renewed', endpoint: 'wss://fixture.cognitiveservices.azure.com' });
    await vi.advanceTimersByTimeAsync(8 * 60 * 1000);
    await vi.waitFor(() => expect(mocks.recognizers[0].authorizationToken).toBe('renewed'));
    vi.mocked(api).mockRejectedValue(new Error('Speech authorization failed.'));
    await vi.advanceTimersByTimeAsync(8 * 60 * 1000);
    expect(error).toHaveBeenCalledWith('Speech authorization failed.');
    expect(service.listening).toBe(false);
  });

  it('does not open a microphone if capture is stopped while authorization is pending', async () => {
    let resolve!: (value: Record<string, unknown>) => void;
    vi.mocked(api).mockReturnValue(new Promise((done) => { resolve = done; }));
    const service = new SpeechToTextService(zone, new AzureSpeechService());
    service.start('', vi.fn(), vi.fn(), vi.fn());
    service.stop();
    resolve({ token: 'late-token', endpoint: 'wss://fixture.cognitiveservices.azure.com' });
    await new Promise((done) => setTimeout(done, 0));
    expect(mocks.recognizers).toHaveLength(0);
    expect(service.listening).toBe(false);
  });

  it('surfaces recognition cancellation and authorization errors', async () => {
    const service = new SpeechToTextService(zone, new AzureSpeechService());
    const error = vi.fn();
    service.start('', vi.fn(), error, vi.fn());
    await vi.waitFor(() => expect(mocks.recognizers).toHaveLength(1));
    mocks.recognizers[0].canceled(null, { reason: 1 });
    expect(error).toHaveBeenCalledWith(expect.stringContaining('microphone permission'));
    vi.mocked(api).mockRejectedValue(new Error('Speech is unavailable.'));
    service.start('', vi.fn(), error, vi.fn());
    await vi.waitFor(() => expect(error).toHaveBeenCalledWith('Speech is unavailable.'));
  });

});
