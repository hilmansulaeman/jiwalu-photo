// @vitest-environment jsdom
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {describe,it,expect,vi} from 'vitest';
import {AdminFrameCatalog, FrameInspector} from '../src/components/AdminFrameCatalog.jsx';

const slot={x:8,y:15,width:100,height:80,source:'photo_1'};
const frame={id:'synthetic',name:'Templat Uji',active:true,url:'/synthetic-frame.png',slotJson:JSON.stringify({width:1200,height:1800,slots:[slot]})};
function html(overrides={}){return renderToStaticMarkup(<AdminFrameCatalog
  canManage={false} onCreate={vi.fn()} frames={[frame]} total={1} view="grid" onView={vi.fn()}
  query="" onQuery={vi.fn()} loading={false} failed={false} onRetry={vi.fn()} onInspect={vi.fn()} {...overrides} />);}
describe('Admin frame catalog presentation',()=>{
  it.each(['grid','list'])('preserves frame proportions and meaningful metadata in %s view',view=>{
    const result=html({view});
    expect(result).toContain('viewBox="0 0 1200 1800"');
    expect(result).toContain('href="/synthetic-frame.png"');
    expect(result).toContain('1 kotak');
    expect(result).toContain('aria-label="Templat Uji"');
    if (view === 'grid') expect(result).toContain('aria-description="1 kotak, aktif, 1200×1800 px"');
    expect(result).toContain('aria-haspopup="dialog"');
    expect(result.includes('data-slot="table"')).toBe(view === 'list');
    expect(result.includes('data-view="grid"')).toBe(view === 'grid');
    if (view === 'list') {
      expect(result).toContain('scope="col"'); expect(result).toContain('data-slot="table-cell"');
      const layout=new DOMParser().parseFromString(result,'text/html');
      expect(layout.querySelector('thead th:first-child').textContent).toBe('No.');
      expect(layout.querySelector('tbody td:first-child').textContent).toBe('1');
      expect(layout.querySelector('tbody tr').textContent).not.toContain('synthetic');
    }
    expect(result).toContain('Daftar bingkai foto');
    expect(result).not.toContain('Buat Baru');
  });
  it('keeps a GIF asset distinct from the automatic session GIF',()=>{
    const result=html({kind:'gif',canManage:true});
    expect(result).toContain('Bingkai GIF lama');
    expect(result).toContain('GIF otomatis disusun dari tiga foto sesi');
    expect(result).toContain('LIVE memakai rekaman dengan bingkai foto');
    expect(result).toContain('tidak mengubah keduanya');
    expect(result).toContain('Buat Baru');
  });
  it('shows the same frame, slot count and status in a read-only portal inspector without exposing owner actions', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host=document.createElement('div');
    document.body.append(host);
    const root=createRoot(host);
    try {
      await act(async () => root.render(<div className="jiwalu-admin-shell"><section><FrameInspector frame={{...frame,active:false}} canManage={false} onClose={vi.fn()} /></section></div>));
      const dialog=document.querySelector('[role=dialog]');
      expect(dialog).not.toBeNull();
      expect(host.querySelector("section").contains(dialog)).toBe(false);
      expect(dialog.parentElement.closest(".jiwalu-admin-shell")).not.toBeNull();
      expect(dialog.querySelector('svg[viewBox="0 0 1200 1800"]')).not.toBeNull();
      expect(dialog.textContent).toContain('1 kotak');
      expect(dialog.textContent).toContain('Nonaktif');
      expect(dialog.textContent).not.toContain('Tindakan');
      expect(dialog.textContent).not.toContain('Hapus Bingkai');
    } finally {
      await act(async () => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
    }
  });
  it('distinguishes search, initial empty, loading and failed states without showing false counts',()=>{
    expect(html({frames:[],query:'X'})).toContain('Tidak ada hasil pencarian');
    expect(html({frames:[],total:0})).toContain('Belum ada bingkai');
    expect(html({loading:true})).toContain('Memuat daftar bingkai');
    const result=html({failed:true});
    expect(result).toContain('Muat ulang');
    expect(result).not.toContain('Belum ada bingkai');
    expect(result).not.toContain('1 bingkai');
    expect(html({query:'Templat', total:7})).toContain('1 dari 7 bingkai');
  });
});
