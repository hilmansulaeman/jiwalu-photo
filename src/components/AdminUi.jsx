import { AdminDialog as RegistryAdminDialog } from './ui/admin-overlay.jsx';
import './AdminUi.css';

export function AdminPageHeader({ title, description, children, secondary = false }) {
  const Heading = secondary ? "h2" : "h1";
  return <header className="admin-ui-header">
    <div><Heading>{title}</Heading>{description && <p>{description}</p>}</div>
    {children && <div className="admin-ui-actions">{children}</div>}
  </header>;
}

export function AdminStatus({ tone = 'neutral', children }) {
  return <p className="admin-ui-notice" data-tone={tone} role={tone === 'negative' ? 'alert' : 'status'}>{children}</p>;
}


// Existing dialog content keeps its own single visible heading; the registry
// primitive owns the modal layer, focus trapping and dismissal.
export function AdminDialog({ labelId, title, opener, onDismiss, dismissDisabled = false, children, className }) {
  return <RegistryAdminDialog open onOpenChange={next => { if (!next) onDismiss(); }}
    title={title} labelledBy={labelId} hideTitle showCloseButton={false}
    restoreFocusRef={opener} dismissDisabled={dismissDisabled}
    className={className || 'admin-ui-dialog admin-ui-managed-dialog'}>{children}</RegistryAdminDialog>;
}
