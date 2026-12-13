import { readFile } from 'node:fs/promises';

import { expect, test, type Page } from '@playwright/test';

import { normalizeBasePath } from '../../config/base-path';

const origin = 'http://127.0.0.1:4173';
const basePath = normalizeBasePath(process.env.BASE_PATH);

async function createSandboxExperiment(
  page: Page,
  name: string,
  currency: 'EUR' | 'USD' = 'EUR',
) {
  await page
    .getByRole('button', { name: /New experiment|Create the first experiment/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', {
    name: 'Create a paper-trading experiment',
  });
  await dialog.getByLabel('Experiment name').fill(name);
  await dialog.getByLabel('Time mode').selectOption('sandbox');
  await dialog.getByLabel('Portfolio currency').selectOption(currency);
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

test('uses isolated manual USD stock observations in theoretical option trades', async ({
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
  await createSandboxExperiment(page, 'Manual stock lab', 'USD');
  await page.getByRole('link', { name: 'Market', exact: true }).click();
  await page.getByRole('button', { name: 'Add asset' }).click();
  const addDialog = page.getByRole('dialog', { name: 'Add an observed stock' });
  await addDialog.getByLabel('Ticker', { exact: true }).fill('AAPL');
  await addDialog.getByLabel('Company name').fill('Apple Inc.');
  await addDialog.getByLabel('Price (USD)').fill('180.00');
  await addDialog.getByRole('button', { name: 'Add observed stock' }).click();
  await expect(addDialog).toBeHidden();

  await page.getByLabel('Underlying').selectOption('AAPL');
  await expect(page.getByText(/user-entered USD observation as of/i)).toBeVisible();
  await page.getByLabel('Observed price (USD)').fill('185.00');
  await page.getByRole('button', { name: 'Append observation' }).click();
  await expect(
    page.getByText('Observation appended locally. It is not live or verified.'),
  ).toBeVisible();
  await page.getByRole('button', { name: '+1 day' }).click();
  await expect(page.getByText(/1 day older than simulation date/i)).toBeVisible();

  await page.getByRole('link', { name: 'Trade', exact: true }).click();
  await page.getByLabel('Underlying').selectOption('AAPL');
  await expect(
    page.getByText(/User-entered stock observation.*option value is theoretical/i),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Review order' }).click();
  await page
    .getByRole('dialog', { name: 'Confirm paper trade' })
    .getByRole('button', { name: 'Confirm purchase' })
    .click();
  await expect(page.getByRole('heading', { name: 'Portfolio' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'AAPL US$185.00' })).toBeVisible();

  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'New experiment' }).click();
  await createSandboxExperimentFromOpenDialog(page, 'EUR isolation lab', 'EUR');
  await page.getByRole('link', { name: 'Market', exact: true }).click();
  await expect(
    page.getByLabel('Underlying').locator('option[value="AAPL"]'),
  ).toHaveCount(0);

  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Active portfolio').selectOption({
    label: 'Manual stock lab',
  });
  await page.getByRole('link', { name: 'Market', exact: true }).click();
  await expect(
    page.getByLabel('Underlying').locator('option[value="AAPL"]'),
  ).toHaveCount(1);
  await page.reload();
  await expect(
    page.getByLabel('Underlying').locator('option[value="AAPL"]'),
  ).toHaveCount(1);
  expect(externalRequests).toEqual([]);
});

test('reviews a yfinance ticker offline and saves only the edited observation', async ({
  page,
  context,
}) => {
  await page.goto(basePath);
  await createSandboxExperiment(page, 'Ticker suggestions', 'EUR');
  await page.getByRole('link', { name: 'Market', exact: true }).click();
  await page.getByRole('button', { name: 'Add asset' }).click();
  await context.setOffline(true);
  const form = page.getByRole('dialog', { name: 'Add an observed stock' });
  const picker = page.getByRole('dialog', { name: 'Choose a yfinance ticker' });
  await form.getByLabel('Data source').selectOption('yfinance');
  await picker.getByLabel('Suggested ticker').selectOption('IBE.MC');
  await picker.getByRole('button', { name: 'Use suggestion' }).click();
  await expect(form.getByLabel('Company name')).toHaveValue('Iberdrola');
  await expect(form.getByLabel('Price (EUR)')).toHaveValue('12.62');
  await expect(form.getByLabel('Observation date')).toHaveValue('2024-08-22');

  await form.getByLabel('Data source').selectOption('yfinance');
  const row = {
    symbol: 'SAP.DE',
    name: 'SAP',
    price: '180.50',
    currency: 'EUR',
    asOfDate: '2024-04-02',
  };
  await picker.getByLabel('Load your yfinance snapshot').setInputFiles({
    name: 'tickers.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify([
        row,
        { ...row, symbol: 'MSFT', currency: 'USD' },
        { ...row, symbol: 'FUTURE', asOfDate: '2999-01-01' },
        { ...row, symbol: 'TECH' },
      ]),
    ),
  });
  const select = picker.getByLabel('Suggested ticker');
  await select.selectOption('SAP.DE');
  await expect(select.locator('option')).toHaveCount(2);
  await picker.getByRole('button', { name: 'Use suggestion' }).click();
  await expect(form.getByLabel('Price (EUR)')).toHaveValue('180.50');
  await form.getByLabel('Ticker', { exact: true }).fill('CUSTOM');
  await form.getByLabel('Company name').fill('Edited stock');
  await form.getByLabel('Price (EUR)').fill('181.25');
  await form.getByLabel('Observation date').fill('2024-04-03');
  await form.getByRole('button', { name: 'Add observed stock' }).click();
  await expect(form).toBeHidden();

  const underlying = page.getByRole('combobox', { name: /^Underlying/ });
  await expect(
    underlying.locator('option[value="IBE.MC"], option[value="SAP.DE"]'),
  ).toHaveCount(0);
  await underlying.selectOption('CUSTOM');
  await expect(page.getByRole('textbox', { name: 'Company name' })).toHaveValue(
    'Edited stock',
  );
  await expect(page.getByLabel('Observed price (EUR)')).toHaveValue('181.25');
  await expect(
    page.getByText(/User-entered EUR observation as of 2024-04-03/),
  ).toBeVisible();
});

async function createSandboxExperimentFromOpenDialog(
  page: Page,
  name: string,
  currency: 'EUR' | 'USD' = 'EUR',
) {
  const dialog = page.getByRole('dialog', {
    name: 'Create a paper-trading experiment',
  });
  await dialog.getByLabel('Experiment name').fill(name);
  await dialog.getByLabel('Time mode').selectOption('sandbox');
  await dialog.getByLabel('Portfolio currency').selectOption(currency);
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
    schemaVersion: 2,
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
