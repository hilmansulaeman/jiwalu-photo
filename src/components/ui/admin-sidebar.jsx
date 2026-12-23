// Adapted from shadcn/ui sidebar-07's generated sidebar.jsx (MIT).
// The exact registry fingerprints and license are in docs/shadcn-sidebar-07.md.
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '../../lib/utils.js';
import { buttonVariants } from './button.jsx';

const SIDEBAR_WIDTH = '16rem';
const SIDEBAR_WIDTH_MOBILE = '18rem';
const SIDEBAR_WIDTH_ICON = '3.5rem';
const MOBILE_QUERY = '(max-width: 767px)';
const SidebarContext = createContext(null);

function useIsMobile() {
  const current = () => typeof window !== 'undefined' &&
    (window.matchMedia?.(MOBILE_QUERY).matches ?? (window.innerWidth < 768));
  const [isMobile, setMobile] = useState(current);
  useEffect(() => {
    const mql = window.matchMedia?.(MOBILE_QUERY);
    const update = () => setMobile(current());
    if (mql?.addEventListener) mql.addEventListener('change', update);
    else window.addEventListener('resize', update);
    update();
    return () => {
      if (mql?.removeEventListener) mql.removeEventListener('change', update);
      else window.removeEventListener('resize', update);
    };
  }, []);
  return isMobile;
}

export function useSidebar() {
  const context = useContext(SidebarContext);
  if (!context) throw new Error('useSidebar must be used within SidebarProvider.');
  return context;
}

export function SidebarProvider({ defaultOpen = true, className, style, children, ...props }) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(defaultOpen);
  const [openMobile, setOpenMobile] = useState(false);
  const trigger = useRef(null);
  const state = open ? 'expanded' : 'collapsed';
  const toggleSidebar = () => isMobile ? setOpenMobile(value => !value) : setOpen(value => !value);
  const closeMobile = (returnFocus = true) => {
    setOpenMobile(false);
    if (returnFocus) window.requestAnimationFrame(() => trigger.current?.focus());
  };

  useEffect(() => {
    if (!isMobile) setOpenMobile(false);
    const onPop = () => setOpenMobile(false);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [isMobile]);

  return (
    <SidebarContext.Provider value={{ state, open, isMobile, openMobile, toggleSidebar, closeMobile, trigger }}>
      <div data-slot="sidebar-wrapper" data-mobile={isMobile} data-state={state}
        className={cn('jiwalu-admin-shell group/sidebar-wrapper', className)}
        style={{'--sidebar-width':SIDEBAR_WIDTH,'--sidebar-width-mobile':SIDEBAR_WIDTH_MOBILE,'--sidebar-width-icon':SIDEBAR_WIDTH_ICON,...style}}
        {...props}>
        {children}
      </div>
    </SidebarContext.Provider>
  );
}

function MobileSidebar({ children, variant }) {
  const { openMobile, closeMobile } = useSidebar();
  const ref = useRef(null);
  const nativeModal = typeof HTMLDialogElement !== 'undefined' && typeof HTMLDialogElement.prototype.showModal === 'function';
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!nativeModal || !dialog) return;
    if (openMobile && !dialog.open) dialog.showModal();
    else if (!openMobile && dialog.open) dialog.close();
  }, [nativeModal, openMobile]);

  return <dialog ref={ref} data-slot="sidebar" data-sidebar="sidebar" data-mobile="true" data-variant={variant}
    className="jiwalu-admin-drawer" open={nativeModal ? undefined : openMobile}
    aria-label="Menu Admin" aria-modal="true"
    onCancel={event => { event.preventDefault(); closeMobile(); }}
    onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); closeMobile(); }
    }}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const {left,right,top,bottom} = event.currentTarget.getBoundingClientRect();
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) closeMobile();
    }}>
    <div data-slot="sidebar-inner" className="jiwalu-admin-sidebar-inner">{children}</div>
  </dialog>;
}

export function Sidebar({ variant = 'sidebar', collapsible = 'icon', children }) {
  const {isMobile,state} = useSidebar();
  if (isMobile) return <MobileSidebar variant={variant}>{children}</MobileSidebar>;
  return <aside data-slot="sidebar" data-state={state} data-variant={variant} data-side="left"
    data-collapsible={state === 'collapsed' ? collapsible : ''} className="jiwalu-admin-sidebar group peer">
    <div data-slot="sidebar-gap" aria-hidden="true" />
    <div data-slot="sidebar-container">
      <div data-sidebar="sidebar" data-slot="sidebar-inner" className="jiwalu-admin-sidebar-inner">{children}</div>
    </div>
  </aside>;
}

// The registry uses a pointer rail beside the fixed sidebar; keyboard and touch use the header trigger.
export function SidebarRail({ className, ...props }) {
  const {toggleSidebar, open, isMobile} = useSidebar();
  if (isMobile) return null;
  const label = open ? 'Ciutkan lewat tepi navigasi' : 'Bentangkan lewat tepi navigasi';
  return <button type="button" data-sidebar="rail" data-slot="sidebar-rail"
    className={cn('jiwalu-admin-sidebar-rail', className)}
    aria-label={label} aria-controls="admin-navigation" aria-expanded={open}
    tabIndex={-1} title={label} onClick={toggleSidebar} {...props} />;
}

export function SidebarTrigger() {
  const {isMobile,open,openMobile,toggleSidebar,trigger} = useSidebar();
  const label = isMobile ? 'Menu' : (open ? 'Ciutkan navigasi' : 'Bentangkan navigasi');
  return <button type="button" data-sidebar="trigger" data-slot="sidebar-trigger"
    className={cn(buttonVariants({variant:'ghost'}),'jiwalu-admin-sidebar-trigger size-11 shrink-0 px-0')}
    ref={trigger} aria-label={label} title={label} aria-expanded={isMobile ? openMobile : open}
    aria-controls="admin-navigation" onClick={toggleSidebar}>
    <svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M9.5 4.5v15" />
    </svg>
  </button>;
}

export function SidebarInset({ className, ...props }) {
  // Admin keeps the existing page content as its one main landmark.
  return <div data-slot="sidebar-inset" className={cn('jiwalu-admin-inset',className)} {...props} />;
}

export function SidebarContent({ className, ...props }) {
  return <nav data-slot="sidebar-content" data-sidebar="content"
    className={cn('jiwalu-admin-sidebar-content flex min-h-0 flex-1 flex-col gap-2 overflow-auto',className)}
    {...props} />;
}

export function SidebarGroupLabel({ className, ...props }) {
  return <h2 data-slot="sidebar-group-label" data-sidebar="group-label"
    className={cn('jiwalu-admin-group-label flex items-center rounded-md px-2 text-xs font-medium',className)}
    {...props} />;
}

export function SidebarMenuButton({ isActive = false, className, ...props }) {
  return <button type="button" data-slot="sidebar-menu-button" data-sidebar="menu-button" data-size="default"
    data-active={isActive} aria-current={isActive ? 'page' : undefined}
    className={cn('jiwalu-admin-menu-button peer/menu-button flex w-full items-center gap-2 overflow-hidden rounded-md p-2 text-left text-sm',className)}
    {...props} />;
}

// Unchanged presentational primitives from the generated registry file.
export function SidebarHeader({
  className,
  ...props
}) {
  return (
    <div
      data-slot="sidebar-header"
      data-sidebar="header"
      className={cn("flex flex-col gap-2 p-2", className)}
      {...props}
    />
  )
}

export function SidebarFooter({
  className,
  ...props
}) {
  return (
    <div
      data-slot="sidebar-footer"
      data-sidebar="footer"
      className={cn("flex flex-col gap-2 p-2", className)}
      {...props}
    />
  )
}

export function SidebarGroup({
  className,
  ...props
}) {
  return (
    <div
      data-slot="sidebar-group"
      data-sidebar="group"
      className={cn("relative flex w-full min-w-0 flex-col p-2", className)}
      {...props}
    />
  )
}

export function SidebarMenu({
  className,
  ...props
}) {
  return (
    <ul
      data-slot="sidebar-menu"
      data-sidebar="menu"
      className={cn("flex w-full min-w-0 flex-col gap-1", className)}
      {...props}
    />
  )
}

export function SidebarMenuItem({
  className,
  ...props
}) {
  return (
    <li
      data-slot="sidebar-menu-item"
      data-sidebar="menu-item"
      className={cn("group/menu-item relative", className)}
      {...props}
    />
  )
}
