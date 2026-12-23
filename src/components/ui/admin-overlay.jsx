import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '../../lib/utils.js';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './admin-registry/dialog.jsx';
import * as RegistryMenu from './admin-registry/dropdown-menu.jsx';
import { Button as AdminButton } from './admin-registry/button.jsx';
import AdminNotice, { adminNotice } from '../AdminNotice.jsx';
import { useAdminThemeContainer } from '../AdminTheme.jsx';

const DialogPortalContext = createContext(null);

export const DropdownMenu = RegistryMenu.DropdownMenu;
export const DropdownMenuTrigger = RegistryMenu.DropdownMenuTrigger;
export const DropdownMenuItem = RegistryMenu.DropdownMenuItem;
export const DropdownMenuSeparator = RegistryMenu.DropdownMenuSeparator;
export const DropdownMenuLabel = RegistryMenu.DropdownMenuLabel;

export function DropdownMenuContent({ className, ...props }) {
  const dialogContainer = useContext(DialogPortalContext);
  const themeContainer = useAdminThemeContainer();
  return <RegistryMenu.DropdownMenuContent container={dialogContainer ?? themeContainer ?? undefined} className={cn('admin-shadcn-scope admin-shadcn-menu',className)}
    collisionPadding={8} align="end" {...props} />;
}

export function AdminDialog({
  open, onOpenChange, title, description, className, children, initialFocusRef, restoreFocusRef, skipFocusRestoreRef,
  showCloseButton = true, dismissDisabled = false, titleId, labelledBy, hideTitle = false,
}) {
  const content = useRef(null);
  const [contentElement, setContentElement] = useState(null);
  const setContent = useCallback(node => { content.current = node; setContentElement(node); }, []);
  const returnFocus = useRef(null);
  const [portal, setPortal] = useState(null);
  const anchor = useCallback((node) => {
    if (!node) return;
    setPortal(node.closest('.jiwalu-admin-shell') ?? node.closest('.admin-theme') ?? node.parentElement ?? document.body);
  }, []);
  useLayoutEffect(() => {
    if (!open) return;
    returnFocus.current = restoreFocusRef?.current ?? document.activeElement;
  }, [open, restoreFocusRef]);

  return <>
    <span hidden ref={anchor} />
    {portal && <Dialog open={Boolean(open)} onOpenChange={next => { if (next || !dismissDisabled) onOpenChange?.(next); }}>
      <DialogContent portalContainer={portal} ref={setContent} showCloseButton={showCloseButton && !dismissDisabled}
        {...(!description ? { 'aria-describedby':undefined } : {})}
        {...((labelledBy || titleId) ? { 'aria-labelledby':labelledBy || titleId } : {})}
        className={cn('admin-shadcn-scope admin-shadcn-dialog', className)}
        onInteractOutside={event => event.preventDefault()}
        onEscapeKeyDown={event => { if (dismissDisabled) event.preventDefault(); }}
        onOpenAutoFocus={event => {
          const target = initialFocusRef?.current ?? content.current?.querySelector('[data-admin-dialog-focus]');
          if (target && !target.disabled) { event.preventDefault(); target.focus({ preventScroll:true }); }
        }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          // An explicit link out of the dialog hands focus to its destination.
          if (skipFocusRestoreRef?.current) return;
          const previous = restoreFocusRef?.current ?? returnFocus.current;
          const previousContent = content.current;
          window.requestAnimationFrame(() => {
            const openDialogs = [...document.querySelectorAll('[data-slot="dialog-content"][data-state="open"]')];
            const activeDialog = openDialogs.filter(node => node !== previousContent).at(-1);
            const focusable = previous?.isConnected && !previous.disabled && previous !== document.body && !previous.closest('[aria-hidden="true"]');
            if (activeDialog && (!focusable || !activeDialog.contains(previous))) return;
            (focusable ? previous : portal.querySelector('main[tabindex]'))?.focus({ preventScroll:true });
          });
        }}>
        <DialogHeader className={cn(hideTitle && 'sr-only')}>
          <DialogTitle id={titleId}>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <DialogPortalContext.Provider value={contentElement}>{children}</DialogPortalContext.Provider>
      </DialogContent>
    </Dialog>}
  </>;
}

export function AdminConfirm({ title, description, opener, pending = false, confirmDisabled = false, error, onClose, onConfirm, actionLabel = 'Hapus', pendingLabel = 'Menghapus…' }) {
  return <AdminDialog open title={title} description={description} showCloseButton={false} restoreFocusRef={opener}
    dismissDisabled={pending} onOpenChange={next => { if (!next) onClose(); }}>
    <AdminNotice notice={adminNotice('error', error)} />
    <div className="flex flex-wrap justify-end gap-2">
      <AdminButton variant="outline" type="button" data-admin-dialog-focus disabled={pending} onClick={onClose}>Batal</AdminButton>
      <AdminButton variant="destructive" type="button" disabled={pending || confirmDisabled} onClick={onConfirm}>
        {pending ? pendingLabel : actionLabel}
      </AdminButton>
    </div>
  </AdminDialog>;
}
