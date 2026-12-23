export const FRAME_NAME_HELP = 'Gunakan 1–100 karakter.';

// Match the saved-frame rename contract: Unicode whitespace at the ends,
// code points rather than UTF-16 units, and no embedded control characters.
export function checkFrameName(value) {
  const name = (typeof value === 'string' ? value : '').replace(/^\p{White_Space}+|\p{White_Space}+$/gu, '');
  const error = !/[^\p{White_Space}\p{Default_Ignorable_Code_Point}]/u.test(name) ? 'Isi nama bingkai.'
    : Array.from(name).length > 100 ? 'Nama bingkai maksimal 100 karakter.'
    : /\p{Cc}/u.test(name) ? 'Nama bingkai tidak boleh berisi karakter kontrol.' : '';
  return { name, error };
}
