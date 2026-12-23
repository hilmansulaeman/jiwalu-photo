import { CircleAlert, CircleCheck, X } from 'lucide-react';
import { AdminButton } from './ui/admin-form.jsx';
import { Alert, AlertTitle, AlertDescription } from './ui/admin-registry/alert.jsx';

export default function FrameMutationAlert({ feedback, onDismiss, onReload, reloading = false }) {
  const { tone, message, announce = true, reload } = feedback ?? {};
  const hasMessage = Boolean(message);
  const Icon = tone === 'error' ? CircleAlert : CircleCheck;
  // The stock Alert is assertive. Keep one narrower live region so successes
  // are polite, an error is announced once, and the catalog mirror stays quiet.
  return <Alert role={undefined} variant={tone === 'error' ? 'destructive' : 'default'}
    className={hasMessage ? 'jw-frame-alert' : 'sr-only jw-frame-alert-empty'} data-tone={hasMessage ? tone : undefined}>
    {hasMessage && <Icon size={16} aria-hidden="true" />}
    {hasMessage && <AlertTitle>{tone === 'error' ? 'Perlu diperiksa' : 'Berhasil'}</AlertTitle>}
    <AlertDescription>
      {/* Keep polite status mounted so a later success is a live update. */}
      <p role="status" aria-atomic="true">{hasMessage && announce && tone === 'success' ? message : ''}</p>
      {hasMessage && tone === 'error' && announce && <p role="alert" aria-atomic="true">{message}</p>}
      {hasMessage && !announce && <p>{message}</p>}
    </AlertDescription>
    {hasMessage && (onDismiss || (reload && onReload)) && <div className="jw-frame-alert-actions">
      {reload && onReload && <AdminButton className="jw-frame-alert-reload" type="button" size="sm" variant="outline"
        disabled={reloading} onClick={onReload}>Muat ulang daftar</AdminButton>}
      {onDismiss && <AdminButton type="button" variant="ghost" size="icon" className="jw-frame-alert-dismiss"
        aria-label="Tutup pemberitahuan" onClick={onDismiss}><X size={15} aria-hidden="true" /></AdminButton>}
    </div>}
  </Alert>;
}
