/* Checks the brain with a pretend AI and a pretend body. node test/test-brain.mjs [folder with the body's firmware] */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { cleanOrder } from '../server/bodies.mjs';
import { readAnswer, spoken } from '../server/mind.mjs';
import { Listener } from '../app/ears.js';
import { pretendModel, seen } from './pretend_model.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), WebSocket = createRequire(path.join(HERE, '../server/server.mjs'))('ws');
const rest = (ms) => new Promise((r) => setTimeout(r, ms)), P = 8911, U = `http://127.0.0.1:${P}`, kids = [];
let n = 0; const ok = (what) => { n++; console.log('  ok  ' + what); };

// ---- the answer of a model is never trusted
let a = readAnswer('{"say":"x","mood":"furious","moves":[{"do":"forward","seconds":99,"speed":9},{"do":"explode"},{"do":"back","seconds":-4}],"game":"poker"}', { body: true });
assert.deepEqual(a.moves, [{ do: 'forward', seconds: 3, speed: 0.7 }, { do: 'back', seconds: 0.3, speed: 0.4 }]); assert.equal(a.mood, 'curious'); assert.equal(a.game, '');
assert.equal(readAnswer('{"moves":[{"do":"forward"}]}', { body: false }).moves.length, 0);
assert.equal(readAnswer('just words').say, 'just words'); assert.equal(readAnswer('{broken').say, '');
assert.ok(readAnswer(JSON.stringify({ moves: Array(20).fill({ do: 'forward', seconds: 3 }) }), { body: true }).moves.reduce((s, m) => s + m.seconds, 0) <= 8);
assert.deepEqual(readAnswer('{"forget":["a","b"],"recall":["p","q"]}', { facts: ['a'], pictures: ['q'] }).forget, ['a']); ok('answers are cleaned: moves, moods, games and memories stay within limits');
assert.deepEqual(cleanOrder({ do: 'go', f: 5, r: 'x', w: -9 }), { do: 'go', f: 1, r: 0, w: -1 }); assert.equal(cleanOrder({ do: 'reverse', k: 'fl' }), null); ok('only drive, flip, stop and state reach a body');

assert.equal(spoken("Hi, I'm bot00! Bot00's here, bot zero zero, BOT-00, soy bot cero cero."), "Hi, I'm bahtoo! bahtoo's here, bahtoo, bahtoo, soy bahtoo."); assert.equal(spoken('a robot, 100 bots, bot001'), 'a robot, 100 bots, bot001'); ok('its name is said "bahtoo"');

// ---- ears
const tone = (level) => Float32Array.from({ length: 1024 }, (_, i) => level * Math.SQRT2 * Math.sin(i * 0.3)), ear = (seq, talking) => { const l = new Listener(48000), out = []; for (const [level, ms] of seq) for (let t = 0; t < ms; t += 1024 / 48) { const w = l.feed(tone(level), talking); if (w) { out.push(w); if (w === 'end') out.push(l.take().size); } } return out; };
let e = ear([[0.003, 1000], [0.08, 900], [0.003, 1200]]); assert.equal(e[0], 'start'); assert.equal(e[1], 'end'); assert.ok(e[2] > 16000 * 2 * 1.5 && e[2] < 16000 * 2 * 2.4, String(e[2]));
assert.deepEqual(ear([[0.003, 1000], [0.2, 60], [0.003, 1500]]), []); assert.deepEqual(ear([[0.02, 6000]]).filter((x) => x === 'start').length <= 1, true);
assert.deepEqual(ear([[0.003, 500], [0.02, 1000], [0.003, 1000]], true), []); assert.equal(ear([[0.003, 500], [0.08, 1000], [0.003, 1000]], true)[0], 'start'); ok('ears: a sentence is cut out whole, a click is ignored, its own voice does not interrupt it, a person does');

// ---- the whole server
const ai = pretendModel(8912), env = { ...process.env, PORT: P, ACCESS_KEY: 'door-key', BODY_KEY: 'body-key', LLM_BASE_URL: 'http://127.0.0.1:8912', LLM_API_KEY: 'x', HEAR_URL: 'http://127.0.0.1:8912/transcribe', MODELS: 'one,two' };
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
  let r = await (await think({ model: 'nope', talk: [{ who: 'person', text: 'go forward' }], body: true })).json(); assert.deepEqual(r.moves.map((m) => m.do), ['forward', 'look_up']); assert.equal(seen.at(-1).model, 'one');
  r = await (await think({ talk: [{ who: 'person', text: 'what do you see' }], camera: true, images: [{ data: 'data:image/jpeg;base64,AAAA' }, { data: 'https://example.com/x.jpg' }] })).json(); assert.equal(r.say, 'I see it!'); assert.equal(seen.at(-1).pics, 1);
  assert.equal((await think({ talk: [] })).status, 400); assert.equal((await think({ talk: [{ who: 'person', text: 'broken' }] })).status, 502); ok('thinking: moves, pictures, model choice and errors');
  r = await get('/api/say', { method: 'POST', headers, body: '{"text":"I am bot00"}' }); assert.equal(seen.at(-1).spoke, 'I am bahtoo'); assert.equal(r.headers.get('content-type'), 'audio/wav'); assert.ok((await r.arrayBuffer()).byteLength > 20000);
  assert.equal((await (await get('/api/hear', { method: 'POST', headers, body: Buffer.alloc(4000) })).json()).text, 'Hello there.'); ok('speaking and hearing');
  const sock = (p, o) => new Promise((y) => { const w = new WebSocket(U.replace('http', 'ws') + p, o); w.on('open', () => y(w)); w.on('error', () => y(null)); });
  assert.equal(await sock('/body', { headers: { 'x-body-key': 'wrong' } }), null); assert.equal(await sock('/steer', {}), null); ok('a body needs its key, a phone needs to be signed in');
  if (process.argv[2]) {
    const b = run('python3', [path.join(HERE, 'pretend_body.py'), process.argv[2], String(P), 'body-key']), at = () => JSON.parse(b.lines.filter((l) => l[0] === '{').at(-1));
    for (let i = 0; i < 50 && !b.lines.some((l) => /linked/.test(l)); i++) await rest(100);
    const w = await sock('/steer', { headers }); let state = null; w.on('message', (d) => { const m = JSON.parse(d); if (m.state) state = m.state; });
    w.send('{"use":"bot00"}'); for (let i = 0; i < 6; i++) { w.send('{"do":"go","f":0.5}'); await rest(120); }
    assert.ok(Object.values(at().wheels).every((v) => v > 0.2), JSON.stringify(at())); await rest(1000); assert.ok(Object.values(at().wheels).every((v) => v === 0)); ok('the wheels turn, and stop by themselves when the orders stop');
    w.send('{"do":"flip","a":76}'); await rest(4000); assert.equal(at().angle, 76); assert.equal(state.angle, 76); ok('the face goes up and the phone hears about it');
    for (let i = 0; i < 4; i++) { w.send('{"do":"go","w":0.6}'); await rest(100); } assert.ok(at().wheels.fl > 0 && at().wheels.fr < 0); w.terminate(); await rest(250); assert.ok(Object.values(at().wheels).every((v) => v === 0)); ok('a phone that goes away stops the wheels at once');
  }
  console.log(`all good: ${n} checks`);
} finally { kids.forEach((k) => k.kill()); ai.close(); }
