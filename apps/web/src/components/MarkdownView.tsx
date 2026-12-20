import { useEffect, useMemo, useRef, useState } from 'react';
import 'katex/dist/katex.min.css';
import { renderRichMarkdown, type RichMarkdownHeading } from '../lib/format';
import { ImageLightbox } from './ImageLightbox';

export function MarkdownView({
  content,
  className = '',
  onHeadingsChange,
}: {
  content: string;
  className?: string;
  onHeadingsChange?: (headings: RichMarkdownHeading[]) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null);
  const { html, headings } = useMemo(() => renderRichMarkdown(content), [content]);

  useEffect(() => {
    onHeadingsChange?.(headings);
  }, [headings, onHeadingsChange]);

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    const copyBtn = target.closest('.wb-code-copy') as HTMLButtonElement | null;
    if (copyBtn) {
      const code = copyBtn.closest('.wb-code-block')?.querySelector('pre code')?.textContent ?? '';
      if (navigator.clipboard?.writeText) {
        navigator.clipboard
          .writeText(code)
          .then(() => {
            const prev = copyBtn.textContent;
            copyBtn.textContent = '已复制';
            setTimeout(() => {
              copyBtn.textContent = prev || '复制';
            }, 1400);
          })
          .catch(() => {});
      }
      return;
    }

    if (target.tagName.toLowerCase() === 'img') {
      const img = target as HTMLImageElement;
      if (img.src) setLightbox({ src: img.src, alt: img.alt || '' });
    }
  };

  return (
    <>
      <div
        ref={rootRef}
        className={`wb-reading-prose ${className}`}
        onClick={handleClick}
        dangerouslySetInnerHTML={{ __html: html }}
      />
      <ImageLightbox
        src={lightbox?.src || null}
        alt={lightbox?.alt}
        onClose={() => setLightbox(null)}
      />
    </>
  );
}
