import { Routes } from '@angular/router';
import { authGuard } from './core/auth/auth.guard';
import { chatSessionGuard } from './core/chat/chat-session.guard';
import { ChatPageComponent } from './chat/chat-page.component';
import { ErrorPageComponent } from './error-page/error-page.component';
import { HomePageComponent } from './home/home-page.component';
import { LoginPageComponent } from './login-page/login-page.component';
import { BlankTrainingPageComponent } from './scenario/blank-training-page.component';
import { CreateNewPageComponent } from './scenario/create-new/create-new-page.component';
import { ReviewPageComponent } from './review/review-page.component';

export const routes: Routes = [
  { path: '', redirectTo: 'home', pathMatch: 'full' },
  { path: 'login', component: LoginPageComponent },
  { path: 'error', component: ErrorPageComponent },
  { path: 'home', component: HomePageComponent, canActivate: [authGuard] },
  { path: 'scenario', component: BlankTrainingPageComponent, canActivate: [authGuard] },
  { path: 'scenario/new', redirectTo: 'scenario/new/kpa-focus', pathMatch: 'full' },
  { path: 'scenario/new/:step', component: CreateNewPageComponent, canActivate: [authGuard] },
  { path: 'scenario/existing', redirectTo: 'scenario/existing/source', pathMatch: 'full' },
  { path: 'scenario/existing/:step', component: CreateNewPageComponent, data: { creationMode: 'existing' }, canActivate: [authGuard] },
  { path: 'scenario/existing/:id/:step', component: BlankTrainingPageComponent, canActivate: [authGuard] },
  { path: 'chat/:scenarioId', component: ChatPageComponent, canActivate: [authGuard, chatSessionGuard] },
  { path: 'review/:reportId', component: ReviewPageComponent, canActivate: [authGuard] },
  { path: '**', redirectTo: 'home' },
];
