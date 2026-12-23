import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { AdminButton } from './ui/admin-form.jsx';
import { Alert, AlertDescription, AlertTitle } from './ui/admin-registry/alert.jsx';
import './AdminNotice.css';

export const adminNotice = (tone, message, extras) => ({ tone, message, ...extras });

// Show local operator text, never an upstream response or exception.
export function adminErrorText(error, fallback) {
  if (error?.status === 401) return 'Sesi login berakhir. Masuk kembali lalu coba lagi.';
  if (error?.status === 403) return 'Akses ditolak. Periksa izin akun sebelum mencoba lagi.';
  if (error?.status === 429) return 'Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.';
  return fallback;
}

const display = {
  error: { title: 'Perlu diperiksa', Icon: CircleAlert },
  success: { title: 'Berhasil', Icon: CircleCheck },
  info: { title: 'Informasi', Icon: Info },
};

export default function AdminNotice({ notice, actionLabel = 'Coba lagi', onAction, busy, onDismiss, className = '' }) {
  const { tone = 'info', message, title, announce = true } = notice ?? {};
  const visible = typeof message === 'string' && Boolean(message.trim());
  const { title: defaultTitle, Icon } = display[tone] ?? display.info;
  return <Alert role={undefined} variant={tone === 'error' ? 'destructive' : 'default'}
    className={visible ? `admin-notice ${className}` : 'sr-only admin-notice-empty'} data-admin-notice={visible ? tone : undefined}>
    {visible && <Icon aria-hidden="true" />}
    {visible && <AlertTitle>{title || defaultTitle}</AlertTitle>}
    <AlertDescription>
      <p role="status" aria-atomic="true">{visible && announce && tone !== 'error' ? message : ''}</p>
      {visible && announce && tone === 'error' && <p role="alert" aria-atomic="true">{message}</p>}
      {visible && !announce && <p>{message}</p>}
    </AlertDescription>
    {visible && (onAction || onDismiss) && <div className="admin-notice-actions">
      {onAction && <AdminButton type="button" variant="outline" size="sm" disabled={Boolean(busy)} onClick={onAction}>{actionLabel}</AdminButton>}
      {onDismiss && <AdminButton type="button" variant="ghost" size="icon" aria-label="Tutup pemberitahuan" onClick={onDismiss}><X aria-hidden="true" /></AdminButton>}
    </div>}
  </Alert>;
}
