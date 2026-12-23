// @vitest-environment jsdom
import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import App from '../src/App.jsx';
import {readNewBoothSession} from '../src/utils/boothProject.js';

vi.mock('../src/components/LandingPage.jsx',()=>({
  default:({onStart})=><button onClick={onStart}>Mulai fixture</button>,
}));
vi.mock('../src/components/PaymentView.jsx',()=>({
  default:({onPaymentSuccess})=><button onClick={()=>onPaymentSuccess({
    session:{id:'fixture-sesi',customerToken:'owner-token-fixture'},
    payment:{status:'paid',sessionId:'fixture-sesi'},
  })}>Pembayaran fixture</button>,
}));
vi.mock('../src/components/CameraView.jsx',()=>({
  default:({onFinishSession,poseLimit})=><>
    <button onClick={()=>onFinishSession([])}>Belum lengkap</button>
    <button onClick={()=>onFinishSession(Array.from({length:poseLimit},()=>({src:'never-upload-this-synthetic-photo'})))}>Pose diterima</button>
  </>,
}));
vi.mock('../src/components/StudioEditorView.jsx',()=>({default:()=> <h1>Editor fixture, tanpa galeri</h1>}));
vi.mock('../src/utils/boothProject.js',()=>({readNewBoothSession:vi.fn()}));
vi.mock('../src/utils/kioskConfig.js',async()=>{
  const original=await vi.importActual('../src/utils/kioskConfig.js');
  return {...original,syncKioskSettings:vi.fn(),getKioskSettings:()=>({sessionTimer:3})};
});
vi.mock('../src/utils/supabaseClient',()=>({supabase:null}));

let host,root,fetcher;
const asButton = label => [...host.querySelectorAll('button')].find(button=>button.textContent.trim()===label);
const click = label => act(async()=>asButton(label).click());

beforeEach(()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  Object.defineProperty(document,'hidden',{configurable:true,value:false});
  fetcher=vi.fn(()=>Promise.reject(new Error('No persistence in this fixture')));
  vi.stubGlobal('fetch',fetcher);
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{
  await act(async()=>root.unmount());host.remove();delete document.hidden;vi.unstubAllGlobals();
});

describe('Payment’s frame reference is recorded only after stable accepted poses',()=>{
  it.each([true,false])('keeps gallery-independent completion and negotiates metadata capability: %s',async trackCapturedFrame=>{
    readNewBoothSession.mockResolvedValueOnce({
      revision:0,trackCapturedFrame,frames:[{id:'custom_fixture',name:'Nama yang dipilih',frameImage:'data:image/png;base64,AA==',paperSize:'4r',
        slots:Array.from({length:6},(_,i)=>({id:'slot'+i,x:50,y:50+i*20,width:20,height:20,source:'photo_'+(i%3+1)}))}],
    });
    await act(async()=>root.render(<App />));
    await click('Mulai fixture');await click('Pembayaran fixture');
    const pick=host.querySelector('[aria-label="Pilihan frame"] button');
    await act(async()=>pick.click());await click('Lanjut ke kamera');
    await click('Belum lengkap');
    expect(fetcher).not.toHaveBeenCalled();
    await click('Pose diterima');
    expect(host.textContent).toContain('Editor fixture, tanpa galeri');
    expect(fetcher).toHaveBeenCalledTimes(trackCapturedFrame ? 1 : 0);
    if (trackCapturedFrame) {
      const [path,request]=fetcher.mock.calls[0];
      expect(path).toBe('/api/sessions/fixture-sesi/captured-frame');
      expect(request.method).toBe('PUT');
      expect(request.headers['X-Session-Token']).toBe('owner-token-fixture');
      expect(JSON.parse(request.body)).toEqual({frameId:'custom_fixture',frameName:'Nama yang dipilih'});
    }
  });
});
