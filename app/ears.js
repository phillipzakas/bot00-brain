/* bot00's ears: listens for speech, cuts out each thing a person says and hands it over as a WAV.
   Speech is sound that stays well above the room's own noise, which it keeps measuring. */
const RATE = 16000, START_MS = 110, END_MS = 750, KEEP_MS = 350, MIN_MS = 260, MAX_MS = 20000;
const TAP = `registerProcessor('tap', class extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(1024); this.n = 0; }
  process(inputs) { const c = inputs[0][0]; if (c) for (const v of c) { this.b[this.n++] = v; if (this.n === 1024) { this.port.postMessage(this.b.slice()); this.n = 0; } } return true; } });`;

export function toWav(blocks, rate) {
  const all = new Float32Array(blocks.reduce((n, b) => n + b.length, 0)); let at = 0;
  for (const b of blocks) { all.set(b, at); at += b.length; }
  const step = rate / RATE, n = Math.floor(all.length / step), v = new DataView(new ArrayBuffer(44 + n * 2));
  const word = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  word(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); word(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); word(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {                      // the average of the samples it replaces: no whistling from what 16 kHz cannot hold
    const a = Math.floor(i * step), b = Math.max(a + 1, Math.floor((i + 1) * step)); let s = 0;
    for (let k = a; k < b; k++) s += all[k];
    v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s / (b - a))) * 32767, true);
  }
  return new Blob([v.buffer], { type: 'audio/wav' });
}

/* The decision alone, without a microphone, so it can be tested. feed(block) returns 'start', 'end', 'drop' or ''. */
export class Listener {
  constructor(rate) { this.rate = rate; this.floor = 0.004; this.reset(); }
  reset() { this.on = false; this.loud = this.quiet = this.long = 0; this.blocks = []; }
  feed(block, talking = false) {
    const ms = block.length / this.rate * 1000, level = Math.sqrt(block.reduce((s, x) => s + x * x, 0) / block.length);
    const gate = Math.max(0.011, this.floor * 3.2) * (talking ? 2.6 : 1), hot = level > (this.on ? gate * 0.6 : gate);
    if (!hot && !talking) this.floor += (level - this.floor) * (level < this.floor ? 0.2 : 0.03);
    this.blocks.push(block);
    if (!this.on) {
      while (this.blocks.length * ms > KEEP_MS + (hot ? this.loud : 0)) this.blocks.shift();      // a little from before the first word
      this.loud = hot ? this.loud + ms : Math.max(0, this.loud - ms * 1.5);
      if (this.loud < (talking ? START_MS * 2.6 : START_MS)) return '';
      this.on = true; this.long = this.loud; this.quiet = 0; return 'start';
    }
    if (hot) { this.long += ms; this.quiet = 0; } else this.quiet += ms;
    if (this.quiet < END_MS && this.blocks.length * ms < MAX_MS) return '';
    if (this.quiet < END_MS) this.floor = Math.max(this.floor, level * 0.5);                     // twenty seconds without a pause is a fan, not a person
    const good = this.long >= MIN_MS; this.on = false; this.loud = this.quiet = this.long = 0;
    if (!good) this.blocks = [];
    return good ? 'end' : 'drop';
  }
  take() { const b = this.blocks; this.blocks = []; return toWav(b, this.rate); }
}

export async function openEars(ctx, { talking, deaf, start, heard, drop }) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const url = URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' }));
  try { await ctx.audioWorklet.addModule(url); } catch (e) { stream.getTracks().forEach((t) => t.stop()); throw e; } finally { URL.revokeObjectURL(url); }
  const src = ctx.createMediaStreamSource(stream), tap = new AudioWorkletNode(ctx, 'tap', { numberOfOutputs: 1 }), mute = ctx.createGain(), l = new Listener(ctx.sampleRate);
  mute.gain.value = 0; src.connect(tap); tap.connect(mute); mute.connect(ctx.destination);
  tap.port.onmessage = (e) => {
    if (deaf()) { if (l.on) drop(); l.reset(); return; }
    const what = l.feed(e.data, talking());
    if (what === 'start') start(); else if (what === 'end') heard(l.take()); else if (what === 'drop') drop();
  };
  return () => { tap.port.onmessage = null; src.disconnect(); tap.disconnect(); mute.disconnect(); stream.getTracks().forEach((t) => t.stop()); };
}
