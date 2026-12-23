// @vitest-environment jsdom
import React, { act } from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import AdminDashboard from '../src/components/AdminDashboard.jsx';
import { saveAdminKioskSettings } from '../src/utils/kioskConfig.js';
vi.mock('../src/utils/supabaseClient',()=>({supabase:null}));

const respond=(data,status=200)=>({ok:status>=200&&status<300,status,json:async()=>({data})});
const fail=(status=503)=>({ok:false,status,json:async()=>({error:{message:'PRIVATE_UPSTREAM_TRACE'}})});
const button=(name,el=document)=>[...el.querySelectorAll('button')].find(node=>node.textContent.trim()===name);
const dlg=()=>document.querySelector('[role=dialog]');
const tone=(tone,scope=document)=>scope.querySelector('[data-admin-notice='+tone+']');
const click=async el=>{expect(el).toBeTruthy();await act(async()=>el.click());};
const input=async(el,value)=>act(async()=>{
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,value);
  el.dispatchEvent(new Event('input',{bubbles:true}));
});
let host, root, storage, request, override, user;
const paths = () => request.mock.calls.map(([url,opts])=>[new URL(url,location.origin).pathname,opts?.method || 'GET']);
beforeEach(()=>{
  user={id:'admin-fixture',role:'owner',email:'admin@example.test'};
  storage=new Map([['urbanmenphoto_admin_token','synthetic-admin']]);
  vi.stubGlobal('localStorage',{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)});
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  override=()=>undefined;
  request=vi.fn(async (url,opts)=>{
    const route=new URL(url, location.origin).pathname;
    const injected=override(route,opts?.method||'GET',opts);
    if(injected!==undefined)return injected;
    if(route==='/api/admin/auth/me')return respond(user);
    if(route==='/health')return respond({ok:true});
    if(route==='/api/booth-project-status')return respond(null,404);
    if(route==='/api/settings')return respond({boothId:'sample'});
    if(['/api/frames','/api/admin/sessions','/api/admin/payments'].includes(route))return respond([]);
    throw Error('Unprovided synthetic route: '+route);
  });
  vi.stubGlobal('fetch',request);
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{
  await act(async()=>root.unmount());host.remove();window.history.replaceState({},'','/');vi.unstubAllGlobals();
});
async function render(route){
  window.history.replaceState({},'',route);
  await act(async()=>root.render(<AdminDashboard />));
}

describe('Verified global Admin notices and home route',()=>{
  it('Owner lands on Beranda, retains explicit Operasional and old Overview paths',async()=>{
    await render('/admin');
    expect(host.querySelector('main h1').textContent).toBe('Beranda');
    expect(host.querySelector('aside [data-slot=sidebar-menu-button]').textContent.trim()).toBe('Beranda');
    expect(paths()).toContainEqual(['/api/admin/payments','GET']);
    await click([...host.querySelectorAll('aside [data-slot=sidebar-menu-button]')].find(node=>node.textContent.trim()==='Operasional'));
    expect(location.pathname).toBe('/admin/operations');
    expect(host.textContent).toContain('Operasional booth');
    await act(async()=>{
      window.history.replaceState({},'','/admin/overview');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(location.pathname).toBe('/admin/overview');
    expect(host.querySelector('main h1').textContent).toBe('Beranda');
  });
  it('Staff lands on readiness without receiving data for analytics',async()=>{
    user={...user,role:'staff'};
    await render('/admin');
    expect(host.textContent).toContain('Operasional booth');
    expect(host.querySelector('aside [data-slot=sidebar-menu-button]').textContent.trim()).toBe('Operasional');
    expect(paths()).not.toContainEqual(['/api/admin/payments','GET']);
    await act(async()=>{
      window.history.replaceState({},'','/admin/overview');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(location.pathname).toBe('/admin');
    expect(host.textContent).toContain('Operasional booth');
    expect(paths()).not.toContainEqual(['/api/admin/sessions','GET']);
  });
  it('Team keeps drafts when the server denies or returns the wrong account, then verifies create and delete',async()=>{
    const saved={id:'staff-fixture',email:'staff@example.test',role:'staff'};
    let roster=[],writeMode='deny';
    override=(route,method)=>{
      if(route==='/api/admin/users' && method==='GET')return respond(roster);
      if(route==='/api/admin/users' && method==='POST'){
        if(writeMode==='deny')return fail(403);
        if(writeMode==='wrong')return respond({...saved,email:'different@example.test'},201);
        roster=[saved];return respond(saved,201);
      }
      if(route==='/api/admin/users/staff-fixture' && method==='DELETE') {
        if(writeMode==='wrong')return respond({success:true},200);
        roster=[];return respond(null,204);
      }
    };
    await render('/admin/admin_users');
    await click(button('Tambah User',host));
    await input(dlg().querySelector('#admin-team-email'), saved.email);
    await input(dlg().querySelector('#admin-team-password'),'synthetic-test-only');
    await click(button('Tambah User',dlg()));
    expect(tone('error',dlg()).textContent).toContain('Akses ditolak');
    expect(dlg().textContent).not.toContain('PRIVATE_UPSTREAM_TRACE');
    expect(dlg().querySelector('#admin-team-email').value).toBe(saved.email);
    writeMode='wrong';
    await click(button('Tambah User',dlg()));
    expect(tone('error',dlg()).textContent).toContain('belum terkonfirmasi');
    expect(tone('success',host)).toBeNull();
    writeMode='okay';
    await click(button('Tambah User',dlg()));
    expect(dlg()).toBeNull();
    expect(tone('success',host).textContent).toContain('berhasil ditambahkan');
    await click(button('Delete',host));
    writeMode='wrong';
    await click(button('Delete User',dlg()));
    expect(tone('error',dlg()).textContent).toContain('belum terkonfirmasi');
    expect(host.querySelector('table').textContent).toContain(saved.email);
    writeMode='okay';
    await click(button('Delete User',dlg()));
    expect(tone('success',host).textContent).toContain('berhasil dihapus');
    expect(host.textContent).not.toContain(saved.email);
  });
  it('Session detail rejects an unrelated 200 response and real 204 is required for removal',async()=>{
    const row={id:'session-fixture',shortCode:'QA-CODE',status:'paid'};
    let matched=false,deleted=false;
    override=(route,method)=>{
      if(route==='/api/admin/sessions')return respond([row]);
      if(route==='/api/admin/sessions/session-fixture' && method==='GET')return respond({
        session:matched?row:{id:'unrelated-session',status:'shoud-not-render'},payments:[],messages:[],auditLogs:[]
      });
      if(route==='/api/admin/sessions/session-fixture' && method==='DELETE')return respond(null,deleted?204:200);
    };
    await render('/admin/gallery');
    await click(button('Detail',host));
    expect(tone('error',dlg()).textContent).toContain('Detail sesi belum dapat dimuat');
    expect(dlg().textContent).not.toContain('unrelated-session');
    matched=true;await click(button('Coba lagi',dlg()));
    expect(tone('error',dlg())).toBeNull();
    await click(dlg().querySelector('[data-slot=dialog-close]'));
    await click(button('Hapus',host));
    await click(button('Hapus',dlg()));
    expect(tone('error',dlg()).textContent).toContain('belum terkonfirmasi');
    expect(host.querySelector('table').textContent).toContain('QA-CODE');
    deleted=true;await click(button('Hapus',dlg()));
    expect(tone('success',host).textContent).toContain('QA-CODE');
    expect(host.querySelector('table')).toBeNull();
  });
  it('keeps an unchanged settings acknowledgement from reaching the booth cache',async()=>{
    storage.set('potobox_kiosk_settings',JSON.stringify({boothId:'fixture',sessionTimer:3}));
    override=(route,method,opts)=>{
      if(route==='/api/settings' && method==='POST')return respond({...JSON.parse(opts.body), sessionTimer:3});
    };
    await expect(saveAdminKioskSettings({settings:{boothId:'fixture',sessionTimer:9}})).rejects.toThrow('Konfirmasi');
    expect(JSON.parse(storage.get('potobox_kiosk_settings')).sessionTimer).toBe(3);
  });
});
