import { useMemo } from 'react';
import { renderMarkdown } from '../lib/format';

export function MarkdownView({ content, className = '' }: { content: string; className?: string }) {
  const html = useMemo(() => renderMarkdown(content), [content]);
  return (
    <div
      className={`wb-prose ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
