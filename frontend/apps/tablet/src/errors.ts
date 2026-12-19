import { ApiError } from '@karaoke/api-client';

export function isAbortError(error: unknown): boolean {
  if (error instanceof ApiError) return error.code === 'request_aborted';
  return error instanceof Error && error.name === 'AbortError';
}
