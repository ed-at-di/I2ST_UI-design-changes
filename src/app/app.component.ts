import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { ArrowLeft, Check, LucideAngularModule, Moon, Sun } from 'lucide-angular';
import { filter } from 'rxjs';
import { EXISTING_WIZARD_STEPS, WIZARD_STEPS } from './scenario/create-new/create-new.options';
import { ScenarioDraftService } from './scenario/create-new/scenario-draft.service';


const DOD_BANNER_ACKNOWLEDGED_KEY = 'i2st.dod-banner.acknowledged';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, LucideAngularModule],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class AppComponent implements OnInit {
  readonly themeIcons = { Moon, Sun, Check, ArrowLeft };
  wizardSteps = WIZARD_STEPS;
  private wizardRouteBase = '/scenario/new';
  wizardStep = -1;
  wizardVisitedSteps = new Set<number>();
  private progress: { mode: 'new' | 'existing'; visitedSteps: number[] } | null = null;
  showBanner = false;
  theme: 'light' | 'dark' = (window.localStorage.getItem('i2st-theme') as 'light' | 'dark') || 'light';
  // The public, fictional Pages demo never connects to a government system.
  showDodBanner = !(typeof document !== 'undefined' && document.documentElement?.dataset?.['designPreview'] === 'true'
    && document.baseURI?.includes('/I2ST_UI-design-changes/')) && !this.hasAcknowledgedDodBanner();

  constructor(
    private readonly router: Router,
    private readonly drafts: ScenarioDraftService,
  ) {}

  ngOnInit(): void {
    this.applyTheme();
    this.updateBannerVisibility(this.router.url);
    this.drafts.progress.subscribe(progress => {
      this.progress = progress;
      this.updateBannerVisibility(this.router.url);
    });
    this.router.events.pipe(filter((event) => event instanceof NavigationEnd)).subscribe((event) => {
      this.updateBannerVisibility((event as NavigationEnd).urlAfterRedirects);
    });
  }

  toggleTheme(): void {
    this.theme = this.theme === 'dark' ? 'light' : 'dark';
    this.applyTheme();
  }

  async onGoHome(): Promise<void> {
    await this.router.navigateByUrl('/home');
  }

  acknowledgeBanner(): void {
    sessionStorage.setItem(DOD_BANNER_ACKNOWLEDGED_KEY, 'true');
    this.showDodBanner = false;
  }
  private updateBannerVisibility(url: string): void {
    this.showBanner = !url.startsWith('/login') && !url.startsWith('/error');
    const path = url.split(/[?#]/)[0];
    const existing = /^\/scenario\/existing\/[^/]+$/.test(path);
    this.wizardSteps = existing ? EXISTING_WIZARD_STEPS : WIZARD_STEPS;
    this.wizardRouteBase = existing ? '/scenario/existing' : '/scenario/new';
    this.wizardStep = existing || path.startsWith('/scenario/new/') ? this.wizardSteps.findIndex(step => path.endsWith('/' + step.key)) : -1;
    this.wizardVisitedSteps = new Set(this.progress?.mode === (existing ? 'existing' : 'new')
      ? this.progress.visitedSteps.map(step => step - (existing ? 0 : 1))
      : Array.from({ length: this.wizardStep + 1 }, (_, index) => index));
  }

  goToWizardStep(index: number): void {
    if (index >= 0 && index !== this.wizardStep && this.wizardVisitedSteps.has(index)) {
      void this.router.navigateByUrl(`${this.wizardRouteBase}/${this.wizardSteps[index].key}`);
    }
  }

  private hasAcknowledgedDodBanner(): boolean {
    return sessionStorage.getItem(DOD_BANNER_ACKNOWLEDGED_KEY) === 'true';
  }

  private applyTheme(): void {
    document.documentElement.dataset['theme'] = this.theme;
    window.localStorage.setItem('i2st-theme', this.theme);
  }
}
