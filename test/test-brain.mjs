/* Checks the brain with a pretend AI and a pretend body. node test/test-brain.mjs [folder with the body's firmware] */
import assert from 'node:assert/strict';
import net from 'node:net';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { cleanOrder } from '../server/bodies.mjs';
import { instructions, readAnswer, spoken } from '../server/mind.mjs';
import { Listener } from '../app/ears.js';
import { radarWords } from '../app/ping.js';
import { pretendModel, seen } from './pretend_model.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), WebSocket = createRequire(path.join(HERE, '../server/server.mjs'))('ws');
const rest = (ms) => new Promise((r) => setTimeout(r, ms)), P = 8911, BP = 8913, MP = 8914, KEY = 'a-long-body-key-for-testing', U = `http://127.0.0.1:${P}`, kids = [];
let n = 0; const ok = (what) => { n++; console.log('  ok  ' + what); };

// ---- the answer of a model is never trusted
let a = readAnswer('{"say":"x","mood":"furious","moves":[{"do":"forward","seconds":99,"speed":9},{"do":"explode"},{"do":"back","seconds":-4}],"game":"poker"}', { body: true });
assert.deepEqual(a.moves, [{ do: 'forward', seconds: 3, speed: 0.7 }, { do: 'back', seconds: 0.3, speed: 0.4 }]); assert.equal(a.mood, 'curious'); assert.equal(a.game, '');
assert.equal(readAnswer('{"moves":[{"do":"forward"}]}', { body: false }).moves.length, 0);
assert.equal(readAnswer('just words').say, 'just words'); assert.equal(readAnswer('{broken').say, '');
assert.ok(readAnswer(JSON.stringify({ moves: Array(20).fill({ do: 'forward', seconds: 3 }) }), { body: true }).moves.reduce((s, m) => s + m.seconds, 0) <= 8);
const all = JSON.stringify({ moves: ['forward', 'slide_left', 'turn_right', 'look_up', 'lie_flat'].map((m) => ({ do: m })) }), can = (body) => readAnswer(all, { body }).moves.map((m) => m.do);
assert.deepEqual(can([]), ['forward', 'turn_right']); assert.deepEqual(can(['slide']), ['forward', 'slide_left', 'turn_right']); assert.equal(can(true).length, 5); assert.equal(can(false).length, 0);
assert.match(instructions({ body: [] }), /not sideways/); assert.ok(!/slide_|look_up|neck/.test(instructions({ body: [] }))); assert.match(instructions({ body: true }), /slide_left.*look_up/); ok('a body without sideways wheels or a flip is never asked for them');
assert.deepEqual(readAnswer('{"forget":["a","b"],"recall":["p","q"]}', { facts: ['a'], pictures: ['q'] }).forget, ['a']); ok('answers are cleaned: moves, moods, games and memories stay within limits');
assert.deepEqual(cleanOrder({ do: 'go', f: 5, r: 'x', w: -9 }), { do: 'go', f: 1, r: 0, w: -1 }); assert.equal(cleanOrder({ do: 'reverse', k: 'fl' }), null); ok('only drive, flip, stop and state reach a body');

const scan = (say, body) => readAnswer(`{"scan":"${say}"}`, { body }).scan; assert.equal(scan('on', ['scan']), 'on'); assert.equal(scan('maybe', ['scan']), ''); assert.equal(scan('on', []), ''); assert.equal(scan('on', true), '');
assert.ok(!/radar/.test(instructions({ body: [] }))); assert.match(instructions({ body: ['scan'], radar: { on: true, near: { m: 1.8, deg: 19 } } }), /someone 1.8 metres away, to your right/); assert.deepEqual(cleanOrder({ do: 'scan', on: 'yes' }), { do: 'scan', on: false });
assert.equal(radarWords({ on: false }), ''); assert.equal(radarWords({ on: true, near: { m: 0.94, deg: -40 } }), 'Someone is 0.9 m away, to my left.'); ok('the radar scans only when asked, and only on a body that has one');

assert.equal(spoken("Hi, I'm bot00! Bot00's here, bot zero zero, BOT-00, soy bot cero cero."), "Hi, I'm bahtoo! bahtoo's here, bahtoo, bahtoo, soy bahtoo."); assert.equal(spoken('a robot, 100 bots, bot001'), 'a robot, 100 bots, bot001'); ok('its name is said "bahtoo"');

// ---- ears
const tone = (level) => Float32Array.from({ length: 1024 }, (_, i) => level * Math.SQRT2 * Math.sin(i * 0.3)), ear = (seq, talking) => { const l = new Listener(48000), out = []; for (const [level, ms] of seq) for (let t = 0; t < ms; t += 1024 / 48) { const w = l.feed(tone(level), talking); if (w) { out.push(w); if (w === 'end') out.push(l.take().size); } } return out; };
let e = ear([[0.003, 1000], [0.08, 900], [0.003, 1200]]); assert.equal(e[0], 'start'); assert.equal(e[1], 'end'); assert.ok(e[2] > 16000 * 2 * 1.5 && e[2] < 16000 * 2 * 2.4, String(e[2]));
assert.deepEqual(ear([[0.003, 1000], [0.2, 60], [0.003, 1500]]), []); assert.deepEqual(ear([[0.02, 6000]]).filter((x) => x === 'start').length <= 1, true);
assert.deepEqual(ear([[0.003, 500], [0.02, 1000], [0.003, 1000]], true), []); assert.equal(ear([[0.003, 500], [0.08, 1000], [0.003, 1000]], true)[0], 'start'); ok('ears: a sentence is cut out whole, a click is ignored, its own voice does not interrupt it, a person does');

// ---- the whole server
const ai = pretendModel(8912), env = { ...process.env, PORT: P, ACCESS_KEY: 'door-key', BODY_KEY: KEY, BODY_PORT: BP, BODY_HOST: '127.0.0.1', LLM_BASE_URL: 'http://127.0.0.1:8912', LLM_API_KEY: 'x', HEAR_URL: 'http://127.0.0.1:8912/transcribe', MODELS: 'one,two' };
const run = (cmd, args, o = {}) => { const k = spawn(cmd, args, { ...o }); kids.push(k); k.lines = []; k.stdout.on('data', (d) => k.lines.push(...d.toString().trim().split('\n'))); k.stderr.on('data', (d) => process.stderr.write(d)); return k; };
try {
  run('node', [path.join(HERE, '../server/server.mjs')], { env });
  for (let i = 0; i < 50; i++) { try { await fetch(U + '/healthz'); break; } catch { await rest(100); } }
  const get = (p, o) => fetch(U + p, { redirect: 'manual', ...o });
  assert.equal((await get('/')).status, 303); assert.equal((await get('/api/think', { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await get('/door', { method: 'POST', body: 'key=wrong' })).status, 401);
  const c = (await get('/door', { method: 'POST', body: 'key=door-key' })).headers.get('set-cookie'); assert.match(c, /HttpOnly; SameSite=Lax.*Secure/);
  const headers = { cookie: c.split(';')[0], 'Content-Type': 'application/json' }, think = async (o) => (await get('/api/think', { method: 'POST', headers, body: JSON.stringify(o) }));
  assert.equal((await get('/', { headers })).status, 200); assert.equal((await get('/../server/.env', { headers })).status, 404); assert.equal((await get('/%2e%2e/server/server.mjs', { headers })).status, 404);
  assert.equal((await get('/api/think', { method: 'POST', headers: { ...headers, origin: 'https://elsewhere.example' }, body: '{}' })).status, 403); ok('nobody gets in without the key, and other websites cannot use a signed-in phone');
  let r = await (await think({ model: 'nope', talk: [{ who: 'person', text: 'go forward' }], body: true })).json(); assert.deepEqual(r.moves.map((m) => m.do), ['forward', 'look_up']); assert.equal(seen.at(-1).model, 'one'); r = await (await think({ talk: [{ who: 'person', text: 'go forward' }], body: [] })).json(); assert.deepEqual(r.moves.map((m) => m.do), ['forward']);
  r = await (await think({ talk: [{ who: 'person', text: 'what do you see' }], camera: true, images: [{ data: 'data:image/jpeg;base64,AAAA' }, { data: 'https://example.com/x.jpg' }] })).json(); assert.equal(r.say, 'I see it!'); assert.equal(seen.at(-1).pics, 1);
  assert.equal((await think({ talk: [] })).status, 400); assert.equal((await think({ talk: [{ who: 'person', text: 'broken' }] })).status, 502); ok('thinking: moves, pictures, model choice and errors');
  r = await get('/api/say', { method: 'POST', headers, body: '{"text":"I am bot00"}' }); assert.equal(seen.at(-1).spoke, 'I am bahtoo'); assert.equal(r.headers.get('content-type'), 'audio/wav'); assert.ok((await r.arrayBuffer()).byteLength > 20000);
  assert.equal((await (await get('/api/hear', { method: 'POST', headers, body: Buffer.alloc(4000) })).json()).text, 'Hello there.'); ok('speaking and hearing');
  const sock = (p, o) => new Promise((y) => { const w = new WebSocket(U.replace('http', 'ws') + p, o); w.on('open', () => y(w)); w.on('error', () => y(null)); });
  assert.equal(await sock('/steer', {}), null); assert.equal(await sock('/body', { headers }), null); ok('a phone needs to be signed in');
  const count = async () => (await (await fetch(U + '/healthz')).json()).bodies;
  const knock = (bytes) => new Promise((y) => { let got = Buffer.alloc(0); const k = net.connect(BP, '127.0.0.1', () => k.write(bytes)); k.on('data', (d) => { got = Buffer.concat([got, d]); }); k.on('error', () => {}); k.on('close', () => y(got)); });
  const hello = Buffer.concat([Buffer.from([0, 21]), Buffer.alloc(16, 7), Buffer.from('bot00')]);
  await knock(Buffer.from('GET / HTTP/1.1\r\n\r\n')); await knock(Buffer.from([255, 255, 1])); await knock(Buffer.from([0, 0])); await knock(Buffer.concat([hello, Buffer.from([0, 32]), Buffer.alloc(32)]));
  const p1 = await knock(Buffer.concat([hello, Buffer.from([0, 1, 0])])), p2 = await knock(Buffer.concat([hello, p1.subarray(0, 2 + 48)]));      // sending the brain's own proof back to it does not help
  assert.equal(p1.length, 50); assert.notDeepEqual(p1, p2); assert.equal(await count(), 0); ok('nobody becomes a body without the key: rubbish, guesses and the proof sent back');
  if (process.argv[2]) {
    /* The network between robot and brain, which can listen, change, repeat and delay what the brain sends. */
    const wire = { heard: [], up: [], change: false, again: false, delay: 0, links: 0 }, pipes = new Set();
    const middle = net.createServer((c) => {
      wire.links++; const s = net.connect(BP, '127.0.0.1'); pipes.add(c); let q = Promise.resolve(), n = 0;
      s.on('data', (d) => { wire.heard.push(d); if (n++ > 1 && wire.change) { wire.change = false; d = Buffer.from(d); d[8] ^= 1; } const b = wire.again && n > 2 ? (wire.again = false, Buffer.concat([d, d])) : d, late = Date.now() + wire.delay; q = q.then(async () => { const w = late - Date.now(); if (w > 0) await rest(w); c.write(b); }); });
      c.on('data', (d) => { wire.up.push(d); s.write(d); });
      for (const [a, b] of [[c, s], [s, c]]) { a.on('error', () => {}); a.on('close', () => { b.destroy(); pipes.delete(c); }); }
    }).listen(MP, '127.0.0.1');
    const linked = async () => { for (let i = 0; i < 80 && !(await count()); i++) await rest(100); assert.equal(await count(), 1); };
    const b = run('python3', ['-u', path.join(HERE, 'pretend_body.py'), process.argv[2], String(MP), KEY]); let latest = null; const at = () => latest;
    b.stdout.on('data', (d) => { for (const l of d.toString().split('\n')) if (l[0] === '{') latest = JSON.parse(l); });
    for (let i = 0; i < 50 && !b.lines.some((l) => /linked/.test(l)); i++) await rest(100);
    const w = await sock('/steer', { headers }); let state = null; w.on('message', (d) => { const m = JSON.parse(d); if (m.state) state = m.state; });
    w.send('{"use":"bot00"}'); for (let i = 0; i < 6; i++) { w.send('{"do":"go","f":0.5}'); await rest(120); }
    assert.ok(Object.values(at().wheels).every((v) => v > 0.2), JSON.stringify(at())); await rest(1000); assert.ok(Object.values(at().wheels).every((v) => v === 0)); ok('the wheels turn, and stop by themselves when the orders stop');
    w.send('{"do":"flip","a":76}'); await rest(4000); assert.equal(at().angle, 76); assert.equal(state.angle, 76); ok('the face goes up and the phone hears about it');
    assert.deepEqual(state.scan, { on: false, why: '', near: null }); w.send('{"do":"scan","on":true}'); await rest(1800); assert.deepEqual(state.scan.near, { m: 1.8, deg: 19 }); w.send('{"do":"scan","on":false}'); await rest(700); assert.equal(state.scan.on, false); ok('a scan goes on and off by order, and the phone hears how far the person is');
    for (let i = 0; i < 4; i++) { w.send('{"do":"go","w":0.6}'); await rest(100); } assert.ok(at().wheels.fl > 0 && at().wheels.fr < 0); w.terminate(); await rest(250); assert.ok(Object.values(at().wheels).every((v) => v === 0)); ok('a phone that goes away stops the wheels at once');
    // ---- a bad network
    const v = await sock('/steer', { headers }), go = async (n, ms = 100) => { for (let i = 0; i < n; i++) { v.send('{"do":"go","f":0.5}'); await rest(ms); } }, turning = () => Object.values(at().wheels).some((x) => x !== 0);
    v.send('{"use":"bot00"}'); await go(4); assert.ok(turning());
    const air = Buffer.concat([...wire.heard, ...wire.up]).toString('latin1'); assert.ok(air.length > 1500 && !/"do"|"go"|"f"|flip|state|angle/.test(air) && !air.includes(KEY)); ok('a listener sees neither the orders, nor the state, nor the key');
    await rest(700); wire.delay = 1500; assert.ok(!turning()); b.lines.length = 0; await go(8); await rest(2300); assert.ok(!b.lines.some((l) => l[0] === '{' && /[1-9]/.test(l.replace(/"angle": \d+/, ''))), b.lines.join('\n')); assert.ok(b.lines.some((l) => /late, ignored/.test(l)));
    wire.delay = 0; await rest(300); await go(4); assert.ok(turning()); ok('orders that arrive late do not move the wheels, and it drives again when the network is quick');
    for (const trick of ['change', 'again']) {
      const links = wire.links; await rest(600); wire[trick] = true; b.lines.length = 0; await go(5); await rest(300); assert.ok(!turning()); assert.ok(b.lines.some((l) => /not genuine/.test(l)), trick);
      for (let i = 0; i < 80 && wire.links === links; i++) await rest(100); await linked(); v.send('{"use":"bot00"}'); await rest(300); await go(4); assert.ok(turning(), trick);
    } ok('a changed or repeated message ends the link and stops the wheels, and the robot links up again');
    [...pipes].forEach((c) => c.destroy()); await rest(300); assert.ok(!turning()); ok('a broken line stops the wheels');
    // ---- a brain that is not ours
    middle.close(); await rest(200); b.lines.length = 0;
    const fake = net.createServer((c) => { c.on('error', () => {}); c.once('data', () => c.write(Buffer.concat([Buffer.from([0, 48]), Buffer.alloc(48, 9), Buffer.from([0, 30]), Buffer.alloc(30, 9)]))); }).listen(MP, '127.0.0.1');
    for (let i = 0; i < 100 && !b.lines.some((l) => /not our brain/.test(l)); i++) await rest(100); assert.ok(b.lines.some((l) => /not our brain/.test(l))); fake.close(); ok('the robot does not listen to a brain without the key');
    v.terminate();
  }
  console.log(`all good: ${n} checks`);
} finally { kids.forEach((k) => k.kill()); ai.close(); }
