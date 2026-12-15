// 폴더·노트·페이지 모델. 모든 레코드에 수정시각 m, 삭제표시 del 을 두어 동기화에 그대로 쓴다.
(() => {
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const nodes = new Map();           // id -> {id,t:'f'|'n',p,name,c,m,del,pages[],paper}
  const pageCache = new Map();       // id -> page
  const pending = new Map();         // 저장 대기 페이지
  const subs = new Set();
  let timer = 0;
  const emit = what => subs.forEach(f => { try { f(what); } catch (e) { console.error(e); } });
  // 아직 드라이브에 못 올린 것들의 목록(기기에 보관)
  let dset; try { dset = new Set(JSON.parse(localStorage.getItem('sjnote.dirty') || '[]')); } catch (e) { dset = new Set(); }
  let dt = 0; const dsave = () => { clearTimeout(dt); dt = setTimeout(() => { try { localStorage.setItem('sjnote.dirty', JSON.stringify([...dset])); } catch (e) { } }, 300); };
  const dirty = { add(k) { if (!dset.has(k)) { dset.add(k); dsave(); } emit('dirty'); }, delete(k) { if (dset.delete(k)) dsave(); }, has: k => dset.has(k), list: () => [...dset], get size() { return dset.size; } };
  const putNode = n => { n.m = Date.now(); nodes.set(n.id, n); N.db.put('nodes', n); dirty.add('n:' + n.id); };

  const S = N.store = {
    uid, nodes, dirty, pageCache, W: 1000, H: 1414,
    on: f => (subs.add(f), () => subs.delete(f)), emit,
    async init() {
      for (const n of await N.db.all('nodes')) nodes.set(n.id, n);
    },
    get: id => nodes.get(id),
    children(pid) { return [...nodes.values()].filter(n => !n.del && n.p === pid); },
    path(id) { const out = []; let n = nodes.get(id); while (n) { out.unshift(n); n = nodes.get(n.p); } return out; },
    isInside(id, anc) { let n = nodes.get(id); while (n) { if (n.id === anc) return true; n = nodes.get(n.p); } return false; },
    uniqueName(pid, name, self) {
      const used = new Set(S.children(pid).filter(n => n.id !== self).map(n => n.name));
      if (!used.has(name)) return name;
      for (let i = 2; ; i++) if (!used.has(`${name} (${i})`)) return `${name} (${i})`;
    },
    newFolder(pid, name) {
      const n = { id: uid(), t: 'f', p: pid, name: S.uniqueName(pid, name || '새 폴더'), c: Date.now() };
      putNode(n); emit('tree'); return n;
    },
    blankPage(note, paper, w, h) { return { id: uid(), note, paper: paper || 'line', w: w || S.W, h: h || S.H, items: [], m: Date.now() }; },
    boardPage(note, paper) { return { id: uid(), note, board: 1, paper: paper || 'dot', w: 6000, h: 5000, ox: 2000, oy: 1500, items: [], m: Date.now() }; },
    async newNote(pid, name, opt = {}) {
      const board = !opt.paged && !opt.pages;
      const n = { id: uid(), t: 'n', p: pid, name: S.uniqueName(pid, name || '새 노트'), c: Date.now(), pages: [], paper: opt.paper || (board ? 'dot' : 'line'), ...(board ? { board: 1 } : {}) };
      const pages = opt.pages || [board ? S.boardPage(n.id, n.paper) : S.blankPage(n.id, n.paper)];
      for (const p of pages) { p.note = n.id; n.pages.push(p.id); pageCache.set(p.id, p); await N.db.put('pages', p); S.dirty.add('p:' + p.id); }
      if (opt.pdf) n.pdf = opt.pdf;
      putNode(n); emit('tree'); return n;
    },
    rename(id, name) { const n = nodes.get(id); name = (name || '').trim(); if (!n || !name) return; n.name = S.uniqueName(n.p, name, id); putNode(n); emit('tree'); },
    move(id, pid) {
      const n = nodes.get(id); if (!n || n.p === pid || id === pid) return false;
      if (n.t === 'f' && S.isInside(pid, id)) return false;
      n.name = S.uniqueName(pid, n.name, id); n.p = pid; putNode(n); emit('tree'); return true;
    },
    remove(id) {
      const n = nodes.get(id); if (!n) return;
      for (const c of S.children(id)) S.remove(c.id);
      n.del = 1; putNode(n); emit('tree');
    },
    touch(id) { const n = nodes.get(id); if (n) putNode(n); },
    saveNode(n) { putNode(n); },
    async pages(noteId) {
      const n = nodes.get(noteId); if (!n) return [];
      const miss = n.pages.filter(id => !pageCache.has(id));
      if (miss.length) for (const p of await N.db.byNote(noteId)) if (!pageCache.has(p.id)) pageCache.set(p.id, p);
      return n.pages.map(id => pageCache.get(id)).filter(Boolean);
    },
    addPage(noteId, page, at) {
      const n = nodes.get(noteId); pageCache.set(page.id, page);
      n.pages.splice(at == null ? n.pages.length : at, 0, page.id);
      S.savePage(page); putNode(n);
    },
    dropPage(noteId, pageId) {
      const n = nodes.get(noteId); n.pages = n.pages.filter(i => i !== pageId); putNode(n);
      const p = pageCache.get(pageId); if (p) { p.del = 1; p.items = []; S.savePage(p); }
    },
    savePage(p) {
      p.m = Date.now(); pending.set(p.id, p); S.dirty.add('p:' + p.id);
      clearTimeout(timer); timer = setTimeout(S.flush, 500);
    },
    flush() {
      clearTimeout(timer);
      const notes = new Set();
      for (const p of pending.values()) { N.db.put('pages', p); notes.add(p.note); }
      pending.clear();
      for (const id of notes) { const n = nodes.get(id); if (n) { n.m = Date.now(); N.db.put('nodes', n); } }
      if (notes.size) emit('saved');
    },
    async pageGet(id) { let p = pageCache.get(id); if (!p) { p = await N.db.get('pages', id); if (p) pageCache.set(id, p); } return p; },
    setNode(n) { nodes.set(n.id, n); N.db.put('nodes', n); },          // 동기화로 받은 것(올릴 목록에 넣지 않음)
    setPage(p) { const c = pageCache.get(p.id); if (c && c !== p) { for (const k of Object.keys(c)) delete c[k]; Object.assign(c, p); p = c; } else pageCache.set(p.id, p); N.db.put('pages', p); return p; },
    async putBlob(blob, type) { const id = uid(); await N.db.put('blobs', { id, blob, type: type || blob.type }); S.dirty.add('b:' + id); return id; },
    async getBlob(id) { const r = await N.db.get('blobs', id); return r && r.blob; },
    async search(q) {
      q = q.toLowerCase(); const hit = new Map();
      for (const n of nodes.values()) if (!n.del && n.name.toLowerCase().includes(q)) hit.set(n.id, { n, why: '' });
      for (const p of await N.db.all('pages')) {
        const n = nodes.get(p.note); if (!n || n.del || p.del || hit.has(n.id) || !n.pages.includes(p.id)) continue;
        const t = (p.items || []).find(i => i.k === 't' && i.text.toLowerCase().includes(q));
        if (t) hit.set(n.id, { n, why: t.text.slice(0, 60) });
      }
      return [...hit.values()];
    },
  };
  addEventListener('visibilitychange', () => { if (document.hidden) S.flush(); });
  addEventListener('pagehide', () => S.flush());
})();
