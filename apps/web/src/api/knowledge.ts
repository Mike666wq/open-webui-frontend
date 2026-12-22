import { apiRequest, withAuthQuery } from './client';
import type {
  AccessGrantItem,
  KnowledgeBaseItem,
  KnowledgeDirectory,
  KnowledgeDocumentDetail,
  KnowledgeDocumentVersion,
  KnowledgeFileItem,
} from './types';

export interface KnowledgeListResponse {
  items: KnowledgeBaseItem[];
  total: number;
}

export interface KnowledgeFilesResponse {
  items: KnowledgeFileItem[];
  total: number;
  directories?: KnowledgeDirectory[];
}

export async function listKnowledgeBases(page = 1): Promise<KnowledgeListResponse> {
  return apiRequest<KnowledgeListResponse>(`/api/v1/knowledge/?page=${page}`);
}

export async function listAllKnowledgeBases(maxPages = 100): Promise<KnowledgeListResponse> {
  const first = await listKnowledgeBases(1);
  const firstItems = Array.isArray(first.items) ? first.items : [];
  const total = typeof first.total === 'number' ? first.total : firstItems.length;
  const pageSize = firstItems.length;

  const seen = new Set<string>();
  const items: KnowledgeBaseItem[] = [];
  for (const kb of firstItems) {
    if (!seen.has(kb.id)) {
      seen.add(kb.id);
      items.push(kb);
    }
  }

  if (pageSize > 0 && items.length < total) {
    const estimatedPages = Math.min(Math.ceil(total / pageSize), maxPages);
    let nextPage = 2;
    const batchSize = 4;

    while (nextPage <= estimatedPages && items.length < total) {
      const pages: number[] = [];
      for (let i = 0; i < batchSize && nextPage <= estimatedPages; i += 1, nextPage += 1) {
        pages.push(nextPage);
      }
      const results = await Promise.all(pages.map((p) => listKnowledgeBases(p)));
      let anyNonEmpty = false;
      for (const res of results) {
        const batch = Array.isArray(res.items) ? res.items : [];
        if (batch.length > 0) anyNonEmpty = true;
        for (const kb of batch) {
          if (!seen.has(kb.id)) {
            seen.add(kb.id);
            items.push(kb);
          }
        }
      }
      if (!anyNonEmpty) break;
    }

    while (nextPage <= maxPages && items.length < total) {
      const res = await listKnowledgeBases(nextPage);
      const batch = Array.isArray(res.items) ? res.items : [];
      if (batch.length === 0) break;
      let added = 0;
      for (const kb of batch) {
        if (!seen.has(kb.id)) {
          seen.add(kb.id);
          items.push(kb);
          added += 1;
        }
      }
      if (added === 0) break;
      nextPage += 1;
    }
  }

  return { items, total: Math.max(total, items.length) };
}

export async function getKnowledgeBase(knowledgeId: string): Promise<KnowledgeBaseItem & { files?: KnowledgeFileItem[]; directories?: KnowledgeDirectory[] }> {
  return apiRequest(`/api/v1/knowledge/${encodeURIComponent(knowledgeId)}`);
}

export async function createKnowledgeBase(name: string, description: string): Promise<KnowledgeBaseItem> {
  return apiRequest<KnowledgeBaseItem>('/api/v1/knowledge/create', {
    method: 'POST',
    body: { name: name.trim(), description: description.trim(), access_grants: [] },
  });
}

export async function updateKnowledgeBase(knowledgeId: string, name: string, description: string): Promise<KnowledgeBaseItem> {
  return apiRequest<KnowledgeBaseItem>(`/api/v1/knowledge/${encodeURIComponent(knowledgeId)}/update`, {
    method: 'POST',
    body: { name: name.trim(), description: description.trim() },
  });
}

export async function updateKnowledgeAccess(
  knowledgeId: string,
  accessGrants: AccessGrantItem[],
): Promise<KnowledgeBaseItem> {
  return apiRequest<KnowledgeBaseItem>(`/api/v1/knowledge/${encodeURIComponent(knowledgeId)}/access/update`, {
    method: 'POST',
    body: { access_grants: accessGrants },
  });
}

export async function deleteKnowledgeBase(knowledgeId: string): Promise<boolean> {
  return apiRequest<boolean>(`/api/v1/knowledge/${encodeURIComponent(knowledgeId)}/delete`, {
    method: 'DELETE',
  });
}

export async function listKnowledgeFiles(knowledgeId: string, page = 1, directoryId?: string | null): Promise<KnowledgeFilesResponse> {
  const params = new URLSearchParams({ page: String(page) });
  if (directoryId) params.set('directory_id', directoryId);
  return apiRequest<KnowledgeFilesResponse>(`/api/v1/knowledge/${encodeURIComponent(knowledgeId)}/files?${params.toString()}`);
}

export async function listAllKnowledgeFiles(
  knowledgeId: string,
  options?: { directoryId?: string | null; maxPages?: number },
): Promise<KnowledgeFilesResponse> {
  const maxPages = options?.maxPages ?? 200;
  const first = await listKnowledgeFiles(knowledgeId, 1, options?.directoryId);
  const firstItems = Array.isArray(first.items) ? first.items : [];
  const total = typeof first.total === 'number' ? first.total : firstItems.length;
  const pageSize = firstItems.length;
  const directories = Array.isArray(first.directories) ? first.directories : [];

  const seen = new Set<string>();
  const items: KnowledgeFileItem[] = [];
  for (const file of firstItems) {
    if (!seen.has(file.id)) {
      seen.add(file.id);
      items.push(file);
    }
  }

  if (pageSize > 0 && items.length < total) {
    const estimatedPages = Math.min(Math.ceil(total / pageSize), maxPages);
    let nextPage = 2;
    const batchSize = 4;

    while (nextPage <= estimatedPages && items.length < total) {
      const pages: number[] = [];
      for (let i = 0; i < batchSize && nextPage <= estimatedPages; i += 1, nextPage += 1) {
        pages.push(nextPage);
      }
      const results = await Promise.all(
        pages.map((p) => listKnowledgeFiles(knowledgeId, p, options?.directoryId)),
      );
      let anyNonEmpty = false;
      let lastPageWasEmpty = false;
      for (const res of results) {
        const batch = Array.isArray(res.items) ? res.items : [];
        lastPageWasEmpty = batch.length === 0;
        if (batch.length > 0) anyNonEmpty = true;
        for (const file of batch) {
          if (!seen.has(file.id)) {
            seen.add(file.id);
            items.push(file);
          }
        }
      }
      if (!anyNonEmpty || lastPageWasEmpty) break;
    }

    while (nextPage <= maxPages && items.length < total) {
      const res = await listKnowledgeFiles(knowledgeId, nextPage, options?.directoryId);
      const batch = Array.isArray(res.items) ? res.items : [];
      if (batch.length === 0) break;
      let added = 0;
      for (const file of batch) {
        if (!seen.has(file.id)) {
          seen.add(file.id);
          items.push(file);
          added += 1;
        }
      }
      if (added === 0) break;
      nextPage += 1;
    }
  }

  return { items, total: Math.max(total, items.length), directories };
}

export async function createDirectory(knowledgeId: string, name: string, parentId?: string | null): Promise<KnowledgeDirectory> {
  return apiRequest<KnowledgeDirectory>(`/api/v1/knowledge/${encodeURIComponent(knowledgeId)}/dirs/create`, {
    method: 'POST',
    body: { name: name.trim(), parent_id: parentId ?? null },
  });
}

export async function renameDirectory(knowledgeId: string, dirId: string, name: string): Promise<KnowledgeDirectory> {
  return apiRequest<KnowledgeDirectory>(
    `/api/v1/knowledge/${encodeURIComponent(knowledgeId)}/dirs/${encodeURIComponent(dirId)}/update`,
    { method: 'POST', body: { name: name.trim() } },
  );
}

export async function deleteDirectory(knowledgeId: string, dirId: string): Promise<unknown> {
  return apiRequest(
    `/api/v1/knowledge/${encodeURIComponent(knowledgeId)}/dirs/${encodeURIComponent(dirId)}/delete`,
    { method: 'DELETE' },
  );
}

export async function moveKnowledgeFile(knowledgeId: string, fileId: string, directoryId: string | null): Promise<unknown> {
  return apiRequest(`/api/v1/knowledge/${encodeURIComponent(knowledgeId)}/file/move`, {
    method: 'POST',
    body: { file_id: fileId, directory_id: directoryId },
  });
}

export async function uploadAndAddFile(knowledgeId: string, file: File, directoryId?: string | null): Promise<unknown> {
  const form = new FormData();
  form.append('file', file);
  const uploaded = await apiRequest<{ id: string }>('/api/v1/files/', {
    method: 'POST',
    rawBody: form,
  });
  return apiRequest(`/api/v1/knowledge/${encodeURIComponent(knowledgeId)}/file/add`, {
    method: 'POST',
    body: { file_id: uploaded.id, ...(directoryId ? { directory_id: directoryId } : {}) },
  });
}

export async function removeKnowledgeFile(knowledgeId: string, fileId: string): Promise<unknown> {
  return apiRequest(`/api/v1/knowledge/${encodeURIComponent(knowledgeId)}/file/remove`, {
    method: 'POST',
    body: { file_id: fileId, delete_file: false },
  });
}

export async function getKnowledgeDocument(knowledgeId: string, fileId: string): Promise<KnowledgeDocumentDetail> {
  return apiRequest<KnowledgeDocumentDetail>(
    `/api/v1/knowledge/${encodeURIComponent(knowledgeId)}/documents/${encodeURIComponent(fileId)}`,
  );
}

export async function updateKnowledgeDocument(
  knowledgeId: string,
  fileId: string,
  content: string,
  expectedVersion?: number,
): Promise<KnowledgeDocumentDetail> {
  return apiRequest<KnowledgeDocumentDetail>(
    `/api/v1/knowledge/${encodeURIComponent(knowledgeId)}/documents/${encodeURIComponent(fileId)}`,
    {
      method: 'PUT',
      body: {
        content,
        ...(expectedVersion !== undefined ? { expected_version: expectedVersion } : {}),
      },
    },
  );
}

export async function getDocumentVersions(knowledgeId: string, fileId: string): Promise<KnowledgeDocumentVersion[]> {
  const res = await apiRequest<{ versions?: KnowledgeDocumentVersion[] } | KnowledgeDocumentVersion[]>(
    `/api/v1/knowledge/${encodeURIComponent(knowledgeId)}/documents/${encodeURIComponent(fileId)}/versions`,
  );
  return Array.isArray(res) ? res : res.versions || [];
}

export async function getDocumentVersion(knowledgeId: string, fileId: string, version: number): Promise<KnowledgeDocumentVersion> {
  return apiRequest<KnowledgeDocumentVersion>(
    `/api/v1/knowledge/${encodeURIComponent(knowledgeId)}/documents/${encodeURIComponent(fileId)}/versions/${version}`,
  );
}

export async function getDocumentsHealth(knowledgeId: string): Promise<Record<string, unknown>> {
  return apiRequest<Record<string, unknown>>(
    `/api/v1/knowledge/${encodeURIComponent(knowledgeId)}/documents/health`,
  );
}

export async function getLinkedNotes(knowledgeId: string): Promise<Array<{ id: string; title: string; state?: string }>> {
  const res = await apiRequest<{ items?: Array<{ id: string; title: string; state?: string }>; notes?: Array<{ id: string; title: string; state?: string }> }>(
    `/api/v1/notes/knowledge/${encodeURIComponent(knowledgeId)}/linked-notes`,
  );
  return res.items || res.notes || [];
}

export async function getFileExtractedContent(fileId: string): Promise<{ content: string }> {
  return apiRequest<{ content: string }>(`/api/v1/files/${encodeURIComponent(fileId)}/data/content`);
}

export function getFileContentUrl(fileId: string): string {
  return withAuthQuery(`/api/v1/files/${encodeURIComponent(fileId)}/content`);
}

export function getFilePreviewUrl(fileId: string): string {
  return withAuthQuery(`/api/v1/files/${encodeURIComponent(fileId)}/preview`);
}

export function getKnowledgeExportUrl(knowledgeId: string): string {
  return withAuthQuery(`/api/v1/knowledge/${encodeURIComponent(knowledgeId)}/export`);
}

export async function queryKnowledgeCollection(knowledgeId: string, query: string, k = 6): Promise<{
  documents?: string[][];
  metadatas?: Array<Array<Record<string, unknown>>>;
  distances?: number[][];
}> {
  return apiRequest('/api/v1/retrieval/query/collection', {
    method: 'POST',
    body: {
      collection_names: [knowledgeId],
      query,
      k,
    },
  });
}
