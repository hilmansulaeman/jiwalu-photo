import { useLayoutEffect, useRef } from 'react';
import { AdminNativeSelect } from './ui/admin-form.jsx';
import { Pagination, PaginationContent, PaginationItem, PaginationNext, PaginationPrevious } from './ui/admin-registry/pagination.jsx';
import { paginationRange } from '../utils/adminPagination.js';

const idNumber = new Intl.NumberFormat('id-ID');
const sizeChoices = [10, 25, 50, 100];

export default function AdminPagination({
  page, pageSize, total, totalPages, rowCount, label = 'Halaman daftar', onPageChange, onPageSizeChange, fallbackFocusRef, busy = false,
}) {
  const current = useRef(null);
  const lastFocus = useRef(null);
  const range = paginationRange({ page, pageSize, total, count:rowCount });
  const hasMultiple = totalPages > 1 && !!range;

  useLayoutEffect(() => {
    if (busy) return;
    const origin = lastFocus.current;
    if (!origin) return;
    lastFocus.current = null;
    const { trigger, main } = origin;
    if ((document.activeElement === trigger || document.activeElement === document.body) && (!trigger.isConnected || trigger.disabled)) {
      (current.current ?? fallbackFocusRef?.current ?? main)?.focus({ preventScroll:true });
    }
  }, [busy, page, totalPages, fallbackFocusRef]);

  if (!hasMultiple) {
    // Invalid or partial server metadata never turns visible records into “0 of 0”.
    return total == null && rowCount ? <p className="admin-pager-partial" role="status">
      {idNumber.format(rowCount)} baris dimuat. Jumlah total belum tersedia.
    </p> : null;
  }
  const request = (event, target) => {
    if (busy || target < 1 || target > totalPages || target === page) return;
    lastFocus.current = document.activeElement === event.currentTarget
      ? {trigger:event.currentTarget, main:event.currentTarget.closest('main[tabindex]')} : null;
    onPageChange(target);
  };
  const sizes = sizeChoices.includes(pageSize) ? sizeChoices : [...sizeChoices, pageSize].sort((a,b) => a-b);
  return <div className="admin-pager" data-pagination-page={page}>
    <p className="admin-pager-range" role="status" aria-atomic="true">
      <span className="sr-only">Baris </span>{idNumber.format(range.from)}–{idNumber.format(range.to)} dari {idNumber.format(total)}
    </p>
    <div className="admin-pager-controls">
      {onPageSizeChange && <label className="admin-pager-size">
        <span>Baris</span>
        <AdminNativeSelect aria-label="Baris per halaman" size="sm" value={pageSize}
          aria-disabled={busy || undefined}
          onPointerDown={event => { if (busy) event.preventDefault(); }}
          onKeyDown={event => { if (busy && event.key !== 'Tab') event.preventDefault(); }}
          onChange={event => { if (!busy) onPageSizeChange(Number(event.target.value)); }}>
          {sizes.map(size => <option key={size} value={size}>{idNumber.format(size)}</option>)}
        </AdminNativeSelect>
      </label>}
      <Pagination aria-label={label} aria-busy={busy || undefined} className="admin-pager-nav">
        <PaginationContent>
          <PaginationItem>
            <PaginationPrevious as="button" type="button" disabled={page === 1}
              aria-disabled={busy || undefined} onClick={event => request(event,page - 1)} />
          </PaginationItem>
          <PaginationItem>
            <span ref={current} className="admin-pager-current" tabIndex={-1} aria-current="page"
              aria-label={`Halaman ${idNumber.format(page)} dari ${idNumber.format(totalPages)}`}>
              {idNumber.format(page)} / {idNumber.format(totalPages)}
            </span>
          </PaginationItem>
          <PaginationItem>
            <PaginationNext as="button" type="button" disabled={page === totalPages}
              aria-disabled={busy || undefined} onClick={event => request(event,page + 1)} />
          </PaginationItem>
        </PaginationContent>
      </Pagination>
    </div>
  </div>;
}
