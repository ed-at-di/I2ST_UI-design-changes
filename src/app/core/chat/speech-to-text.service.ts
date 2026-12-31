import { Injectable, NgZone } from '@angular/core';
import type { SpeechRecognizer } from 'microsoft-cognitiveservices-speech-sdk';
import { AzureSpeechService } from './azure-speech.service';

@Injectable({ providedIn: 'root' })
export class SpeechToTextService {
  readonly simulated = false;
  readonly supported = typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
  listening = false;
  starting = false;
  stopping = false;

  private recognition?: SpeechRecognizer;
  private generation = 0;
  private refreshTimer?: ReturnType<typeof setInterval>;
  private stopTimer?: ReturnType<typeof setTimeout>;
  private completeRecording?: (message?: string) => void;

  constructor(private readonly zone: NgZone, private readonly azure: AzureSpeechService) {}

  start(
    initialText: string,
    onTranscript: (value: string) => void,
    onError: (message: string) => void,
    onStopped: () => void,
    onStarted: () => void = () => {},
  ): boolean {
    if (!this.supported || this.listening || this.starting) return false;
    this.stop();
    const generation = this.generation;
    this.starting = true;
    void this.begin(generation, initialText, onTranscript, onError, onStopped, onStarted);
    return true;
  }

  stop(): void {
    this.generation += 1;
    clearInterval(this.refreshTimer);
    clearTimeout(this.stopTimer);
    this.refreshTimer = undefined;
    this.stopTimer = undefined;
    this.completeRecording = undefined;
    const recognition = this.recognition;
    this.recognition = undefined;
    this.listening = false;
    this.starting = false;
    this.stopping = false;
    recognition?.close();
  }

  finish(): void {
    if (this.stopping) return;
    const recognition = this.recognition;
    const complete = this.completeRecording;
    if (!recognition || !complete) return;
    this.stopping = true;
    this.stopTimer = setTimeout(() => complete(
      'Speech input could not finish. Review the available text, then retry the microphone or type your response.',
    ), 10_000);
    // Let Azure deliver the final phrase before releasing the microphone.
    recognition.stopContinuousRecognitionAsync(
      () => complete(),
      () => complete('Speech transcription could not finish. Review the available text or try the microphone again.'),
    );
  }

  private async begin(
    generation: number,
    initialText: string,
    onTranscript: (value: string) => void,
    onError: (message: string) => void,
    onStopped: () => void,
    onStarted: () => void,
  ): Promise<void> {
    const active = () => generation === this.generation;
    const finish = (message?: string) => this.zone.run(() => {
      if (!active()) return;
      this.stop();
      if (message) onError(message);
      onStopped();
    });
    try {
      const { sdk, config } = await this.azure.configuration();
      if (!active()) return;
      const audio = sdk.AudioConfig.fromDefaultMicrophoneInput();
      const recognition = new sdk.SpeechRecognizer(config, audio);
      this.recognition = recognition;
      this.completeRecording = finish;
      let transcript = initialText.trim();
      recognition.sessionStarted = () => this.zone.run(() => {
        if (!active()) return;
        this.starting = false;
        this.listening = true;
        onStarted();
      });
      recognition.recognizing = (_sender, event) => this.zone.run(() => {
        if (active()) onTranscript(`${transcript} ${event.result.text}`.trim());
      });
      recognition.recognized = (_sender, event) => this.zone.run(() => {
        if (!active()) return;
        if (event.result.reason === sdk.ResultReason.NoMatch) {
          finish('No speech could be recognized. Try the microphone again or type your response.');
          return;
        }
        if (event.result.reason !== sdk.ResultReason.RecognizedSpeech) return;
        transcript = `${transcript} ${event.result.text}`.trim();
        onTranscript(transcript);
      });
      recognition.canceled = (_sender, event) => finish(
        event.reason === sdk.CancellationReason.Error
          ? 'Azure speech recognition failed. Check microphone permission and the speech service connection, then try again.'
          : undefined,
      );
      recognition.sessionStopped = () => finish();
      this.refreshTimer = setInterval(() => {
        void this.azure.configuration().then(({ config: refreshed }) => {
          if (active()) recognition.authorizationToken = refreshed.authorizationToken;
        }).catch((error: unknown) => finish(
          error instanceof Error ? error.message : 'Azure Speech authorization could not be renewed.',
        ));
      }, 8 * 60 * 1000);
      recognition.startContinuousRecognitionAsync(undefined, () => finish(
        'Speech input could not start. Allow microphone access and check your speech service connection, then try again or type your response.',
      ));
    } catch (error: unknown) {
      finish(error instanceof Error ? error.message : 'Azure speech input could not start.');
    }
  }
}
