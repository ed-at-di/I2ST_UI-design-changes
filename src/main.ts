import { ErrorHandler, importProvidersFrom } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter, withHashLocation } from '@angular/router';
import {
  ArrowLeft,
  CircleAlert,
  Clock3,
  FileSpreadsheet,
  Info,
  LucideAngularModule,
  Play,
  RefreshCcw,
  RotateCcw,
  Send,
} from 'lucide-angular';
import { AppComponent } from './app/app.component';
import { routes } from './app/app.routes';
import { AppErrorHandler } from './app/core/app-error-handler';

bootstrapApplication(AppComponent, {
  providers: [
    provideRouter(routes, ...(document.baseURI.includes('/I2ST_UI-design-changes/') ? [withHashLocation()] : [])),
    provideHttpClient(withFetch()),
    { provide: ErrorHandler, useClass: AppErrorHandler },
    importProvidersFrom(
      LucideAngularModule.pick({
        ArrowLeft,
        CircleAlert,
        Clock3,
        FileSpreadsheet,
        Info,
        Play,
        RefreshCcw,
        RotateCcw,
        Send,
      })
    ),
  ],
}).catch((err) => console.error(err));
