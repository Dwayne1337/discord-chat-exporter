import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const source = file => readFileSync(new URL('../js/' + file, import.meta.url), 'utf8');
const formatter = { URL };
for (let i = 0; i < 2; i++) runInNewContext(source('export-format.js'), formatter);
const message = { type: 0, timestamp: '2024-01-02T03:04:05Z', author: {username: 'Lee'} };
function render(fields, format = 'md') {
  return formatter.DiscordExport.build({title: 'Chat', messages: [{...message, ...fields}]}, format);
}

test('mentions insert literal names once, including historical nickname syntax', () => {
  const name = "$& $' <@2> <:wave:123>";
  const result = render({content: '<@1> <@!1> <@2>', mentions: [
    {id: '1', global_name: name}, {id: '2', username: 'Two'}
  ]});
  assert.ok(result.includes('@' + name + ' @' + name + ' @Two'));
});

test('custom emoji conversion leaves adjacent prose intact', () => {
  const content = '<:hello> followed by :123> <:wave:123> <a:spin:456>';
  assert.ok(render({content}).includes('<:hello> followed by :123> :wave: :spin:'));
});

for (const format of ['md', 'html']) {
  test(format + ' distinguishes forwards, replies and non-reply references', () => {
    const forward = {message_reference: {type: 1}, message_snapshots: [
      {message: {type: 0, content: 'quoted <text>', attachments: [{filename: 'photo', url: 'https://example.org/photo'}]}}
    ]};
    const output = render(forward, format);
    assert.match(output, /Forwarded/);
    assert.ok(output.includes(format === 'md' ? 'quoted <text>' : 'quoted &lt;text&gt;'));
    assert.match(output, /https:\/\/example.org\/photo/);
    assert.doesNotMatch(output, /Reply to|System message/);
    assert.match(render({message_reference: {type: 1}}, format), /Forwarded/);
    assert.deepEqual(JSON.parse(render(forward, 'json')).messages, [{...message, ...forward}]);
  });

  test(format + ' keeps literal names in forwarded messages and replies to them', () => {
    const forward = {...message, message_reference: {type: 1}, message_snapshots: [
      {message: {content: '<@1>', mentions: [{id: '1', username: '<:wave:123>'}]}}
    ]};
    const literal = format === 'md' ? '@<:wave:123>' : '@&lt;:wave:123&gt;';
    assert.ok(render(forward, format).includes(literal));
    assert.ok(render({type: 19, referenced_message: forward}, format).includes(literal));
  });

  test(format + ' retains thread context without calling it a reply', () => {
    const output = render({type: 21, referenced_message: {...message, content: 'thread origin'}}, format);
    assert.match(output, /thread origin/);
    assert.doesNotMatch(output, /Reply to/);
  });

  test(format + ' reserves unavailable reply labels for replies', () => {
    assert.doesNotMatch(render({type: 6, message_reference: {}}, format), /Reply to/);
    assert.match(render({type: 19, message_reference: {}}, format), /Reply to an unavailable/);
    assert.match(render({type: 19, referenced_message: {...message, content: 'original'}}, format), /Reply to Lee/);
  });
}

test('offline HTML escapes content and rejects non-web attachment schemes', () => {
  const output = render({content: '<b>literal</b>', attachments: [{url: 'javascript:void(0)'}]}, 'html');
  assert.match(output, /&lt;b&gt;literal/);
  assert.doesNotMatch(output, /javascript:/);
  assert.match(output, /default-src 'none'/);
});

function worker(retry_after, stored = '"synthetic"') {
  let receive, click;
  const calls = [];
  const chrome = {
    action: {onClicked: {addListener(fn) { click = fn; }}, setBadgeText() {}, setTitle() {}},
    runtime: {onMessage: {addListener(fn) { receive = fn; }}},
    scripting: {async executeScript(options) {
      calls.push(options);
      if (options.func) return [{result: await options.func(...options.args)}];
    }}
  };
  runInNewContext(source('background.js'), {
    chrome, AbortSignal,
    document: {documentElement: {append() {}}, createElement: () => ({
      contentWindow: {localStorage: {getItem: () => stored}}, remove() {}
    })},
    fetch: async () => ({status: 429, json: async () => ({retry_after})})
  });
  const request = (url = 'https://discord.com/channels/1/2') => new Promise(resolve => {
    const pending = receive({type: 'export-page', channelId: '2', before: '10'}, {tab: {id: 1}, url}, resolve);
    if (!pending) resolve(null);
  });
  return {request, click, calls};
}

test('worker rejects missing and foreign URLs and injects in dependency order', async () => {
  const {request, click, calls} = worker(1);
  for (const url of [null, 'https://discord.com.example.org/channels/1/2']) {
    await click({id: 1, url});
    assert.equal(await request(url), null);
  }
  assert.equal(calls.length, 0);
  await click({id: 1, url: 'https://discord.com/channels/1/2'});
  assert.deepEqual(Array.from(calls[0].files), ['js/export-format.js', 'js/content-script.js']);
});

test('rate limit respects long and fractional delays with a finite minimum', async () => {
  for (const [seconds, ms] of [[1336.57, 1336570], [1.25, 1250], [0, 1000], ['Infinity', 1000]]) {
    assert.equal((await worker(seconds).request()).retry, ms);
  }
});

test('malformed storage fails closed without echoing parser input', async () => {
  const {error} = await worker(1, 'synthetic-invalid').request();
  assert.match(error, /session unavailable/i);
  assert.doesNotMatch(error, /synthetic/);
});
