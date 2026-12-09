// Browser end-to-end check (Playwright + Chrome/SwiftShader WebGL).
// Usage: npm run build && npx vite preview --port 4173 &  node tests/browser/e2e.mjs http://localhost:4173 [outDir]
// PLAYWRIGHT_MODULE can point to a playwright install; CHROME to a Chrome binary.
const base = process.argv[2] ?? 'http://localhost:4173';
const out = process.argv[3] ?? 'test-results';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const fs = await import('node:fs');
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = [];
const check = (name, ok, info = '') => { results.push({ name, ok, info }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };
async function newPage() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return { page, errors };
}
const sim = (page) => page.evaluate(() => { const r = window.__ls.runtime, s = r.sim; return { state: s.rider.state, t: s.time, speed: s.board.speed, nose: s.noseride.state, best10: s.noseride.bestHang10, finite: s.board.isFinite(), fps: r.fps }; });

// 1. title screen + menus
{
  const { page, errors } = await newPage();
  await page.goto(base); await page.waitForTimeout(5000);
  await page.screenshot({ path: `${out}/01-title.png` });
  check('title screen renders with live ocean (WebGL, no errors)', errors.length === 0 && (await page.locator('.logo').count()) === 1, errors.join(' | '));
  await page.getByText('SURF SPOTS').click(); await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/02-spots.png` });
  const locked = await page.locator('.spot.locked').count();
  check('surf spots: Batukaras open, 3 spots marked 준비 중', locked === 3);
  await page.getByText('BATUKARAS').click(); await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/03-setup.png` });
  await page.getByText('패들 아웃 →').click(); await page.waitForTimeout(3000);
  const s0 = await sim(page);
  await page.keyboard.down('Space'); await page.waitForTimeout(2500); await page.keyboard.up('Space');
  const s1 = await sim(page);
  check('free surf starts in the lineup; Space paddles (sitting → prone, board moves)', s0.state === 'sitting' && s1.state === 'prone' && s1.speed > 0.2, `${s0.state} → ${s1.state}, ${s1.speed.toFixed(2)} m/s`);
  await page.keyboard.press('KeyC'); await page.waitForTimeout(400);
  const cam = await page.evaluate(() => window.__ls.store.getState().camera);
  check('C cycles the camera', cam === 'side', cam);
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/04-pause.png` });
  check('Esc opens the pause menu', (await page.getByText('일시정지').count()) === 1);
  await page.keyboard.press('Escape'); await page.keyboard.press('F2'); await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}/05-debug.png` });
  check('F2 shows the debug overlay', (await page.locator('.debug').count()) === 1);
  check('no runtime errors during the menu/surf flow', errors.length === 0, errors.slice(0, 3).join(' | '));
  await page.close();
}
// 2. GPU ↔ CPU surface consistency
{
  const { page } = await newPage();
  await page.goto(`${base}/?verify=surface`); await page.waitForTimeout(8000);
  const v = await page.evaluate(() => window.__verifySurface);
  check('GPU displaced surface == CPU heightAt (same params & time)', !!v && v.ok, v ? `${v.samples} samples, max ${(v.maxErr * 1000).toFixed(3)} mm, mean ${(v.meanErr * 1000).toFixed(4)} mm, ${v.breakingSamples} on breaking faces` : 'no result');
  fs.writeFileSync(`${out}/verify-surface.json`, JSON.stringify(v, null, 2));
  await page.close();
}
// 3. reference scenario in the real renderer: hang ten
{
  const { page, errors } = await newPage();
  await page.goto(`${base}/?screen=surf&scenario=pocket&autopilot=1&capture=1`);
  let best = 0, shot = 0, last;
  const t0 = (await sim(page)).t;
  for (let i = 0; i < 150; i++) {
    await page.waitForTimeout(1000);
    last = await sim(page);
    best = Math.max(best, last.best10);
    if (last.nose === 'hang10' && shot < 2) { await page.screenshot({ path: `${out}/06-hang10-${++shot}.png` }); }
    if (i === 3) await page.screenshot({ path: `${out}/07-riding-follow.png` });
    if ((last.state !== 'riding' && i > 3) || last.t - t0 > 14) break;
  }
  check('reference scenario rendered: rider reaches hang ten (InputState autopilot)', best > 1, `best hang ten in browser ${best.toFixed(2)} s over ${(last.t - t0).toFixed(1)} s simulated, final state ${last.state}`);
  check('simulation stays finite in the browser', last.finite && errors.length === 0, errors.slice(0, 3).join(' | '));
  await page.close();
}
await browser.close();
fs.writeFileSync(`${out}/browser-results.json`, JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} browser checks passed`);
process.exit(failed ? 1 : 0);
