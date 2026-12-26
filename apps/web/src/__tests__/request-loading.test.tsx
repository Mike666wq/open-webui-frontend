import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import { AuthProvider } from '../context/AuthContext';
import { ThemeProvider } from '../context/ThemeContext';
import { apiRequest } from '../api/client';
import { listNotes } from '../api/notes';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function stalled(signal: AbortSignal) {
  return new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}

it.each(['headers', 'body'])('aborts a stalled read at 15 seconds while waiting for %s', async phase => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn(async (_, { signal }) => phase === 'headers' ? stalled(signal) : {
    ok: true, status: 200, headers: new Headers(), text: () => stalled(signal),
  }));
  const check = expect(apiRequest('/test')).rejects.toMatchObject({ status: 408, message: expect.stringContaining('超时') });
  await vi.advanceTimersByTimeAsync(15_000);
  await check;
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('preserves caller cancellation and does not time out writes by default', async () => {
  vi.useFakeTimers();
  const caller = new AbortController();
  vi.stubGlobal('fetch', vi.fn((_, { signal }) => stalled(signal)));
  const read = apiRequest('/read', { signal: caller.signal });
  const write = apiRequest('/write', { method: 'POST', signal: caller.signal });
  expect(vi.getTimerCount()).toBe(1);
  caller.abort();
  for (const promise of [read, write]) await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
  expect(vi.getTimerCount()).toBe(0);
});

it('asks for compact notes and rejects a proxy HTML response instead of showing an empty list', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('<html/>')));
  await expect(listNotes(2)).rejects.toThrow('笔记列表响应异常');
  expect(fetch).toHaveBeenCalledWith('/api/v1/notes/?compact=true&page=2', expect.anything());
});

it('keeps the protected route on transient session errors and offers retry', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(Response.json({ detail: 'expired' }, { status: 401 })));
  render(<ThemeProvider><AuthProvider><MemoryRouter initialEntries={['/notes']}><AppRoutes /></MemoryRouter></AuthProvider></ThemeProvider>);
  fireEvent.click(await screen.findByRole('button', { name: '重新验证' }));
  expect(await screen.findByRole('button', { name: '登录' })).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(2);
});
