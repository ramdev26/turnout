export const STUDENT_FORM_URL_MAX_LENGTH = 2048;

export const STUDENT_FORM_URL_ERROR = 'Enter a valid student ticket form link that starts with https://';

/** Returns a link that is safe to render, or null. Keep in step with cpanel/api/lib/student_form.php. */
export function safeStudentFormUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (!/^https:\/\/\S+$/i.test(raw)) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    if (!/[^.]\.[^.]/.test(url.hostname)) return null;
    return url.href.length <= STUDENT_FORM_URL_MAX_LENGTH ? url.href : null;
  } catch {
    return null;
  }
}
