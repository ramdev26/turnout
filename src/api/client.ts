export type ApiError = {
  error: string;
  message?: string;
  requestId?: string;
};

import { getAuthToken } from './authToken';
import { getEventAccessHeaderForApiPath } from '../lib/eventAccessToken';

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
const API_TIMEOUT_MS = 30000;

export function toApiUrl(path: string): string {
  if (!apiBaseUrl) return path;
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  // Paths already include /api/...; avoid https://host/api/api/... when base ends with /api.
  if (apiBaseUrl.endsWith('/api') && normalizedPath.startsWith('/api/')) {
    return `${apiBaseUrl}${normalizedPath.slice(4)}`;
  }
  return `${apiBaseUrl}${normalizedPath}`;
}

function invalidSuccessPayload(text: string, status: number): ApiError {
  const trimmed = text.trim();
  const looksHtml = /^\s*</.test(trimmed) || trimmed.toLowerCase().includes('<!doctype');
  const looksPhpError = /parse error|fatal error|warning:/i.test(trimmed);
  if (looksPhpError) {
    return {
      error: 'api_server_error',
      message:
        'The API failed on the server (deployment error). Redeploy the latest build or check Vercel function logs for PHP errors.',
    };
  }
  if (looksHtml) {
    return {
      error: 'invalid_api_response',
      message:
        'Received a web page instead of API data. Leave VITE_API_BASE_URL unset on Vercel, or set it to your site origin only (no /api suffix).',
    };
  }
  if (!trimmed) {
    return {
      error: 'invalid_api_response',
      message:
        'The server returned an empty response. Start the PHP API locally or check VITE_API_BASE_URL / deployment settings.',
    };
  }
  return {
    error: 'invalid_api_response',
    message: `Unexpected server response (HTTP ${status}). Check API configuration and try again.`,
  };
}

function unreachableApiError(cause: unknown): ApiError {
  const isAbort =
    (typeof DOMException !== 'undefined' && cause instanceof DOMException && cause.name === 'AbortError') ||
    (cause instanceof Error && cause.name === 'AbortError');
  if (isAbort) {
    return {
      error: 'api_timeout',
      message: 'The server took too long to respond. Please try again in a moment.',
    };
  }

  const isProduction = import.meta.env.PROD;
  // Same-origin deploys leave VITE_API_BASE_URL unset; blaming it is misleading.
  if (isProduction && !apiBaseUrl) {
    return {
      error: 'api_unreachable',
      message:
        'Could not reach the API. Check your connection, disable ad blockers for this site, and try again.',
    };
  }
  if (isProduction) {
    return {
      error: 'api_unreachable',
      message:
        'API server is not reachable. Verify VITE_API_BASE_URL points to your site origin (not …/api) and redeploy.',
    };
  }
  return {
    error: 'api_unreachable',
    message: 'API server is not reachable. Start backend or set VITE_API_BASE_URL in .env.local.',
  };
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), API_TIMEOUT_MS);
  const token = getAuthToken();
  let res: Response;
  try {
    res = await fetch(toApiUrl(path), {
      ...init,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...getEventAccessHeaderForApiPath(path),
        ...(init.headers || {}),
      },
      credentials: 'include',
      signal: controller.signal,
    });
  } catch (cause) {
    throw unreachableApiError(cause);
  } finally {
    window.clearTimeout(timeout);
  }

  const text = await res.text();
  let data: Record<string, unknown> | null = null;
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    if (res.status === 401) {
      const errorCode = (data?.error as string) || 'unauthorized';
      let message = (data?.message as string) || '';
      if (!message) {
        if (errorCode === 'invalid_credentials') {
          message = 'Invalid email or password.';
        } else {
          message = 'Your session has expired. Please sign in again.';
        }
      }
      throw {
        error: errorCode,
        message,
      } as ApiError;
    }

    const apiMessage = typeof data?.message === 'string' ? data.message.trim() : '';
    const apiError = typeof data?.error === 'string' ? data.error.trim() : '';
    const requestId = typeof data?.requestId === 'string' ? data.requestId.trim() : '';
    // Never surface raw JSON bodies as the user-facing message (e.g. {"error":"forbidden"}).
    const fallback: ApiError = {
      error: apiError || apiMessage || `request_failed_${res.status}`,
      message: apiMessage || '',
      ...(requestId ? { requestId } : {}),
    };
    throw fallback;
  }

  if (data === null || typeof data !== 'object') {
    throw invalidSuccessPayload(text, res.status);
  }

  return data as T;
}

export const api = {
  get: <T>(path: string) => apiRequest<T>(path),
  post: <T>(path: string, body?: unknown) =>
    apiRequest<T>(path, {
      method: 'POST',
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  delete: <T>(path: string) => apiRequest<T>(path, { method: 'DELETE' }),
};
