import { apiRequest, ApiError } from './client';
import { extractNoteMarkdown, normalizeServicePhase } from '../lib/format';
import type { NoteItem, TagItem, UserInfo, WorkbenchOverview } from './types';

export async function getWorkbenchOverview(user?: UserInfo | null): Promise<WorkbenchOverview> {
  try {
    return await apiRequest<WorkbenchOverview>('/api/v1/workbench/overview');
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 404) throw err;
    // Graceful fallback when talking to an un-upgraded backend without /api/v1/workbench.
    const [notesRes, kbRes, recRes, resOverview, servicesRes] = await Promise.allSettled([
      apiRequest<NoteItem[]>('/api/v1/notes/'),
      apiRequest<{ items?: Array<Record<string, unknown>>; total?: number }>('/api/v1/knowledge/?page=1'),
      apiRequest<Array<Record<string, unknown>>>('/api/v1/recordings/'),
      apiRequest<{ recycled_count?: number }>('/api/v1/resources/overview'),
      user?.role === 'admin'
        ? apiRequest<{ services?: Array<{ id: string; name?: string; kind?: string; phase?: string; state?: string; model?: string }> }>('/api/v1/services/status')
        : Promise.resolve({ services: [] }),
    ]);

    const notes = notesRes.status === 'fulfilled' && Array.isArray(notesRes.value) ? notesRes.value : [];
    const kbs =
      kbRes.status === 'fulfilled' && Array.isArray(kbRes.value?.items) ? kbRes.value.items : [];
    const recs = recRes.status === 'fulfilled' && Array.isArray(recRes.value) ? recRes.value : [];
    const recycleCount =
      resOverview.status === 'fulfilled' ? Number(resOverview.value?.recycled_count ?? 0) : 0;
    const servicesRaw =
      servicesRes.status === 'fulfilled' && Array.isArray(servicesRes.value?.services)
        ? servicesRes.value.services
        : [];

    const activeStates = new Set(['preparing', 'transcribing', 'saving', 'queued', 'pending']);
    return {
      counts: {
        notes: notes.length,
        knowledge: kbRes.status === 'fulfilled' ? Number(kbRes.value?.total ?? kbs.length) : 0,
        recordings: recs.length,
        recycle_bin: recycleCount,
        active_transcriptions: recs.filter((r) => activeStates.has(String(r.state || r.status || '').toLowerCase())).length,
      },
      recent_notes: [...notes]
        .sort((a, b) => Number(!!b.is_pinned) - Number(!!a.is_pinned) || (b.updated_at || 0) - (a.updated_at || 0))
        .slice(0, 8)
        .map((n) => ({ ...n, excerpt: extractNoteMarkdown(n).slice(0, 180) })),
      recent_knowledge: kbs.slice(0, 8) as unknown as WorkbenchOverview['recent_knowledge'],
      recent_recordings: recs.slice(0, 8) as unknown as WorkbenchOverview['recent_recordings'],
      services_health: servicesRaw.map((s) => ({
        id: s.id,
        name: s.name || s.id,
        kind: s.kind || s.id,
        phase: normalizeServicePhase(s.phase || s.state),
        model: s.model || '',
      })),
      capabilities: { minimal: true, is_admin: user?.role === 'admin' },
      user: user ? { id: user.id, name: user.name, role: user.role } : undefined,
      fallback: true,
    };
  }
}

export interface AggregatedNoteDetail {
  note: NoteItem;
  tags: TagItem[];
  linked_knowledge: { links?: Array<{ knowledge_id: string; name?: string; state?: string; synced_at?: number }> };
}

export async function getAggregatedNote(noteId: string): Promise<AggregatedNoteDetail> {
  try {
    return await apiRequest<AggregatedNoteDetail>(`/api/v1/workbench/notes/${encodeURIComponent(noteId)}`);
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 404) throw err;
    const [note, tagsRes, linksRes] = await Promise.allSettled([
      apiRequest<NoteItem>(`/api/v1/notes/${encodeURIComponent(noteId)}`),
      apiRequest<TagItem[]>(`/api/v1/notes/${encodeURIComponent(noteId)}/tags`),
      apiRequest<AggregatedNoteDetail['linked_knowledge']>(`/api/v1/notes/${encodeURIComponent(noteId)}/knowledge/links`),
    ]);
    if (note.status !== 'fulfilled') throw note.reason;
    return {
      note: note.value,
      tags: tagsRes.status === 'fulfilled' && Array.isArray(tagsRes.value) ? tagsRes.value : [],
      linked_knowledge: linksRes.status === 'fulfilled' ? linksRes.value : { links: [] },
    };
  }
}
