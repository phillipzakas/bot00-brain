/* bot00's brain, phone side: it hears, asks the AI model, speaks, shows how it feels, remembers and moves. */
import { Body } from './body.js';
import { openEars } from './ears.js';
import { memory } from './memory.js';
import { pings, radarWords } from './ping.js';

const $ = (id) => document.getElementById(id), Eyes = window.GBEyes, Droid = window.GBDroid;
const saved = (k, d) => { try { return localStorage.getItem('bot00-' + k) || d; } catch { return d; } }, save = (k, v) => { try { localStorage.setItem('bot00-' + k, v); } catch { /* private window */ } };
const set = { model: saved('model', ''), sound: saved('sound', 'voice'), who: saved('who', 'girl') };
const me = { awake: false, mood: 'curious', thinking: false, listening: false, speaking: false, turn: 0, talk: [], camera: null, ears: null, look: { x: 0, y: 0, w: 0 }, wrote: false };
const HIDE = 'Okay, let\'s play hide and seek! Hide me, and five seconds after you put me down, I\'ll wait to be found.', FOUND = 'Congrats, you found me!', OVER = 'Okay, game over!';
let ctx = null, hears = false, ringing = () => false;
const hiding = () => !!Droid.hideSeek.state(), loud = () => set.sound === 'voice' || set.sound === 'whisper';
const state = (t = '', bad = false) => { $('state').textContent = t; $('state').classList.toggle('bad', bad); };

// ---- talking to the server
async function post(url, body, type = 'application/json') {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': type }, body: type === 'application/json' ? JSON.stringify(body) : body });
  if (r.status === 401) { location.href = '/door'; throw new Error('Please sign in again.'); }
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'The server did not answer.');
  return r;
}
const words = (e) => (e instanceof TypeError ? 'I cannot reach my server. Is the internet on?' : e.message);

// ---- speaking
const player = new Audio(); player.preload = 'auto';
let endLine = null;
function hush() { me.speaking = false; player.pause(); Droid.hush(); if (endLine) endLine(); endLine = null; }
async function speak(text, mood) {
  hush(); $('said').textContent = text; const turn = me.turn;
  if (!text || set.sound === 'silent') return;
  const wait = (ms) => new Promise((ok) => { const t = setTimeout(ok, ms); endLine = () => { clearTimeout(t); ok(); }; });
  if (set.sound === 'fx') { me.speaking = true; await wait(Droid.say(text, mood)); me.speaking = false; return; }
  let url = '';
  try { url = URL.createObjectURL(await (await post('/api/say', { text, gender: set.who, emo: mood, whisper: set.sound === 'whisper' || (hiding() && text === HIDE) })).blob()); } catch (e) { state(words(e), true); return; }
  if (turn !== me.turn) { URL.revokeObjectURL(url); return; }                                      // a newer thing was said meanwhile
  player.src = url; me.speaking = true;
  await new Promise((ok) => { endLine = ok; player.onended = player.onerror = ok; player.play().catch(() => { state('Tap the eyes to turn my sound on.'); ok(); }); });
  if (player.src === url) me.speaking = false;
  URL.revokeObjectURL(url);
}

// ---- seeing
function snap() {
  const v = $('eye'); if (!me.camera || !v.videoWidth) return '';
  const k = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight)), c = document.createElement('canvas');
  c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k); c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.72);
}
async function camera(on) {
  if (me.camera) { me.camera.getTracks().forEach((t) => t.stop()); me.camera = null; $('eye').srcObject = null; }
  if (on) try { me.camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 } } }); $('eye').srcObject = me.camera; await $('eye').play(); } catch { me.camera = null; state('I could not open the camera. Check the browser\'s permission for this page.', true); }
  $('eye').hidden = !me.camera; $('cam').setAttribute('aria-pressed', String(!!me.camera));
}

// ---- thinking
const STOP = /^\W*(stop|halt|freeze|stop it|stop moving|stop now)\W*$/i, SCAN = /^\W*(?:(start|stop|end|turn on|turn off)\s+)?(?:the\s+)?(?:scan(?:ning)?|radar)(?:\s+(?:for people|the room|on|off))?\W*$/i, QUIT = /\b(stop|game over|i give up|we give up|quit|no more)\b/i;
async function answer(text) {
  text = text.trim(); if (!text) return;
  $('heard').textContent = 'You: ' + text; Droid.poke();
  if (STOP.test(text) && !hiding()) { me.turn++; me.thinking = false; body.stop(); hush(); $('said').textContent = 'Stopped.'; return; }
  if (SCAN.test(text) && !hiding() && body.state?.scan) { const on = !/\b(stop|end|off)\b/i.test(text); me.turn++; me.thinking = false; hush(); body.send({ do: 'scan', on }); $('said').textContent = on ? 'Scanning.' : 'Scan off.'; return; }
  if (hiding()) { if (text.split(/\s+/).length <= 8 && QUIT.test(text)) Droid.hideSeek.stop(); return; }
  const turn = ++me.turn; hush(); me.thinking = true; state('');
  me.talk.push({ who: 'person', text }); me.talk = me.talk.slice(-16);
  try {
    const ask = async (images) => (await post('/api/think', { model: set.model, talk: me.talk, facts: memory.facts, pictures: memory.names, camera: !!me.camera, body: body.ready && (body.state?.can || true), radar: body.state?.scan || null, now: new Date().toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'long' }), images })).json();
    let a = await ask([]), shot = '';
    if (turn !== me.turn) return;
    if (a.look || a.recall.length) {
      if (a.look) shot = snap();
      const old = (await Promise.all(a.recall.map((n) => memory.picture(n)))).filter(Boolean), images = [...old, ...(shot ? [{ data: shot }] : [])].map(({ name, data }) => ({ name, data }));
      const first = a; if (images.length) a = await ask(images); else if (!a.say) a.say = 'I tried to look, but I could not get a picture.';
      a.remember = [...new Set([...first.remember, ...a.remember])];
      if (turn !== me.turn) return;
    }
    me.thinking = false; me.mood = a.mood;
    if ((a.remember.length || a.forget.length) && !memory.learn(a.remember, a.forget)) state('This browser is not letting me remember things.', true);
    if (a.savePicture && shot && !await memory.savePicture(a.savePicture, shot)) state('I could not save that picture.', true);
    if (a.say) me.talk.push({ who: 'bot00', text: a.say });
    if (a.game === 'hide') return hide();
    if (a.scan) body.send({ do: 'scan', on: a.scan === 'on' });
    if (a.moves.length) body.play(a.moves);
    await speak(a.say || 'Hm.', a.mood);
  } catch (e) { if (turn === me.turn) { me.thinking = false; me.mood = 'sad'; state(words(e), true); Eyes.fx('uhoh'); } }
}

// ---- hide 'n seek: bot00 hides, stays quiet and whistles now and then (droid.js keeps the time)
function hide() { me.turn++; body.stop(); hush(); Droid.hideSeek.start(); speak(HIDE, 'happy'); }
const over = (line, fx) => { me.turn++; me.mood = 'happy'; if (fx) Eyes.fx(fx); speak(line, 'happy'); };

// ---- ears
async function listen(on) {
  if (me.ears) { me.ears(); me.ears = null; me.listening = false; }
  if (on) try {
    me.ears = await openEars(ctx, {
      talking: () => me.speaking || ringing(), deaf: () => hiding() && Droid.busy(),
      start() { me.listening = true; if (me.speaking) { me.turn++; hush(); } Droid.poke(); },         // talked over: stop and listen
      drop() { me.listening = false; },
      async heard(wav) { me.listening = false; try { const { text } = await (await post('/api/hear', wav, 'audio/wav')).json(); if (text) answer(text); } catch (e) { state(words(e), true); } },
    });
  } catch { state('I could not open the microphone. Check the browser\'s permission for this page.', true); }
  $('mic').setAttribute('aria-pressed', String(!!me.ears)); $('mic').textContent = me.ears ? 'Listening' : 'Listen';
}

// ---- body
const body = new Body(() => {
  $('halt').hidden = !body.moving; $('try').hidden = !body.ready; $('pick').hidden = body.names.length < 2;
  $('bodyline').textContent = body.ready ? `Connected to ${body.name}.${body.state && !body.state.whole ? ' Its second board is not answering yet, so the wheels stay off.' : ''}` : 'No body connected.';
  const can = body.state?.can, scan = body.ready && body.state?.scan;
  document.querySelectorAll('#try [data-need]').forEach((b) => { b.hidden = !!can && !can.includes(b.dataset.need); });
  $('scan').hidden = !scan; $('scan').setAttribute('aria-pressed', String(!!scan?.on)); $('radar').textContent = scan ? radarWords(scan) : '';
  $('which').replaceChildren(...body.names.map((n) => new Option(n, n, false, n === body.name)));
});

// ---- the face
const cv = $('face'), cx = cv.getContext('2d');
let W = 0, H = 0;
const size = () => { const d = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * d; cv.height = H * d; cx.setTransform(d, 0, 0, d, 0, 0); };
addEventListener('resize', size); size();
const calm = matchMedia('(prefers-reduced-motion:reduce)'); let last = 0;
requestAnimationFrame(function frame(t) {
  requestAnimationFrame(frame);
  if (calm.matches && t - last < 250) return; last = t;
  const nap = !me.awake || (Droid.dozing() && !me.speaking && !me.thinking && !hiding()), h = Droid.hideSeek.state();
  me.look.w *= 0.985; cx.fillStyle = '#000'; cx.fillRect(0, 0, W, H);
  Eyes.draw(cx, W, H, { emo: me.mood === 'sad' ? 'tired' : me.mood, valence: { happy: 0.7, sad: -0.8, scared: -0.6 }[me.mood] || 0.1, energy: me.speaking ? 0.8 : 0.45, think: me.thinking, listen: me.listening ? 1 : 0, sneaky: !!h, closed: nap, zzz: nap && me.awake, gaze: me.look }, t);
});
cv.addEventListener('pointermove', (e) => { me.look = { x: (e.clientX / W - 0.5) * 1.2, y: (e.clientY / H - 0.3), w: 1 }; });
cv.addEventListener('pointerdown', () => { if (!me.awake || hiding()) return; ctx?.resume(); Eyes.fx('tap'); if (!me.speaking) Droid.play('tap'); });

// ---- waking up
$('go').onclick = async () => {
  $('wake').hidden = true; $('talk').hidden = false; me.awake = true; me.mood = 'happy'; Eyes.fx('wake');
  ctx = new (window.AudioContext || window.webkitAudioContext)(); ctx.resume(); ringing = pings(ctx, () => body.state?.scan, () => set.sound !== 'silent' && !me.speaking && !hiding());
  player.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA='; player.play().catch(() => {});   // an iPhone lets a player speak later only if a tap started it once
  try { await window.DeviceMotionEvent?.requestPermission?.(); } catch { /* hide 'n seek can still end with a tap */ }
  Droid.init({ ctx: () => ctx, mode: () => (loud() ? 'voice' : set.sound), whisper: () => set.sound === 'whisper', speaking: () => me.speaking, active: () => me.listening || me.thinking || me.speaking, awake: () => me.awake,
    eyes: (n) => Eyes.fx(n), mind: () => ({ emo: me.mood === 'sad' ? 'tired' : me.mood, moving: body.moving, looking: false, asleep: false }), hsFound: () => over(FOUND, 'found'), hsEnd: () => over(OVER) });
  try { navigator.wakeLock?.request('screen').catch(() => {}); } catch { /* the screen may sleep */ }
  await memory.start();
  try { const s = await (await fetch('/api/setup')).json(); hears = s.hears; if (!s.models.includes(set.model)) set.model = s.models[0]; $('model').replaceChildren(...s.models.map((m) => new Option(m.replace(/^.*\//, ''), m, false, m === set.model))); } catch (e) { state(words(e), true); }
  if (hears) await listen(true); else { $('mic').hidden = true; state('Hearing is not set up, so type to me.'); }
  speak('Hi!!', 'happy');
};
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (body.moving) body.stop(); } else if (me.awake) { ctx?.resume(); try { navigator.wakeLock?.request('screen').catch(() => {}); } catch { /* fine */ } } });
addEventListener('pagehide', () => { if (body.moving) body.stop(); });

// ---- buttons and settings
$('write').onsubmit = (e) => { e.preventDefault(); const t = $('words').value; $('words').value = ''; answer(t); };
$('mic').onclick = () => listen(!me.ears); $('cam').onclick = () => camera(!me.camera); $('halt').onclick = () => { body.stop(); };
$('scan').onclick = () => body.send({ do: 'scan', on: !body.state?.scan?.on });
$('try').onclick = (e) => { const d = e.target.dataset.do; if (d) body.play([{ do: d, seconds: 0.8, speed: 0.4 }]); };
$('which').onchange = (e) => { body.stop(); body.use(e.target.value); };
for (const k of ['sound', 'who']) { $(k).value = set[k]; $(k).onchange = (e) => { set[k] = e.target.value; save(k, set[k]); hush(); }; }
$('model').onchange = (e) => { set.model = e.target.value; save('model', set.model); };
async function list() {
  const row = (text, drop, img) => { const li = document.createElement('li'), s = document.createElement('span'), b = document.createElement('button'); s.textContent = text; b.textContent = 'Forget'; b.setAttribute('aria-label', 'Forget: ' + text); b.onclick = async () => { await drop(); list(); }; if (img) { const i = new Image(); i.src = img; i.alt = ''; li.append(i); } li.append(s, b); return li; };
  $('facts').replaceChildren(...memory.facts.map((f) => row(f, () => memory.learn([], [f]))));
  $('pics').replaceChildren(...(await Promise.all(memory.names.map(async (n) => row(n, () => memory.dropPicture(n), (await memory.picture(n))?.data)))));
  $('forget').hidden = !memory.facts.length && !memory.names.length;
}
$('more').onclick = async () => { await list(); $('forget').textContent = 'Forget everything'; $('set').showModal(); }; $('done').onclick = () => $('set').close();
$('forget').onclick = async (e) => { if (e.target.textContent !== 'Yes, forget it all') { e.target.textContent = 'Yes, forget it all'; return; } await memory.wipe(); me.talk = []; e.target.textContent = 'Forget everything'; list(); };
