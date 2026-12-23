const integer = (value, minimum) => {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+$/.test(value))) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= minimum ? parsed : null;
};

export function localPageOf(items, requestedPage, requestedSize) {
  const pageSize = integer(requestedSize, 1) ?? 10;
  const total = items.length;
  const totalPages = Math.ceil(total / pageSize);
  const page = Math.min(integer(requestedPage, 1) ?? 1, Math.max(1, totalPages));
  const start = (page - 1) * pageSize;
  return { rows:items.slice(start, start + pageSize), total, pageSize, totalPages, page };
}

export function readAdminListPage(payload, requestedPage, requestedSize) {
  if (Array.isArray(payload)) return { ...localPageOf(payload, requestedPage, requestedSize), legacyRows:payload };
  if (!Array.isArray(payload?.items)) throw new Error('Daftar catatan tidak dapat dibaca.');
  const rows = payload.items;
  const reportedPage = integer(payload.page, 1);
  const reportedSize = integer(payload.pageSize, 1);
  const page = reportedPage ?? requestedPage;
  const pageSize = reportedSize ?? requestedSize;
  const total = integer(payload.total, 0);
  const declaredPages = integer(payload.totalPages, 0);
  const calculatedPages = total === null ? null : Math.ceil(total / pageSize);
  const expectedCount = total === null ? null : Math.max(0, Math.min(pageSize, total - ((page - 1) * pageSize)));
  const trustworthy = total !== null && reportedPage !== null && reportedSize !== null &&
    (payload.totalPages == null || declaredPages === calculatedPages) &&
    total <= Number.MAX_SAFE_INTEGER - pageSize && rows.length === expectedCount && page <= requestedPage;
  if (!trustworthy) {
    // Row position and total are separate: only use a partial response's offset
    // if it explicitly confirms what was requested and fits that slice.
    const rowOffset = reportedPage === requestedPage && reportedSize === requestedSize &&
      rows.length <= pageSize ? (page - 1) * pageSize : null;
    return { rows, total:null, page, pageSize, totalPages:null, rowOffset };
  }
  return {
    rows, total, page: total === 0 ? 1 : page, pageSize, totalPages:calculatedPages,
    backfillPage: total > 0 && page > calculatedPages ? calculatedPages : null,
  };
}

export function paginationRange({ page, pageSize, total, count }) {
  const offset = (page - 1) * pageSize;
  if (!count || !Number.isSafeInteger(total) || total < offset + count) return null;
  return { from:offset + 1, to:offset + count };
}

// Positions are tied to the displayed slice, never a record ID. A partial
// response with an unconfirmed position deliberately has no global number.
export function adminRowNumber(index, slice) {
  const offset = slice == null ? 0
    : slice.total === null ? slice.rowOffset
    : (slice.page - 1) * slice.pageSize;
  const number = offset + index + 1;
  return Number.isSafeInteger(offset) && offset >= 0 &&
    Number.isSafeInteger(index) && index >= 0 && Number.isSafeInteger(number) ? number : null;
}
