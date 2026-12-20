import { useEffect } from 'react';
import { Download, X } from 'lucide-react';

export function ImageLightbox({
  src,
  alt,
  onClose,
}: {
  src: string | null;
  alt?: string;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!src) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [src, onClose]);

  if (!src) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex flex-col items-center justify-center bg-black/85 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="图片放大预览"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mb-3 flex w-full max-w-5xl items-center justify-between text-white">
        <span className="truncate text-sm opacity-90">{alt || '图片预览'}</span>
        <div className="flex items-center gap-2">
          <a
            href={src}
            download
            className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/25"
          >
            <Download className="h-3.5 w-3.5" />
            下载
          </a>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-white/15 p-1.5 text-white hover:bg-white/25"
            aria-label="关闭预览"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
      <img
        src={src}
        alt={alt || ''}
        className="max-h-[84vh] max-w-[92vw] rounded-lg object-contain shadow-2xl"
      />
    </div>
  );
}
