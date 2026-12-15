// 저장소: IndexedDB (안 되면 메모리로 대체)
window.N = window.N || {};
(() => {
  const mem = { nodes: new Map(), pages: new Map(), blobs: new Map(), kv: new Map() };
  let dbp = null, useMem = false;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise(res => {
      try {
        const rq = indexedDB.open('sjnote', 1);
        rq.onupgradeneeded = () => {
          const d = rq.result;
          d.createObjectStore('nodes', { keyPath: 'id' });
          d.createObjectStore('pages', { keyPath: 'id' }).createIndex('note', 'note');
          d.createObjectStore('blobs', { keyPath: 'id' });
          d.createObjectStore('kv', { keyPath: 'id' });
        };
        rq.onsuccess = () => res(rq.result);
        rq.onerror = rq.onblocked = () => { useMem = true; res(null); };
      } catch (e) { useMem = true; res(null); }
    });
    return dbp;
  }
  async function tx(store, mode, fn) {
    const d = await open();
    if (useMem) return fn(null);
    return new Promise((res, rej) => {
      let out;
      try {
        const t = d.transaction(store, mode);
        const rq = fn(t.objectStore(store));
        if (rq) rq.onsuccess = () => { out = rq.result; };
        t.oncomplete = () => res(out);
        t.onerror = t.onabort = () => rej(t.error);
      } catch (e) { rej(e); }
    });
  }
  N.db = {
    get persistent() { return !useMem; },
    get: (s, id) => tx(s, 'readonly', o => o ? o.get(id) : null).then(v => useMem ? mem[s].get(id) : v),
    put: (s, v) => tx(s, 'readwrite', o => { if (o) return o.put(v); mem[s].set(v.id, v); }),
    putMany: (s, list) => tx(s, 'readwrite', o => { for (const v of list) { if (o) o.put(v); else mem[s].set(v.id, v); } }),
    del: (s, id) => tx(s, 'readwrite', o => { if (o) return o.delete(id); mem[s].delete(id); }),
    all: s => tx(s, 'readonly', o => o ? o.getAll() : null).then(v => useMem ? [...mem[s].values()] : v),
    keys: s => tx(s, 'readonly', o => o ? o.getAllKeys() : null).then(v => useMem ? [...mem[s].keys()] : v),
    byNote: id => tx('pages', 'readonly', o => o ? o.index('note').getAll(id) : null)
      .then(v => useMem ? [...mem.pages.values()].filter(p => p.note === id) : v),
  };
})();
