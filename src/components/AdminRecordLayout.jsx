// Read-only Admin layouts. Values and roles come from each page's existing data source.
export const recordStyles = {
  page: 'mx-auto grid w-full min-w-0 max-w-5xl grid-cols-[minmax(0,1fr)] gap-5 text-[var(--admin-ink,#25252a)] sm:gap-6',
  caption: 'text-sm leading-relaxed text-[var(--admin-muted,#5d6169)]',
  hint: 'text-xs leading-relaxed text-[var(--admin-muted,#5d6169)]',
  heading: 'text-base font-semibold tracking-tight',
  line: 'border-[var(--admin-outline,#e7e7e9)]',
  field: 'h-11 w-full min-w-0 rounded-md border border-[var(--admin-outline,#e7e7e9)] bg-[var(--admin-surface,#fff)] px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--admin-focus,#245997)]',
  tableRegion: 'admin-table-scroll w-full min-w-0 max-w-full overflow-x-auto overscroll-x-contain focus-visible:outline-2 focus-visible:outline-[var(--admin-focus,#245997)]',
  tableHead: 'border-y border-[var(--admin-outline,#e7e7e9)] bg-[var(--admin-sidebar,#f8f8f8)] text-[var(--admin-muted,#5d6169)]',
};

export function RecordHeader({ id, title, children }) {
  return <header className="min-w-0 space-y-1">
    <h1 id={id} className="text-2xl font-semibold tracking-tight">{title}</h1>
    {children && <p className={recordStyles.caption}>{children}</p>}
  </header>;
}

export function RecordPanel({ id, title, children }) {
  return <section aria-labelledby={id} className={`min-w-0 border-t pt-3 ${recordStyles.line}`}>
    <h2 id={id} className={recordStyles.heading}>{title}</h2>
    {children}
  </section>;
}

export function RecordLine({ label, children }) {
  return <div className={`grid min-w-0 gap-0.5 border-t py-2.5 first:border-0 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)] sm:gap-4 ${recordStyles.line}`}>
    <dt className="text-sm font-medium">{label}</dt>
    <dd className={`min-w-0 break-words ${recordStyles.caption}`}>{children}</dd>
  </div>;
}
