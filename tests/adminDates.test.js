import { describe, expect, it } from 'vitest';
import { dateAtJakartaBoundary, dateAtLocalNoon, dateOnlyFromLocal, displayDateForAdmin, getJakartaDate, isoDateOnly } from '../src/utils/adminDates.js';

describe('Admin Indonesian date-only contract', () => {
  it('parses only real dates with unambiguous exact separators and accepts numeric keypad entry', () => {
    expect(isoDateOnly('29/02/2024')).toBe('2024-02-29');
    expect(isoDateOnly('21122026')).toBe('2026-12-21');
    expect(isoDateOnly('2026-12-21')).toBe('2026-12-21');
    for (const invalid of ['29/02/2025','31/04/2026','1212/2026','2026-2-3','0000-01-01','21/12/26','']) {
      expect(isoDateOnly(invalid)).toBe('');
    }
    expect(displayDateForAdmin('2026-12-21')).toBe('21/12/2026');
  });

  it('pins a selected Voucher or Audit day to Jakarta even at UTC midnight boundaries', () => {
    expect(dateAtJakartaBoundary('2026-12-22')).toBe('2026-12-21T17:00:00.000Z');
    expect(dateAtJakartaBoundary('2026-12-23', true)).toBe('2026-12-23T16:59:59.999Z');
    expect(getJakartaDate('2026-12-21T16:59:59.999Z')).toBe('2026-12-21');
    expect(getJakartaDate('2026-12-21T17:00:00.000Z')).toBe('2026-12-22');
    expect(getJakartaDate('not-a-date')).toBe('');
    expect(dateAtJakartaBoundary('31/04/2026')).toBeNull();
  });

  it('roundtrips a DayPicker Date without converting it through UTC', () => {
    const picked = dateAtLocalNoon('2026-12-22');
    expect(picked.getHours()).toBe(12);
    expect(dateOnlyFromLocal(picked)).toBe('2026-12-22');
  });
});
