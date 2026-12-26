import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../context/ThemeContext';
import { NotesPage } from '../pages/NotesPage';

const api = vi.hoisted(() => ({
  listNotes: vi.fn(), getAggregatedNote: vi.fn(), listAllKnowledgeBases: vi.fn(),
  createNote: vi.fn(), updateNote: vi.fn(),
}));
vi.mock('../api/notes', () => api);
vi.mock('../api/workbench', () => api);
vi.mock('../api/knowledge', () => api);

const a = { id: 'a', title: '第一篇' };
const b = { id: 'b', title: '第二篇' };
const button = (name: string) => screen.getByRole('button', { name });
const back = () => fireEvent.click(screen.getByRole('link', { name: '返回列表' }));

function openPage(path: string, width = 1280) {
  vi.stubGlobal('innerWidth', width);
  render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/notes" element={<NotesPage />} />
          <Route path="/notes/new" element={<NotesPage isNew />} />
          <Route path="/notes/:id" element={<NotesPage />} />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  api.listNotes.mockResolvedValue([a, b]);
  api.getAggregatedNote.mockImplementation(async (id) => ({ note: id === 'a' ? a : b }));
});
afterEach(() => vi.unstubAllGlobals());

describe('NotesPage', () => {
  it.each([390, 820, 1280])('shows the list and restores it after navigating back at %i px', async (width) => {
    openPage('/notes', width);
    fireEvent.click(await screen.findByText(a.title));
    await screen.findByRole('heading', { name: a.title });
    if (width >= 1024) fireEvent.click(button('收起笔记列表'));
    expect(screen.queryByRole('searchbox')).toBeNull();
    back();
    expect(screen.getByRole('complementary')).toHaveClass('flex');
    expect(screen.getByRole('complementary')).not.toHaveClass('hidden');
    expect(screen.getByText(b.title)).toBeInTheDocument();
    expect(api.listNotes.mock.calls).toEqual([[]]);
  });

  it('recovers from list and detail failures independently', async () => {
    api.listNotes.mockRejectedValueOnce(new Error('列表离线'));
    api.getAggregatedNote.mockRejectedValueOnce(new Error('详情离线'));
    openPage('/notes/a');
    await screen.findByText(/列表离线/);
    await screen.findByText(/详情离线/);
    expect(screen.queryByText('编辑')).toBeNull();
    expect(screen.queryByText('保存')).toBeNull();
    fireEvent.click(button('重试加载笔记详情'));
    await screen.findByRole('heading', { name: a.title });
    expect(screen.getByText(/列表离线/)).toBeInTheDocument();
    fireEvent.click(button('编辑'));
    fireEvent.change(screen.getByPlaceholderText(/使用 Markdown/), { target: { value: '保留正文' } });
    fireEvent.click(button('重试加载笔记列表'));
    await screen.findByText(b.title);
    expect(screen.getByDisplayValue('保留正文')).toBeInTheDocument();
    expect(api.getAggregatedNote).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('does not expose the previous editor or copy its draft when the next detail fails', async () => {
    openPage('/notes/a');
    fireEvent.click(await screen.findByText('编辑'));
    fireEvent.change(screen.getByPlaceholderText('笔记标题…'), { target: { value: '旧草稿' } });
    api.getAggregatedNote.mockRejectedValueOnce(new Error('详情不可用'));
    fireEvent.click(screen.getByText(b.title));
    await screen.findByText(/详情不可用/);
    expect(screen.queryByDisplayValue('旧草稿')).toBeNull();
    expect(screen.queryByText('保存')).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 550));
    expect(localStorage.getItem('wb-note-draft:b')).toBeNull();
    expect(api.createNote).not.toHaveBeenCalled();
    expect(api.updateNote).not.toHaveBeenCalled();
    back();
    expect(screen.getByRole('searchbox')).toBeInTheDocument();
  });

  it('ignores late detail responses and allows leaving a pending detail', async () => {
    let finish!: (value: unknown) => void;
    api.getAggregatedNote.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    openPage('/notes/a');
    fireEvent.click(await screen.findByText(b.title));
    await screen.findByRole('heading', { name: b.title });
    await act(async () => finish({ note: a }));
    expect(screen.getByRole('heading', { name: b.title })).toBeInTheDocument();
    api.getAggregatedNote.mockReturnValueOnce(new Promise(() => {}));
    fireEvent.click(screen.getByText(a.title));
    expect(screen.getByText('展开纸页…')).toBeInTheDocument();
    back();
    expect(screen.queryByText('展开纸页…')).toBeNull();
  });

  it('loads knowledge bases on demand, retries and reuses successful results', async () => {
    api.listAllKnowledgeBases.mockRejectedValueOnce(new Error('知识库离线'))
      .mockResolvedValueOnce({ items: [{ id: 'kb', name: '资料库' }] });
    openPage('/notes/a', 390);
    const toggle = await screen.findByRole('button', { name: '知识库关联' });
    expect(api.listAllKnowledgeBases).not.toHaveBeenCalled();
    fireEvent.click(toggle);
    await screen.findByText(/知识库离线/);
    fireEvent.click(button('重试加载知识库'));
    await screen.findByRole('option', { name: /资料库/ });
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect(api.listAllKnowledgeBases).toHaveBeenCalledTimes(2);
  });

  it('keeps the refreshed list when the initial request finishes after saving', async () => {
    let finish!: (items: typeof a[]) => void;
    api.listNotes.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    api.updateNote.mockResolvedValue(a);
    openPage('/notes/a');
    fireEvent.click(await screen.findByText('编辑'));
    fireEvent.click(button('保存'));
    await screen.findByText(b.title);
    await act(async () => finish([a]));
    expect(screen.getByText(b.title)).toBeInTheDocument();
  });

  it('returns from fullscreen to a retryable narrow list', async () => {
    api.listNotes.mockRejectedValueOnce(new Error('列表不可用'));
    openPage('/notes/a', 390);
    fireEvent.click(await screen.findByRole('button', { name: '全屏沉浸阅读' }));
    back();
    expect(screen.getByText(/列表不可用/)).toBeInTheDocument();
    expect(screen.queryByText(/还没有笔记/)).toBeNull();
    fireEvent.click(button('重试加载笔记列表'));
    await screen.findByText(a.title);
    expect(api.getAggregatedNote).toHaveBeenCalledTimes(1);
  });

  it('keeps explicit creation and update separate', async () => {
    api.createNote.mockResolvedValue(a);
    api.updateNote.mockResolvedValue(a);
    openPage('/notes/new', 390);
    fireEvent.change(screen.getByPlaceholderText('笔记标题…'), { target: { value: a.title } });
    fireEvent.click(button('保存'));
    await screen.findByRole('heading', { name: a.title });
    expect(api.createNote).toHaveBeenCalledWith(a.title, '');
    fireEvent.click(button('编辑'));
    fireEvent.change(screen.getByPlaceholderText(/使用 Markdown/), { target: { value: '正文' } });
    fireEvent.click(button('保存'));
    await waitFor(() => expect(screen.getByText('已保存')).toBeInTheDocument());
    expect(api.updateNote).toHaveBeenCalledWith('a', a.title, '正文');
    expect(api.createNote).toHaveBeenCalledTimes(1);
  });
});
