import { useEffect, useRef, useState } from 'react';
import { Pencil, Search } from 'lucide-react';
import { backendRequest, getBackendApiUrl, getFramePhotoApiUrl } from '../utils/backendApi.js';
import { isoDateOnly } from '../utils/adminDates.js';
import { gifDialogFromLocation, gifListHref } from '../utils/adminGifRoutes.js';
import AdminNotice, { adminNotice, adminErrorText } from './AdminNotice.jsx';
import { AdminButton, AdminInput } from './ui/admin-form.jsx';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/admin-dashboard-table.jsx';
import AdminGifArtworkDialog from './AdminGifArtworkDialog.jsx';
import './AdminKioskDirectory.css';

const wib = new Intl.DateTimeFormat('id-ID', {timeZone:'Asia/Jakarta', day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit', hourCycle:'h23'});
function updateTime(text) {
  if (typeof text !== 'string' || text.startsWith('0001-')) return null;
  if (!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(text) || !isoDateOnly(text.slice(0,10))) return null;
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? ms : null;
}

// The catalog belongs to this one installation. It is not a fleet or a session-media list.
export function projectCatalog(rows, gif) {
  if (!Array.isArray(rows) || !rows.every(row => typeof row?.id === 'string' && row.id.trim() && typeof row.active === 'boolean') ||
      new Set(rows.map(row => row.id)).size !== rows.length) throw new Error('invalid catalog');
  if (!gif) return {count:rows.length};
  let last = null;
  for (const row of rows) {
    const t = updateTime(row.updatedAt);
    if (t !== null && (last === null || t > last)) last = t;
  }
  return {count:rows.length, last};
}
export function projectKioskName(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings) || 'data' in settings || 'error' in settings ||
      (settings.kioskName != null && typeof settings.kioskName !== 'string')) throw new Error('invalid kiosk settings');
  return settings.kioskName?.trim() || 'Kios lokal';
}
const initial = {busy:true, value:null, error:''};
function useDirectory(adminToken, gif, retry) {
  const [name, setName] = useState(initial), [catalog, setCatalog] = useState(initial);
  useEffect(() => {
    const controller = new AbortController(), apiBase = getBackendApiUrl();
    const options = {apiBase, signal:controller.signal, cache:'no-store', redirect:'error'};
    const load = (set, read, fallback) => {
      set(previous => ({...initial,value:previous.value}));
      Promise.resolve().then(read).then(value => {
        if (!controller.signal.aborted) set({busy:false, value, error:''});
      }, err => {
        if (!controller.signal.aborted) set({busy:false, value:null, error:adminErrorText(err,fallback)});
      });
    };
    load(setName, async () => projectKioskName(await backendRequest('/api/settings', null, options)), 'Nama kiosk belum bisa dimuat.');
    if (!gif && getFramePhotoApiUrl() !== apiBase) {
      setCatalog({busy:false,value:null,error:'Katalog bingkai foto memakai alamat booth yang berbeda. Jumlah frame kiosk ini tidak dapat dipastikan.'});
    } else {
      const path = gif ? '/api/admin/frames_gif' : '/api/admin/frames';
      load(setCatalog, async () => projectCatalog(await backendRequest(path, adminToken, options), gif),
        gif ? 'Waktu pembaruan frame GIF belum bisa dimuat.' : 'Jumlah frame foto belum bisa dimuat.');
    }
    return () => controller.abort();
  }, [adminToken, gif, retry]);
  return {name, catalog};
}

function DirectoryLink({href, tab, onNavigate, onOpen, label, edit=false, children}) {
  return <AdminButton asChild variant={edit ? 'ghost' : 'link'} size={edit ? 'icon' : 'sm'}>
    <a href={href} aria-label={label} title={label} className="jw-kiosk-action" onClick={event => {
      if ((!onNavigate && !onOpen) || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (onOpen) {onOpen(event.currentTarget);return;}
      const main = event.currentTarget.closest('main');
      onNavigate(tab);
      window.requestAnimationFrame(() => main?.focus());
    }}>{edit ? <Pencil size={16} aria-hidden="true"/> : children}</a>
  </AdminButton>;
}

function Cell({name, children, primary=false, numeric=false}) {
  return <TableCell as={primary ? 'th' : 'td'} scope={primary ? 'row' : undefined} role={primary ? 'rowheader' : 'cell'}
    className={['jw-kiosk-value', primary && 'jw-kiosk-identity', numeric && 'jw-kiosk-number'].filter(Boolean).join(' ')}>
    <span aria-hidden="true" className="jw-kiosk-mobile-label">{name}</span><span className="jw-kiosk-cell-content">{children}</span>
  </TableCell>;
}
const unavailable = <><span aria-hidden="true">—</span><span className="sr-only">Tidak tersedia</span></>;
export default function AdminKioskDirectory({kind='kiosk', adminToken, onNavigate}) {
  const gif = kind === 'gif';
  const [query, setQuery] = useState(''), [retry, setRetry] = useState(0);
  const search = useRef(null), opener=useRef(null);
  const readMode=()=>gif ? gifDialogFromLocation() : null;
  const [mode,setMode]=useState(readMode), [feedback,setFeedback]=useState('');
  useEffect(()=>{const changed=()=>setMode(readMode());window.addEventListener('popstate',changed);return()=>window.removeEventListener('popstate',changed);},[gif]);
  const openDialog=(next,trigger)=>{
    opener.current=trigger;setFeedback('');
    window.history.pushState({jiwaluGifDialog:next},'',gifListHref(next));setMode(next);
  };
  const closeDialog=()=>{
    setMode(null);
    if(opener.current?.isConnected && window.history.state?.jiwaluGifDialog===mode){window.history.back();return;}
    window.history.replaceState({},'',gifListHref());
  };
  const {name, catalog} = useDirectory(adminToken, gif, retry);
  const title = gif ? 'Daftar Frame GIF' : 'Daftar Kiosk';
  const columns = gif ? ['No.', 'Nama Kiosk', 'Link Frame', 'Terakhir Diubah', 'Aksi']
    : ['No.', 'Nama Kiosk', 'Jumlah Frame', 'Lisensi', 'Harga per Cetak', 'Tanggal Kedaluwarsa', 'Aksi'];
  const match = !!name.value && name.value.toLocaleLowerCase('id').includes(query.trim().toLocaleLowerCase('id'));
  const error = [name.error, catalog.error].filter(Boolean).filter((item, i, all) => all.indexOf(item) === i).join(' ');
  const loading = name.busy || catalog.busy;
  const missing = catalog.busy ? 'Memuat…' : 'Tidak tersedia';
  const updated = !gif || !catalog.value ? missing : catalog.value.last !== null
    ? <time dateTime={new Date(catalog.value.last).toISOString()}>{wib.format(catalog.value.last)} WIB</time>
    : (catalog.value.count ? 'Belum tercatat' : 'Belum ada frame GIF');
  return <section className="jw-kiosk-index" aria-labelledby="kiosk-index-title">
    <header className="jw-kiosk-header">
      <h1 id="kiosk-index-title">{title}</h1>
      <label className="jw-kiosk-search"><Search size={16} aria-hidden="true"/><span className="sr-only">Cari nama kiosk</span>
        <AdminInput ref={search} type="search" placeholder="Nama kiosk" value={query} onChange={e => setQuery(e.target.value)} /></label>
    </header>
    {gif && feedback && <AdminNotice notice={adminNotice('success',feedback)} onDismiss={()=>setFeedback('')}/>}
    {error && <AdminNotice notice={adminNotice('error',error)} onAction={() => setRetry(n => n+1)} />}
    <div className="jw-kiosk-list-surface">
      <Table bare role="table" aria-label={title} aria-busy={loading} className="jw-kiosk-index-table">
        <TableHeader role="rowgroup"><TableRow role="row">{columns.map(col => <TableHead role="columnheader" key={col} scope="col">{col}</TableHead>)}</TableRow></TableHeader>
        <TableBody role="rowgroup">
          {match ? <TableRow role="row">
            <Cell name="No." numeric>{1}</Cell><Cell name="Nama Kiosk" primary>{name.value}</Cell>
            {gif ? <>
              <Cell name="Link Frame"><DirectoryLink href={gifListHref('lihat')} onOpen={trigger=>openDialog('lihat',trigger)} label={'Lihat frame GIF ' + name.value}>Lihat</DirectoryLink></Cell>
              <Cell name="Terakhir Diubah">{updated}</Cell>
            </> : <>
              <Cell name="Jumlah Frame">{catalog.value ? catalog.value.count.toLocaleString('id-ID') + ' frame' : missing}</Cell>
              <Cell name="Lisensi">{unavailable}</Cell><Cell name="Harga per Cetak">{unavailable}</Cell><Cell name="Tanggal Kedaluwarsa">{unavailable}</Cell>
            </>}
            <Cell name="Aksi"><DirectoryLink edit onNavigate={gif ? undefined : onNavigate} href={gif ? gifListHref('ubah') : '/admin/kiosk'} onOpen={gif?trigger=>openDialog('ubah',trigger):undefined}
              tab="kiosk" label={(gif ? 'Ubah frame GIF ' : 'Ubah setelan kiosk ') + name.value}/></Cell>
          </TableRow> : <TableRow role="row"><TableCell role="cell" colSpan={columns.length} className="jw-kiosk-empty">
            {name.busy ? 'Memuat kiosk…' : name.error ? 'Daftar kiosk belum tersedia.' : <>
              <p>Tidak ada kiosk yang cocok.</p><AdminButton type="button" variant="link" size="sm" onClick={() => {setQuery('');search.current?.focus();}}>Hapus pencarian</AdminButton>
            </>}
          </TableCell></TableRow>}
        </TableBody>
      </Table>
      {(!gif || name.value) && <footer className="jw-kiosk-footer">
        {!gif && <p>Jumlah frame mencakup bingkai foto aktif dan nonaktif. Data lisensi, harga cetak, dan kedaluwarsa belum tersedia di instalasi ini.</p>}
        {name.value && <span role="status" aria-atomic="true">{match ? '1–1 dari 1 kiosk' : '0 dari 1 kiosk'}</span>}
      </footer>}
    </div>
    {gif && mode && name.value && <AdminGifArtworkDialog key={mode} mode={mode} kioskName={name.value} token={adminToken} apiBase={getBackendApiUrl()} restoreFocusRef={opener}
      onClose={closeDialog} onSaved={()=>{closeDialog();setFeedback('Frame GIF berhasil disimpan.');setRetry(i=>i+1);}}/>}
  </section>;
}
