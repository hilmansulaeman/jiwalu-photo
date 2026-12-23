import { useEffect, useId, useRef, useState } from 'react';
import logoJiwalu from '../assets/logo-jiwalu.svg';
import { AdminThemeToggle } from './AdminTheme.jsx';
import { AdminButton as Button } from './ui/admin-form.jsx';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from './ui/admin-overlay.jsx';
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarHeader,
  SidebarInset, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarRail, SidebarTrigger, useSidebar,
} from './ui/admin-sidebar.jsx';
import './AdminShell.css';

function LogoutIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d="M10 17l-1 2H4V5h5l1 2m3 9 4-4-4-4m-5 4h9" />
  </svg>;
}

function NavUser({ user, select, onLogout }) {
  const { state, isMobile } = useSidebar();
  const routeActivated = useRef(false);
  const email = user?.email || 'Akun admin';
  const role = user?.role === 'owner' ? 'Owner' : 'Staf';
  const identity = <>
    <span className="jiwalu-admin-avatar" aria-hidden="true">{email[0].toUpperCase()}</span>
    <span className="jiwalu-admin-account-text"><strong>{email}</strong><span>{role}</span></span>
  </>;
  // Mobile sidebar uses a native dialog top layer. A direct profile shortcut
  // keeps it reachable without a portaled desktop floating menu behind the drawer.
  return <div className="jiwalu-admin-account" data-slot="nav-user">
    {isMobile ? <Button type="button" variant="ghost" className="jiwalu-admin-account-trigger min-h-11"
      aria-label={'Profil akun: '+email} onClick={() => select('profile')}>{identity}</Button>
      : <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" className="jiwalu-admin-account-trigger"
            aria-label={'Akun admin: '+email} title={state === 'collapsed' ? email : undefined}>
            {identity}
            <svg aria-hidden="true" viewBox="0 0 24 24" width="15" height="15" className="jiwalu-admin-account-chevron" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="m8 9 4-4 4 4m-8 6 4 4 4-4" /></svg>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" onCloseAutoFocus={event => {
          if (routeActivated.current) { event.preventDefault(); routeActivated.current = false; }
        }}>
          <DropdownMenuItem onSelect={() => { routeActivated.current = true; select('profile'); }}>Profil akun</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => { routeActivated.current = true; onLogout(); }}><LogoutIcon /> Keluar</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>}
  </div>;
}

// Registry sidebar-07's grouped NavMain, adapted to the flat, permission-filtered Jiwalu routes.
function NavMain({ group, labels, active, select, showTip, hideTip }) {
  const { state, isMobile } = useSidebar();
  const isRail = state === 'collapsed' && !isMobile;
  const contentId = useId();
  const [open, setOpen] = useState(true);
  const isCurrent = group.items.some(item => item.id === active);
  useEffect(() => { if (isCurrent) setOpen(true); }, [active, isCurrent]);

  return <SidebarGroup data-slot="sidebar-group" data-nav-group-active={isCurrent || undefined}>
    <SidebarGroupLabel className="p-0">
      <button type="button" className="jiwalu-admin-group-toggle"
        aria-controls={contentId} aria-expanded={open} onClick={() => setOpen(value => !value)}>
        <span>{group.label}</span>
        <svg aria-hidden="true" viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="m8 5 5 5-5 5" /></svg>
      </button>
    </SidebarGroupLabel>
    <SidebarMenu id={contentId} hidden={!isRail && !open}>
      {group.items.map(item => {
        const name = labels[item.id] || item.label;
        return <SidebarMenuItem key={item.id}>
          <SidebarMenuButton isActive={active === item.id} aria-label={name}
            data-nav-tooltip={isRail ? name : undefined} onClick={() => { hideTip(); select(item.id); }}
            onFocus={isRail ? event => showTip(event.currentTarget, name) : undefined}
            onMouseEnter={isRail ? event => showTip(event.currentTarget, name) : undefined}
            onBlur={isRail ? hideTip : undefined} onMouseLeave={isRail ? hideTip : undefined}>
            <span className="jiwalu-admin-nav-icon" aria-hidden="true">{item.icon}</span>
            <span className="jiwalu-admin-nav-text">{name}</span>
          </SidebarMenuButton>
        </SidebarMenuItem>;
      })}
    </SidebarMenu>
  </SidebarGroup>;
}

function AppSidebar({ groups, labels, active, user, select, onLogout }) {
  const { isMobile, closeMobile, state } = useSidebar();
  const [tip, setTip] = useState(null);
  const hideTip = () => setTip(null);
  const showTip = (button, text) => {
    const bounds = button.getBoundingClientRect();
    setTip({text, top:bounds.top + bounds.height / 2, left:bounds.right + 9});
  };
  useEffect(() => { setTip(null); }, [state, isMobile, active]);

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="jiwalu-admin-brand">
        <div className="jiwalu-admin-brand-title">
          <img src={logoJiwalu} alt="Jiwalu" /><span className="jiwalu-admin-brand-mark" aria-hidden="true">J</span>
        </div>
        {isMobile && <Button type="button" variant="ghost" aria-label="Tutup menu" className="size-11 shrink-0 px-0"
          onClick={() => closeMobile()}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18" /></svg>
        </Button>}
      </SidebarHeader>
      <SidebarContent id="admin-navigation" aria-label="Navigasi admin" onScroll={hideTip}>
        {groups.map(group => <NavMain key={group.label} group={group} labels={labels} active={active} select={select} showTip={showTip} hideTip={hideTip} />)}
      </SidebarContent>
      {!isMobile && state === 'collapsed' && tip && <span aria-hidden="true" data-slot="sidebar-tooltip"
        className="jiwalu-admin-nav-tip" style={{left:tip.left,top:tip.top}}>{tip.text}</span>}
      <SidebarFooter className="jiwalu-admin-sidebar-footer">
        <NavUser user={user} select={select} onLogout={onLogout} />
        {isMobile && <Button type="button" variant="ghost" aria-label="Keluar" className="jiwalu-admin-drawer-logout min-h-11"
          onClick={onLogout}><LogoutIcon /> Keluar</Button>}
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

function SiteHeader({ section, onLogout, workspace }) {
  const { isMobile } = useSidebar();
  return <header data-slot="site-header" className="jiwalu-admin-site-header">
    <div className="jiwalu-admin-site-header-inner">
      <SidebarTrigger />
      <span className="jiwalu-admin-header-separator" aria-hidden="true" />
      <p className="jiwalu-admin-header-title">{workspace
        ? <strong>Admin</strong>
        : <><span>Admin</span><span aria-hidden="true">/</span><strong>{section}</strong></>}</p>
      <div className="jiwalu-admin-header-actions">
        <AdminThemeToggle />
        {isMobile && <Button variant="ghost" type="button" aria-label="Keluar" className="jiwalu-admin-header-logout min-h-11 gap-1.5"
          onClick={onLogout}><LogoutIcon /><span>Keluar</span></Button>}
      </div>
    </div>
  </header>;
}

function DashboardLayout({ groups, labels, active, section, user, onNavigate, onLogout, children, overlay }) {
  const { isMobile, closeMobile } = useSidebar();
  const main = useRef(null);
  const select = id => {
    onNavigate(id);
    if (isMobile) closeMobile(false);
    window.requestAnimationFrame(() => main.current?.focus());
  };

  return <>
    <AppSidebar groups={groups} labels={labels} active={active} user={user} select={select} onLogout={onLogout} />
    <SidebarInset>
      <SiteHeader section={section} onLogout={onLogout} workspace={active === 'operations' || active === 'overview'} />
      <main className="admin-main jiwalu-admin-content" ref={main} tabIndex={-1}>{children}</main>
    </SidebarInset>
    {overlay}
  </>;
}

export default function AdminShell(props) {
  return <SidebarProvider className="admin-layout" style={{'--sidebar-width':'14rem'}}><DashboardLayout {...props} /></SidebarProvider>;
}
