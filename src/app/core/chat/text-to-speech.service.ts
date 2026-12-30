import { Injectable, NgZone, Optional } from '@angular/core';
import { api } from '../api';
import type { ChatMessage, SpeechAudioPayload } from '../models';
import { AuthService } from '../auth/auth.service';

const ENABLED_KEY = 'imitate.chatTtsEnabled';

declare global {
  interface Window {
    i2stSpeech?: { request(text: string, emotion?: string): Promise<SpeechAudioPayload> };
  }
}

function readEnabled(): boolean {
  try {
    return localStorage.getItem(ENABLED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function readSpeechAudioPayload(value: unknown): SpeechAudioPayload {
  if (!value || typeof value !== 'object') throw new Error('Speech returned an invalid audio response.');
  const data = value as Record<string, unknown>;
  if (typeof data['audioURL'] !== 'string' || typeof data['voice'] !== 'string'
    || !data['voice'].startsWith('en-US-') || !['male', 'female'].includes(String(data['gender']))
    || Object.keys(data).sort().join(',') !== 'audioURL,gender,voice') {
    throw new Error('Speech returned an invalid audio response.');
  }
  const url = new URL(data['audioURL']);
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('Speech returned an invalid audio URL.');
  }
  return { audioURL: url.href, gender: data['gender'] as 'male' | 'female', voice: data['voice'] };
}

@Injectable({ providedIn: 'root' })
export class TextToSpeechService {
  readonly supported = typeof window !== 'undefined' && typeof Audio !== 'undefined';
  enabled = readEnabled();
  speaking = false;
  error = '';
  handoff: SpeechAudioPayload | null = null;

  private player?: HTMLAudioElement;
  private request?: AbortController;
  private generation = 0;

  constructor(private readonly zone: NgZone, @Optional() auth: AuthService | null = null) {
    auth?.sessionEnded.subscribe(() => this.stop());
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    try {
      localStorage.setItem(ENABLED_KEY, String(enabled));
    } catch {
      // Playback works even when preference storage is disabled.
    }
    if (!enabled) this.stop();
  }

  toggleEnabled(): void {
    this.setEnabled(!this.enabled);
  }

  installUnityBridge(sessionId: () => string | undefined): () => void {
    let installed = true;
    const bridge = {
      request: async (text: string, emotion = 'default'): Promise<SpeechAudioPayload> => {
        if (!installed || window.i2stSpeech !== bridge) throw new Error('The speech bridge is no longer available.');
        const id = sessionId();
        if (!id) throw new Error('Speech requires an active call.');
        if (typeof text !== 'string' || !text.trim() || Array.from(text).length > 5000) {
          throw new Error('Speech requires 1 to 5000 characters.');
        }
        this.stop();
        const request = new AbortController();
        this.request = request;
        const generation = this.generation;
        try {
          const response = await api(`/sessions/${encodeURIComponent(id)}/speech/text`, {
            method: 'POST', body: JSON.stringify({ text, emotion }), signal: request.signal,
          });
          if (request.signal.aborted || generation !== this.generation || sessionId() !== id || !installed) {
            throw new DOMException('Speech request was cancelled.', 'AbortError');
          }
          return readSpeechAudioPayload(response);
        } finally {
          if (this.request === request) this.request = undefined;
        }
      },
    };
    window.i2stSpeech = bridge;
    return () => {
      installed = false;
      if (window.i2stSpeech === bridge) {
        delete window.i2stSpeech;
        this.stop();
      }
    };
  }

  speak(message: ChatMessage, sessionId?: string): void {
    if (!this.enabled || !this.supported || !message.text.trim()) return;
    this.stop();
    this.error = '';
    if (!sessionId || !Number.isSafeInteger(message.id) || !message.id || message.id < 0 || message.role !== 'avatar') {
      this.error = 'Speech is unavailable until this avatar message is saved. Refresh the transcript and retry.';
      return;
    }
    this.speaking = true;
    const request = new AbortController();
    this.request = request;
    void this.begin(sessionId, message.id, this.generation, request);
  }

  stop(): void {
    this.generation += 1;
    this.request?.abort();
    this.request = undefined;
    const player = this.player;
    this.player = undefined;
    if (player) {
      player.onended = null;
      player.onerror = null;
      player.pause();
      player.removeAttribute('src');
      player.load();
    }
    this.handoff = null;
    this.speaking = false;
  }

  private async begin(sessionId: string, messageId: number, generation: number, request: AbortController): Promise<void> {
    const active = () => generation === this.generation;
    const fail = (message: string) => this.zone.run(() => {
      if (!active()) return;
      this.stop();
      this.error = message;
    });
    const acquire = async (retried: boolean): Promise<void> => {
      const response = await api(`/sessions/${encodeURIComponent(sessionId)}/speech`, {
        method: 'POST', body: JSON.stringify({ messageId }), signal: request.signal,
      });
      if (!active()) return;
      const payload = readSpeechAudioPayload(response);
      this.handoff = payload;
      const player = new Audio(payload.audioURL);
      this.player = player;
      player.onended = () => this.zone.run(() => { if (active()) this.stop(); });
      const downloadFailed = () => {
        if (!active() || this.player !== player) return;
        this.player = undefined;
        this.handoff = null;
        player.onerror = null;
        player.onended = null;
        player.pause();
        player.removeAttribute('src');
        player.load();
        if (retried) {
          fail('Speech audio could not be downloaded. Please retry; text chat is still available.');
        } else {
          void acquire(true).catch(() => fail('Speech audio could not be refreshed. Please retry.'));
        }
      };
      player.onerror = downloadFailed;
      try {
        await player.play();
      } catch (error: unknown) {
        if (!active() || this.player !== player) return;
        if (error instanceof DOMException && error.name === 'NotSupportedError') {
          downloadFailed();
          return;
        }
        fail(error instanceof DOMException && error.name === 'NotAllowedError'
          ? 'Your browser blocked automatic speech. Select Replay to start playback.'
          : 'Speech playback could not start. Please select Replay to try again.');
      }
    };
    try {
      await acquire(false);
    } catch (error: unknown) {
      fail(error instanceof Error ? error.message : 'Speech is unavailable. Please try again.');
    }
  }
}
