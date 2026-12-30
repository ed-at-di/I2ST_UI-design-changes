import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export interface RubricOption {
  id: number;
  name: string;
}

export interface KpaOption {
  key: string;
  id: number;
  ratingSystemId: number;
  title: string;
  description: string;
}

export interface KpaBehavior {
  id: string;
  title: string;
  description: string;
  rateAnchors?: Array<{ rate: number; description: string }>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function positiveId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function title(value: Record<string, unknown>): string {
  if (typeof value['title'] !== 'string' || !value['title'].trim()) {
    throw new Error('IMITATE returned an invalid rubric catalog. Please retry.');
  }
  return value['title'].trim();
}

@Injectable({ providedIn: 'root' })
export class KpaCatalogService {
  constructor(private readonly http: HttpClient) {}

  async rubrics(): Promise<RubricOption[]> {
    const response = await this.get('/imitate-api/get-rating-systems-lookup', new HttpParams().set('active', 'true'));
    if (!Array.isArray(response)) {
      throw new Error('IMITATE returned an invalid rubric catalog. Please retry.');
    }
    const rubrics = new Map<number, RubricOption>();
    for (const row of response) {
      if (!isRecord(row) || !positiveId(row['id']) || typeof row['name'] !== 'string' || !row['name'].trim()) {
        throw new Error('IMITATE returned an invalid rubric catalog. Please retry.');
      }
      rubrics.set(row['id'], { id: row['id'], name: row['name'].trim() });
    }
    return [...rubrics.values()];
  }

  async list(): Promise<KpaOption[]> {
    const response = await this.get('/imitate-api/kpa-lookup', new HttpParams()
      .set('length', '0').set('start', '0').set('isActive', 'true'));
    if (!isRecord(response) || !Array.isArray(response['data'])) {
      throw new Error('IMITATE returned an invalid rubric catalog. Please retry.');
    }
    const options = new Map<string, KpaOption>();
    for (const row of response['data']) {
      if (!isRecord(row) || !positiveId(row['id']) || !positiveId(row['rating_system_id'])) {
        throw new Error('IMITATE returned an invalid rubric catalog. Please retry.');
      }
      const option: KpaOption = {
        key: `${row['rating_system_id']}:${row['id']}`,
        id: row['id'], ratingSystemId: row['rating_system_id'], title: title(row),
        description: typeof row['description'] === 'string' ? row['description'] : '',
      };
      options.set(option.key, option);
    }
    return [...options.values()];
  }

  async behaviors(kpa: KpaOption): Promise<KpaBehavior[]> {
    const response = await this.get('/imitate-api/behavior-lookup', new HttpParams()
      .set('rating_system_id', kpa.ratingSystemId).set('kpa_id', kpa.id));
    if (!Array.isArray(response)) {
      throw new Error('IMITATE returned invalid rubric behaviors. Please retry.');
    }
    const behaviors = new Map<string, KpaBehavior>();
    for (const row of response) {
      if (!isRecord(row) || !positiveId(row['id'])
        || row['kpa_id'] !== kpa.id || row['rating_system_id'] !== kpa.ratingSystemId) {
        throw new Error('IMITATE returned invalid rubric behaviors. Please retry.');
      }
      const id = String(row['id']);
      const anchors = row['rate_anchors'];
      if (anchors != null && (!Array.isArray(anchors) || anchors.some(anchor => !isRecord(anchor)
        || typeof anchor['rate'] !== 'number' || !Number.isFinite(anchor['rate']) || typeof anchor['description'] !== 'string'))) {
        throw new Error('IMITATE returned invalid rubric rating anchors. Please retry.');
      }
      behaviors.set(id, {
        id, title: title(row), description: typeof row['description'] === 'string' ? row['description'] : '',
        ...(Array.isArray(anchors) ? { rateAnchors: anchors.map(anchor => ({ rate: anchor['rate'], description: anchor['description'] })) } : {}),
      });
    }
    return [...behaviors.values()];
  }

  private async get(url: string, params: HttpParams): Promise<unknown> {
    try {
      return await firstValueFrom(this.http.get<unknown>(url, { params, withCredentials: true }));
    } catch (error) {
      if (!(error instanceof HttpErrorResponse)) throw error;
      if (error.status === 401) throw new Error('Your IMITATE session has expired. Sign in again to load rubrics.');
      if (error.status === 403) throw new Error('Your account does not have access to this IMITATE rubric catalog.');
      throw new Error(`Unable to load the IMITATE rubric catalog${error.status ? ` (HTTP ${error.status})` : ''}. Please retry.`);
    }
  }
}
