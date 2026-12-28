import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

// Run the real panel in Chrome with a synthetic route, transport and download sink.
async function exercise(inject) {
  const results = [];
  const check = (name, success) => results.push([name, Boolean(success)]);
  const route = {pathname: '/channels/1/2'};
  const requests = [], downloads = [];
  let tick, respond;
  const runtime = {sendMessage(request) {
    requests.push(request);
    return new Promise(resolve => { respond = resolve; });
  }};
  HTMLAnchorElement.prototype.click = function () { downloads.push(this.download); };
  document.title = 'First';
  const open = () => inject(route, {runtime}, fn => { tick = fn; });
  open();
  open();
  check('second injection closes panel', !document.querySelector('#discord-export-panel'));
  open();
  const root = document.querySelector('#discord-export-panel').shadowRoot;
  const get = selector => root.querySelector(selector);
  check('panel font set independently of host', getComputedStyle(get('.panel')).fontFamily.startsWith('system-ui'));
  const start = () => get('#export').onclick();
  const batch = {messages: [{id: '100', content: 'hello', timestamp: '2018-11-04T12:00:00Z'}]};
  const finish = async job => { respond(batch); await job; };

  route.pathname = '/channels/1/3';
  document.title = 'Second';
  const stale = start();
  check('stale label cannot export another channel', requests.length === 0);
  if (requests.length) await finish(stale);
  tick();
  route.pathname = '/channels/1/456';
  tick();
  check('route is identifiable while title lags', get('#channel').textContent.includes('456'));
  const active = start();
  route.pathname = '/channels/1/4';
  document.title = 'Third';
  tick();
  check('busy label stays with requested channel', get('#channel').textContent.startsWith('Second') && requests.at(-1).channelId === '456');
  await finish(active);
  check('download requested without claiming success', /download/i.test(get('.status').textContent)
    && downloads.at(-1).startsWith('Second-') && get('#channel').textContent.startsWith('Third'));

  const from = get('#from'), to = get('#to');
  from.setCustomValidity('incomplete date');
  const count = requests.length;
  const invalid = start();
  check('invalid optional date cannot widen export', requests.length === count);
  if (requests.length > count) await finish(invalid);
  from.setCustomValidity('');
  from.value = '2018-11-05';
  to.value = '2018-11-04';
  const reversed = start();
  check('reversed dates rejected', get('.status').classList.contains('error'));
  if (!get('.cancel').hidden) await finish(reversed);

  from.value = to.value;
  const job = start();
  const boundary = Number(BigInt(requests.at(-1).before) >> 22n) + 1420070400000;
  check('midnight DST gap ends at next local midnight', boundary === Date.parse('2018-11-05T02:00:00Z'));
  const saved = downloads.length;
  get('.cancel').click();
  await finish(job);
  check('cancel while waiting prevents download', downloads.length === saved && !from.disabled);
  document.body.textContent = JSON.stringify(results);
}

const dir = mkdtempSync(join(tmpdir(), 'export-panel-'));
try {
  const source = file => readFileSync(new URL('../js/' + file, import.meta.url), 'utf8');
  const file = join(dir, 'panel.html');
  writeFileSync(file, `<!doctype html><meta charset="utf-8"><body><script>
    ${source('export-format.js')}
    (${exercise})(function(location, chrome, setInterval) {
      ${source('content-script.js')}
    }).catch(error => document.body.textContent = error.stack);
  </script></body>`);
  const html = execFileSync('google-chrome', ['--headless', '--disable-background-networking',
    '--user-data-dir=' + dir, '--dump-dom', pathToFileURL(file).href], {encoding: 'utf8', timeout: 30000});
  const body = html.match(/<body>([\s\S]*)<\/body>/)?.[1];
  assert.ok(body?.startsWith('[['), body?.slice(0, 400));
  for (const [name, passed] of JSON.parse(body)) test(name, () => assert.ok(passed, name));
} finally {
  rmSync(dir, {recursive: true, force: true});
}
