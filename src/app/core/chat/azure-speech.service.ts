import { Injectable } from '@angular/core';
import { api } from '../api';

type SpeechSdk = typeof import('microsoft-cognitiveservices-speech-sdk');
type SpeechWindow = Window & { SpeechSDK?: SpeechSdk };

@Injectable({ providedIn: 'root' })
export class AzureSpeechService {
  private sdkPromise?: Promise<SpeechSdk>;

  async configuration() {
    const [sdk, credentials] = await Promise.all([
      this.loadSdk(),
      api('/speech/token', { method: 'POST' }),
    ]);
    if (typeof credentials['token'] !== 'string' || !credentials['token']
      || typeof credentials['endpoint'] !== 'string' || !credentials['endpoint']) {
      throw new Error('The speech service did not return valid Azure Speech credentials.');
    }
    const config = sdk.SpeechConfig.fromEndpoint(new URL(credentials['endpoint']));
    config.authorizationToken = credentials['token'];
    config.speechRecognitionLanguage = navigator.language || 'en-US';
    return { sdk, config };
  }

  private loadSdk(): Promise<SpeechSdk> {
    const speechWindow = window as SpeechWindow;
    if (speechWindow.SpeechSDK) return Promise.resolve(speechWindow.SpeechSDK);
    if (!this.sdkPromise) {
      this.sdkPromise = new Promise<SpeechSdk>((resolve, reject) => {
        const script = document.createElement('script');
        script.src = '/azure-speech/microsoft.cognitiveservices.speech.sdk.bundle-min.js';
        script.async = true;
        script.onload = () => {
          if (speechWindow.SpeechSDK) resolve(speechWindow.SpeechSDK);
          else reject(new Error('The Azure Speech browser SDK did not initialize.'));
        };
        script.onerror = () => reject(new Error('The Azure Speech browser SDK could not be loaded. Please try again.'));
        document.head.appendChild(script);
      }).catch((error: unknown) => {
        this.sdkPromise = undefined;
        throw error;
      });
    }
    return this.sdkPromise;
  }
}
