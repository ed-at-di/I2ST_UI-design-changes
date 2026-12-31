import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class SpeechToTextService {
  readonly simulated = true;
  readonly supported = true;
  stopping = false;
  private complete?: () => void;
  private timer?: ReturnType<typeof setTimeout>;

  start(initial: string, transcript: (text: string) => void, _error: (text: string) => void,
        stopped: () => void, started: () => void): boolean {
    this.stop();
    this.complete = () => {
      this.stop();
      transcript((initial + ' Can you walk me through what happened next?').trim());
      stopped();
    };
    started();
    this.timer = setTimeout(() => this.finish(), 1400);
    return true;
  }
  finish(): void { this.complete?.(); }
  stop(): void { clearTimeout(this.timer); this.complete = undefined; }
}
