/* What bot00 remembers. Facts are short sentences; pictures are small JPEGs with a name. Both stay in this browser. */
const FACTS = 'bot00-facts', MAX_FACTS = 80, MAX_PICS = 60;
let db = null;
const open = () => db || (db = new Promise((ok, no) => {
  const r = indexedDB.open('bot00-brain', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('pictures', { keyPath: 'name' });
  r.onsuccess = () => ok(r.result); r.onerror = () => { db = null; no(r.error); };
}));
const store = async (mode, use) => {
  const d = await open();
  return new Promise((ok, no) => { const t = d.transaction('pictures', mode), q = use(t.objectStore('pictures')); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error); });
};
const load = () => { try { const v = JSON.parse(localStorage.getItem(FACTS)); return Array.isArray(v) ? v : []; } catch { return []; } };
export const memory = {
  facts: load(), names: [],
  keep() { try { localStorage.setItem(FACTS, JSON.stringify(this.facts)); return true; } catch { return false; } },
  learn(add, drop = []) {
    this.facts = this.facts.filter((f) => !drop.includes(f));
    for (const f of add) if (!this.facts.some((g) => g.toLowerCase() === f.toLowerCase())) this.facts.push(f);
    this.facts = this.facts.slice(-MAX_FACTS);
    return this.keep();
  },
  async start() { try { this.names = (await store('readonly', (s) => s.getAllKeys())).map(String); } catch { this.names = []; } },
  async savePicture(name, data) {
    if (!this.names.includes(name) && this.names.length >= MAX_PICS) return false;
    try { await store('readwrite', (s) => s.put({ name, data, when: Date.now() })); } catch { return false; }
    if (!this.names.includes(name)) this.names.push(name);
    return true;
  },
  async picture(name) { try { return await store('readonly', (s) => s.get(name)); } catch { return null; } },
  async dropPicture(name) { await store('readwrite', (s) => s.delete(name)); this.names = this.names.filter((n) => n !== name); },
  async wipe() { this.facts = []; this.keep(); try { await store('readwrite', (s) => s.clear()); } catch { /* none kept */ } this.names = []; },
};
