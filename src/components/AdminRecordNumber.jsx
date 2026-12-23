import { adminRowNumber } from '../utils/adminPagination.js';
import { TableCell, TableHead } from './ui/admin-dashboard-table.jsx';

const formatNumber = new Intl.NumberFormat('id-ID');

export function AdminNumberHead(props) {
  return <TableHead scope="col" className="admin-record-number" {...props}>No.</TableHead>;
}

export function AdminNumberCell({ index, slice, mobileLabel = false, ...props }) {
  const number = adminRowNumber(index, slice);
  return <TableCell className="admin-record-number" {...props}>
    {mobileLabel && <span className="admin-record-mobile-label" aria-hidden="true">No. </span>}
    {number == null ? <>
      <span aria-hidden="true">—</span><span className="sr-only">Urutan belum tersedia</span>
    </> : formatNumber.format(number)}
  </TableCell>;
}

export function AdminNumberStamp({ index, slice }) {
  const number = adminRowNumber(index, slice);
  return number == null ? null :
    <span className="admin-record-stamp">No. {formatNumber.format(number)}</span>;
}
