import { ErrorHandler, Injectable, NgZone } from '@angular/core';
import { Router } from '@angular/router';

import { ErrorStateService } from './error-state.service';

@Injectable({ providedIn: 'root' })
export class AppErrorHandler implements ErrorHandler {
  private navigatingToErrorPage = false;

  constructor(
    private readonly errorState: ErrorStateService,
    private readonly router: Router,
    private readonly zone: NgZone
  ) {}

  handleError(error: unknown): void {
    console.error(error);
    this.errorState.setError(error);

    if (this.navigatingToErrorPage || this.router.url.startsWith('/error')) {
      return;
    }

    this.navigatingToErrorPage = true;
    queueMicrotask(() => {
      this.zone.run(() => {
        void this.router.navigateByUrl('/error').finally(() => {
          this.navigatingToErrorPage = false;
        });
      });
    });
  }
}