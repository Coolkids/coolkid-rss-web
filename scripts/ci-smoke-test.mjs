// Run the real Quasar build in a headless browser against disposable API
// fixtures. No backend, credentials, third-party requests or deployment.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, stat, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, extname, sep } from 'node:path';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../dist/spa/', import.meta.url));
const index = resolve(root, 'index.html');
const diagnostics = fileURLToPath(new URL('../test-results/', import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.json': 'application/json',
};
const feed = {
  feedId: '9007199254740993', feedName: 'CI fixture feed',
  feedUrl: 'https://example.invalid/feed', feedType: 'OTHER',
  feedCrontab: 30, status: 1, sortOn: 1,
};
const record = {
  recordId: '9007199254740995', feedId: feed.feedId, feedName: feed.feedName,
  recordTitle: 'CI fixture record', recordDescription: '<p>CI fixture body</p>',
  recordPubdate: '2026-12-25 12:00:00', recordReadate: null,
  recordFav: 0, recordIsdl: 0,
};
const emptyRecord = {
  ...record, recordId: '9007199254740996', recordTitle: 'CI empty record',
  recordDescription: '',
};
const sanitizedRecord = {
  ...record, recordId: '9007199254740997', recordTitle: 'CI sanitized record',
  recordDescription: '<p> </p><script>window.__rssUnsafeScript = true</script>',
};
const pageResult = records => ({ records, total: String(records.length), pages: '1', current: '1', size: '20' });
const fixtures = new Map([
  ['GET /feed/getFeedList', [feed]],
  ['POST /feed/getFeedRecord', pageResult([record, emptyRecord, sanitizedRecord])],
  ['GET /dl/list', []],
  ['POST /dl/log', pageResult([])],
  ['POST /rule/list', []],
  ['GET /feed/readRecord', null],
]);
const requests = [];
const errors = [];
const trace = [];
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    const pathname = decodeURIComponent(url.pathname);
    if (pathname.startsWith('/coolkid-rss/api/')) {
      const endpoint = req.method + ' ' + pathname.slice('/coolkid-rss/api'.length);
      requests.push(endpoint);
      req.resume();
      if (endpoint === 'GET /feed/unread') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.write('data: ' + JSON.stringify({ [feed.feedId]: 7 }) + '\n\n');
        return;
      }
      if (!fixtures.has(endpoint)) {
        res.writeHead(404).end('Unexpected API endpoint');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: 200, message: 'success', data: fixtures.get(endpoint) }));
      return;
    }
    const path = resolve(root, '.' + pathname);
    if (path !== resolve(root) && !path.startsWith(resolve(root) + sep)) {
      res.writeHead(403).end();
      return;
    }
    let asset = path;
    const info = await stat(asset).catch(() => null);
    if (!info?.isFile()) {
      // History-mode SPA fallback, but never mask a missing JS/CSS asset.
      if (extname(pathname)) {
        res.writeHead(404).end('Asset not found');
        return;
      }
      asset = index;
    }
    const bytes = await readFile(asset);
    res.writeHead(200, { 'Content-Type': types[extname(asset)] || 'application/octet-stream' });
    res.end(bytes);
  } catch (error) {
    errors.push(String(error));
    res.writeHead(500).end('Fixture server error');
  }
});

await stat(index);
await new Promise((res, rej) => {
  server.once('error', rej);
  server.listen(0, '127.0.0.1', res);
});
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
let page;
try {
  browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH }
      : process.env.PLAYWRIGHT_CHROME_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHROME_CHANNEL } : {}),
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  // No traffic should reach real RSS, TMDB, downloaders or production services.
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    errors.push('Unexpected external request: ' + url.origin + url.pathname);
    return route.abort();
  });
  page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', error => errors.push(error.stack || String(error)));
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push('Console error: ' + msg.text());
    if (msg.type() === 'error' || msg.type() === 'warning') trace.push(msg.type() + ': ' + msg.text());
  });
  page.on('response', response => {
    if (response.status() >= 400) errors.push(`HTTP ${response.status()}: ${response.url()}`);
  });
  await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForURL('**/rss');
  await page.getByRole('heading', { name: 'Feed 浏览', exact: true }).waitFor();
  const fixtureButton = page.getByRole('button', { name: '阅读：CI fixture record' });
  await fixtureButton.waitFor();
  assert.equal((await fixtureButton.locator('.record-excerpt').textContent()).trim(), 'CI fixture body');
  const emptyButton = page.getByRole('button', { name: '阅读：CI empty record' });
  await emptyButton.waitFor();
  assert.equal(await emptyButton.locator('.record-excerpt').count(), 0);
  const sanitizedButton = page.getByRole('button', { name: '阅读：CI sanitized record' });
  await sanitizedButton.waitFor();
  assert.equal((await sanitizedButton.locator('.record-excerpt').textContent()).trim(), '');
  assert.equal(await page.evaluate(() => window.__rssUnsafeScript), undefined);
  await page.locator('.source-count:visible').filter({ hasText: '7' }).first().waitFor();
  assert(requests.includes('GET /feed/getFeedList'));
  assert(requests.includes('POST /feed/getFeedRecord'));
  await page.getByRole('button', { name: '阅读：CI fixture record' }).click();
  await page.getByRole('heading', { name: '阅读内容', exact: true }).waitFor();
  await page.locator('.reader-article').getByText('CI fixture body', { exact: true }).waitFor();
  await page.getByRole('button', { name: '关闭阅读内容' }).click();

  // Exercise every lazy route chunk and direct URLs (history routing).
  const routes = [
    ['/feeds', '订阅管理', 'GET /feed/getFeedList'],
    ['/rules', '规则管理', 'POST /rule/list'],
    ['/downloaders', '下载工具', 'GET /dl/list'],
    ['/download-logs', '下载日志', 'POST /dl/log'],
  ];
  for (const [path, title, api] of routes) {
    const response = page.waitForResponse(r => r.request().method() + ' ' +
      new URL(r.url()).pathname.slice('/coolkid-rss/api'.length) === api && r.ok());
    await page.goto(origin + path, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: title, exact: true }).waitFor();
    await response;
    if (path === "/feeds") {
      const months = page.getByLabel("数据保存时间");
      await page.getByRole("button", { name: "6 个月", exact: true }).click();
      assert.equal(await months.inputValue(), "6");
      await page.getByRole("button", { name: "无限", exact: true }).click();
      assert.equal(await months.inputValue(), "");
    }
  }

  // Verify responsive route/navigation mounts without changing application code.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(origin + '/rss', { waitUntil: 'domcontentloaded' });
  await page.locator('.mobile-bottom-nav').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: '阅读：CI fixture record' }).waitFor();
  assert.deepEqual(errors, [], errors.join('\n'));
  console.log('Browser smoke passed: real SPA startup, RSS data/dialog, all management routes, mobile navigation and no runtime errors.');
} catch (error) {
  await mkdir(diagnostics, { recursive: true });
  await writeFile(resolve(diagnostics, 'browser-smoke.log'), [String(error), ...errors, ...trace, ...requests].join('\n'));
  if (page) await page.screenshot({ path: resolve(diagnostics, 'browser-smoke.png'), fullPage: true }).catch(() => {});
  throw error;
} finally {
  if (browser) await browser.close();
  await new Promise(res => server.close(res));
}
