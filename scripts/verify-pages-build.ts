import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';

import { assertBasePathMatchesPages } from '../config/base-path.ts';

const pagesBasePath = process.env.PAGES_BASE_PATH;
const buildBasePath = process.env.BASE_PATH;

if (pagesBasePath === undefined) {
  throw new Error('PAGES_BASE_PATH is required to verify the Pages build');
}
if (buildBasePath === undefined) {
  throw new Error('BASE_PATH is required to verify the Pages build');
}

const basePath = assertBasePathMatchesPages(pagesBasePath, buildBasePath);
const distDirectory = resolve(process.env.DIST_DIR ?? 'dist');
const siteOrigin = 'https://pages.invalid';
const siteUrl = new URL(basePath, siteOrigin);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function verifyLocalReference(
  reference: string,
  documentUrl: URL,
  description: string,
): Promise<void> {
  const assetUrl = new URL(reference, documentUrl);
  assert.equal(
    assetUrl.origin,
    siteOrigin,
    `${description} points outside the Pages origin: ${assetUrl.href}`,
  );
  assert.ok(
    assetUrl.pathname.startsWith(basePath),
    `${description} does not use the configured Pages base path ${basePath}: ${assetUrl.pathname}`,
  );

  const encodedPath = assetUrl.pathname.slice(basePath.length);
  const relativePath = decodeURIComponent(encodedPath || 'index.html');
  const filePath = resolve(distDirectory, relativePath);
  const relativeFilePath = relative(distDirectory, filePath);
  assert.ok(
    !isAbsolute(relativeFilePath) &&
      relativeFilePath !== '..' &&
      !relativeFilePath.startsWith(`..${sep}`),
    `${description} escapes the build directory: ${reference}`,
  );
  await access(filePath);
}

const indexUrl = new URL('index.html', siteUrl);
const indexPath = resolve(distDirectory, 'index.html');
const indexHtml = await readFile(indexPath, 'utf8');
const htmlReferences: string[] = [];

for (const match of indexHtml.matchAll(/\b(?:href|src)="([^"]+)"/gu)) {
  const reference = match[1];
  if (
    reference === undefined ||
    reference.startsWith('#') ||
    reference.startsWith('data:')
  ) {
    continue;
  }
  htmlReferences.push(reference);
  await verifyLocalReference(reference, indexUrl, 'index.html reference');
}

assert.ok(
  htmlReferences.some(
    (reference) => reference.endsWith('.js') || reference.includes('.js?'),
  ),
  'index.html does not reference a generated JavaScript asset',
);
assert.ok(
  htmlReferences.some(
    (reference) => reference.endsWith('.css') || reference.includes('.css?'),
  ),
  'index.html does not reference a generated stylesheet',
);
assert.ok(
  htmlReferences.some((reference) => reference.endsWith('manifest.webmanifest')),
  'index.html does not reference the web manifest',
);

const manifestUrl = new URL('manifest.webmanifest', siteUrl);
const manifestText = await readFile(
  resolve(distDirectory, 'manifest.webmanifest'),
  'utf8',
);
const manifestValue: unknown = JSON.parse(manifestText);
if (!isRecord(manifestValue)) {
  throw new Error('manifest.webmanifest is not a JSON object');
}
const manifest = manifestValue;

for (const field of ['id', 'start_url', 'scope']) {
  assert.equal(
    manifest[field],
    basePath,
    `manifest.webmanifest ${field} must be ${basePath}`,
  );
}

assert.ok(Array.isArray(manifest.icons), 'manifest.icons must be an array');
for (const iconValue of manifest.icons) {
  if (!isRecord(iconValue)) {
    throw new Error('manifest icon is not an object');
  }
  if (typeof iconValue.src !== 'string') {
    throw new Error('manifest icon src must be a string');
  }
  await verifyLocalReference(iconValue.src, manifestUrl, 'manifest icon');
}

const serviceWorkerUrl = new URL('sw.js', siteUrl);
await verifyLocalReference(serviceWorkerUrl.href, serviceWorkerUrl, 'service worker');
const serviceWorker = await readFile(resolve(distDirectory, 'sw.js'), 'utf8');
const precacheReferences = [...serviceWorker.matchAll(/url:"([^"]+)"/gu)]
  .map((match) => match[1])
  .filter((reference): reference is string => reference !== undefined);

assert.ok(
  precacheReferences.includes('manifest.webmanifest'),
  'service worker does not precache the web manifest',
);
for (const reference of precacheReferences) {
  await verifyLocalReference(
    reference,
    serviceWorkerUrl,
    'service worker precache entry',
  );
}

const workboxMatch = serviceWorker.match(/define\(\["(\.\/workbox-[^"]+)"\]/u);
const workboxReference = workboxMatch?.[1];
if (workboxReference === undefined) {
  throw new Error('service worker does not reference Workbox');
}
await verifyLocalReference(
  `${workboxReference}.js`,
  serviceWorkerUrl,
  'service worker Workbox module',
);

process.stdout.write(
  `Verified Pages build at ${basePath}: index, manifest, service worker, and ${precacheReferences.length} precached files.\n`,
);
