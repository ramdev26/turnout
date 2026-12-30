import { getAuthToken } from '../api/authToken';
import { toApiUrl } from '../api/client';
import { getEventAccessHeaderForApiPath } from '../lib/eventAccessToken';

/** Keep in step with cpanel/api/lib/checkout_files.php. */
export const CHECKOUT_FILE_MAX_MB = 4;
export const CHECKOUT_FILE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
export const CHECKOUT_FILE_HINT = `JPG, PNG, WebP or PDF, up to ${CHECKOUT_FILE_MAX_MB}\u00a0MB`;

/** Stands in for the answer while its file is on the way. The server refuses it, like anything it did not issue. */
export const FILE_UPLOADING = 'uploading';

/** Photos above this are scaled down before they are sent: phone photos are often over the limit. */
const SHRINK_ABOVE_BYTES = 1.5 * 1024 * 1024;
const SHRINK_TO_PIXELS = 2200;

export type UploadedFile = { ref: string; name: string; size: number };

const MAX_BYTES = CHECKOUT_FILE_MAX_MB * 1024 * 1024;
const TOO_LARGE = `This file is too large. Choose one up to ${CHECKOUT_FILE_MAX_MB} MB.`;
const uploaded = new Map<string, UploadedFile>();

/** Name and size of a file sent from this page. The answer itself only holds the ref. */
export function findUploadedFile(ref: string): UploadedFile | undefined {
  return uploaded.get(ref);
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

async function shrinkPhoto(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.size <= SHRINK_ABOVE_BYTES) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, SHRINK_TO_PIXELS / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext('2d')!;
    // JPEG has no transparency, which would otherwise turn black.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], `${file.name.replace(/\.[^.]*$/, '')}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

/** Sends a file for one question. Rejects with an Error that can be shown to the buyer, or an AbortError. */
export async function uploadCheckoutFile(
  eventId: string,
  fieldKey: string,
  original: File,
  onProgress: (percent: number) => void,
  signal: AbortSignal
): Promise<UploadedFile> {
  // Some devices leave the type empty; the server looks at the contents either way.
  if (original.type && !CHECKOUT_FILE_TYPES.includes(original.type)) throw new Error('Choose a JPG, PNG, WebP or PDF file.');
  if (original.size === 0) throw new Error('This file is empty. Choose another one.');
  const file = await shrinkPhoto(original);
  if (file.size > MAX_BYTES) throw new Error(TOO_LARGE);
  signal.throwIfAborted();

  const path = `/api/events/${eventId}/checkout-files`;
  const token = getAuthToken();
  const form = new FormData();
  form.append('fieldKey', fieldKey);
  form.append('file', file);

  // fetch() cannot report upload progress.
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', toApiUrl(path));
    xhr.withCredentials = true;
    xhr.timeout = 180_000;
    xhr.setRequestHeader('Accept', 'application/json');
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    for (const [name, value] of Object.entries(getEventAccessHeaderForApiPath(path))) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      let body: { file?: UploadedFile; message?: string } = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        // The host answers in plain text when it refuses a request itself.
      }
      if (xhr.status === 201 && body.file) {
        uploaded.set(body.file.ref, body.file);
        resolve(body.file);
      } else {
        reject(new Error(body.message || (xhr.status === 413 ? TOO_LARGE : 'The upload did not work. Please try again.')));
      }
    };
    xhr.onerror = () => reject(new Error('The upload was interrupted. Check your connection and try again.'));
    xhr.ontimeout = () => reject(new Error('The upload took too long. Check your connection and try again.'));
    xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
    signal.addEventListener('abort', () => xhr.abort());
    xhr.send(form);
  });
}

/** Deletes a file that was not submitted yet. The buyer does not have to wait for it or hear about a failure. */
export function discardCheckoutFile(eventId: string, ref: string): void {
  void fetch(toApiUrl(`/api/events/${eventId}/checkout-files/remove`), {
    method: 'POST',
    credentials: 'include',
    keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref }),
  }).catch(() => undefined);
}

/** Opens a submitted file in a new tab, or downloads it when the browser blocks the tab. */
export async function openCheckoutFile(eventId: string, file: { id: string; name: string }): Promise<void> {
  // Safari only allows a new tab straight from the click, so it opens before the file is here.
  const tab = window.open('', '_blank');
  try {
    if (tab) {
      tab.document.title = file.name;
      tab.document.body.textContent = 'Opening file…';
    }
    const token = getAuthToken();
    const res = await fetch(toApiUrl(`/api/events/${eventId}/checkout-files/${file.id}`), {
      credentials: 'include',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw await res.json().catch(() => null);
    const url = URL.createObjectURL(await res.blob());
    if (tab) {
      tab.location.replace(url);
    } else {
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      link.click();
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
  } catch (e) {
    tab?.close();
    throw e;
  }
}
