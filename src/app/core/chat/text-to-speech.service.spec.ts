import '@angular/compiler';
import { NgZone } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { readSpeechAudioPayload, TextToSpeechService } from './text-to-speech.service';
import { AuthService } from '../auth/auth.service';

vi.mock('../api', () => ({ api: vi.fn() }));
const payload = { audioURL: 'https://fixture.blob.core.windows.net/audio/test.mp3?sig=temporary', gender: 'male', voice: 'en-US-BrandonNeural' };
const message = { id: 17, role: 'avatar' as const, text: 'Hello' };
const zone = { run: (callback: () => unknown) => callback() } as NgZone;

describe('hosted speech playback', () => {
  let players: Array<{
    onended: (() => void) | null; onerror: (() => void) | null;
    play: ReturnType<typeof vi.fn>; pause: ReturnType<typeof vi.fn>;
    removeAttribute: ReturnType<typeof vi.fn>; load: ReturnType<typeof vi.fn>;
  }>;
  beforeEach(() => {
    vi.clearAllMocks();
    players = [];
    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', { getItem: vi.fn(), setItem: vi.fn() });
    vi.stubGlobal('Audio', vi.fn().mockImplementation(() => {
      const player = { onended: null, onerror: null, play: vi.fn().mockResolvedValue(undefined),
        pause: vi.fn(), removeAttribute: vi.fn(), load: vi.fn() };
      players.push(player);
      return player;
    }));
    vi.mocked(api).mockResolvedValue(payload);
  });
  afterEach(() => vi.unstubAllGlobals());
  function service(): TextToSpeechService {
    const speech = new TextToSpeechService(zone);
    speech.setEnabled(true);
    return speech;
  }
  it('requests saved message audio, exposes transient JSON and stops actual playback', async () => {
    const speech = service();
    speech.speak(message, 'call');
    await vi.waitFor(() => expect(players).toHaveLength(1));
    expect(api).toHaveBeenCalledWith('/sessions/call/speech', expect.objectContaining({
      method: 'POST', body: '{"messageId":17}',
    }));
    expect(Audio).toHaveBeenCalledWith(payload.audioURL);
    expect(speech.handoff).toEqual(payload);
    players[0].onended?.();
    expect(speech.speaking).toBe(false);
    expect(speech.handoff).toBeNull();
    expect(players[0].pause).toHaveBeenCalledOnce();
    expect(localStorage.setItem).toHaveBeenCalledWith('imitate.chatTtsEnabled', 'true');
  });
  it('rejects unsaved messages and never sends arbitrary text or voice', () => {
    const speech = service();
    speech.speak({ role: 'avatar', text: 'Unsaved' }, 'call');
    expect(speech.error).toContain('saved');
    expect(api).not.toHaveBeenCalled();
  });
  it('lets Unity acquire text audio for the active call without browser playback or enabling TTS', async () => {
    const speech = new TextToSpeechService(zone);
    let sessionId = 'call/one';
    const remove = speech.installUnityBridge(() => sessionId);
    const bridge = window.i2stSpeech!;
    expect(await bridge.request(' A < B & C ')).toEqual(payload);
    expect(api).toHaveBeenLastCalledWith('/sessions/call%2Fone/speech/text', expect.objectContaining({
      method: 'POST', body: '{"text":" A < B & C ","emotion":"default"}',
    }));
    sessionId = 'call-two';
    await bridge.request('Next call');
    expect(api).toHaveBeenLastCalledWith('/sessions/call-two/speech/text', expect.any(Object));
    expect(players).toHaveLength(0);
    expect(speech.enabled).toBe(false);
    expect(speech.handoff).toBeNull();
    remove();
    expect(window.i2stSpeech).toBeUndefined();
    await expect(bridge.request('After teardown')).rejects.toThrow('no longer available');
  });
  it.each(['joy', 'anger', 'default', 'unknown'])('forwards emotion %s without choosing a voice or starting playback', async emotion => {
    const speech = new TextToSpeechService(zone);
    const remove = speech.installUnityBridge(() => 'call');
    await expect(window.i2stSpeech!.request('Hello', emotion)).resolves.toEqual(payload);
    expect(api).toHaveBeenCalledWith('/sessions/call/speech/text', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ text: 'Hello', emotion }),
    }));
    expect(players).toHaveLength(0);
    expect(speech.enabled).toBe(false);
    remove();
  });
  it('rejects missing calls and invalid Unity text without making a request', async () => {
    const speech = service();
    let sessionId: string | undefined;
    const remove = speech.installUnityBridge(() => sessionId);
    await expect(window.i2stSpeech!.request('Hello')).rejects.toThrow('active call');
    sessionId = 'call';
    for (const text of ['', ' \t\n', 'a'.repeat(5001)]) {
      await expect(window.i2stSpeech!.request(text)).rejects.toThrow('5000');
    }
    expect(api).not.toHaveBeenCalled();
    await expect(window.i2stSpeech!.request('a'.repeat(5000))).resolves.toEqual(payload);
    await expect(window.i2stSpeech!.request('\u{1F600}'.repeat(5000))).resolves.toEqual(payload);
    remove();
  });
  it.each(['stop', 'switch', 'logout', 'teardown', 'replace'])(
    'rejects late Unity audio after %s', async action => {
      const auth = new AuthService({} as HttpClient);
      const speech = new TextToSpeechService(zone, auth);
      let sessionId = 'old';
      const remove = speech.installUnityBridge(() => sessionId);
      let resolve!: (value: typeof payload) => void;
      vi.mocked(api).mockReturnValueOnce(new Promise(done => { resolve = done; }));
      const pending = window.i2stSpeech!.request('Hello');
      const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
      const signal = vi.mocked(api).mock.calls[0][1]?.signal;
      if (action === 'switch') sessionId = 'new';
      else if (action === 'logout') auth.sessionEnded.next();
      else if (action === 'teardown') remove();
      else if (action === 'replace') await window.i2stSpeech!.request('New text');
      else speech.stop();
      if (action !== 'switch') expect(signal?.aborted).toBe(true);
      resolve(payload);
      await rejected;
      expect(players).toHaveLength(0);
      remove();
    },
  );
  it('rejects Unity API failures and invalid audio rather than returning a successful handoff', async () => {
    const remove = service().installUnityBridge(() => 'call');
    vi.mocked(api).mockRejectedValueOnce(new Error('Speech is busy.'));
    await expect(window.i2stSpeech!.request('Hello')).rejects.toThrow('Speech is busy.');
    vi.mocked(api).mockResolvedValueOnce({ ...payload, audioURL: 'http://insecure.test/a.mp3' });
    await expect(window.i2stSpeech!.request('Hello')).rejects.toThrow('invalid audio URL');
    expect(players).toHaveLength(0);
    remove();
  });
  it('cancels pending requests and suppresses audio from a previous call', async () => {
    let resolve!: (value: typeof payload) => void;
    vi.mocked(api).mockReturnValue(new Promise(done => { resolve = done; }));
    const speech = service();
    speech.speak(message, 'old');
    const signal = vi.mocked(api).mock.calls[0][1]?.signal;
    speech.stop();
    expect(signal?.aborted).toBe(true);
    resolve(payload);
    await Promise.resolve();
    expect(players).toHaveLength(0);
    expect(speech.handoff).toBeNull();
  });
  it('refreshes download once and surfaces a repeated failure', async () => {
    const speech = service();
    speech.speak(message, 'call');
    await vi.waitFor(() => expect(players).toHaveLength(1));
    players[0].onerror?.();
    await vi.waitFor(() => expect(players).toHaveLength(2));
    players[1].onerror?.();
    expect(api).toHaveBeenCalledTimes(2);
    expect(speech.error).toContain('could not be downloaded');
    expect(speech.speaking).toBe(false);
  });
  it('surfaces API errors without substituting a voice', async () => {
    vi.mocked(api).mockRejectedValue(new Error('Assigned voice unavailable'));
    const speech = service();
    speech.speak(message, 'call');
    await vi.waitFor(() => expect(speech.error).toBe('Assigned voice unavailable'));
    expect(players).toHaveLength(0);
  });
  it('invalidates audio immediately when logout starts', async () => {
    const auth = new AuthService({} as HttpClient);
    const speech = new TextToSpeechService(zone, auth);
    speech.setEnabled(true);
    speech.speak(message, 'call');
    await vi.waitFor(() => expect(players).toHaveLength(1));
    auth.sessionEnded.next();
    expect(speech.handoff).toBeNull();
    expect(players[0].pause).toHaveBeenCalledOnce();
    expect(speech.speaking).toBe(false);
  });
  it('acquires a fresh URL for replay and disable cancels pending playback', async () => {
    const speech = service();
    speech.speak(message, 'call');
    await vi.waitFor(() => expect(players).toHaveLength(1));
    speech.speak(message, 'call');
    speech.setEnabled(false);
    await Promise.resolve();
    expect(api).toHaveBeenCalledTimes(2);
    expect(players).toHaveLength(1);
    expect(speech.handoff).toBeNull();
  });
  it('reports autoplay blocking and preserves replay controls', async () => {
    const speech = service();
    speech.speak(message, 'call');
    await vi.waitFor(() => expect(players).toHaveLength(1));
    speech.stop();
    vi.mocked(Audio).mockImplementationOnce(() => {
      const player = players[0];
      player.play.mockRejectedValue(new DOMException('blocked', 'NotAllowedError'));
      return player as unknown as HTMLAudioElement;
    });
    speech.speak(message, 'call');
    await vi.waitFor(() => expect(speech.error).toContain('blocked automatic speech'));
  });
  it.each([
    { ...payload, gender: 'Male' }, { ...payload, audioURL: 'http://example.test/a.mp3' },
    { ...payload, extra: true }, { ...payload, voice: '' },
  ])('rejects malformed or insecure handoff payloads', value => {
    expect(() => readSpeechAudioPayload(value)).toThrow();
  });
});
