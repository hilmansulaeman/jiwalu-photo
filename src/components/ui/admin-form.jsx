import { forwardRef, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { id as localeID } from 'react-day-picker/locale';
import { cn } from '../../lib/utils.js';
import { Button, buttonVariants } from './admin-registry/button.jsx';
import { Input } from './admin-registry/input.jsx';
import { Textarea } from './admin-registry/textarea.jsx';
import { NativeSelect } from './admin-registry/native-select.jsx';
import { Calendar } from './admin-registry/calendar.jsx';
import { Popover, PopoverTrigger, PopoverContent } from './admin-registry/popover.jsx';
import { useAdminThemeContainer } from '../AdminTheme.jsx';
import { dateAtLocalNoon, dateOnlyFromLocal, getJakartaDate, isoDateOnly, displayDateForAdmin } from '../../utils/adminDates.js';

export const AdminButton = Button;
export const adminButtonVariants = buttonVariants;
export const AdminTextarea = Textarea;
export const AdminNativeSelect = forwardRef(function AdminNativeSelect({ wrapClassName, ...props }, ref) {
  return <NativeSelect ref={ref} wrapClassName={cn('admin-shadcn-select', wrapClassName)} {...props} />;
});
export const AdminInput = forwardRef(function AdminInput({ type = 'text', ...props }, ref) {
  // File chooser and discrete switches intentionally keep browser/OS semantics.
  if (['checkbox', 'radio', 'file', 'range', 'hidden', 'color'].includes(type)) return <input ref={ref} type={type} {...props} />;
  return <Input ref={ref} type={type} {...props} />;
});

/** Controlled calendar backed by an unambiguous ISO date-only value. */
export function AdminDateField({
  value = '', onChange, onValidityChange, min, max, id, name, required, disabled, label,
  className, onBlur, 'aria-label': ariaLabel, 'aria-invalid': ariaInvalid, 'aria-describedby': describedBy, ...props
}) {
  const themeContainer = useAdminThemeContainer();
  const input = useRef(null);
  const wrapper = useRef(null);
  const lastEmitted = useRef(value);
  const disclosureId = useId();
  const [draft, setDraft] = useState(() => displayDateForAdmin(value));
  const [open, setOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(null);
  const date = isoDateOnly(draft);
  const withinBounds = date && (!min || date >= min) && (!max || date <= max);
  const message = draft.trim()
    ? !date ? 'Masukkan tanggal yang valid (dd/mm/yyyy).' : !withinBounds ? 'Tanggal berada di luar rentang yang dibolehkan.' : ''
    : required ? 'Isi tanggal.' : '';
  const userInvalid = Boolean(draft.trim() && message);
  const pickerName = ariaLabel || label || 'Tanggal';

  useLayoutEffect(() => {
    if (value === lastEmitted.current) return;
    lastEmitted.current = value;
    setDraft(displayDateForAdmin(value));
  }, [value]);

  useEffect(() => { input.current?.setCustomValidity(message); }, [message]);
  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);

  function commit(next, node = input.current) {
    const nextDate = isoDateOnly(next);
    const validDate = nextDate && (!min || nextDate >= min) && (!max || nextDate <= max) ? nextDate : '';
    const invalid = next.trim() ? !validDate : Boolean(required);
    setDraft(next);
    node?.setCustomValidity(invalid
      ? !next.trim() ? 'Isi tanggal.' : !nextDate ? 'Masukkan tanggal yang valid (dd/mm/yyyy).' : 'Tanggal berada di luar rentang yang dibolehkan.'
      : '');
    lastEmitted.current = validDate;
    onChange?.(validDate);
    onValidityChange?.(!invalid);
  }

  const selectedDay = withinBounds ? dateAtLocalNoon(date) : undefined;
  const localToday = dateAtLocalNoon(getJakartaDate()) ?? new Date();
  const selectedOrToday = selectedDay ?? (max && getJakartaDate() > max ? dateAtLocalNoon(max) : min && getJakartaDate() < min ? dateAtLocalNoon(min) : localToday);
  const openPicker = (next) => {
    if (next && disabled) return;
    if (next) setCalendarMonth(selectedOrToday);
    setOpen(next);
  };
  // If called from a Radix dialog, keep the calendar in the dialog focus scope.
  const dialogBoundary = wrapper.current?.closest('[data-slot="dialog-content"]');
  const portalContainer = dialogBoundary ?? wrapper.current?.closest('.jiwalu-admin-shell') ?? themeContainer ?? undefined;
  return <span className="admin-shadcn-date" ref={wrapper}>
    <AdminInput {...props} ref={input} id={id} value={draft} disabled={disabled} required={required}
      aria-label={ariaLabel || label} aria-invalid={ariaInvalid || userInvalid || undefined}
      aria-describedby={[describedBy,userInvalid ? disclosureId : null].filter(Boolean).join(' ') || undefined}
      className={cn('admin-shadcn-date-input', className)} type="text" autoComplete="off" inputMode="numeric" placeholder="dd/mm/yyyy"
      onChange={event => commit(event.target.value, event.currentTarget)}
      onBlur={event => { if (withinBounds && draft !== displayDateForAdmin(date)) setDraft(displayDateForAdmin(date)); onBlur?.(event); }} />
    {name && <input type="hidden" name={name} value={withinBounds ? date : ''} disabled={disabled} />}
    {userInvalid && <span id={disclosureId} className="sr-only">{message}</span>}
    <Popover open={open} onOpenChange={openPicker}>
      <PopoverTrigger asChild>
        <AdminButton type="button" variant="ghost" size="icon" className="admin-shadcn-date-trigger" disabled={disabled}
          aria-label={'Buka kalender: ' + pickerName}>
          <CalendarDays aria-hidden="true" />
        </AdminButton>
      </PopoverTrigger>
      <PopoverContent container={portalContainer} align="end" sideOffset={6} collisionPadding={8} collisionBoundary={dialogBoundary || undefined}
        aria-label={'Kalender: ' + pickerName} className="admin-shadcn-scope admin-shadcn-calendar-popover">
        <Calendar mode="single" required autoFocus locale={localeID} today={localToday} showOutsideDays={false}
          month={calendarMonth ?? selectedOrToday} onMonthChange={setCalendarMonth} selected={selectedDay}
          startMonth={min ? dateAtLocalNoon(min) : undefined} endMonth={max ? dateAtLocalNoon(max) : undefined}
          disabled={[
            ...(min ? [{before:dateAtLocalNoon(min)}] : []),
            ...(max ? [{after:dateAtLocalNoon(max)}] : []),
          ]}
          labels={{
            labelNav: () => 'Navigasi kalender',
            labelNext: () => 'Bulan berikutnya',
            labelPrevious: () => 'Bulan sebelumnya',
          }}
          onSelect={(selected) => {
            const iso = selected ? dateOnlyFromLocal(selected) : '';
            if (iso && (!min || iso >= min) && (!max || iso <= max)) {
              commit(displayDateForAdmin(iso));
              setOpen(false);
            }
          }} />
      </PopoverContent>
    </Popover>
  </span>;
}
