import { Link } from 'react-router-dom';
import { Home } from 'lucide-react';

export function NotFoundPage() {
  return (
    <div className="flex h-full min-h-[60vh] flex-col items-center justify-center p-6 text-center">
      <p className="text-5xl font-bold" style={{ color: 'var(--wb-border-strong)' }}>404</p>
      <h1 className="mt-3 text-lg font-semibold">页面不存在</h1>
      <p className="mt-1 text-sm" style={{ color: 'var(--wb-ink-muted)' }}>
        你访问的地址可能已移动或不存在。
      </p>
      <Link to="/" className="wb-btn wb-btn-primary mt-5">
        <Home className="h-4 w-4" />
        返回工作台首页
      </Link>
    </div>
  );
}
