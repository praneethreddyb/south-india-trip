import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { chromium, devices } from 'playwright';

const html = await readFile(new URL('../index.html', import.meta.url));
const worker = await readFile(new URL('../sw.js', import.meta.url));
const mount = '/south-india-trip/';
let cutConnection = false;
const server = createServer((request, response) => {
  if (cutConnection) { response.destroy(); return; }
  const path = new URL(request.url, 'http://localhost').pathname;
  const headers = { 'Cache-Control': 'no-store' };
  if (path === mount + 'sw.js') {
    response.writeHead(200, { ...headers, 'Content-Type': 'text/javascript; charset=utf-8' });
    response.end(worker);
  } else if (path === mount || path === mount + 'index.html') {
    response.writeHead(200, { ...headers, 'Content-Type': 'text/html; charset=utf-8' });
    response.end(html);
  } else {
    response.writeHead(404, headers);
    response.end('Not part of the roadbook');
  }
});
let url, browser;
before(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  url = 'http://127.0.0.1:' + server.address().port + mount;
  const executablePath = process.env.CHROMIUM_PATH;
  browser = await chromium.launch(executablePath ? { executablePath } : {});
});
after(async () => {
  await browser?.close();
  server.close();
});

async function withPage(run, options = {}) {
  const context = await browser.newContext({ serviceWorkers: 'block', ...options });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await run(page, context);
    if (!page.isClosed()) assert.equal(await page.locator('#fatalError').textContent(), '');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}

const mobile = { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } };
const action = (page, name) => page.locator('[data-action="' + name + '"]');
const tab = (page, name) => page.locator('.tab-btn[data-arg="' + name + '"]');
const code = state => Buffer.from(JSON.stringify(state)).toString('base64');

test('mobile itinerary, keyboard map controls, SOS jump and motion preferences', async () => {
  await withPage(async page => {
    await page.goto(url);
    assert.equal(await page.locator('#itinList article').count(), 8);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const day = page.locator('[data-action="day"][data-arg="2"]');
    await day.click();
    assert.equal(await page.locator('#itinList article').count(), 1);
    await page.locator('#itinSearch').fill('no-such-place');
    assert.match(await page.locator('#itinList').textContent(), /No matching/);
    await page.locator('#mapDrawer > summary').click();
    await page.locator('.map-node[data-arg="Madurai"]').evaluate(node => node.focus());
    await page.keyboard.press('Enter');
    assert.equal(await tab(page, 'places').getAttribute('aria-current'), 'true');
    assert.match(await page.locator('#locPills .active').textContent(), /Madurai/);
    await action(page, 'toggle-demo').click();
    assert.equal(await page.locator('#demoLeg').getAttribute('visibility'), 'visible');
    assert.equal(await page.locator('#demoLeg').evaluate(node => getComputedStyle(node).animationName), 'none');
    await action(page, 'toggle-demo').click();
    assert.equal(await page.locator('#demoLeg').getAttribute('visibility'), 'hidden');
    await action(page, 'goto-sos').click();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'sosContacts');
    assert.ok(await page.locator('#sosContacts').isVisible());
    const check = page.locator('#chkList input').first();
    await check.check();
    assert.match(await page.locator('#chkStat').textContent(), /^1 \/ /);
    await page.reload();
    await tab(page, 'checklist').click();
    assert.ok(await check.isChecked());
  }, { ...mobile, reducedMotion: 'reduce' });
});

test('decimal expenses reconcile, inputs render as text, and zero hotel cost is respected', async () => {
  await withPage(async page => {
    await page.goto(url);
    await tab(page, 'budget').click();
    await page.locator('#simHotels').fill('0');
    assert.match(await page.locator('#budgetBody tr').nth(1).textContent(), /₹0₹0$/);
    await page.locator('#simGroup').fill('5');
    await page.locator('#simDist').fill('3200');
    await page.evaluate(() => { window.open = href => { window.lastShare = href; }; });
    await page.locator('#shareMenu > summary').click();
    await action(page, 'share-wa').click();
    const shareText = await page.evaluate(() => new URL(window.lastShare).searchParams.get('text'));
    assert.match(shareText, /3,200 km/);
    assert.match(shareText, /5 travelers/);

    await page.getByLabel('Traveler 1', { exact: true }).fill('Jo "K" & Co');
    await page.locator('#expDesc').fill('Tea <b>for all</b>');
    await page.locator('#expAmt').fill('100.01');
    await action(page, 'add-exp').click();
    const summary = await page.locator('#expSummary').textContent();
    assert.match(summary, /₹100\.01/);
    assert.match(summary, /Jo "K" & Co: gets ₹75/);
    assert.match(summary, /Friend 2: owes ₹25/);
    assert.equal(await page.locator('#expList b').count(), 0);
    await page.locator('#tollName').fill('Plaza <b>South</b>');
    await page.locator('#tollAmt').fill('80.50');
    await action(page, 'add-toll').click();
    assert.match(await page.locator('#fastagBal').textContent(), /₹4,419\.5/);
    assert.equal(await page.locator('#tollLog b').count(), 0);

    await page.reload();
    await tab(page, 'budget').click();
    assert.equal(await page.getByLabel('Traveler 1', { exact: true }).inputValue(), 'Jo "K" & Co');
    assert.match(await page.locator('#expList').textContent(), /Tea <b>for all<\/b>/);
    await action(page, 'del-exp').click();
    assert.equal(await page.locator('#expList').textContent(), '');
  });
});

test('sync rejects bad data, asks before replacing and preserves local-only trip details', async () => {
  await withPage(async page => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true,
        value: { writeText: async text => { window.copied = text; } }
      });
      window.prompt = () => window.incomingCode;
      window.confirm = () => window.approved;
    });
    await page.goto(url);
    await action(page, 'toggle-theme').click();
    await tab(page, 'checklist').click();
    await page.locator('#docIns').fill('local-policy');
    await page.locator('#vErav').fill('local-ticket');
    await tab(page, 'budget').click();

    const trip = { friends: ['లత', 'B', 'C', 'D'], expenses: [], tolls: [], visited: {}, checks: {},
      theme: 'dark', docs: { ins: 'foreign-policy' }, vouchers: { erav: 'foreign-ticket' } };
    await page.evaluate(value => { window.incomingCode = value; window.approved = true; }, code({ ...trip, expenses: null }));
    await action(page, 'import-sync').click();
    assert.match(await page.locator('#toast').textContent(), /No changes made/);
    assert.equal(await page.getByLabel('Traveler 1', { exact: true }).inputValue(), 'Friend 1');

    await page.evaluate(value => { window.incomingCode = value; window.approved = false; }, code(trip));
    await action(page, 'import-sync').click();
    assert.equal(await page.getByLabel('Traveler 1', { exact: true }).inputValue(), 'Friend 1');
    await page.evaluate(() => { window.approved = true; });
    await action(page, 'import-sync').click();
    assert.equal(await page.getByLabel('Traveler 1', { exact: true }).inputValue(), 'లత');
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
    await action(page, 'copy-sync').click();
    await page.waitForFunction(() => typeof window.copied === 'string');
    const snapshot = JSON.parse(Buffer.from(await page.evaluate(() => window.copied), 'base64').toString());
    assert.equal(snapshot.friends[0], 'లత');
    assert.ok(!('docs' in snapshot) && !('vouchers' in snapshot));
    await page.reload();
    await tab(page, 'checklist').click();
    assert.equal(await page.locator('#docIns').inputValue(), 'local-policy');
    assert.equal(await page.locator('#vErav').inputValue(), 'local-ticket');
  });
});

test('failed clipboard write is reported instead of claiming success', async () => {
  await withPage(async page => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true, value: { writeText: () => Promise.reject(new Error('denied')) }
      });
      document.execCommand = () => false;
    });
    await page.goto(url);
    await page.locator('#shareMenu > summary').click();
    await action(page, 'copy-link').click();
    await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('Nothing was copied'));
  });
});

test('GPS permission, stop and pin are reflected in the map', async () => {
  await withPage(async page => {
    await page.goto(url);
    await page.locator('#mapDrawer > summary').click();
    await action(page, 'toggle-gps').click();
    await page.waitForFunction(() => document.querySelector('#hudStatus').textContent === 'Live GPS');
    await action(page, 'toggle-gps').click();
    assert.equal(await page.locator('#hudStatus').textContent(), 'Stopped');
    await page.locator('#pinSel').selectOption('mdu');
    assert.equal(await page.locator('#hudStatus').textContent(), 'Pinned');
    assert.match(await page.locator('#hudNearest').textContent(), /Madurai/);
  }, { permissions: ['geolocation'], geolocation: { latitude: 9.92, longitude: 78.12 } });
});

test('rotation timer uses elapsed time, survives a reload, pauses and resets', async () => {
  await withPage(async page => {
    await page.clock.install({ time: new Date('2026-12-24T03:00:00+05:30') });
    await page.goto(url);
    await action(page, 'goto-sos').click();
    await action(page, 'tmr-start').click();
    await page.clock.fastForward(60_000);
    await page.reload();
    await action(page, 'goto-sos').click();
    assert.equal(await page.locator('#timerState').textContent(), 'Shift Active');
    assert.match(await page.locator('#timerVal').textContent(), /^02:(59:00|58:59)$/);
    await action(page, 'tmr-pause').click();
    const paused = await page.locator('#timerVal').textContent();
    await page.clock.fastForward(60_000);
    assert.equal(await page.locator('#timerVal').textContent(), paused);
    await action(page, 'tmr-start').click();
    await page.clock.fastForward(3 * 3600_000);
    assert.equal(await page.locator('#timerState').textContent(), 'SWAP DRIVERS!');
    assert.equal(await page.locator('#timerVal').textContent(), '00:00:00');
    await action(page, 'tmr-reset').click();
    assert.equal(await page.locator('#timerVal').textContent(), '03:00:00');
  });
});


test('co-pilot opens with the next planned stop in view and puts navigation in thumb reach', async () => {
  await withPage(async page => {
    await page.clock.install({ time: new Date('2026-12-23T23:30:00+05:30') });
    await page.goto(url);
    assert.match(await page.locator('#nextTitle').textContent(), /Rollout from Hyderabad/);
    assert.match(await page.locator('#nextTime').textContent(), /2:00 AM IST/);
    assert.match(await page.locator('#nextCutoffText').textContent(), /Srirangam 5:30 PM break/);
    const cta = page.locator('#nextNavigate');
    const box = await cta.boundingBox();
    assert.ok(box.y + box.height < 844 && box.height >= 44);
    assert.equal(new URL(await cta.getAttribute('href')).hostname, 'www.google.com');
    const bottomBar = await page.locator('.tabs-wrap').boundingBox();
    assert.ok(bottomBar.y + bottomBar.height >= 843);
    assert.ok(bottomBar.y > box.y + box.height);
    assert.equal(await page.locator('#mapDrawer').getAttribute('open'), null);
    assert.equal(await page.locator('#roadsideDrawer').getAttribute('open'), null);
    assert.equal(await page.locator('#itinList .road-row').count(), 0);

    await page.locator('#roadsideDrawer > summary').click();
    assert.equal(await page.locator('#roadLinks a:visible').count(), 4);
    const link = page.getByRole('link', { name: /tyre repair/i });
    assert.equal(new URL(await link.getAttribute('href')).searchParams.get('query'), 'tyre puncture shop near me');
    await page.locator('#roadsideDrawer > summary').click();
    await action(page, 'next-day').click();
    assert.equal(await page.locator('#dayPills .active').getAttribute('data-arg'), '1');
    const sticky = await page.locator('#dayPicker').evaluate(node => getComputedStyle(node).position);
    assert.equal(sticky, 'sticky');
    await page.locator('#itinList article .stop').last().scrollIntoViewIfNeeded();
    const stickyAt = await page.locator('#dayPicker').boundingBox();
    assert.ok(stickyAt.y >= 0 && stickyAt.y < 110);
  }, { ...mobile, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce' });
});

test('day previews, fixed cutoffs, delay scenario and selected route stay in sync', async () => {
  await withPage(async page => {
    await page.clock.install({ time: new Date('2026-12-25T08:00:00+05:30') });
    await page.goto(url);
    assert.match(await page.locator('#nextTitle').textContent(), /Kalam Memorial/);
    await page.locator('#dayPills [data-arg="5"]').click();
    assert.match(await page.locator('#nextKicker').textContent(), /Day 5 preview/);
    assert.match(await page.locator('#nextTitle').textContent(), /Scenic Hill Drive/);
    await page.locator('#dly30').click();
    assert.match(await page.locator('#nextTime').textContent(), /9:00 AM IST.*\+30 min/);
    assert.match(await page.locator('#nextCutoffText').textContent(), /report 1 hr prior/);
    assert.equal(await page.locator('#dly30').getAttribute('aria-pressed'), 'true');
    await page.locator('#mapDrawer > summary').click();
    assert.equal(await page.locator('#selectedRoute').getAttribute('visibility'), 'visible');
    assert.equal(await page.locator('#mapSelection').textContent(), 'Day 5 route');
    assert.equal((await page.locator('#selectedRoute').getAttribute('points')).split(' ').length, 2);
    assert.equal(await page.locator('#selectedRoute').evaluate(node => getComputedStyle(node).animationName), 'none');
    await page.locator('#dayPills [data-arg="all"]').click();
    assert.equal(await page.locator('#selectedRoute').getAttribute('visibility'), 'hidden');
    assert.match(await page.locator('#nextKicker').textContent(), /Next stop/);
    await page.clock.fastForward(8 * 24 * 3600_000);
    assert.match(await page.locator('#nextTitle').textContent(), /No more scheduled stops/);
    assert.equal(await page.locator('#nextNavigate').isVisible(), false);
  }, { reducedMotion: 'reduce' });
});


test('saves the scoped roadbook and reopens in a new tab with the browser and server offline', async () => {
  await withPage(async (page, context) => {
    await page.goto(url);
    await page.waitForFunction(() => document.querySelector('#offlineStatus').textContent === 'Available offline');
    assert.equal(await page.evaluate(() => navigator.serviceWorker.controller.scriptURL), url + 'sw.js');

    await tab(page, 'stays').click();
    const lodging = page.locator('#stayAddress0');
    await lodging.fill('42 Sample Road, Madurai');
    assert.match(decodeURIComponent(await page.locator('[data-stay-link="0"]').getAttribute('href')), /42 Sample Road/);
    await page.close();
    cutConnection = true;
    try {
      await context.setOffline(true);
      const reopened = await context.newPage();
      const reopenedErrors = [];
      reopened.on('pageerror', error => reopenedErrors.push(error.message));
      const response = await reopened.goto(url + '?saved=1');
      assert.equal(response.fromServiceWorker(), true);
      assert.match(await reopened.locator('h1').textContent(), /Tamil Nadu/);
      await reopened.waitForFunction(() => document.querySelector('#offlineStatus').dataset.ready === 'true');
      assert.equal(await reopened.locator('#offlineStatus').textContent(), 'Offline · saved copy');
      assert.equal(await reopened.locator('#itinList article').count(), 8);
      await tab(reopened, 'stays').click();
      assert.equal(await reopened.locator('#stayAddress0').inputValue(), '42 Sample Road, Madurai');
      await action(reopened, 'goto-sos').click();
      assert.equal(await reopened.locator('a[href="tel:112"]').isVisible(), true);
      const explicit = await reopened.goto(url + 'index.html');
      assert.equal(explicit.fromServiceWorker(), true);
      assert.equal(await reopened.locator('#fatalError').textContent(), '');
      assert.deepEqual(reopenedErrors, []);
      await assert.rejects(reopened.goto(new URL('/unrelated.html', url).href));
    } finally {
      cutConnection = false;
      await context.setOffline(false);
    }
  }, { ...mobile, serviceWorkers: 'allow' });
});

test('Passenger mode is uncluttered, keeps SOS one tap away, and restores persisted trip progress', async () => {
  await withPage(async page => {
    await page.clock.install({ time: new Date('2026-12-23T12:00:00+05:30') });
    await page.goto(url);
    const title = page.locator('#nextTitle');
    await action(page, 'passenger').click();
    assert.equal(await action(page, 'passenger').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.tabs-wrap').isVisible(), false);
    assert.equal(await page.locator('#roadsideDrawer').isVisible(), false);
    assert.equal(await page.locator('#nextNavigate').isVisible(), true);

    assert.match(await title.textContent(), /Rollout from Hyderabad/);
    await action(page, 'stop-done').click();
    assert.match(await title.textContent(), /Highway Breakfast Break/);
    await action(page, 'stop-skip').click();
    assert.match(await title.textContent(), /Lunch near Salem/);
    await page.reload();
    assert.equal(await action(page, 'passenger').getAttribute('aria-pressed'), 'true');
    assert.match(await title.textContent(), /Lunch near Salem/);
    assert.match(await page.locator('#progressSummary').textContent(), /1 done · 1 skipped/);
    await action(page, 'undo-progress').click();
    assert.match(await title.textContent(), /Highway Breakfast Break/);
    assert.match(await page.locator('#progressSummary').textContent(), /1 done · 0 skipped/);

    await action(page, 'goto-sos').click();
    assert.equal(await page.locator('a[href="tel:112"]').isVisible(), true);
    assert.equal(await page.locator('#timerVal').isVisible(), false);
    await action(page, 'passenger-back').click();
    assert.equal(await title.isVisible(), true);
    await action(page, 'passenger').click();
    assert.equal(await page.locator('.tabs-wrap').isVisible(), true);
    assert.equal(await page.locator('#itinList article .stop').first().getByText('Done', { exact: true }).isVisible(), true);
  }, { ...mobile, reducedMotion: 'reduce' });
});

test('choose an earlier stop rather than following the schedule; cutoffs remain fixed', async () => {
  await withPage(async page => {
    await page.clock.install({ time: new Date('2026-12-24T12:00:00+05:30') });
    await page.goto(url);
    assert.match(await page.locator('#nextTitle').textContent(), /Lunch near Salem/);
    await page.getByRole('button', { name: 'Set as next: Highway Breakfast Break' }).click();
    assert.match(await page.locator('#nextTitle').textContent(), /Highway Breakfast Break/);
    assert.match(await page.locator('#nextCutoffText').textContent(), /Srirangam 5:30 PM break/);
    await page.clock.fastForward(3600_000);
    assert.match(await page.locator('#nextTitle').textContent(), /Highway Breakfast Break/);
    await action(page, 'follow-schedule').click();
    assert.match(await page.locator('#nextTitle').textContent(), /Namakkal/);
    await action(page, 'undo-progress').click();
    assert.match(await page.locator('#nextTitle').textContent(), /Highway Breakfast Break/);
  });
});
