import { Injectable } from '@angular/core';

import { api } from '../api';
import { AnyRecord } from '../models';

@Injectable({ providedIn: 'root' })
export class PolicyReviewService {
  async get(reportId: string): Promise<AnyRecord> {
    return api(`/reviews/${encodeURIComponent(reportId)}`);
  }
}
