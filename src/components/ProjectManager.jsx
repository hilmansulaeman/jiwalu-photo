import { useState, useEffect, useRef } from 'react';
import { AdminDialog, AdminPageHeader } from './AdminUi.jsx';
import AdminNotice, { adminNotice, adminErrorText } from './AdminNotice.jsx';
import { AdminButton as Button, AdminInput } from './ui/admin-form.jsx';
import { AdminConfirm } from './ui/admin-overlay.jsx';
import { readAdminBoothBinding, saveAdminBoothBinding } from '../utils/boothProject.js';
import { backendRequest, getBackendApiUrl } from '../utils/backendApi';

const projectPath = '/api/admin/projects';
const projectRecord = p => typeof p?.id === 'string' && Boolean(p.id.trim()) && typeof p.name === 'string' && Boolean(p.name.trim());
const newProjectId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');

export default function ProjectManager({ adminToken, onEditProject, owner = false }) {
  const [projects, setProjects] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState(null);
  const [isCreating, setIsCreating] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [newProjectName, setNewProjectName] = useState('');
  const [binding, setBinding] = useState(null);
  const [bindingStatus, setBindingStatus] = useState('loading');
  const [bindingNote, setBindingNote] = useState('');
  const [choice, setChoice] = useState(null);
  const [savingBinding, setSavingBinding] = useState(false);
  const bindingRequest = useRef(null);
  const listRequest = useRef(null);
  const createOp = useRef(null);
  const createBusy = useRef(false);
  const choiceOpener = useRef(null);
  const activeStatus = useRef(null);
  const deleteOpener = useRef(null);
  const deleteBusy = useRef(false);
  const [projectDelete, setProjectDelete] = useState(null);
  const [projectDeleting, setProjectDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const readBinding = async () => {
    if (!owner || !adminToken || bindingRequest.current) return;
    const request = new AbortController();
    bindingRequest.current = request;
    setBindingStatus('loading');
    setBindingNote('');
    const timeout = setTimeout(() => request.abort(),6500);
    try {
      const value = await readAdminBoothBinding(adminToken, request.signal);
      if (bindingRequest.current === request) { setBinding(value); setBindingStatus('ready'); }
    } catch (error) {
      if (bindingRequest.current !== request) return;
      setBindingStatus(error.status === 404 ? 'unsupported' : 'error');
      setBindingNote(error.status === 404 ? 'Backend ini belum mendukung aktivasi proyek.' : adminErrorText(error,'Status proyek belum dapat dipastikan. Muat ulang status sebelum mengaktifkan.'));
    } finally {
      clearTimeout(timeout);
      if (bindingRequest.current === request) bindingRequest.current = null;
    }
  };

  useEffect(() => {
    void readBinding();
    return () => {
      const request = bindingRequest.current;
      bindingRequest.current = null;
      request?.abort();
    };
  }, [adminToken, owner]);

  const proposeActivation = (event, project) => {
    if (!owner || bindingStatus !== 'ready' || !binding || bindingRequest.current || choice) return;
    choiceOpener.current = event.currentTarget;
    setNotice(null);
    setChoice({project, previous:binding});
  };

  const confirmActivation = async () => {
    if (!owner || !choice || bindingRequest.current) return;
    const request = new AbortController();
    bindingRequest.current = request;
    setSavingBinding(true);
    setBindingNote('');
    const timeout = setTimeout(() => request.abort(),6500);
    try {
      const next = await saveAdminBoothBinding(adminToken, choice.previous, choice.project, request.signal);
      if (bindingRequest.current !== request) return;
      setBinding(next);
      setBindingStatus('ready');
      setNotice(adminNotice('success','Proyek aktif untuk sesi baru sudah berubah.'));
    } catch (err) {
      if (bindingRequest.current !== request) return;
      setBindingStatus('error');
      setBindingNote(adminErrorText(err,'Perubahan belum terkonfirmasi. Muat ulang status sebelum mencoba lagi.'));
    } finally {
      clearTimeout(timeout);
      if (bindingRequest.current === request) {
        bindingRequest.current = null;
        setSavingBinding(false);
        setChoice(null);
        window.requestAnimationFrame(() => activeStatus.current?.focus());
      }
    }
  };

  const activeName = !binding?.configured ? 'Belum ditetapkan di server'
    : binding.project?.name || 'Setelan umum';

  const fetchProjects = async () => {
    listRequest.current?.abort();
    const request = new AbortController();
    listRequest.current = request;
    setIsLoading(true);
    setLoadError('');
    try {
      const data = await backendRequest(projectPath, adminToken,{signal:request.signal,cache:'no-store'});
      if (!Array.isArray(data) || !data.every(projectRecord)) throw new Error();
      if (!request.signal.aborted) setProjects(data);
    } catch (err) {
      if (!request.signal.aborted) setLoadError(adminErrorText(err,'Daftar proyek belum dapat dimuat. Muat ulang untuk memeriksa data terbaru.'));
    } finally {
      if (!request.signal.aborted) setIsLoading(false);
    }
  };

  useEffect(() => {
    if (adminToken) void fetchProjects();
    return () => listRequest.current?.abort();
  }, [adminToken]);

  const openCreate = () => {
    if (!owner) return;
    createOp.current = null;
    setNewProjectName('');
    setCreateError('');
    setNotice(null);
    setIsCreating(true);
  };
  const handleCreate = async e => {
    e.preventDefault();
    const name = newProjectName.trim();
    if (!owner || !name || createBusy.current) return;
    createBusy.current = true;
    setCreating(true);
    setCreateError('');
    try {
      // Hold one ID for a draft. A dropped confirmation can be checked without
      // making a second project or treating a malformed response as success.
      const op = createOp.current ??= {id:newProjectId(), uncertain:false};
      let saved;
      if (op.uncertain) {
        try {
          saved = await backendRequest(projectPath+'/'+encodeURIComponent(op.id),adminToken,{cache:'no-store'});
          if (!projectRecord(saved) || saved.id !== op.id || saved.name !== name) throw new Error();
        } catch (err) {
          if (err.status !== 404) throw err;
          op.uncertain = false;
        }
      }
      if (!saved) {
        try {
          saved = await backendRequest(projectPath,adminToken,{method:'POST',body:JSON.stringify({id:op.id,name})});
          if (!projectRecord(saved) || saved.id !== op.id || saved.name !== name) throw new Error();
        } catch (err) { op.uncertain = !err.status; throw err; }
      }
      createOp.current = null;
      setNewProjectName('');
      setIsCreating(false);
      setProjects(rows => [saved,...rows.filter(row=>row.id!==saved.id)]);
      setNotice(adminNotice('success',`Proyek “${name}” berhasil dibuat.`));
    } catch (err) {
      setCreateError(adminErrorText(err,'Pembuatan proyek belum terkonfirmasi. Nama tetap tersedia; coba simpan lagi atau periksa daftar proyek.'));
    } finally { createBusy.current=false; setCreating(false); }
  };

  const handleDelete = async () => {
    if (!owner || !projectDelete || projectDelete.id === binding?.project?.id || deleteBusy.current) return;
    deleteBusy.current = true;
    setProjectDeleting(true);
    setDeleteError('');
    try {
      const saved = await backendRequest(projectPath+'/'+encodeURIComponent(projectDelete.id), adminToken, {method:'DELETE'});
      if (saved?.success !== true) throw new Error();
      setProjects(previous => previous.filter(item => item.id !== projectDelete.id));
      setNotice(adminNotice('success',`Proyek “${projectDelete.name}” berhasil dihapus.`));
      setProjectDelete(null);
    } catch (err) {
      setDeleteError(adminErrorText(err,err.status===409 ? 'Proyek ini masih aktif. Aktifkan proyek lain sebelum menghapusnya.' : 'Penghapusan proyek belum terkonfirmasi. Periksa daftar sebelum mencoba lagi.'));
    } finally { deleteBusy.current = false; setProjectDeleting(false); }
  };

  return (
    <section className="admin-ui-panel">
      <AdminPageHeader title="Proyek" description="Aktivasi tidak mengubah sesi yang sudah dimulai.">
        {owner && !isCreating && <Button type="button" onClick={openCreate}>Buat Baru</Button>}
      </AdminPageHeader>
      <AdminNotice notice={notice} onDismiss={()=>setNotice(null)} />
      {owner && <section className="admin-ui-project-activation" aria-labelledby="admin-active-project-heading">
        <div>
          <h2 id="admin-active-project-heading">Proyek aktif untuk sesi baru</h2>
          <p tabIndex={-1} ref={activeStatus} role="status">{bindingStatus === 'ready' ? activeName
            : bindingStatus === 'loading' ? 'Memuat status…'
            : binding?.configured ? `Terakhir dikonfirmasi: ${activeName}` : 'Belum dapat dipastikan'}</p>
          {bindingStatus === 'ready' && !binding.configured && <small>Setelan lama tidak dipindah otomatis.</small>}
        </div>
        <div className="admin-ui-actions">
          <Button type="button" variant="ghost" disabled={bindingStatus === 'loading' || savingBinding} onClick={() => { void readBinding(); }}>
            Muat ulang status
          </Button>
          {bindingStatus === 'ready' && (!binding.configured || binding.project) &&
            <Button type="button" variant="outline" onClick={event => proposeActivation(event,null)}>Gunakan setelan umum</Button>}
        </div>
      </section>}
      {bindingNote && <AdminNotice notice={adminNotice(bindingStatus==='unsupported'?'info':'error',bindingNote)} />}
      {loadError && <AdminNotice notice={adminNotice('error',loadError)} onAction={fetchProjects} actionLabel="Muat ulang proyek" busy={isLoading} />}
      {owner && isCreating && <form onSubmit={handleCreate} className="admin-ui-project-form">
        <label>Nama proyek
          <AdminInput className="admin-ui-input" value={newProjectName} autoFocus required disabled={creating}
            onChange={event => setNewProjectName(event.target.value)} />
        </label>
        {createError && <AdminNotice notice={adminNotice('error', createError)} />}
        <div className="admin-ui-actions">
          <Button type="submit" disabled={creating || !newProjectName.trim()}>{creating?'Menyimpan…':'Simpan'}</Button>
          <Button type="button" variant="outline" disabled={creating} onClick={() => setIsCreating(false)}>Batal</Button>
        </div>
      </form>}
      {isLoading && <p className="admin-ui-empty" role="status">Memuat proyek…</p>}
      {!isLoading && !loadError && !projects.length && <p className="admin-ui-empty" role="status">Belum ada proyek. {owner && 'Pilih Buat Baru untuk memulai.'}</p>}
      {!!projects.length && <ul className="admin-ui-list admin-ui-project-list">
          {projects.map(project => (
            <li key={project.id}>
              <div className="admin-ui-project-identity">
                {project.coverImage && <img src={project.coverImage.startsWith('/') ? `${getBackendApiUrl()}${project.coverImage}` : project.coverImage}
                  alt="" loading="lazy" />}
                <h3>{project.name}</h3>
              </div>
              <div className="admin-ui-actions">
                <Button type="button" variant="outline" title="Edit Pengaturan Kiosk" onClick={() => onEditProject?.(project.id)}>Edit proyek</Button>
                {bindingStatus === 'ready' && binding?.project?.id === project.id && <span className="admin-ui-status" data-tone="positive">Aktif</span>}
                {owner && bindingStatus === 'ready' && binding?.project?.id !== project.id &&
                  <Button type="button" variant="outline" onClick={event => proposeActivation(event,project)}>Aktifkan untuk sesi baru</Button>}
                {owner && <Button type="button" variant="ghost" className="admin-ui-danger" disabled={binding?.project?.id === project.id}
                  onClick={event => { deleteOpener.current = event.currentTarget; setNotice(null); setDeleteError(''); setProjectDelete({id:project.id,name:project.name}); }}
                  aria-label={`Hapus proyek ${project.name}`}>Hapus</Button>}
              </div>
            </li>
          ))}
        </ul>}
      {owner && projectDelete && <AdminConfirm title={'Hapus proyek '+projectDelete.name+'?'}
        description="Setelan proyek ini akan ikut dihapus." opener={deleteOpener}
        pending={projectDeleting} error={deleteError} onClose={() => setProjectDelete(null)} onConfirm={handleDelete} />}
      {choice && <AdminDialog labelId="admin-project-confirm-heading" title="Aktifkan untuk sesi baru?" opener={choiceOpener}
        onDismiss={() => setChoice(null)} dismissDisabled={savingBinding}>
        <h2 id="admin-project-confirm-heading">Aktifkan untuk sesi baru?</h2>
        <p className="admin-ui-project-confirm">Beralih dari <strong>{choice.previous.configured ? choice.previous.project?.name || 'Setelan umum' : 'belum ditetapkan di server'}</strong> ke <strong>{choice.project?.name || 'Setelan umum'}</strong>. Sesi yang sudah dimulai tidak berubah.</p>
        <div className="admin-ui-actions admin-ui-actions-end">
          <Button variant="outline" type="button" data-admin-dialog-focus className="admin-ui-button-cancel" disabled={savingBinding} onClick={() => setChoice(null)}>Batal</Button>
          <Button type="button" disabled={savingBinding} onClick={() => { void confirmActivation(); }}>
            {savingBinding ? 'Mengaktifkan…' : 'Konfirmasi aktivasi'}
          </Button>
        </div>
      </AdminDialog>}
    </section>
  );
}
