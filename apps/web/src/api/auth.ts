import { apiRequest, setToken } from './client';
import type { UserInfo } from './types';

export interface ApiKeyResponse {
  api_key: string | null;
}

export async function getSessionUser(): Promise<UserInfo> {
  return apiRequest<UserInfo>('/api/v1/auths/', { skipAuthEvent: true });
}

export async function signIn(email: string, password: string): Promise<UserInfo> {
  const user = await apiRequest<UserInfo>('/api/v1/auths/signin', {
    method: 'POST',
    body: { email, password },
    skipAuthEvent: true,
  });
  if (user.token) setToken(user.token);
  return user;
}

export async function signUp(name: string, email: string, password: string): Promise<UserInfo> {
  const user = await apiRequest<UserInfo>('/api/v1/auths/signup', {
    method: 'POST',
    body: { name, email, password },
    skipAuthEvent: true,
  });
  if (user.token) setToken(user.token);
  return user;
}

export async function signOut(): Promise<void> {
  try {
    await apiRequest('/api/v1/auths/signout', { method: 'POST', skipAuthEvent: true });
  } finally {
    setToken(null);
  }
}

export async function updatePassword(password: string, newPassword: string): Promise<boolean> {
  return apiRequest<boolean>('/api/v1/auths/update/password', {
    method: 'POST',
    body: { password, new_password: newPassword },
  });
}

export async function getApiKey(): Promise<string | null> {
  const res = await apiRequest<ApiKeyResponse>('/api/v1/auths/api_key');
  return res.api_key ?? null;
}

export async function createApiKey(): Promise<string | null> {
  const res = await apiRequest<ApiKeyResponse>('/api/v1/auths/api_key', { method: 'POST' });
  return res.api_key ?? null;
}

export async function deleteApiKey(): Promise<boolean> {
  return apiRequest<boolean>('/api/v1/auths/api_key', { method: 'DELETE' });
}

export interface UsersSummaryResponse {
  counts: { admin: number; user: number; pending: number; [key: string]: number };
  total: number;
  users: UserInfo[];
}

export async function getUsersSummary(): Promise<UsersSummaryResponse> {
  try {
    return await apiRequest<UsersSummaryResponse>('/api/v1/workbench/users/summary');
  } catch {
    const res = await apiRequest<{ users: UserInfo[]; total?: number }>('/api/v1/users/?page=1');
    const users = res.users || [];
    const counts: Record<string, number> = { admin: 0, user: 0, pending: 0 };
    for (const u of users) counts[u.role] = (counts[u.role] || 0) + 1;
    return { counts: counts as UsersSummaryResponse['counts'], total: res.total ?? users.length, users };
  }
}

export async function updateUserRole(userId: string, role: 'admin' | 'user' | 'pending'): Promise<UserInfo> {
  return apiRequest<UserInfo>(`/api/v1/users/${encodeURIComponent(userId)}/role`, {
    method: 'POST',
    body: { role },
  });
}

export async function deleteUser(userId: string): Promise<boolean> {
  return apiRequest<boolean>(`/api/v1/users/${encodeURIComponent(userId)}`, { method: 'DELETE' });
}
