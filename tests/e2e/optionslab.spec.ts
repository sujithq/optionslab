import { readFile } from 'node:fs/promises';

import { expect, test, type Page } from '@playwright/test';

import { normalizeBasePath } from '../../config/base-path';

const origin = 'http://127.0.0.1:4173';
const basePath = normalizeBasePath(process.env.BASE_PATH);

async function createSandboxExperiment(page: Page, name: string) {
  await page
    .getByRole('button', { name: /New experiment|Create the first experiment/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', {
    name: 'Create a paper-trading experiment',
  });
  await dialog.getByLabel('Experiment name').fill(name);
  await dialog.getByLabel('Time mode').selectOption('sandbox');
  await dialog.getByRole('button', { name: 'Create experiment' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { name })).toBeVisible();
}

test('persists a partial close, expiration, and independent experiment state', async ({
  page,
}) => {
  const externalRequests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith('http') && url.origin !== origin) {
      externalRequests.push(request.url());
    }
  });

  await page.goto(basePath);
  await expect(
    page.getByRole('heading', { name: 'Start an experiment' }),
  ).toBeVisible();
  await createSandboxExperiment(page, 'Acceptance lab');

  await page.getByRole('link', { name: 'Trade', exact: true }).click();
  await page.getByLabel('Contracts', { exact: true }).fill('2');
  await page.getByRole('button', { name: 'Review order' }).click();
  await page
    .getByRole('dialog', { name: 'Confirm paper trade' })
    .getByRole('button', { name: 'Confirm purchase' })
    .click();

  await expect(page.getByRole('heading', { name: 'Portfolio' })).toBeVisible();
  await expect(page.getByText(/2 contracts/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Sell', exact: true }).click();
  const sellDialog = page.getByRole('dialog', { name: 'Sell to close' });
  await sellDialog.getByLabel('Contracts to close').fill('1');
  await sellDialog.getByRole('button', { name: 'Sell contracts' }).click();
  await expect(sellDialog).toBeHidden();
  await expect(page.getByText(/1 contract/).first()).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Portfolio' })).toBeVisible();
  await expect(page.getByText(/1 contract/).first()).toBeVisible();

  await page.getByRole('link', { name: 'Market', exact: true }).click();
  await page.getByRole('button', { name: '+1 month' }).click();
  await expect(page.getByRole('button', { name: '+1 month' })).toBeEnabled({
    timeout: 20_000,
  });
  await page.getByRole('link', { name: 'Portfolio', exact: true }).click();
  await expect(page.getByText(/No open positions\./).first()).toBeVisible();
  await expect(page.getByText('Closed trades')).toBeVisible();

  await page.getByRole('link', { name: 'Journal', exact: true }).click();
  await page
    .getByLabel('Why am I making this decision?')
    .fill('Isolation journal belonging only to Acceptance lab.');
  await page.getByRole('button', { name: 'Save entry' }).click();
  await expect(page.getByText(/Isolation journal/)).toBeVisible();

  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'New experiment' }).click();
  await createSandboxExperimentFromOpenDialog(page, 'Independent lab');
  await page.getByRole('link', { name: 'Journal', exact: true }).click();
  await expect(page.getByText('No learning notes yet.')).toBeVisible();

  await page.getByLabel('Active portfolio').selectOption({
    label: 'Acceptance lab',
  });
  await expect(page.getByText(/Isolation journal/)).toBeVisible();
  expect(externalRequests).toEqual([]);
});

async function createSandboxExperimentFromOpenDialog(page: Page, name: string) {
  const dialog = page.getByRole('dialog', {
    name: 'Create a paper-trading experiment',
  });
  await dialog.getByLabel('Experiment name').fill(name);
  await dialog.getByLabel('Time mode').selectOption('sandbox');
  await dialog.getByRole('button', { name: 'Create experiment' }).click();
  await expect(dialog).toBeHidden();
}

test('exports, previews, atomically replaces, and reloads offline under the Pages base path', async ({
  page,
  context,
}) => {
  await page.goto(basePath);
  await createSandboxExperiment(page, 'Backup source');
  await page.getByRole('link', { name: 'Settings', exact: true }).click();

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download JSON backup' }).click();
  const download = await downloadPromise;
  const path = await download.path();
  expect(path).not.toBeNull();
  const backup = await readFile(path);
  const parsed = JSON.parse(backup.toString()) as {
    application: string;
    schemaVersion: number;
  };
  expect(parsed).toMatchObject({
    application: 'optionslab',
    schemaVersion: 1,
  });

  await page.getByRole('button', { name: 'New experiment' }).click();
  await createSandboxExperimentFromOpenDialog(page, 'Temporary extra');
  await expect(page.getByLabel('Active portfolio').locator('option')).toHaveCount(2);

  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Select JSON backup').setInputFiles({
    name: 'portable-backup.json',
    mimeType: 'application/json',
    buffer: backup,
  });
  await expect(page.getByText('Backup preview ready')).toBeVisible();
  await page.getByRole('button', { name: 'Review replacement' }).click();
  const importDialog = page.getByRole('dialog', {
    name: 'Replace all local OptionsLab data?',
  });
  await importDialog.getByRole('checkbox').check();
  await importDialog.getByLabel('Type REPLACE to confirm').fill('REPLACE');
  await importDialog.getByRole('button', { name: 'Replace local data' }).click();
  await expect(importDialog).toBeHidden();
  await expect(page.getByLabel('Active portfolio').locator('option')).toHaveCount(1);
  await expect(
    page.getByLabel('Active portfolio').locator('option:checked'),
  ).toHaveText('Backup source');

  const manifestResponse = await page.request.get(`${basePath}manifest.webmanifest`);
  expect(manifestResponse.ok()).toBe(true);
  const manifest = (await manifestResponse.json()) as {
    id: string;
    start_url: string;
    scope: string;
    icons: Array<{ src: string; sizes: string; type: string }>;
  };
  expect(manifest.id).toBe(basePath);
  expect(manifest.start_url).toBe(basePath);
  expect(manifest.scope).toBe(basePath);
  expect(manifest.icons).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        src: 'icon-192.png',
        sizes: '192x192',
        type: 'image/png',
      }),
      expect.objectContaining({
        src: 'icon-512.png',
        sizes: '512x512',
        type: 'image/png',
      }),
    ]),
  );
  for (const icon of ['icon-192.png', 'icon-512.png', 'apple-touch-icon.png']) {
    const iconResponse = await page.request.get(`${basePath}${icon}`);
    expect(iconResponse.ok()).toBe(true);
    expect(iconResponse.headers()['content-type']).toContain('image/png');
  }
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(page.getByText('Backup and restore')).toBeVisible();
  await context.setOffline(false);
});
