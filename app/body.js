/* Steers bot00's body through the server. An order to drive must be repeated: if the phone, the network or this page
   stops, the wheels stop half a second later. */
const FACE = { look_up: 76, look_down: 120, lie_flat: 0 };
const WAY = { forward: [1, 0, 0], back: [-1, 0, 0], slide_left: [0, -1, 0], slide_right: [0, 1, 0], turn_left: [0, 0, -1], turn_right: [0, 0, 1] };
export class Body {
  constructor(changed) { this.changed = changed; this.names = []; this.name = ''; this.state = null; this.run = 0; this.moving = false; this.wait = 1000; this.connect(); }
  get ready() { return !!this.name && this.ws?.readyState === 1; }
  connect() {
    const ws = this.ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/steer');
    ws.onopen = () => { this.wait = 1000; };
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.bodies) { this.names = m.bodies; const had = this.name; this.use(m.bodies.includes(this.name) ? this.name : m.bodies[0] || ''); if (had && had !== this.name) this.stop(); }
      if (m.state) this.state = m.state;
      this.changed();
    };
    ws.onclose = () => { this.names = []; this.name = ''; this.state = null; this.run++; this.moving = false; this.changed(); setTimeout(() => this.connect(), this.wait); this.wait = Math.min(20000, this.wait * 2); };
  }
  send(o) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(o)); }
  use(name) { this.name = name; this.state = null; this.send({ use: name }); }
  stop() { this.run++; this.moving = false; this.send({ do: 'stop' }); this.changed(); }
  /* Plays a list of moves one after another. Resolves true if it got to the end. */
  async play(moves) {
    const run = ++this.run, still = () => run === this.run && this.ready, rest = (ms) => new Promise((r) => setTimeout(r, ms));
    this.moving = true; this.changed();
    for (const m of moves) {
      if (!still()) break;
      if (m.do in FACE) { this.send({ do: 'flip', a: FACE[m.do] }); for (let i = 0; i < 12 && still(); i++) await rest(100); continue; }
      const [f, r, w] = WAY[m.do].map((x) => x * m.speed), end = performance.now() + m.seconds * 1000;
      while (still() && performance.now() < end) { this.send({ do: 'go', f, r, w }); await rest(150); }
      if (still()) { this.send({ do: 'go', f: 0, r: 0, w: 0 }); await rest(250); }
    }
    if (run !== this.run) return false;
    this.moving = false; this.changed(); return this.ready;
  }
}
