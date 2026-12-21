export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const write = !['GET', 'HEAD'].includes(method);
  let response: Response;
  try {
    response = await fetch('/api' + path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: write ? { 'Content-Type': 'application/json' } : {},
      body: write ? JSON.stringify(body ?? {}) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Unable to reach CareerOS. Check your connection and try again.');
  }
  const result = await response.json().catch(() => undefined);
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/auth/') && path !== '/me') {
      window.dispatchEvent(new Event('session-ended'));
    }
    const reason = Array.isArray(result?.message) ? result.message.join('. ') : result?.message;
    throw new ApiError(response.status, reason || 'Something went wrong. Please try again.');
  }
  if (result === undefined && response.status !== 204) throw new ApiError(response.status, 'Unexpected response from CareerOS.');
  return result as T;
}
