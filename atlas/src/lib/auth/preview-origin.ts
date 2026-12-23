/**
 * Validate a request origin against explicit/wildcard preview host patterns.
 * Only HTTPS origins without credentials or non-default ports are accepted.
 */
export function isAllowedPreviewOrigin(
  origin: string,
  allowedHosts: readonly string[],
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  if (
    parsed.protocol !== "https:" ||
    parsed.port !== "" ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.pathname !== "/" ||
    parsed.search !== "" ||
    parsed.hash !== ""
  ) {
    return false;
  }

  return allowedHosts.some((pattern) => {
    if (pattern.startsWith("*.")) {
      const suffix = pattern.slice(1);
      return parsed.hostname.endsWith(suffix) && parsed.hostname.length > suffix.length;
    }
    return parsed.hostname === pattern;
  });
}
