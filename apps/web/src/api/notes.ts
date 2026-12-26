import { apiRequest } from './client';
import type { AccessGrantItem, NoteItem, TagItem } from './types';

export async function listNotes(page?: number): Promise<NoteItem[]> {
  const qs = new URLSearchParams({ compact: 'true' });
  if (page) qs.set('page', String(page));
  const items = await apiRequest<NoteItem[]>(`/api/v1/notes/?${qs}`);
  if (!Array.isArray(items)) throw new Error('笔记列表响应异常，请重试');
  return items;
}

export async function listPinnedNotes(): Promise<NoteItem[]> {
  return apiRequest<NoteItem[]>('/api/v1/notes/pinned');
}

export async function getNote(noteId: string): Promise<NoteItem> {
  return apiRequest<NoteItem>(`/api/v1/notes/${encodeURIComponent(noteId)}`);
}

export async function createNote(title: string, markdown: string): Promise<NoteItem> {
  return apiRequest<NoteItem>('/api/v1/notes/create', {
    method: 'POST',
    body: {
      title: title.trim() || '未命名笔记',
      data: {
        content: {
          json: null,
          html: '',
          md: markdown,
        },
      },
      meta: null,
      access_grants: [],
    },
  });
}

export async function updateNote(noteId: string, title: string, markdown: string): Promise<NoteItem> {
  return apiRequest<NoteItem>(`/api/v1/notes/${encodeURIComponent(noteId)}/update`, {
    method: 'POST',
    body: {
      title: title.trim() || '未命名笔记',
      data: {
        content: {
          json: null,
          html: '',
          md: markdown,
        },
      },
    },
  });
}

export async function deleteNote(noteId: string): Promise<boolean> {
  return apiRequest<boolean>(`/api/v1/notes/${encodeURIComponent(noteId)}/delete`, {
    method: 'DELETE',
  });
}

export async function togglePinNote(noteId: string, isPinned: boolean): Promise<NoteItem> {
  return apiRequest<NoteItem>(`/api/v1/notes/${encodeURIComponent(noteId)}/pin`, {
    method: 'POST',
    body: { is_pinned: isPinned },
  });
}

export async function getNoteTags(noteId: string): Promise<TagItem[]> {
  return apiRequest<TagItem[]>(`/api/v1/notes/${encodeURIComponent(noteId)}/tags`);
}

export async function addNoteTag(noteId: string, name: string): Promise<TagItem[]> {
  return apiRequest<TagItem[]>(`/api/v1/notes/${encodeURIComponent(noteId)}/tags`, {
    method: 'POST',
    body: { name },
  });
}

export async function removeNoteTag(noteId: string, name: string): Promise<TagItem[]> {
  return apiRequest<TagItem[]>(`/api/v1/notes/${encodeURIComponent(noteId)}/tags`, {
    method: 'DELETE',
    body: { name },
  });
}

export async function linkNoteToKnowledge(noteId: string, knowledgeId: string): Promise<unknown> {
  return apiRequest(`/api/v1/notes/${encodeURIComponent(noteId)}/knowledge/${encodeURIComponent(knowledgeId)}/link`, {
    method: 'POST',
  });
}

export async function unlinkNoteFromKnowledge(noteId: string, knowledgeId: string): Promise<unknown> {
  return apiRequest(`/api/v1/notes/${encodeURIComponent(noteId)}/knowledge/${encodeURIComponent(knowledgeId)}/link`, {
    method: 'DELETE',
  });
}

export async function syncNoteToKnowledge(
  noteId: string,
  knowledgeId: string,
  options?: { force?: boolean; confirmCopy?: boolean },
): Promise<unknown> {
  const body: Record<string, boolean> = {};
  if (options?.force) body.force = true;
  if (options?.confirmCopy) body.confirm_copy = true;
  return apiRequest(`/api/v1/notes/${encodeURIComponent(noteId)}/knowledge/${encodeURIComponent(knowledgeId)}/sync`, {
    method: 'POST',
    body,
  });
}

export async function updateNoteAccess(noteId: string, accessGrants: AccessGrantItem[]): Promise<NoteItem> {
  return apiRequest<NoteItem>(`/api/v1/notes/${encodeURIComponent(noteId)}/access/update`, {
    method: 'POST',
    body: { access_grants: accessGrants },
  });
}

export async function getNoteReadingProgress(noteId: string, pageId = 'default'): Promise<{ progress: number | null; updated_at: number }> {
  return apiRequest(`/api/v1/reading-progress/note/${encodeURIComponent(noteId)}?page_id=${encodeURIComponent(pageId)}`);
}

export async function saveNoteReadingProgress(
  noteId: string,
  progress: number,
  expectedUpdatedAt: number,
  pageId = 'default',
): Promise<{ progress: number; updated_at: number }> {
  return apiRequest(`/api/v1/reading-progress/note/${encodeURIComponent(noteId)}?page_id=${encodeURIComponent(pageId)}`, {
    method: 'PUT',
    body: {
      progress: Math.max(0, Math.min(1, progress)),
      expected_updated_at: expectedUpdatedAt,
    },
  });
}
