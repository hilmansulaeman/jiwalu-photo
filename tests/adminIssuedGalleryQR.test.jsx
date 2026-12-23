// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import AdminIssuedGalleryQR,{originalGalleryQR} from '../src/components/AdminIssuedGalleryQR.jsx';

const id='qr-synthetic-active', origin='http://192.168.24.9:8799',end='2034-08-01T00:05:00Z';
const now=Date.parse('2034-08-01T00:00:00Z'), expiry=Date.parse(end),api='/api/admin/sessions/'+id+'/gallery-qr';
const data={sessionId:id,guestUrl:origin+'/g/'+id+'/'+'a'.repeat(43),expiresAt:end};
const result=(data,status=200)=>({status,ok:status===200,json:async()=>({data})});
describe('matching a server-issued gallery QR',()=>{
 it('requires the exact verified private origin, session, expiry and canonical guest path',()=>{
   expect(originalGalleryQR(data,id,origin,expiry,now)).toBe(data.guestUrl);
   for(const guestUrl of [origin+'/gallery/'+id, data.guestUrl+'?',data.guestUrl+'#',data.guestUrl+'\n',
     data.guestUrl.replace(id,'another'),data.guestUrl.replace(origin,'http://other.invalid'),
     data.guestUrl.replace(origin,origin+'/..'),data.guestUrl+'/asset/0']) {
     expect(originalGalleryQR({...data,guestUrl},id,origin,expiry,now)).toBe('');
   }
   for(const o of ['http://127.0.0.1:8799','https://outside.invalid','','http://192.168.24.10:8799'])
     expect(originalGalleryQR(data,id,o,expiry,now)).toBe('');
   expect(originalGalleryQR(data,id,origin,expiry,expiry)).toBe('');
   expect(originalGalleryQR(data,id,origin,expiry+1,now)).toBe('');
   expect(originalGalleryQR({...data,sessionId:'foreign'},id,origin,expiry,now)).toBe('');
 });
});

let host,root,fetcher,qrResult,health;
const render=(sessionId=id,adminToken='admin-test-token')=>act(async()=>root.render(<AdminIssuedGalleryQR sessionId={sessionId} adminToken={adminToken} expiresAt={expiry}/>));
const click=()=>act(async()=>host.querySelector('button').click());
const picture=()=>host.querySelector('svg[role="img"]');
beforeEach(()=>{
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.useFakeTimers();vi.setSystemTime(now);
 qrResult=()=>result(data);health=()=>result({galleryVersion:2,lanGalleryOrigin:origin});
 fetcher=vi.fn((url,opts)=>{const path=new URL(url,window.location.origin);
   if(path.origin!==window.location.origin || path.pathname.startsWith('/g/'))throw new Error('not the local admin API');
   if(path.pathname===api)return Promise.resolve(qrResult());
   if(path.pathname==='/health')return Promise.resolve(health());
   throw new Error('unexpected request');
 });
 vi.stubGlobal('fetch',fetcher);host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.useRealTimers();vi.unstubAllGlobals();});
it('requests only on click, never requests/copies the guest URL, hides on demand or timeout',async()=>{
 await render();expect(fetcher).not.toHaveBeenCalled();await click();expect(picture()).toBeTruthy();
 expect(fetcher.mock.calls).toHaveLength(2);expect(fetcher.mock.calls[0][1]).toMatchObject({cache:'no-store',redirect:'error',method:'GET',credentials:'omit',headers:{Authorization:'Bearer admin-test-token'}});
 expect(fetcher.mock.calls[1][1].headers).toBeUndefined();expect(host.innerHTML).not.toContain(data.guestUrl);
 expect(host.querySelector('a')).toBeNull();await click();expect(picture()).toBeNull();expect(fetcher.mock.calls).toHaveLength(2);
 await click();await act(async()=>vi.advanceTimersByTime(60001));expect(picture()).toBeNull();
});
it('clears the QR immediately when leaving the page, going offline, or switching identity',async()=>{
 await render();await click();await act(async()=>window.dispatchEvent(new Event('pagehide')));expect(picture()).toBeNull();
 await click();await act(async()=>window.dispatchEvent(new Event('offline')));expect(picture()).toBeNull();
 await click();await render(id,'other-account');expect(picture()).toBeNull();
});
it('prevents double requests and ignores a response after session switch',async()=>{
 let done;qrResult=()=>new Promise(resolve=>{done=resolve;});await render();await click();await click();
 expect(fetcher.mock.calls).toHaveLength(1);await render('different');await act(async()=>done(result(data)));
 expect(fetcher.mock.calls).toHaveLength(1);expect(picture()).toBeNull();
});
it.each([401,403,404,409,410,500,503])('never shows a QR or requests the guest on HTTP %s',async code=>{
 qrResult=()=>result({guestUrl:data.guestUrl},code);await render();await click();
 expect(fetcher.mock.calls).toHaveLength(1);expect(picture()).toBeNull();expect(host.textContent).not.toContain(data.guestUrl);
});
it('rejects stale receipt when local listener no longer advertises the same private origin',async()=>{
 health=()=>result({galleryVersion:2,lanGalleryOrigin:''});await render();await click();
 expect(picture()).toBeNull();expect(host.textContent).toContain('Wi-Fi asli belum tersedia');
});
