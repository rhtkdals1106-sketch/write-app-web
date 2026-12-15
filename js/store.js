// 폴더·노트·페이지 모델. 모든 레코드에 수정시각 m, 삭제표시 del 을 두어 동기화에 그대로 쓴다.
(() => {
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const nodes = new Map();           // id -> {id,t:'f'|'n',p,name,c,m,del,pages[],paper}
  const pageCache = new Map();       // id -> page
  const pending = new Map();         // 저장 대기 페이지
  const subs = new Set();
  let timer = 0;
  // 같은 기기의 다른 창(앱 창·브라우저 탭)과 바뀐 것을 주고받는 통로
  let bc = null; try { bc = new BroadcastChannel('sjnote'); } catch (e) { }
  const tell = m => { try { if (bc) bc.postMessage(m); } catch (e) { } };
  const after = (pr, m) => Promise.resolve(pr).then(() => tell(m), () => { });
  const emit = what => subs.forEach(f => { try { f(what); } catch (e) { console.error(e); } });
  // 아직 드라이브에 못 올린 것들의 목록(기기에 보관)
  let dset; try { dset = new Set(JSON.parse(localStorage.getItem('sjnote.dirty') || '[]')); } catch (e) { dset = new Set(); }
  let dt = 0; const dsave = () => { clearTimeout(dt); dt = setTimeout(() => { try { localStorage.setItem('sjnote.dirty', JSON.stringify([...dset])); } catch (e) { } }, 300); };
  const dirty = { addMany(ks) { for (const k of ks) dset.add(k); dsave(); tell({ d: [...ks] }); emit('dirty'); }, add(k) { if (!dset.has(k)) { dset.add(k); dsave(); tell({ d: [k] }); } emit('dirty'); }, delete(k) { if (dset.delete(k)) { dsave(); tell({ dx: [k] }); } }, has: k => dset.has(k), list: () => [...dset], get size() { return dset.size; } };
  const putNode = n => { n.m = Date.now(); nodes.set(n.id, n); after(N.db.put('nodes', n), { n: [n.id] }); dirty.add('n:' + n.id); };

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
      for (const p of pages) { p.note = n.id; n.pages.push(p.id); pageCache.set(p.id, p); }
      await N.db.putMany('pages', pages); S.dirty.addMany(pages.map(p => 'p:' + p.id));
      if (opt.pdf) n.pdf = opt.pdf;
      putNode(n); emit('tree'); return n;
    },
    rename(id, name) { const n = nodes.get(id); name = (name || '').trim(); if (!n || !name) return; n.name = S.uniqueName(n.p, name, id); putNode(n); emit('tree'); },
    move(id, pid) {
      const n = nodes.get(id); if (!n || n.p === pid || id === pid) return false;
      if (n.t === 'f' && S.isInside(pid, id)) return false;
      n.name = S.uniqueName(pid, n.name, id); n.p = pid; putNode(n); emit('tree'); return true;
    },
    remove(id, dt) {         // 휴지통으로. 함께 지운 것들은 같은 dt 를 가진다
      const n = nodes.get(id); if (!n) return; dt = dt || Date.now();
      for (const c of S.children(id)) S.remove(c.id, dt);
      n.del = 1; n.dt = dt; putNode(n); emit('tree');
    },
    family(id) { const n = nodes.get(id), out = [n]; const walk = pid => { for (const c of nodes.values()) if (c.p === pid && c.del && !c.gone && c.dt === n.dt) { out.push(c); walk(c.id); } }; walk(id); return out; },
    trash() { return [...nodes.values()].filter(n => { if (!n.del || n.gone) return false; const p = nodes.get(n.p); return !(p && p.del && !p.gone && p.dt === n.dt); }); },
    restore(id) {
      const n = nodes.get(id); if (!n || !n.del) return;
      const fam = S.family(id), p = nodes.get(n.p);
      if (n.p !== 'root' && (!p || p.del)) n.p = 'root';
      for (const x of fam) { delete x.del; delete x.dt; }
      n.name = S.uniqueName(n.p, n.name, n.id);
      for (const x of fam) putNode(x); emit('tree');
    },
    purge(id) { const n = nodes.get(id); if (!n || !n.del) return; for (const x of S.family(id)) { x.gone = 1; putNode(x); S.ver.drop(x.id); } emit('tree'); },
    setFav(id, on) { const n = nodes.get(id); if (!n) return; if (on) n.fav = 1; else delete n.fav; putNode(n); emit('tree'); },
    setTags(id, tags) { const n = nodes.get(id); if (!n) return; tags = [...new Set(tags.map(t => t.trim().replace(/^#/, '')).filter(Boolean))]; if (tags.length) n.tags = tags; else delete n.tags; putNode(n); emit('tree'); },
    allTags() { const m = new Map(); for (const n of nodes.values()) if (!n.del && n.tags) for (const t of n.tags) m.set(t, (m.get(t) || 0) + 1); return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ko')); },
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
      const ps = [], ids = [];
      for (const p of pending.values()) { ps.push(N.db.put('pages', p)); ids.push(p.id); notes.add(p.note); }
      pending.clear();
      for (const id of notes) { const n = nodes.get(id); if (n) { n.m = Date.now(); ps.push(N.db.put('nodes', n)); } }
      if (ids.length) after(Promise.all(ps), { p: ids, n: [...notes] });
      if (notes.size) emit('saved');
    },
    async pageGet(id) { let p = pageCache.get(id); if (!p) { p = await N.db.get('pages', id); if (p) pageCache.set(id, p); } return p; },
    setNode(n) { nodes.set(n.id, n); after(N.db.put('nodes', n), { n: [n.id] }); },          // 동기화로 받은 것(올릴 목록에 넣지 않음)
    setPage(p) { const c = pageCache.get(p.id); if (c && c !== p) { for (const k of Object.keys(c)) delete c[k]; Object.assign(c, p); p = c; } else pageCache.set(p.id, p); after(N.db.put('pages', p), { p: [p.id] }); return p; },
    async putBlob(blob, type, id) { id = id || uid(); await N.db.put('blobs', { id, blob, type: type || blob.type }); S.dirty.add('b:' + id); return id; },
    async getBlob(id) { const r = await N.db.get('blobs', id); return r && r.blob; },
    async search(q) {
      q = q.toLowerCase(); const hit = new Map();
      for (const n of nodes.values()) if (!n.del && (n.name.toLowerCase().includes(q) || (n.tags || []).some(t => t.toLowerCase().includes(q.replace(/^#/, ''))))) hit.set(n.id, { n, why: '' });
      for (const p of await N.db.all('pages')) {
        const n = nodes.get(p.note); if (!n || n.del || p.del || hit.has(n.id) || !n.pages.includes(p.id)) continue;
        const t = (p.items || []).find(i => i.k === 't' && i.text.toLowerCase().includes(q));
        if (t) hit.set(n.id, { n, why: t.text.slice(0, 60) });
      }
      return [...hit.values()];
    },
  };
  // 버전 기록: 노트를 열 때마다(바뀐 게 있으면) 그때 모습을 이 기기에 최대 10개 보관
  const clone = o => JSON.parse(JSON.stringify(o, (k, v) => k[0] === '_' ? undefined : v));
  S.ver = {
    async list(id) { const r = await N.db.get('kv', 'v:' + id); return r ? r.v : []; },
    async snap(id, force) {
      const n = nodes.get(id); if (!n || n.t !== 'n') return false;
      S.flush(); const pages = await S.pages(id), sig = pages.map(p => p.id + ':' + p.m).join(','), v = await S.ver.list(id);
      if (v.length && v[v.length - 1].sig === sig) return false;
      if (!force && !pages.some(p => p.items.length)) return false;
      v.push({ t: Date.now(), sig, cnt: pages.reduce((a, p) => a + p.items.length, 0), pages: clone(pages) });
      while (v.length > 10) v.shift();
      await N.db.put('kv', { id: 'v:' + id, v }); return true;
    },
    async restore(id, t) {
      const v = (await S.ver.list(id)).find(x => x.t === t), n = nodes.get(id); if (!v || !n) return false;
      await S.ver.snap(id, true);                       // 지금 모습도 남겨 두어 되돌리기를 되돌릴 수 있게
      const now = await S.pages(id), keep = new Set(v.pages.map(p => p.id));
      for (const p of now) if (!keep.has(p.id)) { p.del = 1; p.items = []; S.savePage(p); }
      for (const sp of v.pages) { const cur = pageCache.get(sp.id) || {}; const b = cur._b; for (const k of Object.keys(cur)) delete cur[k]; Object.assign(cur, clone(sp)); if (b) cur._b = b; pageCache.set(sp.id, cur); S.savePage(cur); }
      n.pages = v.pages.map(p => p.id); putNode(n); S.flush(); emit({ remote: new Set([id]) }); emit('tree'); return true;
    },
    drop(id) { N.db.del('kv', 'v:' + id); },
  };
  // 다른 창에서 바뀐 것을 받아 이 창의 기억을 고친다(같은 객체를 고쳐 써서 열린 편집기도 따라오게)
  const swap = (cur, nu) => { for (const k of Object.keys(cur)) delete cur[k]; return Object.assign(cur, nu); };
  if (bc) bc.onmessage = async ev => {
    const m = ev.data || {};
    try {
      if (m.d) { for (const k of m.d) dset.add(k); emit('dirty'); }
      if (m.dx) for (const k of m.dx) dset.delete(k);
      if (m.n) { for (const id of m.n) { const nu = await N.db.get('nodes', id); if (!nu) continue; const cur = nodes.get(id); if (cur) swap(cur, nu); else nodes.set(id, nu); } }
      const touched = new Set();
      if (m.p) for (const id of m.p) { const cur = pageCache.get(id); if (!cur || pending.has(id)) continue; const nu = await N.db.get('pages', id); if (nu) { swap(cur, nu); touched.add(cur.note); } }
      if (m.n) emit('tree');
      if (touched.size) emit({ remote: touched });
    } catch (e) { console.warn(e); }
  };
  addEventListener('visibilitychange', () => { if (document.hidden) S.flush(); });
  addEventListener('pagehide', () => S.flush());
})();
