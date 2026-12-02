function looksLikeRawJson(value: string): boolean {
  const trimmed = value.trim();
  return (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  );
}

function humanizeErrorCode(code: string): string | null {
  switch (code) {
    case 'forbidden':
    case 'missing_token':
    case 'invalid_ticket_link':
    case 'order_not_found':
      return null; // callers supply a specific fallback
    default:
      return null;
  }
}

/** Extract a user-facing message from API client throws (plain objects, not Error). */
export function formatApiError(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message && !looksLikeRawJson(err.message)) {
    return err.message;
  }
  if (err && typeof err === 'object') {
    const e = err as { message?: string; error?: string };
    if (typeof e.message === 'string' && e.message.trim() !== '' && !looksLikeRawJson(e.message)) {
      return e.message;
    }
    if (typeof e.error === 'string' && e.error.trim() !== '' && !looksLikeRawJson(e.error)) {
      // Machine codes like "forbidden" are not helpful on ticket pages.
      const code = e.error.trim();
      if (code === 'forbidden' || (/^[a-z0-9_]+$/i.test(code) && code.includes('_'))) {
        return humanizeErrorCode(code) || fallback;
      }
      return code;
    }
  }
  return fallback;
}
