/**
 * Pure URL safety helpers for validating chat and folder navigation targets.
 * Blocks `javascript:`, `data:`, `vbscript:`, protocol-relative `//`, and cross-origin URLs.
 */

/**
 * Validate a navigation URL against the active page origin.
 * Allows:
 * - Relative paths starting with a single `/` (not `//`)
 * - Same-origin `https:` URLs (or same-origin `http:` only when `currentOrigin` is `http://localhost` / `http://127.0.0.1`)
 *
 * Returns a normalized safe URL string, or `null` if rejected.
 *
 * @param {string | null | undefined} rawUrl
 * @param {string} currentOrigin
 * @returns {string | null}
 */
export function sanitizeNavigationUrl(rawUrl, currentOrigin) {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // Reject control characters or whitespace-smuggled schemes
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return null;

  // Reject protocol-relative URLs like "//evil.com/phish"
  if (trimmed.startsWith("//")) return null;

  let baseOrigin;
  try {
    baseOrigin = new URL(currentOrigin).origin;
  } catch {
    return null;
  }

  // Relative path starting with single "/"
  if (trimmed.startsWith("/")) {
    try {
      const resolved = new URL(trimmed, baseOrigin);
      if (resolved.origin !== baseOrigin) return null;
      return `${resolved.pathname}${resolved.search}${resolved.hash}`;
    } catch {
      return null;
    }
  }

  // Absolute URL: must match current origin and use https: (or http: only for localhost dev preview)
  try {
    const parsed = new URL(trimmed);
    const isLocalHttp =
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
    if (parsed.protocol !== "https:" && !isLocalHttp) {
      return null;
    }
    if (parsed.origin !== baseOrigin) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

export function isSafeNavigationUrl(rawUrl, currentOrigin) {
  return sanitizeNavigationUrl(rawUrl, currentOrigin) !== null;
}
