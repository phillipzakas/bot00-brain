/* A stand-in for the AI services, for testing without keys: it thinks with a few fixed rules, hears one sentence and hums. */
import http from 'node:http';
export const seen = [];
export function pretendModel(port) {
  const wav = () => { const n = 24000, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(24000, 24); b.writeUInt32LE(48000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(9000 * Math.sin(i * 0.0628) * Math.min(1, (n - i) / 4000)), 44 + i * 2); return b; };
  return http.createServer((req, res) => {
    const parts = []; req.on('data', (c) => parts.push(c)); req.on('end', () => {
      const body = Buffer.concat(parts);
      if (req.url.endsWith('/audio/speech')) { seen.push({ spoke: JSON.parse(body).input }); res.writeHead(200, { 'Content-Type': 'audio/wav' }); return res.end(wav()); }
      if (req.url.endsWith('/transcribe')) { seen.push({ heard: body.length }); return res.end(JSON.stringify({ text: ' Hello there. ' })); }
      const q = JSON.parse(body), sys = q.messages[0].content, last = q.messages[q.messages.length - 1].content, text = Array.isArray(last) ? last[0].text : last, pics = Array.isArray(last) ? last.filter((p) => p.type === 'image_url').length : 0;
      seen.push({ model: q.model, sys, text, pics });
      let a = { say: 'You said: ' + text, mood: 'curious' };
      if (/forward/.test(text)) a = { say: 'Here I go!', mood: 'happy', moves: [{ do: 'forward', seconds: 1, speed: 0.5 }, { do: 'jump', seconds: 1 }, { do: 'look_up' }] };
      if (/long way/.test(text)) a = { say: 'Off I go.', mood: 'happy', moves: Array(9).fill({ do: 'turn_left', seconds: 99, speed: 9 }) };
      if (/my name is/.test(text)) a = { say: 'Nice to meet you!', mood: 'happy', remember: [text.replace(/.*my name is (\w+).*/, "The person's name is $1.")] };
      if (/what do you see/.test(text)) a = pics ? { say: 'I see it!', mood: 'happy', save_picture: /remember/.test(text) ? 'my test' : '' } : { say: '', look: true };
      if (/show my test/.test(text)) a = pics ? { say: `I remember ${pics} picture.`, mood: 'happy' } : { say: '', recall: ['my test', 'not mine'] };
      if (/anyone here/.test(text)) a = { say: 'Let me check.', scan: 'on' };
      if (/hide/.test(text)) a = { say: 'ok', game: 'hide' };
      if (/broken/.test(text)) { res.writeHead(500); return res.end('no'); }
      res.end(JSON.stringify({ choices: [{ message: { content: '```json\n' + JSON.stringify(a) + '\n```' } }] }));
    });
  }).listen(port, '127.0.0.1');
}
if (process.argv[1]?.endsWith('pretend_model.mjs')) pretendModel(+process.argv[2] || 8901);
