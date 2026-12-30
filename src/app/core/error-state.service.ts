import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class ErrorStateService {
  private latestMessage = '';

  setError(error: unknown): void {
    this.latestMessage = this.extractMessage(error);
  }

  setMessage(message: string): void {
    this.latestMessage = message.trim();
  }

  get message(): string {
    return this.latestMessage || 'The application ran into an unexpected problem.';
  }

  private extractMessage(error: unknown): string {
    if (error instanceof Error) {
      return error.message || error.name;
    }

    if (typeof error === 'string') {
      return error;
    }

    if (error && typeof error === 'object') {
      const possibleError = error as { message?: unknown; reason?: unknown; rejection?: unknown; ngOriginalError?: unknown };
      for (const value of [possibleError.message, possibleError.reason, possibleError.rejection, possibleError.ngOriginalError]) {
        const message = this.extractNestedMessage(value);
        if (message) {
          return message;
        }
      }
    }

    return 'The application ran into an unexpected problem.';
  }

  private extractNestedMessage(value: unknown): string {
    if (value instanceof Error) {
      return value.message || value.name;
    }

    if (typeof value === 'string') {
      return value;
    }

    return '';
  }
}