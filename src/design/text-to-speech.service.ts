import { Injectable } from '@angular/core';
import type { ChatMessage } from '../app/core/models';

@Injectable({ providedIn: 'root' })
export class TextToSpeechService {
  readonly supported = true;
  enabled = false;
  speaking = false;
  error = '';
  private timer?: ReturnType<typeof setTimeout>;
  private utterance?: SpeechSynthesisUtterance;

  installUnityBridge(_session: () => string | undefined) { return () => this.stop(); }
  toggleEnabled(): void { this.setEnabled(!this.enabled); }
  setEnabled(value: boolean): void { this.enabled = value; if (!value) this.stop(); }
  speak(message: ChatMessage, _session?: string): void {
    if (!this.enabled || !message.text) return;
    this.stop();
    this.speaking = true;
    const voice = window.speechSynthesis?.getVoices().find(v => v.localService && v.lang.startsWith('en'));
    this.timer = setTimeout(() => this.stop(), voice ? 20000 : 2400);
    if (!voice) return; // Simulate the playback state on devices without an offline voice.
    const audio = new SpeechSynthesisUtterance(message.text);
    this.utterance = audio;
    audio.voice = voice;
    audio.onend = audio.onerror = () => {
      if (this.utterance === audio) { this.utterance = undefined; this.stop(); }
    };
    window.speechSynthesis.speak(audio);
  }
  stop(): void {
    clearTimeout(this.timer);
    if (this.utterance) { this.utterance = undefined; window.speechSynthesis.cancel(); }
    this.speaking = false;
  }
}
