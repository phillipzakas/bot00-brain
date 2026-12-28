/* The robot's line to the brain. A small chip has no memory left for https, so this is a plain connection in which every
   message is hidden and signed with keys that only the two ends can work out. The robot's side is brain_link.py in bot00-slab.

   On the wire: two bytes of length, then that many bytes.
     1. robot: 16 random bytes, its name       2. brain: 16 random bytes, proof "brain"       3. robot: proof "body"
     A proof is HMAC-SHA256 with BODY_KEY over both random numbers and the name, so the key itself never travels.
     Then, both ways: the text hidden with a SHA-256 key stream, and 16 bytes of HMAC-SHA256 over its number and the hidden text.
     Each direction has its own keys, new for every connection. A changed, repeated or missing message ends the connection.
     The text starts with the sender's clock in milliseconds: the robot ignores orders to move that arrive late. */
import crypto from 'node:crypto';
import net from 'node:net';

const SIG = 16, MOST = 1024, WAITING = 40;
const mac = (key, ...parts) => { const h = crypto.createHmac('sha256', key); for (const p of parts) h.update(p); return h.digest(); };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
const equal = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);
const framed = (b) => { const h = Buffer.alloc(2); h.writeUInt16BE(b.length); return Buffer.concat([h, b]); };

/* One direction of a connection. */
class Way {
  constructor(key, name, both) { this.sign = mac(key, name + ' sign', both); this.hide = mac(key, name + ' hide', both); this.n = 0; }
  mask(b) {
    const out = Buffer.from(b);
    for (let i = 0; i < b.length; i += 32) {
      const s = crypto.createHash('sha256').update(this.hide).update(u32(this.n)).update(u32(i / 32)).digest();
      for (let j = 0; j < 32 && i + j < b.length; j++) out[i + j] ^= s[j];
    }
    return out;
  }
  seal(text) { const c = this.mask(text), s = mac(this.sign, u32(this.n), c).subarray(0, SIG); this.n++; return Buffer.concat([c, s]); }
  open(b) {
    if (b.length < SIG + 4) return null;
    const c = b.subarray(0, -SIG);
    if (!equal(mac(this.sign, u32(this.n), c).subarray(0, SIG), b.subarray(-SIG))) return null;
    const t = this.mask(c); this.n++; return t;
  }
}

/* onBody(body, name) is called for each robot that proved it has the key. body: send(order), end(), and onState, onEnd to fill in. */
export function listenForBodies({ key, port, host, onBody }) {
  let waiting = 0;
  const server = net.createServer((sock) => {
    if (waiting >= WAITING) { sock.destroy(); return; }
    waiting++;
    const born = Date.now(), body = { onState() {}, onEnd() {}, end: () => sock.destroy() };
    let have = Buffer.alloc(0), step = 0, mine, theirs, proof, name, up, down, beat;
    const known = () => { if (step < 2) waiting--; };
    const hurry = setTimeout(() => sock.destroy(), 8000);                   // prove it quickly or go: nobody may hold the door
    sock.setNoDelay(true); sock.setTimeout(5000); sock.on('timeout', () => sock.destroy()); sock.on('error', () => {});
    sock.on('close', () => { known(); clearInterval(beat); clearTimeout(hurry); if (step === 2) body.onEnd(); });
    const say = (text) => { if (!sock.destroyed && sock.writableLength < 4096) sock.write(framed(down.seal(Buffer.concat([u32(Date.now() - born), Buffer.from(text)])))); };
    const take = (b) => {
      if (step === 0) {
        if (b.length < 17 || b.length > 40) return false;
        theirs = b.subarray(0, 16); name = b.subarray(16); mine = crypto.randomBytes(16);
        const both = Buffer.concat([theirs, mine, name]);
        proof = mac(key, 'body', both); up = new Way(key, 'up', both); down = new Way(key, 'down', both);
        sock.write(framed(Buffer.concat([mine, mac(key, 'brain', both)]))); step = 1; return true;
      }
      if (step === 1) {
        if (!equal(b, proof)) return false;
        known(); clearTimeout(hurry); step = 2; sock.setTimeout(10000);                          // a robot tells its state every second
        body.send = (order) => say(JSON.stringify(order));
        beat = setInterval(() => say(''), 3000);
        onBody(body, name.toString('utf8').replace(/[^\w -]/g, '') || 'bot00'); return true;
      }
      const t = up.open(b); if (!t) return false;
      try { const m = JSON.parse(t.subarray(4).toString('utf8')); if (m && m.state) body.onState(m.state); } catch { /* signed, but not readable: ignore it */ }
      return true;
    };
    sock.on('data', (d) => {
      have = have.length ? Buffer.concat([have, d]) : d;
      while (have.length >= 2) {
        const n = have.readUInt16BE(0);
        if (n > MOST) return sock.destroy();
        if (have.length < 2 + n) return;
        const b = Buffer.from(have.subarray(2, 2 + n)); have = have.subarray(2 + n);
        if (!take(b)) return sock.destroy();
      }
    });
  });
  server.on('error', (e) => console.error(`[body] robots cannot connect on port ${port}: ${e.code}`));
  server.listen(port, host, () => console.log(`robots connect on port ${port}`));
  return server;
}
