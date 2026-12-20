import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2, Moon, Sun } from 'lucide-react';
import { signIn, signUp } from '../api/auth';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { ErrorBanner } from '../components/ui';

export function AuthPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { setUser } = useAuth();
  const { resolved, setMode } = useTheme();
  const [isSignup, setIsSignup] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const redirectTo = params.get('redirect') || '/';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const user = isSignup
        ? await signUp(name.trim(), email.trim(), password)
        : await signIn(email.trim(), password);
      setUser(user);
      navigate(redirectTo.startsWith('/') && !redirectTo.startsWith('//') ? redirectTo : '/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败，请检查账号和密码');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="flex min-h-full flex-col items-center justify-center p-4"
      style={{ backgroundColor: 'var(--wb-canvas)', color: 'var(--wb-ink)' }}
    >
      <div className="absolute top-4 right-4">
        <button
          type="button"
          className="wb-btn wb-btn-secondary wb-btn-sm"
          onClick={() => setMode(resolved === 'dark' ? 'light' : 'dark')}
          aria-label="切换明暗主题"
        >
          {resolved === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          <span>{resolved === 'dark' ? '浅色' : '深色'}</span>
        </button>
      </div>

      <div className="wb-card w-full max-w-sm p-6 sm:p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <div
            className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl text-lg font-bold"
            style={{ backgroundColor: 'var(--wb-accent)', color: 'var(--wb-accent-fg)' }}
          >
            W
          </div>
          <h1 className="text-xl font-semibold">Open WebUI 知识工作台</h1>
          <p className="mt-1 text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
            {isSignup ? '创建账号以开始使用' : '登录以管理笔记、知识库、录音与服务'}
          </p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <ErrorBanner message={error} onDismiss={() => setError(null)} />

          {isSignup && (
            <div>
              <label htmlFor="auth-name" className="mb-1 block text-xs font-medium" style={{ color: 'var(--wb-ink-secondary)' }}>
                显示名称
              </label>
              <input
                id="auth-name"
                type="text"
                className="wb-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="你的名字"
                required
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="mb-1 block text-xs font-medium" style={{ color: 'var(--wb-ink-secondary)' }}>
              邮箱
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              className="wb-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              required
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="mb-1 block text-xs font-medium" style={{ color: 'var(--wb-ink-secondary)' }}>
              密码
            </label>
            <input
              id="auth-password"
              type="password"
              autoComplete={isSignup ? 'new-password' : 'current-password'}
              className="wb-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="请输入密码"
              required
            />
          </div>

          <button type="submit" className="wb-btn wb-btn-primary w-full py-2.5" disabled={submitting}>
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {isSignup ? '注册并登录' : '登录'}
          </button>
        </form>

        <div className="mt-5 text-center text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
          {isSignup ? '已有账号？' : '还没有账号？'}
          <button
            type="button"
            className="ml-1 font-medium underline underline-offset-2"
            style={{ color: 'var(--wb-accent-ink)' }}
            onClick={() => {
              setIsSignup((v) => !v);
              setError(null);
            }}
          >
            {isSignup ? '返回登录' : '注册新账号'}
          </button>
        </div>
      </div>
    </div>
  );
}
