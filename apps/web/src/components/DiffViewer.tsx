import { useMemo } from 'react';
import { diffLines } from 'diff';

export function DiffViewer({
  oldText,
  newText,
  oldLabel = '历史版本',
  newLabel = '当前版本',
}: {
  oldText: string;
  newText: string;
  oldLabel?: string;
  newLabel?: string;
}) {
  const hunks = useMemo(() => diffLines(oldText || '', newText || ''), [oldText, newText]);
  const hasChanges = hunks.some((h) => h.added || h.removed);

  return (
    <div className="overflow-hidden rounded-lg border" style={{ borderColor: 'var(--wb-border)' }}>
      <div
        className="flex items-center justify-between border-b px-3 py-1.5 text-xs"
        style={{ backgroundColor: 'var(--wb-surface-subtle)', borderColor: 'var(--wb-border)', color: 'var(--wb-ink-muted)' }}
      >
        <span>{oldLabel} → {newLabel}</span>
        {!hasChanges && <span>无差异</span>}
      </div>
      <div className="max-h-96 overflow-auto font-mono text-xs leading-5">
        {hunks.map((part, idx) => {
          const lines = part.value.replace(/\n$/, '').split('\n');
          const bg = part.added
            ? 'var(--wb-ok-bg)'
            : part.removed
              ? 'var(--wb-err-bg)'
              : 'transparent';
          const ink = part.added
            ? 'var(--wb-ok-ink)'
            : part.removed
              ? 'var(--wb-err-ink)'
              : 'var(--wb-ink-secondary)';
          const prefix = part.added ? '+' : part.removed ? '-' : ' ';
          return (
            <div key={idx} style={{ backgroundColor: bg, color: ink }}>
              {lines.map((line, lineIdx) => (
                <div key={lineIdx} className="whitespace-pre-wrap break-all px-3 py-0.5">
                  <span className="mr-2 inline-block w-3 select-none opacity-80">{prefix}</span>
                  {line}
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
