import { apiRequest } from './client';
import type { SearchResultItem } from './types';

export interface SearchResponse {
  items: SearchResultItem[];
  has_more: boolean;
  kinds?: string[];
}

export async function searchWorkspace(
  query: string,
  options: { kind?: string; page?: number } = {},
): Promise<SearchResponse> {
  const params = new URLSearchParams();
  params.set('query', query);
  if (options.kind && options.kind !== 'all') params.set('kind', options.kind);
  if (options.page) params.set('page', String(options.page));
  return apiRequest<SearchResponse>(`/api/v1/search?${params.toString()}`);
}
