/**
 * Captures every main page of the Central (Electron, React) at 1600x900 for visual
 * reviews (VIS-UI). Runs the built app (`npm run build`) in Electron UI mode with an
 * isolated, throw-away user data folder, so it never touches the real install data.
 *
 *   node scripts/diagnostics/capture-central.mjs <outDir>
 */
import { _electron as electron } from 'playwright';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const outDir = resolve(process.argv[2] ?? 'central-captures');
mkdirSync(outDir, { recursive: true });
const dataDir = mkdtempSync(join(tmpdir(), 'ai-mansion-capture-'));

const PAGES = [
  ['overview', 'Visão Geral'],
  ['agents', 'Agentes'],
  ['conversations', 'Conversas'],
  ['team', 'IAs & Workflows'],
  ['organization', 'Organização'],
  ['tasks', 'Tarefas'],
  ['store', 'Loja'],
  ['ai_settings', 'Configurações de IA'],
  ['permissions', 'Permissões'],
  ['system', 'Sistema'],
];

const app = await electron.launch({
  args: ['dist/main/index.js', '--electron-ui'],
  env: {
    ...process.env,
    NODE_ENV: 'production',
    AI_MANSION_USER_DATA: join(dataDir, 'userdata'),
    AI_MANSION_WORKSPACE: join(dataDir, 'workspace'),
    AI_MANSION_NO_UI: '1',
  },
});
const page = await app.firstWindow();
await app.evaluate(({ BrowserWindow }) => {
  const w = BrowserWindow.getAllWindows()[0];
  w.setContentSize(1600, 900);
  w.center();
});
await page.waitForLoadState('domcontentloaded');
await page.waitForTimeout(4000);
await page.keyboard.press('Tab');
await page.waitForTimeout(1200);

/** Central nav tab by its visible label (works with and without role="tab"). */
function tabLocator(label) {
  return page
    .locator('.mansion-central-shell header button')
    .filter({ hasText: new RegExp(`^\\W*${label.replace(/[.*+?^${}()|[\]\\&]/g, '\\$&')}\\W*\\d*$`) })
    .first();
}

let i = 0;
for (const [id, label] of PAGES) {
  i += 1;
  const tab = tabLocator(label);
  if ((await tab.count()) === 0) {
    console.log(`SKIP ${id}: tab "${label}" not found`);
    continue;
  }
  await tab.click();
  await page.waitForTimeout(900);
  const file = join(outDir, `central-${String(i).padStart(2, '0')}-${id}.png`);
  await page.screenshot({ path: file });
  console.log(`CAPTURE ${file}`);
}

// Agent detail: first agent card, when there is one.
await tabLocator('Agentes').click();
await page.waitForTimeout(600);
const card = page.locator('[data-agent-card], .agent-card').first();
if ((await card.count()) > 0) {
  await card.click();
  await page.waitForTimeout(900);
  const file = join(outDir, 'central-11-agent-detail.png');
  await page.screenshot({ path: file });
  console.log(`CAPTURE ${file}`);
}
await app.close();
