import React from 'react';
import { Hammer, type LucideIcon } from 'lucide-react';

/** Page header used by section landing/scaffold pages for visual consistency. */
export function SectionHeader({
  title,
  description,
  icon: Icon,
  action,
}: {
  title: string;
  description?: string;
  icon?: LucideIcon;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-center gap-3">
        {Icon && (
          <span
            className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border"
            style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}
          >
            <Icon size={20} style={{ color: 'var(--ef-accent)' }} />
          </span>
        )}
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight" style={{ color: 'var(--ef-text)' }}>
            {title}
          </h1>
          {description && (
            <p className="mt-0.5 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
              {description}
            </p>
          )}
        </div>
      </div>
      {action}
    </div>
  );
}

/** Styled empty-state for a route whose feature is still being wired up. */
export function ComingSoon({
  title,
  description,
  icon: Icon = Hammer,
}: {
  title: string;
  description?: string;
  icon?: LucideIcon;
}) {
  return (
    <div className="mx-auto max-w-[1100px] px-6 py-8">
      <SectionHeader title={title} description={description} icon={Icon} />
      <div
        className="ef-card flex flex-col items-center justify-center gap-3 p-16 text-center"
      >
        <span
          className="grid h-12 w-12 place-items-center rounded-full border"
          style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}
        >
          <Hammer size={20} style={{ color: 'var(--ef-text-faint)' }} />
        </span>
        <div className="text-[14px] font-medium" style={{ color: 'var(--ef-text)' }}>
          Being wired up
        </div>
        <div className="max-w-md text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
          This section is part of the new navigation. The data and actions are on the way —
          the backend support already exists, the screen just needs building.
        </div>
      </div>
    </div>
  );
}
