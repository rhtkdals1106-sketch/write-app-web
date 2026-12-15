// PDF: 필요할 때만 pdf.js 를 불러와 표시. 문서로 열기, 화이트보드에 올리기, PDF 내보내기
(() => {
  const S = N.store, I = N.ink;
  let libP = null; const docs = new Map(), cache = new Map();
  const lib = () => libP || (libP = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'vendor/pdf.min.js';
    s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js'; res(window.pdfjsLib); };
    s.onerror = () => { libP = null; rej(new Error('PDF 표시 모듈을 불러오지 못했습니다.')); };
    document.head.appendChild(s);
  }));
  const doc = id => { if (!docs.has(id)) docs.set(id, (async () => { const L = await lib(), b = await S.getBlob(id); if (!b) throw new Error('PDF 원본이 이 기기에 없습니다.'); return L.getDocument({ data: await b.arrayBuffer(), cMapUrl: 'vendor/cmaps/', cMapPacked: true }).promise; })().catch(e => { docs.delete(id); throw e; })); return docs.get(id); };
  const key = bg => bg.blob + ':' + bg.n;
  // 쪽 그림 보관: lo = 빨리 보여 줄 낮은 해상도(기기에도 저장), hi = 선명한 것(최근 6쪽만)
  const LO = 560, now = () => performance.now();
  const jobs = new Map(); let running = false, warned = 0;
  function trim() {
    const es = [...cache.values()].sort((a, b) => b.t - a.t); let hi = 0, lo = 0;
    for (const e of es) { if (e.hi && ++hi > 6) { e.hi = null; e.w = 0; } if (e.lo && ++lo > 80) e.lo = null; }
  }
  const ent = k => { let e = cache.get(k); if (!e) { e = { lo: null, hi: null, w: 0, t: now() }; cache.set(k, e); } return e; };
  let curHi = null;        // 지금 그리는 선명한 그림(빠른 그림 요청이 오면 멈추고 양보)
  const NP = () => N.native && N.native.pdf;     // 안드로이드 앱이면 자체 엔진(빠름), 실패하면 아래 pdf.js 로
  const bad = new Set();
  async function draw(bg, pxW, hi) {
    if (NP() && !bad.has(bg.blob)) { try { return await NP().page(bg.blob, bg.n, pxW); } catch (e) { if (e.missing) throw e; console.warn(e); bad.add(bg.blob); } }     // 없는 쪽(404)은 그냥 실패, 그 밖의 오류면 이 문서는 pdf.js 로
    const d = await doc(bg.blob), pg = await d.getPage(bg.n), v0 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: pxW / v0.width });
    const cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
    const task = pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }); if (hi) curHi = task;
    try { await task.promise; } finally { if (curHi === task) curHi = null; }
    return cv;
  }
  // 단계 1: 보이는 쪽의 빠른 그림, 2: 보이는 쪽의 선명한 그림, 3: 앞뒤 쪽 미리 그리기
  function want(bg, stage, pxW, cb) {
    const k = key(bg) + '|' + stage; let j = jobs.get(k);
    if (!j) { j = { bg, stage, pxW, cbs: [], t: 0 }; jobs.set(k, j); }
    if (!j.t0) j.t0 = now(); if (stage === 1 && curHi) { try { curHi.cancel(); } catch (e) { } }
    if (stage === 2) { const hs = [...jobs].filter(x => x[1].stage === 2); if (hs.length > 3) { hs.sort((a, b) => a[1].t - b[1].t); if (hs[0][0] !== k) jobs.delete(hs[0][0]); } }   // 선명한 그림은 최근 요청 3쪽까지만
    j.pxW = Math.max(j.pxW, pxW); j.t = now(); if (cb) { if (j.cbs.length > 3) j.cbs.shift(); j.cbs.push(cb); }
    pump();
  }
  async function pump() {
    if (running) return; running = true;
    try {
      while (jobs.size) {
        let best = null, bk = null;
        for (const [k, j] of jobs) if (!best || j.stage < best.stage || (j.stage === best.stage && j.t > best.t)) { best = j; bk = k; }
        if (best.stage === 2) {
          const wait = 250 - (now() - best.t0); if (wait > 0) { await new Promise(r => setTimeout(r, wait)); continue; }   // 넘기는 중에는 선명한 그림을 미룸
        }
        jobs.delete(bk);
        try { await work(best); best.cbs.forEach(f => { try { f(); } catch (e) { } }); }
        catch (e) { if (e && e.name === 'RenderingCancelledException') { best.t0 = now(); jobs.set(bk, best); } else if (best.stage !== 3) { ent(key(best.bg)).failed = true; console.warn(e); if (now() - warned > 5000) { warned = now(); N.toast(e.message || 'PDF를 표시하지 못했습니다.'); } } }
        await new Promise(r => setTimeout(r, 0));                         // 필기 입력이 끼어들 틈
      }
    } finally { running = false; }
  }
  async function work(j) {
    const k = key(j.bg), e = ent(k);
    if (j.stage === 2) { if (e.hi && e.w >= j.pxW * 0.8) return; const cv = await draw(j.bg, j.pxW, true); e.hi = cv; e.w = cv.width; e.t = now(); trim(); return; }
    if (!e.lo && !e.hi) {
      let bm = null;
      try { const rec = await N.db.get('kv', 'pp:' + k); if (rec && rec.v) bm = await createImageBitmap(rec.v); } catch (err) { }
      if (!bm) { bm = await draw(j.bg, LO); const sv = b => { if (b) N.db.put('kv', { id: 'pp:' + k, v: b }); }; if (bm.toBlob) bm.toBlob(sv, 'image/jpeg', 0.8); else if (bm._b) sv(bm._b); }
      e.lo = bm; if (j.stage === 1) e.t = now(); trim();
    }
    if (j.stage === 1) for (const n of [j.bg.n + 1, j.bg.n + 2, j.bg.n - 1, j.bg.n + 3, j.bg.n + 4]) { if (n < 1) continue; const nb = { blob: j.bg.blob, n }, ne = cache.get(key(nb)); if (!(ne && (ne.lo || ne.hi || ne.failed))) want(nb, 3, LO); }
  }
  const P = N.pdf = {
    // 그려 둔 것이 있으면 바로 돌려주고(낮은 해상도라도), 모자라면 뒤에서 그린 뒤 cb 호출
    get(bg, pxW, cb) {
      pxW = Math.min(2400, Math.max(200, Math.round(pxW))); const e = cache.get(key(bg));
      if (e) { e.t = now(); if (e.failed) return null; }
      if (!e || !(e.lo || e.hi)) want(bg, 1, LO, cb);
      if (pxW > LO * 1.25 && !(e && e.hi && e.w >= pxW * 0.8)) want(bg, 2, pxW, cb);
      return e ? (e.hi || e.lo) : null;
    },
    // 내보내기·미리보기용: 지정한 해상도로 그려서 돌려줌
    async load(bg, pxW) {
      pxW = Math.min(2400, Math.max(200, Math.round(pxW))); const e = ent(key(bg));
      if (e.hi && e.w >= pxW * 0.8) return e.hi;
      if (pxW <= LO * 1.25) { if (!e.lo) await work({ bg, stage: 3, pxW: LO }); return e.lo || e.hi; }
      const cv = await draw(bg, pxW); e.hi = cv; e.w = cv.width; e.t = now(); trim(); return cv;
    },
    async sizes(blobId) {
      if (NP() && !bad.has(blobId)) { try { return await NP().sizes(blobId); } catch (e) { console.warn(e); bad.add(blobId); } }
      const d = await doc(blobId); return Promise.all(Array.from({ length: d.numPages }, (_, i) => d.getPage(i + 1).then(p => { const v = p.getViewport({ scale: 1 }); return [v.width, v.height]; }))); },
    async store(file) {      // 기기에 저장하면서 동시에 해석 시작
      const id = S.uid();
      if (NP()) { try { await Promise.all([S.putBlob(file, 'application/pdf', id), NP().push(id, file)]); return id; } catch (e) { console.warn(e); bad.add(id); await S.putBlob(file, 'application/pdf', id); return id; } }
      const buf = await file.arrayBuffer();
      docs.set(id, lib().then(L => L.getDocument({ data: buf, cMapUrl: 'vendor/cmaps/', cMapPacked: true }).promise).catch(e => { docs.delete(id); throw e; }));
      const saved = S.putBlob(file, 'application/pdf', id); await Promise.all([docs.get(id), saved]); return id;
    },
    // PDF 를 문서형 노트로 가져오기: 원본은 그대로 두고 쪽마다 배경으로만 참조
    async import(file, folder) {
      N.toast('PDF를 여는 중입니다…');
      try {
        const id = await P.store(file), sz = await P.sizes(id);
        const pages = sz.map(([w, h], i) => ({ ...S.blankPage(null, 'blank', 1000, Math.round(1000 * h / w)), bg: { blob: id, n: i + 1 } }));
        const n = await S.newNote(folder, file.name.replace(/\.pdf$/i, ''), { pages, pdf: id, paper: 'line' });
        N.app.open(n.id);
      } catch (e) { console.error(e); N.toast('PDF를 열 수 없습니다: ' + (e.message || e)); }
    },
    // PDF 쪽들을 화이트보드(또는 지금 페이지)에 그림처럼 올리기
    async toBoard(ed, file) {
      N.toast('PDF를 올리는 중입니다…');
      try {
        const id = await P.store(file), sz = await P.sizes(id), pv = ed.cur(), c = ed.center(pv);
        const W = 640; let y = c[1] - 200; const add = [];
        for (let i = 0; i < sz.length; i++) { const h = Math.round(W * sz[i][1] / sz[i][0]); add.push({ k: 'i', id: S.uid(), x: Math.round(c[0] - W / 2), y, w: W, h, blob: id, pn: i + 1 }); y += h + 30; }
        pv.pg.items.unshift(...add); ed.commit(pv, { rm: [], add, at: add.map((_, i) => i) }); ed.grow(pv, I.union(add));
        N.app.setTool('lasso'); ed.render(pv); ed.select(pv, new Set(add.map(a => a.id)));
        N.toast(`${sz.length}쪽을 올렸습니다. 올가미 상태에서 끌어 옮기거나 모서리로 크기를 바꾸세요.`);
      } catch (e) { console.error(e); N.toast('PDF를 올릴 수 없습니다: ' + (e.message || e)); }
    },
    // 내보내기: 쪽마다 그림으로 만들어 PDF 로 묶음 (라이브러리 없이 직접 작성)
    async export(ed, box) {
      N.toast('PDF를 만드는 중입니다…');
      try {
        const shots = [];
        for (const pg of ed.pages) {
          const b = box && ed.sel && ed.sel.pv.pg === pg ? box : box ? null : ed.area(pg); if (!b) continue;
          const w = b[2] - b[0], h = b[3] - b[1], k = Math.min(2.2, 3200 / Math.max(w, h)), cv = document.createElement('canvas');
          cv.width = Math.round(w * k); cv.height = Math.round(h * k);
          const c = cv.getContext('2d'); c.setTransform(k, 0, 0, k, -b[0] * k, -b[1] * k);
          await ed.drawFull(c, pg, Math.round(pg.w * k), b);
          const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.88));
          shots.push({ jpg: new Uint8Array(await blob.arrayBuffer()), pw: cv.width, ph: cv.height, w: 595, h: Math.round(595 * h / w) });
        }
        await N.saveFile(P.build(shots), ed.node.name + '.pdf');
      } catch (e) { console.error(e); N.toast('PDF로 내보내지 못했습니다: ' + (e.message || e)); }
    },
    build(shots) {
      const enc = new TextEncoder(), parts = [], offs = []; let len = 0;
      const put = d => { const u = typeof d === 'string' ? enc.encode(d) : d; parts.push(u); len += u.length; };
      const obj = (n, body) => { offs[n] = len; put(`${n} 0 obj\n`); body(); put('\nendobj\n'); };
      put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
      const n = shots.length, kids = shots.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
      obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
      obj(2, () => put(`<< /Type /Pages /Count ${n} /Kids [${kids}] >>`));
      shots.forEach((s, i) => {
        const a = 3 + i * 3, content = `q ${s.w} 0 0 ${s.h} 0 0 cm /Im0 Do Q`;
        obj(a, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${s.w} ${s.h}] /Resources << /XObject << /Im0 ${a + 2} 0 R >> >> /Contents ${a + 1} 0 R >>`));
        obj(a + 1, () => put(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
        obj(a + 2, () => { put(`<< /Type /XObject /Subtype /Image /Width ${s.pw} /Height ${s.ph} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${s.jpg.length} >>\nstream\n`); put(s.jpg); put('\nendstream'); });
      });
      const xref = len, cnt = 3 + n * 3;
      put(`xref\n0 ${cnt}\n0000000000 65535 f \n` + Array.from({ length: cnt - 1 }, (_, i) => String(offs[i + 1]).padStart(10, '0') + ' 00000 n \n').join(''));
      put(`trailer\n<< /Size ${cnt} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
      return new Blob(parts, { type: 'application/pdf' });
    },
  };
  // 파일 저장: 안드로이드 앱 → Claude 페이지 기능 → 일반 브라우저 순
  N.saveFile = async (blob, name) => {
    if (N.native && N.native.saveFile) return N.native.saveFile(blob, name);
    try { const d = window.claude && await Promise.race([window.claude.use('downloads'), new Promise(r => setTimeout(() => r(null), 4000))]); if (d) { await d.save({ filename: name, data: blob }); return; } } catch (e) { console.warn(e); }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  };
})();
