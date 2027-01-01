#!/usr/bin/env node
/* bot00's brain, server side: it hands out the app, keeps your keys, talks to the AI model, turns speech into text and
   text into bot00's voice, and joins phones to robot bodies. Settings: .env.example. Put it behind HTTPS (Caddy, nginx):
   phones only share their microphone and camera with secure pages. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeBodies } from './bodies.mjs';
import { listenForBodies } from './bodylink.mjs';
import { instructions, readAnswer, spoken } from './mind.mjs';
import { makeVoice } from './voice.mjs';

const env = process.env, HERE = path.dirname(fileURLToPath(import.meta.url)), APP = path.resolve(HERE, '..', 'app');
const PORT = +(env.PORT || 8080), HOST = env.HOST || '127.0.0.1', OPEN = env.OPEN === '1';      // OPEN=1: no sign-in, for testing on your own computer
const ACCESS_KEY = (env.ACCESS_KEY || '').trim(), BODY_KEY = (env.BODY_KEY || '').trim();
const LLM = (env.LLM_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/+$/, ''), LLM_KEY = (env.LLM_API_KEY || '').trim();
const MODELS = (env.MODELS || 'google/gemma-4-31b-it,google/gemini-3.8-flash').split(',').map((s) => s.trim()).filter(Boolean);
const HEAR_URL = (env.HEAR_URL || (env.GROQ_API_KEY ? 'https://api.groq.com/openai/v1/audio/transcriptions' : '')).trim();
const HEAR_MODEL = env.HEAR_MODEL || 'whisper-large-v3-turbo';
if (!OPEN && (!ACCESS_KEY || !BODY_KEY)) { console.error('Set ACCESS_KEY and BODY_KEY in .env (see .env.example), or OPEN=1 to test on this computer only.'); process.exit(1); }
if (BODY_KEY && BODY_KEY.length < 20) { console.error('BODY_KEY is too short: a listener could guess it. Make one with: openssl rand -hex 24'); process.exit(1); }
if (OPEN && !['127.0.0.1', 'localhost', '::1'].includes(HOST)) { console.error('OPEN=1 only works with HOST=127.0.0.1: without a key, anyone could spend your model credits.'); process.exit(1); }

const speak = makeVoice({ baseUrl: LLM, apiKey: LLM_KEY, model: env.VOICE_MODEL || 'google/gemini-3.8-flash-lite-tts', girl: env.VOICE_GIRL || 'Laomedeia', boy: env.VOICE_BOY || 'Puck', origin: env.PUBLIC_ORIGIN });

// ---- who may come in
const COOKIE = 'bot00_brain', PASS = crypto.createHmac('sha256', ACCESS_KEY || crypto.randomBytes(16)).update('bot00 brain').digest('hex');
const same = (a, b) => { const h = (x) => crypto.createHash('sha256').update(String(x)).digest(); return crypto.timingSafeEqual(h(a), h(b)); };
const cookie = (req) => (new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]*)`).exec(req.headers.cookie || '') || [])[1] || '';
const known = (req) => OPEN || same(cookie(req), PASS);
/* A browser names the page a request comes from. Another site's page may not use this server through a signed-in phone. */
const ownPage = (req) => { const o = req.headers.origin; if (!o) return true; try { return new URL(o).host === req.headers.host; } catch { return false; } };
const bodies = makeBodies({ mayPhone: (req) => known(req) && ownPage(req) });

// ---- small helpers
const json = (res, code, o) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
const read = (req, max) => new Promise((ok, no) => {
  const parts = []; let n = 0;
  req.on('data', (c) => { n += c.length; if (n > max) { no(Object.assign(new Error('That is too much at once.'), { code: 413 })); req.destroy(); } else parts.push(c); });
  req.on('end', () => ok(Buffer.concat(parts))); req.on('error', no);
});
const readJson = async (req, max) => { try { return JSON.parse((await read(req, max)).toString('utf8')) || {}; } catch (e) { throw Object.assign(new Error(e.code === 413 ? e.message : 'That was not readable.'), { code: e.code === 413 ? 413 : 400 }); } };
const radarOf = (r) => (r && typeof r === 'object' ? { on: r.on === true, near: r.near && Number.isFinite(r.near.m) && Number.isFinite(r.near.deg) ? { m: +r.near.m.toFixed(1), deg: Math.round(r.near.deg) } : null } : null);
const texts = (v, n, len) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').map((x) => x.slice(0, len)).slice(-n) : []);
const PICTURE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

// ---- thinking
async function askModel(model, messages) {
  const ask = { model, messages, response_format: { type: 'json_object' }, max_tokens: 1500, temperature: 0.8 };
  const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + LLM_KEY };
  if (LLM.includes('openrouter.ai')) { ask.provider = { require_parameters: true }; headers['X-Title'] = 'bot00'; }
  const go = () => fetch(LLM + '/chat/completions', { method: 'POST', headers, body: JSON.stringify(ask), signal: AbortSignal.timeout(30000) });
  let r = await go();
  if (r.status === 404 && ask.provider) { delete ask.provider; r = await go(); }          // no provider promises JSON for this model: ask anyway
  if (!r.ok) { console.log(`[think] ${r.status} ${model}`); throw Object.assign(new Error(r.status === 402 ? 'The AI account is out of credit.' : r.status === 429 ? 'The AI model is busy. Try again in a moment.' : 'The AI model did not answer.'), { code: 502 }); }
  return (await r.json()).choices?.[0]?.message?.content || '';
}
async function think(req, res) {
  const q = await readJson(req, 6e6);
  const model = MODELS.includes(q.model) ? q.model : MODELS[0], pics = (Array.isArray(q.images) ? q.images : []).filter((p) => p && PICTURE.test(p.data || '')).slice(0, 4);
  const about = { facts: texts(q.facts, 80, 200), pictures: texts(q.pictures, 60, 60), camera: q.camera === true, radar: radarOf(q.radar), body: Array.isArray(q.body) ? texts(q.body, 8, 20) : q.body === true, now: typeof q.now === 'string' ? q.now.slice(0, 60) : '', seeing: pics.some((p) => !p.name) };
  const talk = (Array.isArray(q.talk) ? q.talk : []).slice(-16).map((t) => ({ role: t.who === 'bot00' ? 'assistant' : 'user', content: String(t.text || '').slice(0, 2000) })).filter((t) => t.content);
  if (!talk.length || talk[talk.length - 1].role !== 'user') return json(res, 400, { error: 'There is nothing to answer.' });
  if (pics.length) {
    const last = talk[talk.length - 1];
    last.content = [{ type: 'text', text: last.content }, ...pics.flatMap((p) => [{ type: 'text', text: p.name ? `Saved picture "${String(p.name).slice(0, 60)}":` : 'What the camera sees now:' }, { type: 'image_url', image_url: { url: p.data } }])];
  }
  const answer = await askModel(model, [{ role: 'system', content: instructions(about) }, ...talk]);
  json(res, 200, readAnswer(answer, about));
}

// ---- hearing
async function hear(req, res) {
  if (!HEAR_URL) return json(res, 501, { error: 'Hearing is not set up on this server. You can type instead.' });
  const form = new FormData();
  form.append('file', new Blob([await read(req, 4e6)], { type: 'audio/wav' }), 'speech.wav');
  form.append('model', HEAR_MODEL); form.append('response_format', 'json'); form.append('temperature', '0');
  const r = await fetch(HEAR_URL, { method: 'POST', body: form, headers: env.GROQ_API_KEY ? { Authorization: 'Bearer ' + env.GROQ_API_KEY.trim() } : {}, signal: AbortSignal.timeout(20000) });
  if (!r.ok) { console.log('[hear] ' + r.status); return json(res, 502, { error: 'I could not make out the words.' }); }
  json(res, 200, { text: String((await r.json()).text || '').trim().slice(0, 2000) });
}

// ---- speaking
async function say(req, res) {
  const q = await readJson(req, 8192), out = await speak({ ...q, text: spoken(q.text) });
  if (out.status !== 200) { console.log(`[say] ${out.status} ${out.error}`); return json(res, out.status, { error: 'My voice is not working right now.' }); }
  res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': out.wav.length, 'Cache-Control': 'no-store' }); res.end(out.wav);
}

// ---- pages
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
function page(req, res, name) {
  const file = path.resolve(APP, '.' + (name === '/' ? '/index.html' : name));
  if (!file.startsWith(APP + path.sep) || !TYPES[path.extname(file)] || !fs.existsSync(file)) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': 'no-cache' }); fs.createReadStream(file).pipe(res);
}
const DOOR = (wrong) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>bot00</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#000;color:#f3ede0;font:18px system-ui}form{display:grid;gap:14px;width:min(300px,86vw)}input,button{font:inherit;padding:13px 16px;border-radius:26px;border:1.5px solid #f3ede0;background:none;color:inherit}button{background:#f3ede0;color:#111}p{margin:0;color:#ff9a7a}</style>
<form method="post" action="/door"><label for="k">Access key</label><input id="k" name="key" type="password" autocomplete="current-password" autofocus>${wrong ? '<p>That key is not right.</p>' : ''}<button>Open</button></form></html>`;
async function door(req, res) {
  const html = (code, wrong) => { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(DOOR(wrong)); };
  if (req.method !== 'POST') return html(200, false);
  const key = new URLSearchParams((await read(req, 4096)).toString()).get('key') || '';
  if (!ACCESS_KEY || !same(key.trim(), ACCESS_KEY)) { await new Promise((r) => setTimeout(r, 900)); return html(401, true); }
  res.writeHead(303, { Location: '/', 'Set-Cookie': `${COOKIE}=${PASS}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${env.COOKIE_SECURE === '0' ? '' : '; Secure'}` }); res.end();
}

const POSTS = { '/api/think': think, '/api/hear': hear, '/api/say': say };
const server = http.createServer(async (req, res) => {
  try {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer');
    if (p === '/healthz') return json(res, 200, { ok: true, bodies: bodies.count() });
    if (p === '/door') return await door(req, res);
    if (!known(req)) { if (p.startsWith('/api/')) return json(res, 401, { error: 'Please sign in again.' }); res.writeHead(303, { Location: '/door' }); return res.end(); }
    if (p === '/api/setup') return json(res, 200, { models: MODELS, hears: !!HEAR_URL });
    if (POSTS[p]) { if (req.method !== 'POST' || !ownPage(req)) return json(res, 403, { error: 'Not allowed.' }); return await POSTS[p](req, res); }
    page(req, res, p);
  } catch (e) {
    if (!e.code || e.code === 502) console.log('[server] ' + (e.name || '') + ' ' + e.message);
    if (!res.headersSent) json(res, Number.isInteger(e.code) ? e.code : 500, { error: Number.isInteger(e.code) ? e.message : 'Something went wrong. Try again.' }); else res.end();
  }
});
server.on('upgrade', (req, socket, head) => { socket.on('error', () => {}); try { bodies.upgrade(req, socket, head); } catch { socket.destroy(); } });
if (BODY_KEY) listenForBodies({ key: BODY_KEY, port: +(env.BODY_PORT || 8444), host: env.BODY_HOST || (OPEN ? '127.0.0.1' : '0.0.0.0'), onBody: bodies.body });
server.listen(PORT, HOST, () => console.log(`bot00's brain is at http://${HOST}:${PORT}`));
