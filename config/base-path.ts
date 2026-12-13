export const DEFAULT_BASE_PATH = '/';

export function normalizeBasePath(
  value: string | undefined = DEFAULT_BASE_PATH,
): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return DEFAULT_BASE_PATH;
  }

  if (
    trimmed.includes('://') ||
    trimmed.includes('\\') ||
    trimmed.includes('?') ||
    trimmed.includes('#')
  ) {
    throw new Error(`Invalid base path: "${trimmed}"`);
  }

  const segments = trimmed.split('/').filter((segment) => segment.length > 0);
  if (segments.some((segment) => segment === '.' || segment === '..')) {
    throw new Error(`Invalid base path: "${trimmed}"`);
  }

  return segments.length === 0 ? DEFAULT_BASE_PATH : `/${segments.join('/')}/`;
}

export function assertBasePathMatchesPages(
  pagesBasePath: string | undefined,
  buildBasePath: string | undefined,
): string {
  const expected = normalizeBasePath(pagesBasePath);
  const actual = normalizeBasePath(buildBasePath);

  if (actual !== expected) {
    throw new Error(
      `BASE_PATH "${actual}" does not match Pages base_path "${expected}"`,
    );
  }

  return actual;
}
