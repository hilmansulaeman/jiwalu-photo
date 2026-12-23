import {useEffect,useRef,useState} from 'react';
import { Image as ImageIcon, Info, Upload } from 'lucide-react';
import { backendRequest } from '../utils/backendApi.js';
import { GIF_ART_PATH,GIF_ART_PRESETS,gifArtworkDraft,blankGifArtwork,previewGifArt,checkedGifArtRows,gifArtReceipt,saveGifArtwork,GIF_RESIZE_SIZES,storedGifPngSource,readGifResizeSource,resizeGifArtwork } from '../utils/adminGifArtwork.js';
import AdminNotice, {adminNotice,adminErrorText} from './AdminNotice.jsx';
import {AdminButton,AdminNativeSelect} from './ui/admin-form.jsx';
import {AdminDialog} from './ui/admin-overlay.jsx';
import {Alert,AlertTitle,AlertDescription} from './ui/admin-registry/alert.jsx';
import './AdminGifArtworkDialog.css';

const newId=()=> 'custom_'+Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
function ArtworkPreview({src,dimensions,name,empty}) {
  const [actual,setActual]=useState(null),[broken,setBroken]=useState(false);
  const bounds=dimensions||actual;
  return <figure className="jw-gif-art-preview">
    <div className="jw-gif-checker">{src&&!broken?<img src={src} alt={'Pratinjau frame '+name} referrerPolicy="no-referrer"
      onLoad={e=>setActual([e.currentTarget.naturalWidth,e.currentTarget.naturalHeight])} onError={()=>setBroken(true)}/>
      :<div className="jw-gif-art-empty"><ImageIcon aria-hidden="true"/><span>{empty||'Pratinjau frame tidak tersedia.'}</span></div>}</div>
    {bounds&&src&&!broken&&<figcaption>{bounds[0]} × {bounds[1]} px</figcaption>}
  </figure>;
}
export default function AdminGifArtworkDialog({mode,kioskName,apiBase,token,restoreFocusRef,onClose,onSaved}){
  const edit=mode==='ubah', [rows,setRows]=useState(null),[selection,pick]=useState(''), [draft,setDraft]=useState(null);
  const [loadError,setLoadError]=useState(''),[reload,setReload]=useState(0),[error,setError]=useState(''),[stale,setStale]=useState(false);
  const [reading,setReading]=useState(false),[saving,setSaving]=useState(false);
  const [resizeTarget,setResizeTarget]=useState(''),[resizeBasis,setResizeBasis]=useState(null);
  const work=useRef(null), mounted=useRef(true),critical=useRef(false), stableId=useRef(null), uncertain=useRef(false),fileInput=useRef(null);
  const selected=rows?.find(i=>i.id===selection), creating=rows?.length===0;
  const address=edit&&draft ? draft.url : previewGifArt(selected?.imageUrl,apiBase);
  const editable=creating||!!(selected && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(selected.id) &&
    typeof selected.updatedAt==='string'&&!selected.updatedAt.startsWith('0001-')&&Number.isFinite(Date.parse(selected.updatedAt)));
  const busy=reading||saving;
  const originalPng=resizeBasis?.source ?? (draft
    ? draft.preset||draft.resizedFrom ? null : draft.file
    : storedGifPngSource(selected?.imageUrl,apiBase));
  const targetSize=GIF_RESIZE_SIZES.find(([w,h])=>w+'x'+h===resizeTarget);
  const wrongResizeSize=!!draft?.resizedFrom&&draft.width+'x'+draft.height!==resizeTarget;
  const readRows=(signal)=>backendRequest(GIF_ART_PATH,token,{apiBase,signal,cache:'no-store',redirect:'error'}).then(checkedGifArtRows);
  useEffect(()=>{
    const req=new AbortController();mounted.current=true;
    setRows(null);setLoadError('');pick('');setDraft(null);setError('');setStale(false);uncertain.current=false;stableId.current=null;setReading(false);
    setResizeBasis(null);setResizeTarget('');
    readRows(req.signal).then(all=>{if(!req.signal.aborted){setRows(all);pick(all.length===1?all[0].id:'');}}).catch(e=>{
      if(!req.signal.aborted)setLoadError(adminErrorText(e,'Koleksi frame GIF belum bisa dimuat.'));
    });
    return ()=>{mounted.current=false;req.abort();work.current?.abort();work.current=null;};
  },[mode,apiBase,token,reload]);
  const stopPreview=()=>{
    work.current?.abort();work.current=null;setReading(false);
  };
  const select=(id)=>{
    stopPreview();pick(id);setDraft(null);setError('');setStale(false);uncertain.current=false;
    setResizeBasis(null);setResizeTarget('');
  };
  const prepare=async (fn,isResize=false)=>{
    if(!editable||critical.current||stale)return;
    work.current?.abort();const req=new AbortController();work.current=req;setReading(true);setError('');
    // An invalid replacement must not silently save the previous draft.
    setDraft(null);uncertain.current=false;
    if (!isResize) { setResizeBasis(null);setResizeTarget(''); }
    try{const found=await fn(req.signal);if(!req.signal.aborted)setDraft(found);}
    catch(e){if(!req.signal.aborted)setError(e.message||'File belum bisa dibuka.');}
    finally{if(work.current===req){work.current=null;setReading(false);}}
  };
  const previewResize=()=>{
    if (!originalPng||!targetSize||busy||work.current||!editable||critical.current||stale) return;
    const basis=resizeBasis || {source:originalPng,priorDraft:draft,file:null};
    setResizeBasis(basis);
    void prepare(async signal=>{
      // Cache the exact original bytes for all sizes in this draft. Never
      // rescale a preview that already contains margins.
      basis.file ??= await readGifResizeSource(basis.source,apiBase,signal);
      signal.throwIfAborted();
      return resizeGifArtwork(basis.file,targetSize[0],targetSize[1],signal);
    },true);
  };
  const revertResize=()=>{
    if (!resizeBasis||critical.current||stale) return;
    stopPreview();setDraft(resizeBasis.priorDraft);setResizeBasis(null);setResizeTarget('');setError('');uncertain.current=false;
  };
  const save=async()=>{
    if(!edit||!draft||!editable||busy||wrongResizeSize||work.current||critical.current||stale)return;
    critical.current=true;setSaving(true);setError('');
    const id=selected?.id||(stableId.current??=newId());
    try{
      if(uncertain.current){
        const state=await readRows(), row=state.find(v=>v.id===id);
        if(gifArtReceipt(row,id,draft,selected)){if(mounted.current)onSaved();return;}
        if(selected ? !row||row.updatedAt!==selected.updatedAt : state.length!==0)throw Object.assign(new Error(),{status:409});
      }
      await saveGifArtwork(apiBase,token,id,selected,draft);
      if(mounted.current)onSaved();
    }catch(e){
      uncertain.current=!e.status||e.status>=500;
      if(mounted.current){setStale(e.status===409);setError(e.status===409?'Koleksi sudah berubah. Tidak ada data yang ditimpa. Muat ulang untuk memilih lagi.':
        e.status===413?'File melebihi batas ukuran 3 MB.':e.status===422?'Server tidak menerima PNG ini. Gunakan PNG transparan tanpa animasi.':
          adminErrorText(e,'Perubahan belum terkonfirmasi. Draf tetap ada. Coba simpan lagi.'));}
    }finally{critical.current=false;if(mounted.current)setSaving(false);}
  };
  return <AdminDialog open title={edit?'Ubah Frame GIF':kioskName} description={edit?kioskName:'Pratinjau Frame GIF'} restoreFocusRef={restoreFocusRef}
    className={'jw-gif-art-dialog '+(edit?'jw-gif-art-edit':'jw-gif-art-view')} dismissDisabled={saving} onOpenChange={show=>{if(!show&&!critical.current)onClose();}}>
    <div className="jw-gif-dialog-body">
      {edit&&<Alert role="note" className="jw-gif-info"><Info aria-hidden="true"/><AlertTitle>Informasi</AlertTitle><AlertDescription>Gunakan frame PNG transparan, maksimal 3 MB.</AlertDescription></Alert>}
      {loadError?<AdminNotice notice={adminNotice('error',loadError)} onAction={()=>setReload(n=>n+1)}/>:
       !rows?<p role="status">Memuat frame GIF…</p>:<>
        {rows.length>1&&<label className="jw-gif-choose">Pilih frame dari koleksi
          <AdminNativeSelect aria-label="Pilih frame dari koleksi" value={selection} disabled={saving} onChange={e=>select(e.target.value)}>
            <option value="">Pilih frame…</option>{rows.map((v,i)=><option value={v.id} key={v.id}>{i+1}. {v.name||'Tanpa nama'}{v.active?'':' (nonaktif)'}</option>)}
          </AdminNativeSelect></label>}
        <ArtworkPreview key={address||selected?.id||'empty'} src={address} dimensions={draft?[draft.width,draft.height]:null} name={selected?.name||kioskName}
          empty={!selected&&!draft?(creating?'Belum ada frame GIF.':'Pilih frame untuk melihat pratinjau.'):undefined}/>
        {edit&&<>
          <div className="jw-gif-source"><div><p>Pastikan Frame GIF transparan.</p>
            <small>{creating?'Belum ada frame. Perbarui untuk menyimpan frame pertama.':selected&&!editable?'Versi frame ini belum tersedia. Tidak dapat ditimpa.':'PNG tanpa animasi · Maks. 3 MB'}</small></div>
            <AdminButton type="button" variant="outline" disabled={!editable||saving||stale} onClick={()=>fileInput.current?.click()}><Upload aria-hidden="true"/> Ganti Frame</AdminButton>
            <input type="file" aria-label="File PNG transparan" accept=".png,image/png" hidden ref={fileInput} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void prepare(signal=>gifArtworkDraft(f,signal));}}/></div>
          <section className="jw-gif-resize" aria-labelledby="gif-resize-title">
            <h3 id="gif-resize-title">Ubah ukuran desain</h3>
            <p>Desain tetap utuh dan proporsional. Ruang tambahan di kanvas tetap transparan; desain tidak dipaksa memenuhi tepi.</p>
            {!originalPng && <p>Pilih desain PNG transparan yang sudah ada atau unggah desain. Template kosong bukan sumber desain.</p>}
            <div className="jw-gif-resize-controls">
              <label className="jw-gif-choose">Ukuran hasil
                <AdminNativeSelect aria-label="Ukuran hasil" value={resizeTarget} disabled={!originalPng||busy||stale}
                  onChange={event=>setResizeTarget(event.target.value)}>
                  <option value="">Pilih ukuran</option>
                  {GIF_RESIZE_SIZES.map(([w,h])=><option key={w+'x'+h} value={w+'x'+h}>{w} × {h} px · {w===h?'Persegi':w>h?'Lanskap':'Potret'}</option>)}
                </AdminNativeSelect>
              </label>
              <AdminButton type="button" variant="outline" disabled={!originalPng||!targetSize||!editable||busy||stale}
                onClick={previewResize}>Pratinjau ukuran</AdminButton>
            </div>
            {draft?.resizedFrom && <p role="status">{wrongResizeSize?'Tampilkan pratinjau ukuran baru sebelum menyimpan.':
              `Desain ${draft.resizedFrom.width} × ${draft.resizedFrom.height} menjadi ${draft.width} × ${draft.height} px. Belum disimpan.`}</p>}
            {resizeBasis && <AdminButton type="button" variant="ghost" className="w-fit" disabled={saving||stale}
              onClick={revertResize}>Urungkan ubah ukuran</AdminButton>}
          </section>
          <section className="jw-gif-presets"><h3>Template PNG kosong</h3>
            {GIF_ART_PRESETS.map(([ratio,sizes])=><div className="jw-gif-preset-row" key={ratio}><span>{ratio}</span>
              <div>{sizes.map(([w,h])=><AdminButton key={w+'x'+h} type="button" variant="outline" size="sm" disabled={!editable||saving||stale}
                aria-label={ratio+' '+(w===h?'Persegi':w>h?'Landscape':'Portrait')+' '+w+' × '+h+' px'}
                aria-pressed={!!draft&&draft.width===w&&draft.height===h&&draft.preset===true}
                onClick={()=>void prepare(async signal=>({...await blankGifArtwork(w,h,signal),preset:true}))}>
                {w===h?'Persegi':w>h?'Landscape':'Portrait'} <small>{w} × {h}</small></AdminButton>)}</div></div>)}
          </section></>}
       </>}
    </div>
    <footer className="jw-gif-dialog-footer">
      {reading&&<p role="status">Menyiapkan pratinjau…</p>}
      {error&&<AdminNotice notice={adminNotice('error',error)} actionLabel="Muat ulang koleksi" onAction={stale?()=>setReload(n=>n+1):undefined}/>}
      <div><AdminButton type="button" variant="outline" disabled={saving} onClick={()=>{if(!critical.current)onClose();}}>{edit?'Batal':'Tutup pratinjau'}</AdminButton>
        {edit&&<AdminButton type="button" disabled={!draft||!editable||busy||wrongResizeSize||stale} onClick={save}>{saving?'Menyimpan…':'Perbarui Frame GIF'}</AdminButton>}</div>
    </footer>
  </AdminDialog>;
}
