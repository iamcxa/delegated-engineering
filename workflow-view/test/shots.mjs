// Screenshots of the standalone page: node shots.mjs <page.html> <out folder> <suffix>. Needs playwright-core (WATCHER_PREVIEW_DEPS) and a Chrome (WATCHER_CHROME_BIN).
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const require = createRequire(join(resolve(process.env.WATCHER_PREVIEW_DEPS ?? '.'), 'package.json'));
const { chromium } = require('playwright-core');
const [pagePath, out, suffix = ''] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.WATCHER_CHROME_BIN });
const page = await browser.newPage({ viewport: { width: 1280, height: 1120 }, deviceScaleFactor: 2 });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
await page.goto(`${pathToFileURL(resolve(pagePath))}?theme=dark`);
const node = id => page.getByTestId(id);
await node('flow-title').waitFor();
await page.screenshot({ path: join(out, `01-dev-1280-dark${suffix}.png`) });
for (const [stage, file] of [['scope', '02-menu-scope'], ['build', '03-menu-build']]) {
  await node(`node-${stage}`).click();
  await node('fail-to-open').click();
  await node('fail-to-list').waitFor();
  await page.screenshot({ path: join(out, `${file}${suffix}.png`) });
  await node('sheet-close').click();
}
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
await browser.close();
