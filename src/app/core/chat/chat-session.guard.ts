import { inject } from '@angular/core';
import { ActivatedRouteSnapshot, CanActivateFn, Router } from '@angular/router';

import { ChatSessionService } from './chat-session.service';

export const chatSessionGuard: CanActivateFn = async (route: ActivatedRouteSnapshot) => {
  const chatSession = inject(ChatSessionService);
  const router = inject(Router);
  const scenarioId = route.paramMap.get('scenarioId') || '';
  return await chatSession.restoreSessionForScenario(scenarioId) ? true : router.parseUrl('/scenario/new/1');
};
