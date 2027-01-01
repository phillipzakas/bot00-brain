/* The sounds of bot00's person radar: a slow ping while it searches; a double one, higher and quicker the closer, when someone is near.
   scan() gives what the robot says about its radar, ready() says if it may sound now. */
export function pings(ctx, scan, ready) {
  let due = 0, near = false, until = 0;
  const blip = (hz, at, len) => {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = hz;
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.22, at + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(g).connect(ctx.destination); o.start(at); o.stop(at + len + 0.02); until = Math.max(until, at + len + 0.25);
  };
  setInterval(() => {
    const s = scan(), t = ctx.currentTime; if (!s?.on || s.why === 'no radar' || !ready()) { due = 0; return; }
    if (!!s.near !== near) { near = !!s.near; if (near) due = 0; }
    if (t < due) return;
    if (near) { const hz = 1000 + 250 * (5 - Math.min(5, s.near.m)); blip(hz, t, 0.07); blip(hz * 1.5, t + 0.09, 0.14); due = t + 0.35 + 0.25 * s.near.m; } else { blip(740, t, 0.3); due = t + 2.5; }
  }, 50);
  return () => ctx.currentTime < until;              // true while a ping is in the air, so the ears do not take it for a voice
}
/* What the radar says, in a few words. */
export const radarWords = (s) => (!s?.on ? '' : s.why === 'no radar' ? 'My radar is not answering.' : s.why === 'moving' ? 'Scanning again when I stand still.' : s.near ? `Someone is ${s.near.m.toFixed(1)} m away, ${s.near.deg < -15 ? 'to my left' : s.near.deg > 15 ? 'to my right' : 'ahead'}.` : 'Scanning for people.');
