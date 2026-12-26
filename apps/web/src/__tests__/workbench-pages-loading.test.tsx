import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from '../context/ThemeContext';
import * as knowledge from '../api/knowledge';
import * as recordings from '../api/recordings';
import * as resources from '../api/resources';
import * as settings from '../api/settings';
import * as workbench from '../api/workbench';
import type { WorkbenchSettingsSummary } from '../api/types';
import { HomePage } from '../pages/HomePage';
import { KnowledgeListPage } from '../pages/KnowledgeListPage';
import { KnowledgeDetailPage } from '../pages/KnowledgeDetailPage';
import { RecordingsPage } from '../pages/RecordingsPage';
import { SettingsPage } from '../pages/SettingsPage';

vi.mock('../context/AuthContext', () => {
  const user = { id: 'admin', role: 'admin' };
  return { useAuth: () => ({ user }) };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

function openPage(page: React.ReactElement, url = '/', path = '/') {
  render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[url]}>
        <Routes><Route path={path} element={page} /></Routes>
      </MemoryRouter>
    </ThemeProvider>,
  );
}

const pending = new Promise<never>(() => {});
const failure = new Error('读取超时');
const kb = { id: 'k', name: '测试资料库' };

it('keeps quick capture available during overview loading and retry', async () => {
  const read = vi.spyOn(workbench, 'getWorkbenchOverview').mockRejectedValueOnce(failure).mockReturnValue(pending);
  openPage(<HomePage />);
  expect(screen.getByText('随手记')).toBeVisible();
  expect(await screen.findByRole('alert')).toHaveTextContent('读取超时');
  fireEvent.click(screen.getByText('重试'));
  expect(read).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText('随手记')).toBeVisible();
});

it('retries only the list read after a successful deletion', async () => {
  vi.spyOn(knowledge, 'listAllKnowledgeBases')
    .mockResolvedValueOnce({ items: [kb], total: 1 })
    .mockRejectedValueOnce(failure)
    .mockResolvedValue({ items: [], total: 0 });
  const remove = vi.spyOn(knowledge, 'deleteKnowledgeBase').mockResolvedValue(true);
  openPage(<KnowledgeListPage />);
  fireEvent.click(await screen.findByTitle('删除知识库'));
  fireEvent.click(screen.getByRole('button', { name: '删除' }));
  fireEvent.click(await screen.findByText('重试'));
  expect(await screen.findByText('还没有知识库')).toBeVisible();
  expect(remove).toHaveBeenCalledTimes(1);
});

it('recovers the knowledge base and retries a failed document independently', async () => {
  const base = vi.spyOn(knowledge, 'getKnowledgeBase').mockRejectedValueOnce(failure).mockResolvedValue(kb);
  vi.spyOn(knowledge, 'listAllKnowledgeFiles').mockResolvedValue({ items: [{ id: 'f', filename: 'test.md' }], total: 1 });
  vi.spyOn(knowledge, 'getDocumentVersions').mockReturnValue(pending);
  vi.spyOn(knowledge, 'getKnowledgeDocument').mockRejectedValueOnce(failure).mockResolvedValue({ content: '恢复文档正文' });
  vi.spyOn(knowledge, 'getFileExtractedContent').mockRejectedValue(failure);
  openPage(<KnowledgeDetailPage />, '/k?file=f', '/:id');
  fireEvent.click(await screen.findByText('重试加载知识库'));
  fireEvent.click(await screen.findByText('重试读取文档'));
  expect(await screen.findByText('恢复文档正文')).toBeVisible();
  expect(base).toHaveBeenCalledTimes(2);
});

it('ignores a late recording response after switching and retrying detail', async () => {
  let resolveFirst!: (value: { id: string; transcript: string }) => void;
  const first = new Promise<{ id: string; transcript: string }>((resolve) => { resolveFirst = resolve; });
  const list = vi.spyOn(recordings, 'listAllRecordings').mockResolvedValue([{ id: 'b', title: '第二条' }]);
  vi.spyOn(recordings, 'getRecording').mockReturnValueOnce(first).mockRejectedValueOnce(failure)
    .mockResolvedValue({ id: 'b', transcript: '新内容' });
  openPage(<RecordingsPage />, '/?id=a');
  fireEvent.click(await screen.findByText('第二条'));
  fireEvent.click(await screen.findByText('重试加载详情'));
  expect(await screen.findByText('新内容')).toBeVisible();
  await act(async () => resolveFirst({ id: 'a', transcript: '旧内容' }));
  expect(screen.getByText('新内容')).toBeVisible();
  expect(screen.queryByText('旧内容')).toBeNull();
  expect(list).toHaveBeenCalledTimes(1);
});

it('shows recording list failure separately from the empty state', async () => {
  vi.spyOn(recordings, 'listAllRecordings').mockRejectedValueOnce(failure).mockResolvedValue([]);
  openPage(<RecordingsPage />);
  expect(await screen.findByRole('alert')).toHaveTextContent('读取超时');
  expect(screen.queryByText('暂无录音')).toBeNull();
  fireEvent.click(screen.getByText('重试加载列表'));
  expect(await screen.findByText('暂无录音')).toBeVisible();
});

it('renders model settings without waiting for media candidates', async () => {
  vi.spyOn(settings, 'getMediaAssignment').mockReturnValue(pending);
  vi.spyOn(settings, 'getWorkbenchSettings').mockRejectedValueOnce(failure).mockResolvedValue({
    models: { connections: [], media_assignments: [] }, services: { mcp: {}, items: [] },
  } as unknown as WorkbenchSettingsSummary);
  openPage(<SettingsPage />, '/models', '/:tab');
  fireEvent.click(await screen.findByText('重试加载模型与服务调度'));
  expect(await screen.findByText('模型服务商连接')).toBeVisible();
});

it('allows recycle bin recovery while overview is still pending', async () => {
  const overview = vi.spyOn(resources, 'getResourcesOverview').mockReturnValue(pending);
  vi.spyOn(resources, 'listRecycleBin').mockRejectedValueOnce(failure).mockResolvedValue([]);
  openPage(<SettingsPage />, '/resources', '/:tab');
  fireEvent.click(await screen.findByText('重试加载回收站'));
  expect(await screen.findByText('回收站为空')).toBeVisible();
  expect(overview).toHaveBeenCalledTimes(1);
});
