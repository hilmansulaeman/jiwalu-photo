// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import ProjectManager from '../src/components/ProjectManager.jsx';
import FrameGifManager from '../src/components/FrameGifManager.jsx';

let node,root,fixture,api;
const reply=(data,status=200)=>Promise.resolve({ok:status>=200&&status<300,status,json:async()=>status>=400?{error:{message:'private-raw-diagnostic'}}:{data}});
const fakeBinding={configured:false,revision:0,project:null,boothProjectVersion:1};
const project={id:'project-one',name:'Uji A',settings:{}};
const gif={id:'custom_A',name:'Koleksi A',active:true,imageUrl:'/sample.png',slotJson:'[]'};
const pPath='/api/admin/projects', gPath='/api/admin/frames_gif';
const btn=(name,scope=document)=>[...scope.querySelectorAll('button')].find(el=>el.textContent.trim()===name);
const click=el=>act(async()=>el.click());
const byNotice=(tone,scope=document)=>scope.querySelector('[data-admin-notice="'+tone+'"]');
const render=el=>act(async()=>root.render(el));
function type(field,value) {return act(async()=>{
  Object.getOwnPropertyDescriptor(field.constructor.prototype,'value').set.call(field,value);
  field.dispatchEvent(new Event('input',{bubbles:true}));
});}
const count=(path,method)=>api.mock.calls.filter(([url,opts])=>new URL(url,location.href).pathname===path&&(opts?.method||'GET')===method).length;
async function menu(label) {
  await act(async()=>btn('Tindakan').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true})));
  const item=[...document.querySelectorAll('[role="menuitem"]')].find(el=>el.textContent.trim()===label);
  await click(item);
}
beforeEach(()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('localStorage',{getItem:()=>null,setItem:()=>{},removeItem:()=>{}});
  fixture=()=>reply([]);
  api=vi.fn((url,opts={})=>{
    const path=new URL(url,location.href).pathname;
    if(path==='/api/admin/booth-project')return reply(fakeBinding);
    return fixture(path,opts);
  });
  vi.stubGlobal('fetch',api);
  node=document.createElement('div');document.body.append(node);root=createRoot(node);
});
afterEach(async()=>{
  await act(async()=>root.unmount());node.remove();vi.unstubAllGlobals();vi.restoreAllMocks();
});
describe('Project feedback against the server contract',()=>{
  it('separates load error from a true empty list and clears the alert on retry',async()=>{
    let missing=true;
    fixture=()=>missing?reply(null,503):reply([]);
    await render(<ProjectManager adminToken="fixture" owner/>);
    expect(byNotice('error').textContent).toContain('Daftar proyek');
    expect(node.textContent).not.toContain('private-raw');expect(node.textContent).not.toContain('Belum ada proyek');
    missing=false;await click(btn('Muat ulang proyek'));
    expect(byNotice('error')).toBeNull();expect(node.textContent).toContain('Belum ada proyek');
  });
  it('keeps the creation draft on rejection; a confirmed matching receipt renders success and one row',async()=>{
    let bad=true;
    fixture=(path,opts)=>opts.method==='POST' ? bad?reply(null,503):reply(JSON.parse(opts.body)) : reply([]);
    await render(<ProjectManager adminToken="fixture" owner/>);await click(btn('Buat Baru'));
    await type(node.querySelector('input'),'  Proyek Baru  ');await click(btn('Simpan'));
    expect(byNotice('error')).toBeTruthy();expect(byNotice('success')).toBeNull();
    expect(node.querySelector('input').value).toBe('  Proyek Baru  ');expect(node.textContent).not.toContain('private-raw');
    bad=false;await click(btn('Simpan'));
    expect(byNotice('success').textContent).toContain('Proyek Baru');expect(node.querySelectorAll('li h3')).toHaveLength(1);
    const payloads=api.mock.calls.filter(([,o])=>o.method==='POST').map(([,o])=>JSON.parse(o.body));
    expect(payloads[0].id).toBe(payloads[1].id);
  });
  it('reconciles a lost creation receipt without a duplicate project POST',async()=>{
    let saved;
    fixture=(path,opts)=>{
      if(opts.method==='POST'){saved=JSON.parse(opts.body);return reply({success:true});}
      if(saved&&path===pPath+'/'+saved.id)return reply(saved);
      return reply([]);
    };
    await render(<ProjectManager adminToken="fixture" owner/>);await click(btn('Buat Baru'));
    await type(node.querySelector('input'),'Editted');await click(btn('Simpan'));expect(byNotice('error')).toBeTruthy();
    await click(btn('Simpan'));expect(byNotice('success')).toBeTruthy();expect(count(pPath,'POST')).toBe(1);
  });
  it('does not remove a project for failed 200 body or cancel; exact success:true removes it',async()=>{
    let valid=false;
    fixture=(_,o)=>o.method==='DELETE'?reply({success:valid}):reply([project]);
    await render(<ProjectManager adminToken="fixture" owner/>);
    const start=()=>click(node.querySelector('[aria-label="Hapus proyek Uji A"]'));
    await start();await click(btn('Batal',document.querySelector('[role="dialog"]')));
    expect(count(pPath+'/'+project.id,'DELETE')).toBe(0);await start();
    await click(btn('Hapus',document.querySelector('[role="dialog"]')));
    expect(byNotice('success')).toBeNull();expect(node.querySelector('li h3').textContent).toBe(project.name);
    valid=true;await click(btn('Hapus',document.querySelector('[role="dialog"]')));
    expect(byNotice('success').textContent).toContain('dihapus');expect(node.querySelector('li h3')).toBeNull();
  });
  it('never provides Owner mutation controls to a read-only viewer',async()=>{
    fixture=()=>reply([project]);
    await render(<ProjectManager adminToken="fixture" owner={false}/>);
    expect(btn('Buat Baru')).toBeUndefined();expect(btn('Hapus')).toBeUndefined();expect(btn('Aktifkan untuk sesi baru')).toBeUndefined();
  });
});
describe('Legacy GIF collection feedback, only legacy API calls',()=>{
  it('does not misrepresent load failure as an empty collection; uses official alert and retry',async()=>{
    let fail=true;
    fixture=()=> fail?reply(null,503):reply([]);
    await render(<FrameGifManager adminToken="fixture"/>);
    expect(byNotice('error').textContent).toContain('Daftar');expect(node.textContent).not.toContain('Belum ada bingkai.');
    fail=false;await click(btn('Muat ulang'));expect(byNotice('error')).toBeNull();expect(node.textContent).toContain('Belum ada bingkai.');
  });
  it('handles a rejected blank create and confirms only a matching saved legacy record',async()=>{
    let bad=true;
    fixture=(_,opts)=>opts.method==='POST' ? bad?reply(null,503):reply(JSON.parse(opts.body)) : reply([]);
    await render(<FrameGifManager adminToken="fixture"/>);await click(btn('Buat Baru'));
    const dialog=()=>document.querySelector('[role="dialog"]');
    const named=()=>dialog().querySelector('input[aria-label="Nama bingkai"]');await type(named(),'Contoh');
    await click(btn('Buat Bingkai Kosong',dialog()));expect(byNotice('error',dialog())).toBeTruthy();expect(named().value).toBe('Contoh');
    expect(document.body.textContent).not.toContain('private-raw');expect(byNotice('success')).toBeNull();
    bad=false;await click(btn('Buat Bingkai Kosong',dialog()));expect(dialog()).toBeNull();
    expect(byNotice('success').textContent).toContain('Contoh');expect(node.querySelector('[aria-label="Contoh"]')).toBeTruthy();
  });
  it('avoids repeating a legacy POST after losing its acknowledgement',async()=>{
    let stored;
    fixture=(_,opts)=>{if(opts.method==='POST'){stored=JSON.parse(opts.body);return reply({success:true});}return reply(stored?[stored]:[]);};
    await render(<FrameGifManager adminToken="fixture"/>);await click(btn('Buat Baru'));await click(btn('Buat Bingkai Kosong'));
    expect(byNotice('error')).toBeTruthy();await click(btn('Buat Bingkai Kosong'));
    expect(count(gPath,'POST')).toBe(1);expect(byNotice('success')).toBeTruthy();
  });
  it('keeps the typed GIF URL and default slot on a rejected save; a later verified receipt reports success',async()=>{
    let fail=true;
    const chosen='https://fixture.invalid/frame.png';
    fixture=(_,opts)=>opts.method==='POST' ? fail?reply(null,503):reply(JSON.parse(opts.body)) :reply([]);
    await render(<FrameGifManager adminToken="fixture"/>);await click(btn('Buat Baru'));await click(btn('Unggah file'));
    const d=()=>document.querySelector('[role="dialog"]');
    await type(d().querySelector('[aria-label="URL gambar"]'),chosen);await click(btn('Tambah URL'));
    expect(byNotice('error',d())).toBeTruthy();expect(d().querySelector('[aria-label="URL gambar"]').value).toBe(chosen);expect(byNotice('success')).toBeNull();
    fail=false;await click(btn('Tambah URL'));expect(d()).toBeNull();
    expect(byNotice('success').textContent).toContain('satu kotak standar');expect(api.mock.calls.every(([u])=>new URL(u,location.href).pathname===gPath)).toBe(true);
    const two=api.mock.calls.filter(([,o])=>o.method==='POST').map(([,o])=>JSON.parse(o.body));expect(two[1].id).toBe(two[0].id);
  });
  it('shows an alert only for saved-asset loading when browsing a failed catalogue',async()=>{
    let reads=0;
    fixture=()=>++reads===2 ? reply(null,503) : reply([gif]);
    await render(<FrameGifManager adminToken="fixture"/>);await click(btn('Buat Baru'));await click(btn('Unggah file'));
    const dialog=document.querySelector('[role="dialog"]');expect(byNotice('error',dialog).textContent).toContain('Aset tersimpan');
    expect(node.querySelector('[aria-label="Koleksi A"]')).toBeTruthy();await click(btn('Muat ulang aset',dialog));
    expect(byNotice('error',dialog)).toBeNull();expect(dialog.querySelector('[aria-label="Koleksi A"]')).toBeTruthy();
    expect(count(gPath,'POST')).toBe(0);
  });
  it('rejects a fake successful GIF delete and accepts only the real 204 contract',async()=>{
    let valid=false;
    fixture=(_,opts)=>opts.method==='DELETE' ? valid?reply(null,204):reply({deleted:false}) :reply([gif]);
    await render(<FrameGifManager adminToken="fixture"/>);
    await click(node.querySelector('[aria-label="Koleksi A"]'));await menu('Hapus Bingkai');await click(btn('Hapus Bingkai'));
    expect(byNotice('error',document.querySelector('[role="dialog"]'))).toBeTruthy();expect(node.querySelector('[aria-label="Koleksi A"]')).toBeTruthy();
    valid=true;await click(btn('Hapus Bingkai'));expect(byNotice('success').textContent).toContain('dihapus');
    expect(node.querySelector('[aria-label="Koleksi A"]')).toBeNull();
  });
});
