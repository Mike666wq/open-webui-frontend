import { apiRequest } from './client';
import type { RecordingItem } from './types';

export async function listRecordings(offset = 0): Promise<RecordingItem[]> {
  return apiRequest<RecordingItem[]>(`/api/v1/recordings/?offset=${offset}`);
}

export async function listAllRecordings(maxPages = 100): Promise<RecordingItem[]> {
  const pageSize = 50;
  const seen = new Set<string>();
  const items: RecordingItem[] = [];
  let offset = 0;

  for (let page = 0; page < maxPages; page += 1) {
    const batch = await listRecordings(offset);
    if (!Array.isArray(batch) || batch.length === 0) break;

    let added = 0;
    for (const item of batch) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        items.push(item);
        added += 1;
      }
    }

    if (added === 0 || batch.length < pageSize) break;
    offset += batch.length;
  }

  return items;
}

export async function getRecording(recordingId: string): Promise<RecordingItem> {
  return apiRequest<RecordingItem>(`/api/v1/recordings/${encodeURIComponent(recordingId)}`);
}

export async function getRecordingConfig(): Promise<{
  max_size_mb: number;
  max_duration_seconds: number;
  response_format: string;
  configured: boolean;
  reason?: string;
}> {
  return apiRequest('/api/v1/recordings/config');
}

export async function uploadRecording(file: Blob | File, filename: string, language = 'zh'): Promise<RecordingItem> {
  const form = new FormData();
  form.append('file', file, filename);
  form.append('language', language);
  const idempotencyKey = `wb-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return apiRequest<RecordingItem>('/api/v1/recordings/', {
    method: 'POST',
    rawBody: form,
    headers: { 'idempotency-key': idempotencyKey },
  });
}

export async function cancelRecording(recordingId: string): Promise<RecordingItem> {
  return apiRequest<RecordingItem>(`/api/v1/recordings/${encodeURIComponent(recordingId)}/cancel`, {
    method: 'POST',
  });
}

export async function retryRecording(recordingId: string): Promise<RecordingItem> {
  return apiRequest<RecordingItem>(`/api/v1/recordings/${encodeURIComponent(recordingId)}/retry`, {
    method: 'POST',
  });
}

export async function generateRecordingSummary(recordingId: string): Promise<RecordingItem> {
  return apiRequest<RecordingItem>(`/api/v1/recordings/${encodeURIComponent(recordingId)}/summary`, {
    method: 'POST',
  });
}

export async function updateRecordingSpeakers(recordingId: string, speakers: Record<string, string>): Promise<RecordingItem> {
  return apiRequest<RecordingItem>(`/api/v1/recordings/${encodeURIComponent(recordingId)}/speakers`, {
    method: 'PATCH',
    body: { speakers },
  });
}

export async function deleteRecordingAudio(recordingId: string): Promise<unknown> {
  return apiRequest(`/api/v1/recordings/${encodeURIComponent(recordingId)}/audio`, {
    method: 'DELETE',
  });
}

export async function deleteRecording(recordingId: string): Promise<unknown> {
  return apiRequest(`/api/v1/recordings/${encodeURIComponent(recordingId)}`, {
    method: 'DELETE',
  });
}

export function getRecordingAudioUrl(recordingId: string): string {
  // Same-origin audio element authenticates via session cookie instead of leaking JWT in query strings.
  return `/api/v1/recordings/${encodeURIComponent(recordingId)}/audio`;
}
