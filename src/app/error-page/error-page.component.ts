import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { CircleAlert, Home, LucideAngularModule, RotateCcw } from 'lucide-angular';

import { ErrorStateService } from '../core/error-state.service';

@Component({
  selector: 'app-error-page',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  templateUrl: './error-page.component.html',
  styleUrl: './error-page.component.css',
})
export class ErrorPageComponent {
  readonly icons = { CircleAlert, Home, RotateCcw };

  constructor(private readonly errorState: ErrorStateService, private readonly router: Router) {}

  get errorMessage(): string {
    return this.errorState.message;
  }

  async goHome(): Promise<void> {
    await this.router.navigateByUrl('/home');
  }

  reload(): void {
    window.location.reload();
  }
}