import React, { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Home,
  FileText,
  BookOpen,
  Mic,
  Settings,
  Search,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { SCENES, getThemeMeta } from '../lib/theme';
import { CommandPalette } from './CommandPalette';
import { ReadingPopover } from './ReadingPopover';

const NAV_ITEMS = [
  { to: '/', label: '书房', icon: Home, match: (p: string) => p === '/' },
  {
    to: '/notes',
    label: '笔记',
    icon: FileText,
    match: (p: string) => p.startsWith('/notes') && !p.startsWith('/notes/recordings'),
  },
  {
    to: '/workspace/knowledge',
    label: '知识库',
    icon: BookOpen,
    match: (p: string) => p.startsWith('/workspace'),
  },
  {
    to: '/notes/recordings',
    label: '录音',
    icon: Mic,
    match: (p: string) => p.startsWith('/notes/recordings'),
  },
  {
    to: '/settings',
    label: '设置',
    icon: Settings,
    match: (p: string) => p.startsWith('/settings') || p.startsWith('/admin'),
  },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const { preset, scene } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1180 : false,
  );
  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth < 1180) setCollapsed(true);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const themeMeta = getThemeMeta(preset);
  const currentThemeName =
    preset === 'auto-scene'
      ? `${themeMeta.ornamentGlyph} ${SCENES[scene].name}`
      : `${themeMeta.ornamentGlyph} ${themeMeta.name}`;

  const handleLogout = async () => {
    await logout();
    navigate('/auth', { replace: true });
  };

  return (
    <div className="flex h-full w-full overflow-hidden" style={{ color: 'var(--wb-ink)' }}>
      {/* Desktop Sidebar */}
      <aside
        className={`hidden md:flex shrink-0 flex-col border-r transition-[width] duration-150 ${collapsed ? 'w-[64px]' : 'w-[224px]'}`}
        style={{ backgroundColor: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
        aria-label="主导航"
      >
        <div className="flex h-14 items-center justify-between border-b px-3" style={{ borderColor: 'var(--wb-border)' }}>
          {!collapsed && (
            <div className="flex min-w-0 items-center gap-2">
              <div
                className="wb-serif wb-seal-badge flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-sm font-bold"
                style={{ backgroundColor: 'var(--wb-accent)', color: 'var(--wb-accent-fg)' }}
              >
                阅
              </div>
              <span className="wb-serif truncate text-[15px] font-semibold tracking-wide">栖阅 · 工作台</span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="wb-btn wb-btn-ghost p-1.5"
            aria-label={collapsed ? '展开侧栏' : '收起侧栏'}
            title={collapsed ? '展开侧栏' : '收起侧栏'}
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>

        <div className="p-2.5">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="flex w-full items-center justify-between rounded-lg border px-2.5 py-2 text-xs transition hover:opacity-90"
            style={{
              backgroundColor: 'var(--wb-surface-subtle)',
              borderColor: 'var(--wb-border)',
              color: 'var(--wb-ink-muted)',
            }}
            aria-label="打开全局搜索"
          >
            <span className="flex items-center gap-2 truncate">
              <Search className="h-3.5 w-3.5 shrink-0" />
              {!collapsed && <span>搜索笔记与文档…</span>}
            </span>
            {!collapsed && (
              <kbd
                className="rounded border px-1 py-0.5 font-sans text-[10px]"
                style={{ borderColor: 'var(--wb-border-strong)', color: 'var(--wb-ink-muted)' }}
              >
                ⌘K
              </kbd>
            )}
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-2.5 py-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.match(location.pathname);
            return (
              <NavLink
                key={item.to}
                to={item.to}
                title={item.label}
                className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition"
                style={{
                  backgroundColor: active ? 'var(--wb-accent-soft)' : 'transparent',
                  color: active ? 'var(--wb-accent-ink)' : 'var(--wb-ink-secondary)',
                }}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </NavLink>
            );
          })}
        </nav>

        <div className="space-y-2 border-t p-2.5" style={{ borderColor: 'var(--wb-border)' }}>
          <div className={collapsed ? 'flex justify-center' : ''}>
            <ReadingPopover
              label={currentThemeName}
              compact={collapsed}
              align="left"
            />
          </div>
          <div className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2" style={{ backgroundColor: 'var(--wb-surface-subtle)' }}>
            {!collapsed && (
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold" style={{ color: 'var(--wb-ink)' }}>
                  {user?.name || '用户'}
                </p>
                <p className="truncate text-[11px]" style={{ color: 'var(--wb-ink-muted)' }}>
                  {user?.role === 'admin' ? '管理员' : '成员'}
                </p>
              </div>
            )}
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="wb-btn wb-btn-ghost p-1.5"
              title="退出登录"
              aria-label="退出登录"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Mobile Top Bar */}
        <header
          className="flex h-12 shrink-0 items-center justify-between border-b px-3 md:hidden"
          style={{ backgroundColor: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
        >
          <div className="flex items-center gap-2">
            <div
              className="wb-serif wb-seal-badge flex h-6 w-6 items-center justify-center rounded-md text-xs font-bold"
              style={{ backgroundColor: 'var(--wb-accent)', color: 'var(--wb-accent-fg)' }}
            >
              阅
            </div>
            <span className="wb-serif text-sm font-semibold">栖阅 · 工作台</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="wb-btn wb-btn-ghost p-2"
              aria-label="搜索"
            >
              <Search className="h-4 w-4" />
            </button>
            <ReadingPopover label="外观" compact align="right" />
          </div>
        </header>

        <main className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden pb-16 md:pb-0">
          {children}
        </main>

        {/* Mobile Bottom Navigation */}
        <nav
          className="safe-area-bottom fixed inset-x-0 bottom-0 z-30 flex border-t md:hidden"
          style={{ backgroundColor: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
          aria-label="移动端导航"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.match(location.pathname);
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className="flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium"
                style={{ color: active ? 'var(--wb-accent-ink)' : 'var(--wb-ink-muted)' }}
              >
                <Icon className="h-4 w-4" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </div>

      <CommandPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}
