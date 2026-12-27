const SENSITIVE_QUERY = /([?&](?:token|access_token|refresh_token|signature|password|secret|key)=)[^&]*/gi;

/** Removes secrets from URLs before they reach logs. */
export function redactUrl(url: string): string {
  return url.replace(SENSITIVE_QUERY, '$1[REDACTED]');
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
