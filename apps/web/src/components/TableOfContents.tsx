export interface TocHeading {
  id: string;
  level: number;
  text: string;
}

export function TableOfContents({
  headings,
  activeId,
  onSelect,
}: {
  headings: TocHeading[];
  activeId?: string | null;
  onSelect: (id: string) => void;
}) {
  if (headings.length === 0) {
    return (
      <p className="py-4 text-center text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
        当前文档没有标题层级
      </p>
    );
  }

  return (
    <nav aria-label="文档目录" className="space-y-0.5 text-xs">
      {headings.map((h) => {
        const active = h.id === activeId;
        const padLeft = h.level === 1 ? '0.5rem' : h.level === 2 ? '1.1rem' : '1.75rem';
        return (
          <button
            key={h.id}
            type="button"
            onClick={() => onSelect(h.id)}
            style={{
              paddingLeft: padLeft,
              backgroundColor: active ? 'var(--wb-accent-soft)' : 'transparent',
              color: active ? 'var(--wb-accent-ink)' : 'var(--wb-ink-secondary)',
              borderLeftColor: active ? 'var(--wb-accent)' : 'transparent',
            }}
            className="block w-full truncate rounded-r-md border-l-2 py-1.5 pr-2 text-left transition hover:opacity-90"
            title={h.text}
          >
            {h.text}
          </button>
        );
      })}
    </nav>
  );
}
