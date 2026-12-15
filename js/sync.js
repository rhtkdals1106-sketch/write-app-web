// 동기화: Google Drive / OneDrive 중 하나를 골라 폰·탭·PC 를 맞춘다.
// 원격 구성: index.json(폴더·노트 목록), p_<id>.json(페이지), b_<id>.<확장자>(PDF·이미지 원본)
// 원칙: 기기 저장이 먼저(오프라인 우선), 올릴 것은 S.dirty 에 남겨 두었다가 연결되면 올림. 같은 페이지를 양쪽에서 고쳤으면 획 단위로 합침.
(() => {
  const S = N.store, CFG = window.SJ_CONFIG || {};
  const REDIRECT = location.origin + location.pathname.replace(/index\.html$/, '');
  let st = { prov: null, tok: {}, seen: {}, last: 0 };
  try { st = { ...st, ...JSON.parse(localStorage.getItem('sjnote.sync') || '{}') }; } catch (e) { }
  addEventListener('storage', e => { if (e.key === 'sjnote.sync' && !busy) { try { st = { prov: null, tok: {}, seen: {}, last: 0, ...JSON.parse(e.newValue || '{}') }; } catch (x) { } if (N.sync && N.sync.set) N.sync.set(st.prov ? 'idle' : 'off'); } });   // 다른 창에서 연결·동기화한 결과 따라가기
  const save = () => { try { localStorage.setItem('sjnote.sync', JSON.stringify(st)); } catch (e) { } };
  const rnd = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2, '0')).join('');
  const qs = o => Object.entries(o).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
  class AuthError extends Error { }
  const strip = o => { const r = {}; for (const k in o) if (k[0] !== '_') r[k] = o[k]; return r; };
  const hash = it => { const s = JSON.stringify(it); let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + s.length.toString(36); };
  const hashes = items => { const o = {}; for (const it of items) o[it.id] = hash(it); return o; };
  const pool = async (list, n, fn) => { let i = 0; const run = async () => { while (i < list.length) { const x = list[i++]; await fn(x); } }; await Promise.all(Array.from({ length: Math.min(n, list.length) }, run)); };
  async function api(url, opt = {}, tok) {
    const r = await fetch(url, { ...opt, headers: { ...(opt.headers || {}), Authorization: 'Bearer ' + tok } });
    if (r.status === 401) throw new AuthError('로그인이 만료되었습니다.');
    if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`);
    return r;
  }

  // ---------- Google Drive (앱이 만든 파일만 보는 권한) ----------
  const google = {
    label: 'Google Drive', ready: () => !!CFG.google,
    connect(silent) {
      if (N.native && N.native.googleToken) return N.native.googleToken(true).then(t => { if (!t) return N.toast('구글 계정에 연결하지 못했습니다.'); st.prov = 'google'; save(); Y.begin(); }, e => N.toast('구글 계정에 연결하지 못했습니다: ' + e.message));
      const state = 'g' + rnd(); sessionStorage.setItem('sjnote.oauth', state);
      location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + qs({ client_id: CFG.google, redirect_uri: REDIRECT, response_type: 'token', scope: 'https://www.googleapis.com/auth/drive.file', state, include_granted_scopes: 'true', ...(silent ? { prompt: 'none' } : {}) }));
    },
    async token() {
      if (N.native && N.native.googleToken) { let t = null; try { t = await N.native.googleToken(false); } catch (e) { } if (!t) throw new AuthError('구글 로그인이 필요합니다.'); return t; }
      const t = st.tok.g; if (!t || t.exp < Date.now() + 60000) throw new AuthError('구글 연결을 갱신해야 합니다.'); return t.t;
    },
    async folder(tok) {
      if (st.gfolder) return st.gfolder;
      const q = "name='가벼운 필기 노트' and mimeType='application/vnd.google-apps.folder' and trashed=false";
      const r = await (await api('https://www.googleapis.com/drive/v3/files?' + qs({ q, fields: 'files(id)' }), {}, tok)).json();
      if (r.files.length) st.gfolder = r.files[0].id;
      else st.gfolder = (await (await api('https://www.googleapis.com/drive/v3/files', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: '가벼운 필기 노트', mimeType: 'application/vnd.google-apps.folder' }) }, tok)).json()).id;
      save(); return st.gfolder;
    },
    async list() {
      const tok = await google.token(), fid = await google.folder(tok), out = new Map(); let page = '';
      do {
        const r = await (await api('https://www.googleapis.com/drive/v3/files?' + qs({ q: `'${fid}' in parents and trashed=false`, fields: 'nextPageToken,files(id,name,md5Checksum)', pageSize: 1000, ...(page ? { pageToken: page } : {}) }), {}, tok)).json();
        for (const f of r.files) out.set(f.name, { id: f.id, ver: f.md5Checksum, name: f.name }); page = r.nextPageToken;
      } while (page);
      return out;
    },
    async get(f) { return (await api(`https://www.googleapis.com/drive/v3/files/${f.id}?alt=media`, {}, await google.token())).blob(); },
    async put(name, f, blob) {
      const tok = await google.token(), meta = f ? {} : { name, parents: [await google.folder(tok)] }, b = 'sj' + rnd();
      const body = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${blob.type || 'application/octet-stream'}\r\n\r\n`, blob, `\r\n--${b}--`]);
      const url = `https://www.googleapis.com/upload/drive/v3/files${f ? '/' + f.id : ''}?uploadType=multipart&fields=id,name,md5Checksum`;
      const r = await (await api(url, { method: f ? 'PATCH' : 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body }, tok)).json();
      return { id: r.id, ver: r.md5Checksum, name };
    },
  };

  // ---------- OneDrive (앱 전용 폴더 권한) ----------
  const MSA = 'https://login.microsoftonline.com/common/oauth2/v2.0/', GR = 'https://graph.microsoft.com/v1.0/me/drive/', MSCOPE = 'Files.ReadWrite.AppFolder offline_access';
  const ms = {
    label: 'OneDrive', ready: () => !!CFG.ms,
    async connect() {
      const state = 'm' + rnd(), ver = rnd() + rnd(); sessionStorage.setItem('sjnote.oauth', state); sessionStorage.setItem('sjnote.pkce', ver);
      const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ver)));
      const ch = btoa(String.fromCharCode(...d)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      location.assign(MSA + 'authorize?' + qs({ client_id: CFG.ms, response_type: 'code', redirect_uri: REDIRECT, response_mode: 'fragment', scope: MSCOPE, state, code_challenge: ch, code_challenge_method: 'S256' }));
    },
    async grant(params) {
      const r = await fetch(MSA + 'token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: qs({ client_id: CFG.ms, redirect_uri: REDIRECT, scope: MSCOPE, ...params }) });
      const j = await r.json(); if (!r.ok) throw new AuthError(j.error_description || 'MS 로그인이 필요합니다.');
      st.tok.m = { t: j.access_token, exp: Date.now() + j.expires_in * 1000, r: j.refresh_token || (st.tok.m && st.tok.m.r) }; save();
    },
    async token() {
      const t = st.tok.m; if (!t) throw new AuthError('OneDrive 로그인이 필요합니다.');
      if (t.exp < Date.now() + 60000) { if (!t.r) throw new AuthError('OneDrive 연결을 갱신해야 합니다.'); await (ms.ref || (ms.ref = ms.grant({ grant_type: 'refresh_token', refresh_token: t.r }).finally(() => { ms.ref = null; }))); }
      return st.tok.m.t;
    },
    async list() {
      const tok = await ms.token(), out = new Map(); let url = GR + 'special/approot/children?$select=id,name,cTag&$top=999';
      while (url) { const r = await (await api(url, {}, tok)).json(); for (const f of r.value) out.set(f.name, { id: f.id, ver: f.cTag, name: f.name }); url = r['@odata.nextLink']; }
      return out;
    },
    async get(f) { return (await api(GR + `items/${f.id}/content`, {}, await ms.token())).blob(); },
    async put(name, f, blob) {
      const tok = await ms.token(); let r;
      if (blob.size < 4e6) r = await (await api(GR + `special/approot:/${encodeURIComponent(name)}:/content`, { method: 'PUT', headers: { 'Content-Type': blob.type || 'application/octet-stream' }, body: blob }, tok)).json();
      else {          // 큰 파일은 나눠 올림
        const s = await (await api(GR + `special/approot:/${encodeURIComponent(name)}:/createUploadSession`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': 'replace' } }) }, tok)).json();
        const CH = 3276800; for (let o = 0; o < blob.size; o += CH) { const e = Math.min(blob.size, o + CH), x = await fetch(s.uploadUrl, { method: 'PUT', headers: { 'Content-Range': `bytes ${o}-${e - 1}/${blob.size}` }, body: blob.slice(o, e) }); if (!x.ok) throw new Error('업로드 실패 ' + x.status); if (e === blob.size) r = await x.json(); }
      }
      return { id: r.id, ver: r.cTag, name };
    },
  };
  const PROV = { google, ms };
  if (CFG.testUrl) PROV.test = {                 // 자동 시험용 가짜 드라이브
    label: '시험 서버', ready: () => true, connect() { st.prov = 'test'; save(); Y.run(true); },
    async list() { const r = await (await fetch(CFG.testUrl + '/list')).json(), m = new Map(); r.forEach(f => m.set(f.name, f)); return m; },
    async get(f) { return (await fetch(CFG.testUrl + '/f/' + encodeURIComponent(f.name))).blob(); },
    async put(name, f, blob) { return (await fetch(CFG.testUrl + '/f/' + encodeURIComponent(name), { method: 'PUT', body: blob })).json(); },
  };

  // ---------- 합치기 ----------
  function mergePage(l, r) {      // l: 이 기기(고친 것 있음), r: 드라이브. 마지막으로 맞췄던 상태(l._b)를 기준으로 획 단위 합침
    const base = l._b || {}, L = new Map(l.items.map(i => [i.id, i])), R = new Set(r.items.map(i => i.id)), out = [];
    for (const it of r.items) {
      const mine = L.get(it.id);
      if (mine) out.push(hash(mine) !== base[it.id] ? mine : it);     // 내가 고친 것은 내 것, 아니면 받은 것
      else if (!(it.id in base)) out.push(it);                        // 저쪽에서 새로 쓴 것 (기준에 있었는데 내게 없으면 내가 지운 것)
    }
    for (const it of l.items) if (!R.has(it.id) && (!(it.id in base) || hash(it) !== base[it.id])) it.k === 'i' ? out.unshift(it) : out.push(it);   // 내가 새로 쓴 것
    const top = l.m >= r.m ? l : r, m = { ...strip(top), items: out, m: Math.max(Date.now(), l.m + 1, r.m + 1) };
    if (l.board || r.board) { m.ox = Math.max(l.ox || 0, r.ox || 0); m.oy = Math.max(l.oy || 0, r.oy || 0); m.w = m.ox + Math.max(l.w - (l.ox || 0), r.w - (r.ox || 0)); m.h = m.oy + Math.max(l.h - (l.oy || 0), r.h - (r.oy || 0)); }
    if (l.del && r.del) m.del = 1; else delete m.del;
    return m;
  }
  function mergeNode(l, r) {      // 최근에 고친 쪽 우선. 페이지 목록은 한쪽에만 있는 페이지를 잃지 않게 합침
    const w = r.m > l.m ? r : l, o = w === r ? l : r, n = strip(w);
    if (w.t === 'n' && o.pages && JSON.stringify(w.pages) !== JSON.stringify(o.pages)) {
      const have = new Set(w.pages), list = w.pages.slice();
      o.pages.forEach((id, i) => { if (have.has(id)) return; const pg = S.pageCache.get(id); if (pg && pg.del) return; const prev = o.pages[i - 1], at = prev ? list.indexOf(prev) + 1 : 0; list.splice(at, 0, id); have.add(id); });
      if (list.length !== w.pages.length) { n.pages = list; n.m = Math.max(l.m, r.m) + 1; }
    }
    return n;
  }
  const ext = t => /pdf/.test(t) ? 'pdf' : /png/.test(t) ? 'png' : /jpe?g/.test(t) ? 'jpg' : 'bin';
  const mime = n => /\.pdf$/.test(n) ? 'application/pdf' : /\.png$/.test(n) ? 'image/png' : /\.jpg$/.test(n) ? 'image/jpeg' : 'application/octet-stream';

  // ---------- 동기화 본체 ----------
  let busy = false, again = false, timer = 0, soon = 0;
  const Y = N.sync = {
    state: 'off', msg: '', providers: PROV, get prov() { return st.prov; }, get last() { return st.last; }, mergePage, mergeNode,
    set(state, msg) { Y.state = state; Y.msg = msg || ''; S.emit('sync'); },
    async init() {
      // 로그인 창에서 돌아온 경우 처리
      const h = new URLSearchParams(location.hash.slice(1)), want = sessionStorage.getItem('sjnote.oauth');
      if (h.get('state') && h.get('state') === want) {
        sessionStorage.removeItem('sjnote.oauth'); history.replaceState(null, '', REDIRECT);
        try {
          if (want[0] === 'g' && h.get('access_token')) { st.tok.g = { t: h.get('access_token'), exp: Date.now() + (+h.get('expires_in') || 3600) * 1000 }; st.prov = 'google'; save(); }
          else if (want[0] === 'm' && h.get('code')) { await ms.grant({ grant_type: 'authorization_code', code: h.get('code'), code_verifier: sessionStorage.getItem('sjnote.pkce') }); st.prov = 'ms'; save(); }
          else if (h.get('error') && !(want[0] === 'g' && /required/.test(h.get('error')))) N.toast('연결하지 못했습니다: ' + (h.get('error_description') || h.get('error')).replace(/\+/g, ' '));
        } catch (e) { N.toast('연결하지 못했습니다: ' + e.message); }
      }
      addEventListener('online', () => Y.run()); addEventListener('visibilitychange', () => { if (!document.hidden) Y.run(); });
      S.on(w => { if (w === 'dirty' && st.prov) { clearTimeout(soon); soon = setTimeout(() => Y.run(), 4000); } });
      Y.begin();
    },
    begin() {
      clearInterval(timer); if (!st.prov || !PROV[st.prov]) return Y.set('off');
      Y.set('idle'); Y.run();
      timer = setInterval(() => { if (!document.hidden && navigator.onLine) Y.run(); }, 30000);
    },
    connect(name) { const p = PROV[name]; if (!p.ready()) { N.toast(p.label + ' 연결 설정이 아직 준비되지 않았습니다.'); return; } S.flush(); p.connect(); },
    disconnect() { st = { prov: null, tok: {}, seen: {}, last: 0 }; save(); clearInterval(timer); Y.set('off'); },
    renew() { const p = PROV[st.prov]; S.flush(); p.connect(true); },
    async run(manual) {
      const P = PROV[st.prov]; if (!P) return;
      if (busy) { again = true; return; }
      if (!navigator.onLine) return Y.set('offline', '인터넷에 연결되면 이어서 맞춥니다.');
      busy = true; Y.set('busy'); S.flush();
      const one = fn => navigator.locks ? navigator.locks.request('sjnote-sync', fn) : fn();      // 창이 여러 개여도 한 번에 한 창만 맞춘다
      try { await one(async () => { try { st = { ...st, ...JSON.parse(localStorage.getItem('sjnote.sync') || '{}') }; } catch (x) { } if (st.prov) await Y.cycle(PROV[st.prov]); }); st.last = Date.now(); save(); Y.set('idle'); if (manual) N.toast('드라이브와 맞췄습니다.'); }
      catch (e) { console.warn(e); if (e instanceof AuthError) Y.set('auth', e.message); else { Y.set('error', e.message); if (manual) N.toast('동기화하지 못했습니다: ' + e.message); } }
      busy = false; if (again) { again = false; Y.run(); }
    },
    async cycle(P) {
      const files = await P.list(), seen = st.seen, touched = new Set(); let treeCh = false;
      const json = async f => JSON.parse(await (await P.get(f)).text());
      // 1) 바뀐 페이지 받기
      const pull = [...files.values()].filter(f => /^p_.+\.json$/.test(f.name) && seen[f.name] !== f.ver);
      await pool(pull, 4, async f => {
        const r = await json(f), l = await S.pageGet(r.id);
        if (!l) S.setPage({ ...r, _b: hashes(r.items) });
        else if (!S.dirty.has('p:' + r.id)) S.setPage({ ...r, _b: hashes(r.items) });
        else { const m = mergePage(l, r); m._b = hashes(r.items); S.setPage(m); }
        seen[f.name] = f.ver; touched.add(r.note);
      });
      // 2) 폴더·노트 목록 합치기
      const fi = files.get('index.json'); let remote = null, up = !fi;
      if (fi && seen['index.json'] !== fi.ver) {
        remote = new Map((await json(fi)).nodes.map(n => [n.id, n]));
        for (const r of remote.values()) {
          const l = S.nodes.get(r.id);
          if (!l) { S.setNode(r); treeCh = true; }
          else if (l.m !== r.m) { const m = mergeNode(l, r); if (JSON.stringify(m) !== JSON.stringify(strip(l))) { S.setNode(m); treeCh = true; touched.add(m.id); } if (JSON.stringify(m) !== JSON.stringify(r)) up = true; }
        }
        for (const l of S.nodes.values()) if (!remote.has(l.id)) up = true;
        seen['index.json'] = fi.ver;
      }
      const dn = S.dirty.list();
      if (dn.some(k => k[0] === 'n')) up = true;
      // 3) 고친 페이지 올리기
      await pool(dn.filter(k => k[0] === 'p'), 4, async k => {
        const pg = await S.pageGet(k.slice(2)); if (!pg) return S.dirty.delete(k);
        const m0 = pg.m, name = `p_${pg.id}.json`, body = strip(pg);
        const r = await P.put(name, files.get(name), new Blob([JSON.stringify(body)], { type: 'application/json' }));
        files.set(name, r); seen[name] = r.ver; pg._b = hashes(body.items); N.db.put('pages', pg);
        if (pg.m === m0) S.dirty.delete(k);
      });
      // 4) 원본 파일(PDF·이미지): 없는 쪽으로 보냄
      const have = new Set(await N.db.keys('blobs')), rb = new Map();
      for (const f of files.values()) { const m = /^b_(.+?)\.\w+$/.exec(f.name); if (m) rb.set(m[1], f); }
      await pool([...have].filter(id => !rb.has(id)), 2, async id => { const rec = await N.db.get('blobs', id); if (!rec) return; const b = rec.blob.type ? rec.blob : new Blob([rec.blob], { type: rec.type }); await P.put(`b_${id}.${ext(rec.type || b.type)}`, null, b); S.dirty.delete('b:' + id); });
      for (const k of dn) if (k[0] === 'b' && rb.has(k.slice(2))) S.dirty.delete(k);
      // 5) 목록 올리기
      if (up) {
        const snap = [...S.nodes.values()].map(strip), keys = S.dirty.list().filter(k => k[0] === 'n'), ms0 = new Map(snap.map(n => [n.id, n.m]));
        const r = await P.put('index.json', fi, new Blob([JSON.stringify({ v: 1, nodes: snap })], { type: 'application/json' }));
        seen['index.json'] = r.ver; for (const k of keys) { const n = S.nodes.get(k.slice(2)); if (!n || n.m === ms0.get(n.id)) S.dirty.delete(k); }
      }
      save();
      if (treeCh) S.emit('tree');
      if (touched.size) S.emit({ remote: touched });
      // 6) 원본 파일 받기(뒤에서 천천히)
      const need = [...rb.entries()].filter(([id]) => !have.has(id));
      if (need.length) pool(need, 2, async ([id, f]) => { const b = await P.get(f); await N.db.put('blobs', { id, blob: new Blob([b], { type: mime(f.name) }), type: mime(f.name) }); S.emit({ remote: new Set(), blob: id }); }).catch(e => console.warn(e));
    },
  };
})();
