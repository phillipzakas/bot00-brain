/* Joins phones to robot bodies. A body dials in with its key and a name; a phone that is signed in steers it.
   Only the orders listed here pass, with numbers in range. The body stops by itself when orders stop coming. */
import { WebSocketServer } from 'ws';

const num = (v, lo, hi) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : 0);
export function cleanOrder(m) {
  if (!m || typeof m !== 'object') return null;
  if (m.do === 'go') return { do: 'go', f: num(m.f, -1, 1), r: num(m.r, -1, 1), w: num(m.w, -1, 1) };
  if (m.do === 'flip') return { do: 'flip', a: num(m.a, 0, 120) };
  if (m.do === 'stop' || m.do === 'state') return { do: m.do };
  return null;
}
const parse = (d) => { try { return JSON.parse(d.toString()); } catch { return null; } };
const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

export function makeBodies({ mayBody, mayPhone }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2048 }), bodies = new Map(), phones = new Set();
  const tell = () => { const names = [...bodies.keys()]; for (const p of phones) send(p, { bodies: names }); };

  function body(ws, name) {
    const old = bodies.get(name);
    if (old) old.terminate();
    bodies.set(name, ws); tell();
    ws.on('message', (d) => { const m = parse(d); if (m && m.state) for (const p of phones) if (p.body === name) send(p, { state: m.state }); });
    ws.on('close', () => { if (bodies.get(name) === ws) { bodies.delete(name); tell(); } });
  }
  function phone(ws) {
    phones.add(ws); ws.body = null;
    ws.on('message', (d) => {
      const m = parse(d);
      if (m && typeof m.use === 'string') { ws.body = bodies.has(m.use) ? m.use : null; return; }
      const o = cleanOrder(m);
      if (o && ws.body) send(bodies.get(ws.body), o);
    });
    ws.on('close', () => { phones.delete(ws); if (ws.body) send(bodies.get(ws.body), { do: 'stop' }); });   // the phone left: stop
    send(ws, { bodies: [...bodies.keys()] });
  }
  const beat = setInterval(() => { for (const ws of wss.clients) { if (ws.quiet) { ws.terminate(); continue; } ws.quiet = true; ws.ping(); } }, 15000);
  beat.unref();

  return {
    count: () => bodies.size,
    upgrade(req, socket, head) {
      const url = new URL(req.url, 'http://x'), isBody = url.pathname === '/body', isPhone = url.pathname === '/steer';
      if (!(isBody && mayBody(req)) && !(isPhone && mayPhone(req))) { socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n'); return; }
      wss.handleUpgrade(req, socket, head, (ws) => {
        ws.quiet = false; ws.on('pong', () => { ws.quiet = false; }); ws.on('error', () => {});
        if (isBody) body(ws, (url.searchParams.get('name') || 'bot00').replace(/[^\w -]/g, '').slice(0, 24) || 'bot00'); else phone(ws);
      });
    },
  };
}
