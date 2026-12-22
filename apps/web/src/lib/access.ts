import { ApiError } from '../api/client';
import type { AccessGrantItem } from '../api/types';

export type EditableVisibilityPreset = 'private' | 'public_read' | 'public_write';
export type VisibilityPreset = EditableVisibilityPreset | 'custom';

export function inferVisibility(grants?: AccessGrantItem[] | null): VisibilityPreset {
  if (!grants || grants.length === 0) return 'private';
  const allPublicUser = grants.every(
    (g) => g.principal_type === 'user' && g.principal_id === '*',
  );
  if (!allPublicUser) return 'custom';
  if (grants.some((g) => g.permission === 'write')) return 'public_write';
  if (grants.some((g) => g.permission === 'read')) return 'public_read';
  return 'custom';
}

export function buildAccessGrants(preset: EditableVisibilityPreset): AccessGrantItem[] {
  if (preset === 'private') return [];
  if (preset === 'public_read') {
    return [{ principal_type: 'user', principal_id: '*', permission: 'read' }];
  }
  return [
    { principal_type: 'user', principal_id: '*', permission: 'read' },
    { principal_type: 'user', principal_id: '*', permission: 'write' },
  ];
}

export function getVisibilityLabel(preset: VisibilityPreset): string {
  switch (preset) {
    case 'private':
      return '私有';
    case 'public_read':
      return '全员可读';
    case 'public_write':
      return '全员可读写';
    case 'custom':
      return '自定义权限';
  }
}

export function isCrossDomainPermissionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const status = err instanceof ApiError ? err.status : (err as { status?: unknown }).status;
  if (status !== 409) return false;

  const message = err instanceof Error ? err.message : '';
  if (message.toLowerCase().includes('different access permissions')) return true;

  const rawDetail = (err as { detail?: unknown }).detail;
  const candidates: unknown[] = [rawDetail];
  if (rawDetail && typeof rawDetail === 'object' && 'detail' in rawDetail) {
    candidates.push((rawDetail as { detail?: unknown }).detail);
  }
  for (const item of candidates) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (
      rec.code === 'cross_permission_domain_link_rejected' ||
      rec.code === 'cross_domain_confirmation_required' ||
      rec.cross_domain === true ||
      rec.requires_copy_confirmation === true
    ) {
      return true;
    }
  }
  return false;
}
