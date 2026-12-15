// 노트 편집기: 페이지 세로 나열, 펜 입력, 지우개, 올가미, 도형, 타자 상자, 실행취소
(() => {
  const I = N.ink, S = N.store, MAXPX = 12e6;
  const el = N.el = (tag, cls, parent, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; if (parent) parent.appendChild(e); return e; };
  const TOOLCODE = { pen: 'p', fnt: 'f', hl: 'h', shape: 'p' };
  const r2 = v => Math.round(v * 100) / 100;
  const BB = new WeakMap(), bb = it => { let b = BB.get(it); if (!b) { b = I.bbox(it); BB.set(it, b); } return b; };
  const EDITABLE = (() => { const d = document.createElement('div'); try { d.contentEditable = 'plaintext-only'; return d.contentEditable === 'plaintext-only' ? 'plaintext-only' : 'true'; } catch (e) { return 'true'; } })();

  // 이미지 캐시
  const imgs = new Map();
  N.images = {
    get(id, cb) {
      const v = imgs.get(id); if (v && v !== 1) return v;
      if (!v) { imgs.set(id, 1); N.images.load(id).then(() => cb && cb()); }
      return null;
    },
    async load(id) {
      const v = imgs.get(id); if (v && v !== 1) return v;
      try { const b = await S.getBlob(id); const bm = await createImageBitmap(b); imgs.set(id, bm); return bm; } catch (e) { imgs.delete(id); return null; }
    },
  };
  N.thumbs = new Map();

  N.Editor = class {
    constructor(noteId) {
      this.id = noteId; this.zoom = 1; this.z = 1; this.pv = []; this.pages = []; this.undoS = []; this.redoS = [];
      this.sel = null; this.act = null; this.touches = new Map();
      this.el = el('div', 'editor'); this.strip = el('div', 'pstrip', this.el); this.strip.hidden = true; this.sc = el('div', 'scroller', this.el); this.stack = el('div', 'stack', this.sc);
      this.ov = el('canvas', 'ov'); this.octx = this.ov.getContext('2d');
      this.selbar = this.mkSelbar();
      this.io = new IntersectionObserver(es => { for (const e of es) { const pv = e.target._pv; if (!pv) continue; pv.vis = e.isIntersecting; if (pv.vis) this.render(pv); else if (pv.cv.width) { pv.cv.width = pv.cv.height = 0; } } }, { root: this.sc, rootMargin: '60% 0px' });
      new ResizeObserver(() => this.layout()).observe(this.sc);
      const sc = this.sc;
      sc.addEventListener('pointerdown', e => this.down(e));
      sc.addEventListener('pointermove', e => this.move(e));
      sc.addEventListener('pointerup', e => this.up(e));
      sc.addEventListener('pointercancel', e => this.up(e, true));
      sc.addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); this.setZoom(this.zoom * Math.exp(-e.deltaY * 0.0025), e.clientX, e.clientY); } }, { passive: false });
      sc.addEventListener('scroll', () => { this.onScroll(); N.app && N.app.updPage(this); }, { passive: true });
      sc.addEventListener('contextmenu', e => { if (!e.target.closest('.tx')) e.preventDefault(); });
      this.setMode();
    }
    get node() { return S.get(this.id); }
    async load() { this.pages = await S.pages(this.id); this.build(); return this; }

    // ---------- 배치·그리기 ----------
    build() {
      this.io.disconnect(); this.stack.textContent = ''; this.sel = null; this.selbar.remove();
      this.pv = this.pages.map(pg => {
        const e = el('div', 'page', this.stack), cv = el('canvas', 'ink', e), tx = el('div', 'txl', e);
        const pv = { pg, el: e, cv, ctx: cv.getContext('2d'), tx, txEls: new Map(), vis: false, k: 0, skip: null, raf: 0 };
        cv.width = cv.height = 0; e._pv = pv; this.io.observe(e); if (pg.board) e.classList.add('board'); return pv;
      });
      this.board = !!(this.pages[0] && this.pages[0].board); this.el.classList.toggle('isboard', this.board);
      if (!this.board) { const add = el('button', 'addpage', this.stack, '+ 페이지 추가'); add.onclick = () => this.addPage(this.pages.length); }
      this.buildStrip();
      this.layout();
    }
    // ---------- PDF 노트의 왼쪽 쪽 미리보기 ----------
    buildStrip() {
      const on = !this.board && !!(this.node && this.node.pdf) && N.ui.strip !== false;
      if (this.sio) this.sio.disconnect(); this.strip.textContent = ''; this.strip.hidden = !on; this.sitems = []; this.scur = -1;
      if (!on) return;
      this.sio = new IntersectionObserver(es => { for (const e of es) { const b = e.target; b._vis = e.isIntersecting; if (b._vis && !b._done) this.stripDraw(b._i); } }, { root: this.strip, rootMargin: '300px 0px' });
      this.pv.forEach((pv, i) => {
        const b = el('button', 'ps', this.strip), cv = el('canvas', '', b); b._i = i; b.title = `${i + 1}쪽으로 이동`;
        cv.style.aspectRatio = `${pv.pg.w} / ${pv.pg.h}`; el('span', '', b, String(i + 1));
        b.onclick = () => { this.pv[i].el.scrollIntoView({ block: 'start' }); };
        this.sitems.push(b); this.sio.observe(b);
      });
      this.stripCur();
    }
    stripDraw(i) {          // 한 번에 하나씩 차례로 그림(배경 PDF + 필기)
      const b = this.sitems[i], pv = this.pv[i]; if (!b || !pv) return; b._done = true;
      this.stq = (this.stq || Promise.resolve()).then(async () => {
        if (this.sitems[i] !== b || !b.isConnected) return;
        const cv = b.firstChild, W = 96 * Math.min(2, window.devicePixelRatio || 1), pg = pv.pg, k = W / pg.w, tmp = document.createElement('canvas');
        tmp.width = Math.round(W); tmp.height = Math.round(W * pg.h / pg.w); const c = tmp.getContext('2d'); c.setTransform(k, 0, 0, k, 0, 0);
        try { await this.drawFull(c, pg, W); cv.width = tmp.width; cv.height = tmp.height; cv.getContext('2d').drawImage(tmp, 0, 0); } catch (e) { b._done = false; }
      });
    }
    stripStale(pv) { const i = this.pv.indexOf(pv), b = this.sitems && this.sitems[i]; if (!b) return; clearTimeout(b._t); b._t = setTimeout(() => { b._done = false; if (b._vis) this.stripDraw(i); }, 1500); }
    stripCur() {
      if (!this.sitems || !this.sitems.length || this.strip.hidden) return; const i = this.curIdx(); if (i === this.scur) return;
      const o = this.sitems[this.scur], n = this.sitems[i]; if (o) o.classList.remove('on'); if (n) { n.classList.add('on'); n.scrollIntoView({ block: 'nearest' }); } this.scur = i;
    }
    layout() {
      const cw = this.sc.clientWidth; if (!cw) return;
      const oz = this.z, ax = this.sc.scrollLeft / oz, ay = this.sc.scrollTop / oz;
      this.fit = (cw - 24) / S.W; this.z = this.fit * this.zoom;
      this.el.style.setProperty('--z', this.z);
      for (const pv of this.pv) { const g = pv.pg, st = pv.el.style; st.width = g.w * this.z + 'px'; st.height = g.h * this.z + 'px'; st.setProperty('--ox', g.ox || 0); st.setProperty('--oy', g.oy || 0); }
      if (this.board && !this.homed && this.pv.length) this.home();
      if (this.laid && Math.abs(oz - this.z) > 1e-6) { this.sc.scrollLeft = ax * this.z; this.sc.scrollTop = ay * this.z; }
      this.laid = true; this.stripCur();
      clearTimeout(this.rt); this.rt = setTimeout(() => { for (const pv of this.pv) if (pv.vis) this.render(pv); }, 140);
    }
    home() {               // 화이트보드: 쓴 내용이 있으면 그 왼쪽 위, 없으면 기준점으로 이동
      const pv = this.pv[0], pg = pv.pg; this.homed = true;
      const b = pg.items.length ? I.union(pg.items) : [0, 0, 0, 0];
      this.sc.scrollLeft = (b[0] + pg.ox - 30) * this.z; this.sc.scrollTop = (b[1] + pg.oy - 30) * this.z;
    }
    grow(pv, b) {          // 화이트보드: 가장자리 가까이 쓰면 그쪽으로 넓힘
      const pg = pv.pg; if (!pg.board) return; const M = 500, G = 2000; let gx = 0, gy = 0, ch = false;
      if (b[0] + pg.ox < M) { pg.ox += G; pg.w += G; gx = G; ch = true; }
      if (b[1] + pg.oy < M) { pg.oy += G; pg.h += G; gy = G; ch = true; }
      if (b[2] + pg.ox > pg.w - M) { pg.w += G; ch = true; }
      if (b[3] + pg.oy > pg.h - M) { pg.h += G; ch = true; }
      if (!ch) return;
      const x = this.sc.scrollLeft, y = this.sc.scrollTop; this.layout(); this.sc.scrollLeft = x + gx * this.z; this.sc.scrollTop = y + gy * this.z;
      S.savePage(pg); this.render(pv);
    }
    goTo(pv, x, y, center) {      // 항목 좌표 (x,y) 가 화면 왼쪽 위(또는 가운데)에 오도록 이동
      const pg = pv.pg, sr = this.sc.getBoundingClientRect(), pr = pv.el.getBoundingClientRect();
      const px = pr.left - sr.left + this.sc.scrollLeft + (x + (pg.ox || 0)) * this.z, py = pr.top - sr.top + this.sc.scrollTop + (y + (pg.oy || 0)) * this.z;
      this.sc.scrollLeft = px - (center ? sr.width / 2 : 20); this.sc.scrollTop = py - (center ? sr.height / 2 : 20);
    }
    // ---------- 북마크 ----------
    marks() { const out = []; this.pv.forEach((pv, i) => (pv.pg.marks || []).forEach(m => out.push({ ...m, pv, i }))); return out; }
    addMark(name) { const pv = this.cur(); if (!pv) return; const v = this.view(pv, 0), pg = pv.pg; (pg.marks = pg.marks || []).push({ id: S.uid(), name, x: r2(v[0] - (pg.ox || 0)), y: r2(v[1] - (pg.oy || 0)), z: r2(this.zoom) }); S.savePage(pg); }
    delMark(id) { for (const pv of this.pv) { const pg = pv.pg; if (pg.marks && pg.marks.some(m => m.id === id)) { pg.marks = pg.marks.filter(m => m.id !== id); S.savePage(pg); } } }
    goMark(m) { if (m.z && Math.abs(m.z - this.zoom) > 0.01) { this.zoom = m.z; this.layout(); N.app.upd(); } const pg = m.pv.pg; this.goTo(m.pv, m.x + 20 / this.z, m.y + 20 / this.z); }
    rq(pv) { if (!pv.vis || pv.raf) return; pv.raf = requestAnimationFrame(() => { pv.raf = 0; this.render(pv); }); }
    view(pv, grow) {        // 화면에 보이는 영역(페이지 표시 좌표). grow 만큼 여유를 둠
      const sr = this.sc.getBoundingClientRect(), pr = pv.el.getBoundingClientRect(), z = this.z, pg = pv.pg;
      const mx = sr.width * grow / z, my = sr.height * grow / z;
      const x0 = Math.max(0, (sr.left - pr.left) / z - mx), y0 = Math.max(0, (sr.top - pr.top) / z - my);
      const x1 = Math.min(pg.w, (sr.right - pr.left) / z + mx), y1 = Math.min(pg.h, (sr.bottom - pr.top) / z + my);
      return [x0, y0, x1, y1];
    }
    xf(pv, c) { const k = pv.k, R = pv.R, pg = pv.pg; c.setTransform(k, 0, 0, k, ((pg.ox || 0) - R[0]) * k, ((pg.oy || 0) - R[1]) * k); return c; }
    place(pv, cv) {
      const R = pv.R, pg = pv.pg, W = Math.round((R[2] - R[0]) * pv.k), H = Math.round((R[3] - R[1]) * pv.k);
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      const st = cv.style; st.left = R[0] / pg.w * 100 + '%'; st.top = R[1] / pg.h * 100 + '%'; st.width = (R[2] - R[0]) / pg.w * 100 + '%'; st.height = (R[3] - R[1]) / pg.h * 100 + '%';
    }
    render(pv) {
      const pg = pv.pg, dpr = window.devicePixelRatio || 1, R = this.view(pv, 0.25);
      if (R[2] - R[0] < 1 || R[3] - R[1] < 1) return;
      pv.R = R; pv.k = Math.min(this.z * dpr, Math.sqrt(MAXPX / ((R[2] - R[0]) * (R[3] - R[1]))));
      this.place(pv, pv.cv);
      const c = this.xf(pv, pv.ctx), ox = pg.ox || 0, oy = pg.oy || 0, a = R[0] - ox, b = R[1] - oy, c2 = R[2] - ox, d = R[3] - oy;
      I.paper(c, pg, a, b, c2, d);
      if (pg.bg && N.pdf.get) { const v = this.view(pv, 0), inView = v[2] > v[0] && v[3] > v[1]; const bm = N.pdf.get(pg.bg, inView ? Math.round(pg.w * pv.k) : 400, () => this.rq(pv)); if (bm) c.drawImage(bm, 0, 0, pg.w, pg.h); }
      for (const it of pg.items) {
        if (pv.skip && pv.skip.has(it.id)) continue;
        if (it.k === 't') continue;
        const q = bb(it); if (q[2] < a || q[0] > c2 || q[3] < b || q[1] > d) continue;
        if (it.k === 's') I.stroke(c, it);
        else { const bm = this.imgOf(it, pv, () => this.rq(pv)); if (bm) c.drawImage(bm, it.x, it.y, it.w, it.h); }
      }
      const A = this.act; if (A && A.pv === pv && A.type === 'draw' && A.live) I.stroke(c, A.cur);
      this.syncTexts(pv);
      if (this.sel && this.sel.pv === pv && !this.act) this.drawSel();
    }
    imgOf(it, pv, cb) { return it.pn ? N.pdf.get({ blob: it.blob, n: it.pn }, it.w * pv.k, cb) : N.images.get(it.blob, cb); }
    center(pv) {           // 지금 보이는 부분의 가운데(항목 좌표)
      const v = this.view(pv, 0), g = pv.pg; return [(v[0] + v[2]) / 2 - (g.ox || 0), (v[1] + v[3]) / 2 - (g.oy || 0)];
    }
    onScroll() {
      if (this.srq) return;
      this.srq = requestAnimationFrame(() => {
        this.srq = 0; this.stripCur();
        for (const pv of this.pv) { if (!pv.vis || !pv.R) continue; const v = this.view(pv, 0), R = pv.R; if (v[2] > v[0] && v[3] > v[1] && (v[0] < R[0] - .5 || v[1] < R[1] - .5 || v[2] > R[2] + .5 || v[3] > R[3] + .5)) this.render(pv); }
      });
    }
    attachOv(pv) {
      if (this.ov.parentNode !== pv.el) pv.el.appendChild(this.ov);
      this.place(pv, this.ov);
      this.octx.setTransform(1, 0, 0, 1, 0, 0); this.octx.clearRect(0, 0, this.ov.width, this.ov.height);
      return this.xf(pv, this.octx);
    }
    clearOv() { this.octx.setTransform(1, 0, 0, 1, 0, 0); this.octx.clearRect(0, 0, this.ov.width, this.ov.height); }

    // ---------- 타자 상자 ----------
    setMode() {
      const text = N.ui.mode === 'text'; this.el.classList.toggle('textmode', text);
      for (const pv of this.pv) for (const d of pv.txEls.values()) d.contentEditable = text ? EDITABLE : 'false';
      if (text) this.clearSel();
    }
    applyTx(d, it) { d.classList.toggle('sticky', !!it.st); if (it.st) { d.style.setProperty('--w', it.w); d.style.setProperty('--bg', it.bg); } d.style.setProperty('--x', it.x); d.style.setProperty('--y', it.y); d.style.setProperty('--fs', it.fs); d.style.color = it.c; }
    syncTexts(pv) {
      const seen = new Set();
      for (const it of pv.pg.items) {
        if (it.k !== 't') continue; seen.add(it.id);
        let d = pv.txEls.get(it.id);
        if (!d) {
          d = el('div', 'tx', pv.tx); pv.txEls.set(it.id, d); d.spellcheck = false;
          d.contentEditable = N.ui.mode === 'text' ? EDITABLE : 'false';
          d.addEventListener('input', () => { const cur = this.item(pv, it.id); if (!cur) return; cur.text = d.innerText.replace(/\n$/, ''); this.measure(d, cur); this.dirty(pv); });
          d.addEventListener('focus', () => { this.lastTx = { pv, id: it.id }; const cur = this.item(pv, it.id); if (cur && N.app && N.ui.text.s !== cur.fs) { N.ui.text.s = cur.fs; N.app.upd(); } });
          d.addEventListener('blur', () => {
            const cur = this.item(pv, it.id); if (!cur) return;
            if (!cur.text.trim() && !cur.st) { pv.pg.items = pv.pg.items.filter(x => x.id !== it.id); this.dirty(pv); this.syncTexts(pv); } else this.measure(d, cur);
          });
        }
        if (document.activeElement !== d && d.innerText !== it.text) d.textContent = it.text;
        this.applyTx(d, it);
        if (it.st) this.stickyBar(pv, it);
      }
      for (const [id, d] of pv.txEls) if (!seen.has(id)) { d.remove(); pv.txEls.delete(id); }
      if (pv.stEls) for (const [id, h] of pv.stEls) if (!seen.has(id)) { h.remove(); pv.stEls.delete(id); }
    }
    // 포스트잇 윗부분의 손잡이: 끌면 옮기고, × 를 누르면 지운다(필기·타자 어느 상태에서나)
    stickyBar(pv, it) {
      const M = pv.stEls || (pv.stEls = new Map()); let h = M.get(it.id);
      if (!h) {
        h = el('div', 'sth', pv.tx); M.set(it.id, h); h.title = '끌어서 옮기기';
        el('span', 'grip', h, '⋮⋮'); const x = el('button', 'stx', h, '×'); x.title = '포스트잇 지우기'; x.setAttribute('aria-label', '포스트잇 지우기');
        const id = it.id;
        x.addEventListener('pointerdown', e => e.stopPropagation());
        x.onclick = () => { const i = pv.pg.items.findIndex(q => q.id === id); if (i < 0) return; const cur = pv.pg.items[i]; pv.pg.items.splice(i, 1); this.clearSel(); this.commit(pv, { rm: [[i, cur]], add: [] }); this.render(pv); N.toast('포스트잇을 지웠습니다. 실행취소로 되살릴 수 있습니다.'); };
        h.addEventListener('pointerdown', e => {
          const i = pv.pg.items.findIndex(q => q.id === id); if (i < 0) return; e.preventDefault(); N.app.focus(this);
          const cur = pv.pg.items[i], old = { ...cur }, sx = e.clientX, sy = e.clientY; let moved = false;
          try { h.setPointerCapture(e.pointerId); } catch (_) { }
          this.clearSel(); h.classList.add('drag');
          const mv = ev => { if (ev.pointerId !== e.pointerId) return; moved = true; cur.x = r2(old.x + (ev.clientX - sx) / this.z); cur.y = r2(old.y + (ev.clientY - sy) / this.z); const d = pv.txEls.get(id); if (d) this.applyTx(d, cur); this.stickyBar(pv, cur); };
          const up = ev => {
            if (ev.pointerId !== e.pointerId) return; h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); h.classList.remove('drag');
            if (!moved) return; BB.delete(cur); this.commit(pv, { rm: [[i, old]], add: [cur] }); this.grow(pv, bb(cur));
          };
          h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
        });
      }
      const st = h.style; st.setProperty('--x', it.x); st.setProperty('--y', it.y); st.setProperty('--w', it.w); st.setProperty('--bg', it.bg);
    }
    setTxSize(fs) {         // 마지막으로 고르던 글상자(포스트잇 포함)의 글자 크기 바꾸기
      const t = this.lastTx; if (!t) return; const i = t.pv.pg.items.findIndex(q => q.id === t.id); if (i < 0) return;
      const cur = t.pv.pg.items[i]; if (cur.fs === fs) return; const old = { ...cur }; cur.fs = fs;
      const d = t.pv.txEls.get(t.id); if (d) { this.applyTx(d, cur); this.measure(d, cur); } BB.delete(cur);
      this.commit(t.pv, { rm: [[i, old]], add: [cur] });
    }
    item(pv, id) { return pv.pg.items.find(x => x.id === id); }
    measure(d, it) { if (d.offsetWidth) { it.bw = d.offsetWidth / this.z; it.bh = d.offsetHeight / this.z; } }
    newSticky() {           // 보이는 화면 가운데에 포스트잇을 붙이고 바로 입력
      const pv = this.cur(); if (!pv) return; const c = this.center(pv), w = 240;
      const it = { k: 't', st: 1, id: S.uid(), x: r2(c[0] - w / 2), y: r2(c[1] - w / 2), w, fs: 22, c: '#16181c', bg: N.ui.stickyBg || '#f6c400', text: '' };
      pv.pg.items.push(it); this.commit(pv, { rm: [], add: [it] }); N.app.setMode('text'); this.syncTexts(pv);
      const d = pv.txEls.get(it.id); setTimeout(() => d.focus(), 0);
    }
    newText(pv, x, y) {
      const it = { k: 't', id: S.uid(), x: r2(x), y: r2(y - N.ui.text.s * 0.7), fs: N.ui.text.s, c: N.ui.text.c, text: '' };
      pv.pg.items.push(it); this.syncTexts(pv);
      const d = pv.txEls.get(it.id); setTimeout(() => d.focus(), 0);
    }

    // ---------- 좌표·입력 ----------
    pageAt(cx, cy) { for (const pv of this.pv) { const r = pv.el.getBoundingClientRect(); if (cy >= r.top && cy <= r.bottom && cx >= r.left && cx <= r.right) return pv; } return null; }
    pt(e, r, pv) { const g = (pv || this.act && this.act.pv || { pg: {} }).pg; return [(e.clientX - r.left) / this.z - (g.ox || 0), (e.clientY - r.top) / this.z - (g.oy || 0)]; }
    press(e) { return e.pointerType === 'pen' ? (e.pressure > 0 ? e.pressure : 0.05) : 0.5; }
    btn(e) { return !!(N.penBtn || (e.buttons & 34) || e.button === 2 || e.button === 5); }

    down(e) {
      if (e.target.closest('.tx,.sth,.addpage,.selbar')) { N.app.focus(this); return; }
      N.app.focus(this); this.lastTx = null;
      if (e.pointerType === 'touch' && !(N.ui.finger && N.ui.mode === 'write')) return this.tDown(e);
      if (e.pointerType === 'mouse' && e.button === 1) return;
      if (this.act) return;
      const ae = document.activeElement; if (ae && ae.classList.contains('tx')) ae.blur();
      const pv = this.pageAt(e.clientX, e.clientY); if (!pv) return;
      e.preventDefault(); this.stopFling();
      const r = pv.el.getBoundingClientRect(), [x, y] = this.pt(e, r, pv);
      if (N.ui.mode === 'text') { this.newText(pv, x, y); return; }
      try { this.sc.setPointerCapture(e.pointerId); } catch (_) { }
      const tool = (N.ui.tool === 'eraser' || this.btn(e)) ? 'eraser' : N.ui.tool;
      const a = this.act = { id: e.pointerId, pv, type: tool };
      if (tool === 'lasso') {
        const s = this.sel;
        if (s && s.pv === pv) {
          const b = s.box, h = 18 / this.z;
          if (Math.abs(x - b[2]) < h && Math.abs(y - b[3]) < h) return this.selStart(a, 'scale', x, y);
          if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]) return this.selStart(a, 'move', x, y);
        }
        this.clearSel(); a.poly = [x, y]; this.attachOv(pv); return;
      }
      this.clearSel();
      if (tool === 'eraser') { this.eraseBegin(a); this.eraseAt(a, x, y); return; }
      const line = tool === 'line', pk = line ? N.ui.lastPen : tool === 'shape' ? 'pen' : tool, pen = N.ui.pens[pk];
      a.type = 'draw'; a.shape = tool === 'shape'; a.line = line; a.live = tool === 'pen' || tool === 'fnt';
      a.cur = { k: 's', id: S.uid(), tool: line ? (pk === 'hl' ? 'h' : 'p') : TOOLCODE[tool], c: pen.c, s: pen.s, pts: [x, y, line ? 0.5 : this.press(e)], ...(line ? { poly: 1 } : {}) };
      if (line) { I.stroke(this.attachOv(pv), a.cur); return; }
      a.ax = x; a.ay = y; this.holdArm(a);
      if (a.live) { const c = this.xf(pv, pv.ctx); I.style(c, a.cur); I.tail(c, a.cur); }
      else { I.stroke(this.attachOv(pv), a.cur); }
    }
    holdArm(a) { clearTimeout(a.hold); if (a.line) return; a.hold = setTimeout(() => this.snap(a), 650); }
    snap(a) {             // 펜을 멈추고 있으면 도형으로 보정
      if (this.act !== a || a.type !== 'draw' || a.cur.pts.length < 24) return;
      const r = I.recognize(a.cur); if (!r) return;
      a.cur = r; a.type = 'done'; this.clearOv(); a.pv.pg.items.push(r); this.commit(a.pv, { add: [r] }); this.render(a.pv);
    }
    move(e) {
      if (this.touches.has(e.pointerId)) return this.tMove(e);
      const a = this.act; if (!a || a.id !== e.pointerId) return;
      e.preventDefault();
      let evs = e.getCoalescedEvents ? e.getCoalescedEvents() : null; if (!evs || !evs.length) evs = [e];
      const pv = a.pv, r = pv.el.getBoundingClientRect();
      if (a.type === 'draw') {
        if (this.btn(e)) { clearTimeout(a.hold); this.clearOv(); this.render(pv); this.eraseBegin(a); }   // 쓰는 중 펜 버튼 → 지우개
        else {
          const s = a.cur, P = s.pts, c = pv.ctx;
          if (a.line) {     // 자: 시작점에서 지금 위치까지 곧은 선. 15도 단위에 가까우면 그 각도로 맞춤
            let [x, y] = this.pt(e, r); const dx = x - P[0], dy = y - P[1], len = Math.hypot(dx, dy), st = Math.PI / 12, an = Math.atan2(dy, dx), sn = Math.round(an / st) * st;
            if (Math.abs(an - sn) < 0.05) { x = P[0] + Math.cos(sn) * len; y = P[1] + Math.sin(sn) * len; }
            s.pts = [P[0], P[1], 0.5, x, y, 0.5]; I.stroke(this.attachOv(pv), s); return;
          }
          if (a.live) { this.xf(pv, c); I.style(c, s); }
          for (const ev of evs) {
            const [x, y] = this.pt(ev, r), n = P.length;
            if ((x - P[n - 3]) ** 2 + (y - P[n - 2]) ** 2 < 0.09) continue;
            const pr = P[n - 1] + (this.press(ev) - P[n - 1]) * 0.5;
            P.push(x, y, pr); if (a.live) I.seg(c, s, P.length / 3 - 1);
            if (Math.hypot(x - a.ax, y - a.ay) > 5) { a.ax = x; a.ay = y; this.holdArm(a); }
          }
          if (!a.live) I.stroke(this.attachOv(pv), s);
          return;
        }
      }
      if (a.type === 'eraser') { for (const ev of evs) { const [x, y] = this.pt(ev, r); this.eraseAt(a, x, y); } return; }
      const [x, y] = this.pt(e, r);
      if (a.type === 'lasso') {
        for (const ev of evs) { const q = this.pt(ev, r); a.poly.push(q[0], q[1]); }
        const c = this.attachOv(pv); c.strokeStyle = '#1f5fd6'; c.lineWidth = 1.5 / this.z; c.setLineDash([6 / this.z, 4 / this.z]);
        c.beginPath(); c.moveTo(a.poly[0], a.poly[1]); for (let i = 2; i < a.poly.length; i += 2) c.lineTo(a.poly[i], a.poly[i + 1]); c.stroke(); c.setLineDash([]);
      } else if (a.type === 'sel') this.selDrag(a, x, y);
    }
    up(e, cancel) {
      if (this.touches.has(e.pointerId)) return this.tUp(e, cancel);
      const a = this.act; if (!a || a.id !== e.pointerId) return;
      this.act = null; clearTimeout(a.hold);
      const pv = a.pv;
      if (a.type === 'draw') {
        let s = a.cur; for (let i = 0; i < s.pts.length; i++) s.pts[i] = r2(s.pts[i]);
        const c = this.xf(pv, pv.ctx);
        if (a.line && (s.pts.length < 6 || Math.hypot(s.pts[3] - s.pts[0], s.pts[4] - s.pts[1]) < 2)) { this.clearOv(); return; }
        if (a.shape) { const g = I.recognize(s); if (g) s = g; }
        if (a.live) { I.style(c, s); I.tail(c, s); } else { this.clearOv(); I.stroke(c, s); }
        pv.pg.items.push(s); this.commit(pv, { add: [s] }); this.grow(pv, bb(s));
      } else if (a.type === 'eraser') {
        this.clearOv();
        if (a.rm.length || a.add.size) this.commit(pv, { rm: a.rm, add: [...a.add] });
      } else if (a.type === 'lasso') {
        this.clearOv();
        let ids;
        const pb = I.bbox({ k: 's', pts: a.poly.flatMap((v, i) => i % 2 ? [v, 0] : [v]), s: 0 });
        if (pb[2] - pb[0] < 8 / this.z && pb[3] - pb[1] < 8 / this.z) {      // 톡 누르기: 그 자리의 항목 하나 선택
          const x = a.poly[0], y = a.poly[1], R = 10 / this.z, L = pv.pg.items;
          let hit = null; for (let i = L.length - 1; i >= 0 && !hit; i--) { const it = L[i]; if (it.k === 's' && I.hit(it, x, y, R)) hit = it; }
          for (let i = L.length - 1; i >= 0 && !hit; i--) { const it = L[i], q = bb(it); if (it.k !== 's' && x >= q[0] && x <= q[2] && y >= q[1] && y <= q[3]) hit = it; }
          ids = new Set(hit ? [hit.id] : []);
        } else ids = new Set(pv.pg.items.filter(it => I.inLasso(it, a.poly)).map(it => it.id));
        if (ids.size) this.select(pv, ids);
      } else if (a.type === 'sel') this.selEnd(a);
    }

    // ---------- 지우개 ----------
    eraseBegin(a) { a.type = 'eraser'; a.rm = []; a.add = new Set(); a.part = N.ui.eraser === 'part'; }
    eraseAt(a, x, y) {
      const pv = a.pv, items = pv.pg.items, R = 11 / this.z; let ch = false;
      const gone = (it, i) => { if (a.add.has(it)) a.add.delete(it); else a.rm.push([i, it]); ch = true; };
      for (let i = items.length - 1; i >= 0; i--) {
        const it = items[i]; if (it.k !== 's') continue;
        const b = bb(it); if (x < b[0] - R || x > b[2] + R || y < b[1] - R || y > b[3] + R) continue;
        if (a.part) { const ps = I.split(it, x, y, R); if (!ps) continue; items.splice(i, 1, ...ps); gone(it, i); ps.forEach(p => a.add.add(p)); }
        else if (I.hit(it, x, y, R)) { items.splice(i, 1); gone(it, i); }
      }
      if (ch) this.render(pv);
      const c = this.attachOv(pv); c.strokeStyle = '#8a93a3'; c.lineWidth = 1 / this.z; c.beginPath(); c.arc(x, y, R, 0, 7); c.stroke();
    }

    // ---------- 올가미 선택 ----------
    mkSelbar() {
      const bar = el('div', 'selbar');
      const b = (label, fn) => { const x = el('button', '', bar, label); x.onclick = fn; return x; };
      b('색 바꾸기', () => this.selColor()); b('복사', () => this.selCopy()); b('삭제', () => this.selDelete());
      this.ocrBtn = b('텍스트로 변환', () => this.selToText());
      return bar;
    }
    selItems() { const s = this.sel; return s ? s.pv.pg.items.filter(it => s.ids.has(it.id)) : []; }
    select(pv, ids) { this.sel = { pv, ids, box: I.union(pv.pg.items.filter(it => ids.has(it.id))) }; this.drawSel(); }
    clearSel() { if (!this.sel) return; this.sel = null; this.clearOv(); this.selbar.remove(); }
    drawSel(box) {
      const s = this.sel; if (!s) return; const b = box || s.box, c = this.attachOv(s.pv), z = this.z;
      c.strokeStyle = '#1f5fd6'; c.lineWidth = 1.5 / z; c.setLineDash([6 / z, 4 / z]); c.strokeRect(b[0], b[1], b[2] - b[0], b[3] - b[1]); c.setLineDash([]);
      c.fillStyle = '#1f5fd6'; c.fillRect(b[2] - 7 / z, b[3] - 7 / z, 14 / z, 14 / z);
      if (!box) {
        this.ocrBtn.hidden = !(N.native && N.native.recognize && this.selItems().some(i => i.k === 's'));
        s.pv.el.appendChild(this.selbar);
        const g = s.pv.pg, X = (b[0] + (g.ox || 0)) * z, Y0 = (b[1] + (g.oy || 0)) * z, Y1 = (b[3] + (g.oy || 0)) * z;
        this.selbar.style.left = Math.max(0, X) + 'px'; this.selbar.style.top = (Y0 > 56 ? Y0 - 52 : Y1 + 12) + 'px';
      }
    }
    selStart(a, kind, x, y) {
      const s = this.sel, items = s.pv.pg.items;
      a.type = 'sel'; a.kind = kind; a.x0 = x; a.y0 = y; a.moved = false;
      a.src = []; items.forEach((it, i) => { if (s.ids.has(it.id)) a.src.push([i, it]); });
      a.pv.skip = new Set(a.src.filter(([, it]) => it.k !== 't').map(([, it]) => it.id));
      this.selbar.remove(); this.render(a.pv); this.selDrag(a, x, y);
    }
    selDrag(a, x, y) {
      const s = this.sel, b = s.box; let f = 1, dx = 0, dy = 0;
      if (a.kind === 'move') { dx = x - a.x0; dy = y - a.y0; }
      else f = Math.max(0.1, Math.max((x - b[0]) / (b[2] - b[0] || 1), (y - b[1]) / (b[3] - b[1] || 1)));
      if (Math.abs(dx) + Math.abs(dy) > 0.5 || f !== 1) a.moved = true;
      a.out = a.src.map(([, it]) => I.xform(it, b[0], b[1], f, dx, dy));
      const nb = [b[0] + dx, b[1] + dy, b[0] + (b[2] - b[0]) * f + dx, b[1] + (b[3] - b[1]) * f + dy];
      this.drawSel(nb); const c = this.octx;
      for (const it of a.out) {
        if (it.k === 's') I.stroke(c, it);
        else if (it.k === 'i') { const bm = this.imgOf(it, a.pv); if (bm) c.drawImage(bm, it.x, it.y, it.w, it.h); }
        else { const d = a.pv.txEls.get(it.id); if (d) this.applyTx(d, it); }
      }
    }
    selEnd(a) {
      const pv = a.pv, items = pv.pg.items; pv.skip = null;
      if (a.moved && a.out) {
        a.src.forEach(([i], n) => { items[i] = a.out[n]; });
        this.commit(pv, { rm: a.src, add: a.out, at: a.src.map(x => x[0]) });
        this.sel.box = I.union(a.out); this.grow(pv, this.sel.box);
      }
      this.render(pv);
    }
    replaceSel(fn) {        // 선택 항목을 바꾼 사본으로 교체
      const s = this.sel; if (!s) return; const items = s.pv.pg.items, rm = [], add = [], at = [];
      items.forEach((it, i) => { if (s.ids.has(it.id)) { const n = fn(it); rm.push([i, it]); if (n) { add.push(n); at.push(i); } } });
      s.pv.pg.items = items.map(it => s.ids.has(it.id) ? add[rm.findIndex(r => r[1] === it)] : it).filter(Boolean);
      return { rm, add, at };
    }
    selColor() { const c = (N.ui.pens[N.ui.lastPen] || N.ui.pens.pen).c, pv = this.sel.pv; this.commit(pv, this.replaceSel(it => it.k === 'i' ? { ...it } : it.st ? { ...it, bg: c } : { ...it, c })); if (this.selItems().some(i => i.st)) { N.ui.stickyBg = c; N.saveUi(); } this.render(pv); }
    selCopy() { N.clip = JSON.parse(JSON.stringify(this.selItems())); N.toast('복사했습니다. 붙여넣을 페이지에서 ⋯ 메뉴의 붙여넣기를 누르세요.'); }
    selDelete() {
      const s = this.sel; if (!s) return; const pv = s.pv, rm = [];
      pv.pg.items.forEach((it, i) => { if (s.ids.has(it.id)) rm.push([i, it]); });
      pv.pg.items = pv.pg.items.filter(it => !s.ids.has(it.id));
      this.clearSel(); this.commit(pv, { rm, add: [] }); this.render(pv);
    }
    async selToText() {
      const s = this.sel; if (!s || !N.native || !N.native.recognize) return;
      const strokes = this.selItems().filter(i => i.k === 's'), b = I.union(strokes), pv = s.pv;
      let text; try { text = await N.native.recognize(strokes); } catch (e) { N.toast('변환하지 못했습니다: ' + (e.message || e)); return; }
      if (!text) { N.toast('알아볼 글자가 없습니다.'); return; }
      const ids = new Set(strokes.map(i => i.id)), rm = []; pv.pg.items.forEach((it, i) => { if (ids.has(it.id)) rm.push([i, it]); });
      const lines = text.split('\n').length, fs = Math.max(14, Math.min(60, r2((b[3] - b[1]) / lines / 1.4)));
      const t = { k: 't', id: S.uid(), x: r2(b[0]), y: r2(b[1]), fs, c: strokes[0].c, text };
      pv.pg.items = pv.pg.items.filter(it => !ids.has(it.id)); pv.pg.items.push(t);
      this.clearSel(); this.commit(pv, { rm, add: [t] }); this.render(pv);
    }
    paste() {
      if (!N.clip || !N.clip.length) { N.toast('복사한 것이 없습니다.'); return; }
      const pv = this.cur(); if (!pv) return;
      const b = I.union(N.clip), r = pv.el.getBoundingClientRect(), sr = this.sc.getBoundingClientRect();
      const cx = (Math.max(r.left, sr.left) + Math.min(r.right, sr.right)) / 2, cy = (Math.max(r.top, sr.top) + Math.min(r.bottom, sr.bottom)) / 2;
      const dx = (cx - r.left) / this.z - (pv.pg.ox || 0) - (b[0] + b[2]) / 2, dy = (cy - r.top) / this.z - (pv.pg.oy || 0) - (b[1] + b[3]) / 2;
      const add = N.clip.map(it => ({ ...I.xform(it, 0, 0, 1, dx, dy), id: S.uid() }));
      pv.pg.items.push(...add); this.commit(pv, { rm: [], add }); N.app.setTool('lasso'); this.render(pv); this.select(pv, new Set(add.map(i => i.id)));
    }

    // ---------- 실행취소 ----------
    commit(pv, u) { u.pid = pv.pg.id; u.rm = u.rm || []; this.undoS.push(u); if (this.undoS.length > 300) this.undoS.shift(); this.redoS = []; this.dirty(pv); N.app.upd(); }
    dirty(pv) { this.stripStale(pv); S.savePage(pv.pg); clearTimeout(this.tt); this.tt = setTimeout(() => this.thumb(), 2500); }
    swap(u, out, back) {
      const pv = this.pv.find(p => p.pg.id === u.pid); if (!pv) return; this.clearSel();
      const ids = new Set(out.map(i => i.id)); let items = pv.pg.items.filter(i => !ids.has(i.id));
      back.slice().sort((a, b) => a[0] - b[0]).forEach(([i, it]) => items.splice(Math.min(i, items.length), 0, it));
      pv.pg.items = items; this.dirty(pv); this.render(pv); pv.el.scrollIntoView({ block: 'nearest' });
    }
    undo() { const u = this.undoS.pop(); if (!u) return; this.swap(u, u.add, u.rm); this.redoS.push(u); N.app.upd(); }
    redo() { const u = this.redoS.pop(); if (!u) return; this.swap(u, u.rm.map(r => r[1]), u.add.map((it, n) => [u.at ? u.at[n] : 1e9, it])); this.undoS.push(u); N.app.upd(); }

    // ---------- 손가락: 이동·확대 ----------
    tDown(e) {
      this.stopFling(); const T = this.touches;
      T.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: e.timeStamp });
      try { this.sc.setPointerCapture(e.pointerId); } catch (_) { }
      this.vx = this.vy = 0; this.tapOk = T.size === 1;
      if (T.size === 2) { const [a, b] = [...T.values()]; this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: this.zoom }; this.tap2 = e.timeStamp; }
      if (T.size > 2) this.tap2 = 0;
    }
    tMove(e) {
      const T = this.touches, t = T.get(e.pointerId), dx = e.clientX - t.x, dy = e.clientY - t.y;
      const dt = Math.max(1, e.timeStamp - (t.lt || t.t)); t.lt = e.timeStamp; t.x = e.clientX; t.y = e.clientY;
      if (Math.hypot(t.x - t.sx, t.y - t.sy) > 10) { this.tapOk = false; this.tap2 = 0; }
      if (T.size === 1) {
        this.sc.scrollLeft -= dx; this.sc.scrollTop -= dy;
        this.vx = this.vx * 0.6 + (dx / dt) * 0.4; this.vy = this.vy * 0.6 + (dy / dt) * 0.4;
      } else if (T.size === 2 && this.pinch) {
        const [a, b] = [...T.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
        this.sc.scrollLeft -= dx / 2; this.sc.scrollTop -= dy / 2;
        this.setZoom(this.pinch.z * d / this.pinch.d, (a.x + b.x) / 2, (a.y + b.y) / 2);
      }
    }
    tUp(e, cancel) {
      const T = this.touches, t = T.get(e.pointerId), n = T.size; T.delete(e.pointerId);
      if (n === 2) { this.pinch = null; if (this.tap2 && !cancel && e.timeStamp - this.tap2 < 350) this.undo(); this.tap2 = 0; this.tapOk = false; return; }   // 두 손가락 톡 = 실행취소
      if (cancel) return;
      if (this.tapOk && e.timeStamp - t.t < 300) {
        if (N.ui.mode === 'text') { const pv = this.pageAt(e.clientX, e.clientY); if (pv) { const [x, y] = this.pt(e, pv.el.getBoundingClientRect(), pv); this.newText(pv, x, y); } }
        else if (this.sel) this.clearSel();
        return;
      }
      if (e.timeStamp - (t.lt || 0) < 60 && Math.hypot(this.vx, this.vy) > 0.25) this.fling();
    }
    fling() {
      let last = performance.now();
      const step = now => {
        const dt = Math.min(40, now - last); last = now;
        this.sc.scrollLeft -= this.vx * dt; this.sc.scrollTop -= this.vy * dt;
        const k = Math.pow(0.996, dt); this.vx *= k; this.vy *= k;
        this.fl = Math.hypot(this.vx, this.vy) > 0.03 ? requestAnimationFrame(step) : 0;
      };
      this.fl = requestAnimationFrame(step);
    }
    stopFling() { if (this.fl) cancelAnimationFrame(this.fl); this.fl = 0; }
    setZoom(nz, cx, cy) {
      nz = Math.max(this.board ? 0.15 : 0.5, Math.min(4, nz)); if (Math.abs(nz - this.zoom) < 0.001) return;
      const sr = this.sc.getBoundingClientRect(); if (cx == null) { cx = sr.left + sr.width / 2; cy = sr.top + sr.height / 2; }
      const pv = this.pageAt(cx, cy) || this.cur(); if (!pv) return;
      const r = pv.el.getBoundingClientRect(), px = (cx - r.left) / this.z, py = (cy - r.top) / this.z;
      this.zoom = nz; this.homed = true; this.layout();
      const q = pv.el.getBoundingClientRect();
      this.sc.scrollLeft += q.left + px * this.z - cx; this.sc.scrollTop += q.top + py * this.z - cy;
      N.app.upd();
    }

    // ---------- 페이지 ----------
    curIdx() { const sr = this.sc.getBoundingClientRect(), mid = sr.top + sr.height / 2; const i = this.pv.findIndex(pv => pv.el.getBoundingClientRect().bottom > mid); return i < 0 ? this.pv.length - 1 : i; }
    cur() { return this.pv[this.curIdx()]; }
    goto(i) { const pv = this.pv[Math.max(0, Math.min(this.pv.length - 1, i))]; if (pv) this.sc.scrollTop = pv.el.offsetTop - 8; }
    addPage(at) {
      const ref = this.pages[Math.max(0, at - 1)], pg = S.blankPage(this.id, ref && !ref.bg ? ref.paper : this.node.paper);
      S.addPage(this.id, pg, at); this.pages.splice(at, 0, pg); this.build(); this.goto(at); N.app.upd();
    }
    delPage(i) {
      const pg = this.pages[i]; if (!pg) return;
      if (this.pages.length === 1) { pg.items = []; delete pg.bg; S.savePage(pg); }
      else { S.dropPage(this.id, pg.id); this.pages.splice(i, 1); }
      this.undoS = this.undoS.filter(u => u.pid !== pg.id); this.redoS = this.redoS.filter(u => u.pid !== pg.id);
      this.build(); this.goto(Math.min(i, this.pages.length - 1)); N.app.upd(); this.dirtyThumb();
    }
    movePage(i, d) {
      const j = i + d, n = this.node; if (j < 0 || j >= this.pages.length) return;
      [this.pages[i], this.pages[j]] = [this.pages[j], this.pages[i]]; n.pages = this.pages.map(p => p.id); S.saveNode(n);
      this.build(); this.goto(j); N.app.upd(); this.dirtyThumb();
    }
    setPaper(paper, all) {
      const list = all ? this.pv : [this.cur()];
      for (const pv of list) { if (pv.pg.bg) continue; pv.pg.paper = paper; S.savePage(pv.pg); if (pv.vis) this.render(pv); }
      if (all) { this.node.paper = paper; S.saveNode(this.node); }
      this.dirtyThumb();
    }
    dirtyThumb() { clearTimeout(this.tt); this.tt = setTimeout(() => this.thumb(), 800); }
    async insertImage(file) {
      let bm; try { bm = await createImageBitmap(file); } catch (e) { N.toast('이미지를 열 수 없습니다.'); return; }
      const k = Math.min(1, 1600 / Math.max(bm.width, bm.height)), cv = document.createElement('canvas');
      cv.width = Math.round(bm.width * k); cv.height = Math.round(bm.height * k); cv.getContext('2d').drawImage(bm, 0, 0, cv.width, cv.height);
      const png = /png|gif|webp/.test(file.type);
      const blob = await new Promise(r => cv.toBlob(r, png ? 'image/png' : 'image/jpeg', 0.85));
      const id = await S.putBlob(blob), pv = this.cur(); if (!pv) return;
      const w = Math.min(600, cv.width), h = w * cv.height / cv.width, r = pv.el.getBoundingClientRect(), sr = this.sc.getBoundingClientRect();
      const g = pv.pg, cy = ((Math.max(r.top, sr.top) + Math.min(r.bottom, sr.bottom)) / 2 - r.top) / this.z - (g.oy || 0);
      const cx = g.board ? ((Math.max(r.left, sr.left) + Math.min(r.right, sr.right)) / 2 - r.left) / this.z - g.ox : g.w / 2;
      const it = { k: 'i', id: S.uid(), x: r2(cx - w / 2), y: r2(g.board ? cy - h / 2 : Math.max(10, cy - h / 2)), w: r2(w), h: r2(h), blob: id };
      await N.images.load(id);
      pv.pg.items.unshift(it); this.commit(pv, { rm: [], add: [it], at: [0] }); N.app.setTool('lasso'); this.render(pv); this.select(pv, new Set([it.id]));
    }

    async remoteUpdate() {  // 다른 기기에서 바뀐 내용 반영
      if (this.act) { clearTimeout(this.ru); this.ru = setTimeout(() => this.remoteUpdate(), 600); return; }
      const pages = await S.pages(this.id);
      if (pages.length !== this.pages.length || pages.some((p, i) => p !== this.pages[i])) { const x = this.sc.scrollLeft, y = this.sc.scrollTop; this.pages = pages; this.build(); this.sc.scrollLeft = x; this.sc.scrollTop = y; }
      else { this.layout(); for (const pv of this.pv) if (pv.vis) this.render(pv); }
      this.dirtyThumb(); N.app.upd();
    }
    // ---------- 미리보기·내보내기용 전체 그리기 ----------
    async drawFull(c, pg, pxW, box) {      // c 는 이미 항목 좌표계로 맞춰져 있어야 함
      box ? I.paper(c, pg, box[0], box[1], box[2], box[3]) : I.paper(c, pg, 0, 0, pg.w, pg.h);
      if (pg.bg && N.pdf.load) { const bm = await N.pdf.load(pg.bg, pxW); if (bm) c.drawImage(bm, 0, 0, pg.w, pg.h); }
      for (const it of pg.items) {
        if (it.k === 's') I.stroke(c, it);
        else if (it.k === 'i') { const bm = it.pn ? await N.pdf.load({ blob: it.blob, n: it.pn }, 1600) : await N.images.load(it.blob); if (bm) c.drawImage(bm, it.x, it.y, it.w, it.h); }
        else I.text(c, it, pg.board ? it.x + (it.bw || 600) + 12 : pg.w);
      }
    }
    area(pg) {             // 내보내기·미리보기에 담을 영역(항목 좌표)
      if (!pg.board) return [0, 0, pg.w, pg.h];
      if (!pg.items.length) return [0, 0, 1000, 700];
      const b = I.union(pg.items); return [b[0] - 40, b[1] - 40, b[2] + 40, b[3] + 40];
    }
    async thumb() {
      const pg = this.pages[0]; if (!pg) return;
      let b = this.area(pg); if (pg.board) { const w = Math.max(b[2] - b[0], 600), h = Math.max(b[3] - b[1], 660); b = [b[0], b[1], b[0] + Math.max(w, h / 1.1), b[1] + Math.max(h, w * 1.1)]; }
      const cv = document.createElement('canvas'), k = 260 / (b[2] - b[0]); cv.width = 260; cv.height = Math.round((b[3] - b[1]) * k);
      const c = cv.getContext('2d'); c.setTransform(k, 0, 0, k, -b[0] * k, -b[1] * k);
      try { await this.drawFull(c, pg, 260, b); const v = cv.toDataURL('image/jpeg', 0.7); N.thumbs.set(this.id, v); N.db.put('kv', { id: 'th:' + this.id, v }); S.emit('thumb'); } catch (e) { console.error(e); }
    }
  };
})();
