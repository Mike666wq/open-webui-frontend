import { apiRequest } from './client';
import type { RecycleBinEntry } from './types';

export interface ResourcesOverview {
  counts?: Record<string, number>;
  notes?: number;
  knowledge?: number;
  files?: number;
  total_bytes?: number;
  recycled_count?: number;
  recycled_bytes?: number;
  failed_tasks?: number;
}

export async function getResourcesOverview(): Promise<ResourcesOverview> {
  return apiRequest<ResourcesOverview>('/api/v1/resources/overview');
}

export async function listRecycleBin(type?: string): Promise<RecycleBinEntry[]> {
  const qs = type && type !== 'all' ? `?type=${encodeURIComponent(type)}` : '';
  const res = await apiRequest<{ items?: RecycleBinEntry[] } | RecycleBinEntry[]>(`/api/v1/resources/recycle-bin${qs}`);
  return Array.isArray(res) ? res : res.items || [];
}

export async function restoreFromRecycleBin(items: Array<{ type: string; id: string }>): Promise<unknown> {
  return apiRequest('/api/v1/resources/restore', {
    method: 'POST',
    body: { items },
  });
}

export async function purgeExpiredRecycleBin(): Promise<unknown> {
  return apiRequest('/api/v1/resources/recycle-bin/purge-expired', {
    method: 'POST',
  });
}

export async function getResourceRules(): Promise<Record<string, unknown>> {
  return apiRequest<Record<string, unknown>>('/api/v1/resources/rules');
}

export async function updateResourceRules(rules: Record<string, unknown>): Promise<Record<string, unknown>> {
  return apiRequest<Record<string, unknown>>('/api/v1/resources/rules', {
    method: 'PUT',
    body: rules,
  });
}
