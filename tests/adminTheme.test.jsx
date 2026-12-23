// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {AdminTheme,AdminThemeToggle,ADMIN_THEME_KEY} from '../src/components/AdminTheme.jsx';
import {AdminDialog} from '../src/components/ui/admin-overlay.jsx';

let host,root,storage;
const render = () => act(async () => root.render(<AdminTheme><AdminThemeToggle /></AdminTheme>));
const toggle = () => host.querySelector('button[aria-label="Mode gelap"]');
const preference = () => host.querySelector('[data-admin-theme]')?.dataset.adminTheme;
const click = () => act(async () => toggle().click());

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const values=new Map();
  storage={getItem:key=>values.get(key) ?? null,setItem:(key,value)=>values.set(key,String(value))};
  vi.stubGlobal('localStorage',storage);
  host=document.createElement('div');host.id='root';document.body.appendChild(host);root=createRoot(host);
});
afterEach(async () => {
  if(root) await act(async () => root.unmount());
  host?.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Admin-only color scheme', () => {
  it('loads light, ignores unrecognized values, and toggles only the Admin surface and storage key', async () => {
    window.localStorage.setItem(ADMIN_THEME_KEY,'not-a-mode');
    window.localStorage.setItem('potobox_kiosk_settings','fixture-not-changed');
    host.dataset.adminPrepaint='dark';
    await render();
    expect(preference()).toBe('light');
    expect(host.hasAttribute('data-admin-prepaint')).toBe(false);
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    await click();
    expect(preference()).toBe('dark');
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    expect(toggle().title).toBe('Aktifkan mode terang');
    expect(window.localStorage.getItem(ADMIN_THEME_KEY)).toBe('dark');
    expect(window.localStorage.getItem('potobox_kiosk_settings')).toBe('fixture-not-changed');
    expect(document.documentElement.hasAttribute('data-admin-theme')).toBe(false);
    expect(document.body.hasAttribute('data-admin-theme')).toBe(false);
    await click();
    expect(preference()).toBe('light');
    expect(window.localStorage.getItem(ADMIN_THEME_KEY)).toBe('light');
  });

  it('uses saved dark mode on the initial render and leaves no workspace theme after unmount', async () => {
    window.localStorage.setItem(ADMIN_THEME_KEY,'dark');
    await render();
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    expect(preference()).toBe('dark');
    await act(async () => root.render(<main>Kiosk fixture</main>));
    expect(preference()).toBeUndefined();
    expect(toggle()).toBeNull();
    expect(window.localStorage.getItem(ADMIN_THEME_KEY)).toBe('dark');
  });

  it('continues to toggle in this page when storage throws on read and write', async () => {
    const read=vi.spyOn(storage,'getItem').mockImplementation(() => { throw new Error('Blocked'); });
    const write=vi.spyOn(storage,'setItem').mockImplementation(() => { throw new Error('Blocked'); });
    await render();
    expect(read).toHaveBeenCalledWith(ADMIN_THEME_KEY);
    expect(preference()).toBe('light');
    await click();
    expect(write).toHaveBeenCalledWith(ADMIN_THEME_KEY,'dark');
    expect(preference()).toBe('dark');
    await click();
    expect(preference()).toBe('light');
  });

  it('keeps pop-up content in the Admin theme, including on a non-shell Admin route',async () => {
    window.localStorage.setItem(ADMIN_THEME_KEY,'dark');
    await act(async () => root.render(<AdminTheme><AdminDialog title="Panel uji" open><span>Test</span></AdminDialog></AdminTheme>));
    const dialog=document.querySelector('[role="dialog"]');
    expect(dialog.closest('[data-admin-theme]').dataset.adminTheme).toBe('dark');
    expect(dialog.closest('[data-admin-theme]').parentElement).toBe(host);
  });
});
