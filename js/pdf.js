// PDF: 필요할 때만 pdf.js 를 불러와 표시. 문서로 열기, 화이트보드에 올리기, PDF 내보내기
(() => {
  const S = N.store, I = N.ink;
  let libP = null; const docs = new Map(), cache = new Map(); let chain = Promise.resolve();
  const lib = () => libP || (libP = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'vendor/pdf.min.js';
    s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js'; res(window.pdfjsLib); };
    s.onerror = () => { libP = null; rej(new Error('PDF 표시 모듈을 불러오지 못했습니다.')); };
    document.head.appendChild(s);
  }));
  const doc = id => { if (!docs.has(id)) docs.set(id, (async () => { const L = await lib(), b = await S.getBlob(id); if (!b) throw new Error('PDF 원본이 이 기기에 없습니다.'); return L.getDocument({ data: await b.arrayBuffer(), cMapUrl: 'vendor/cmaps/', cMapPacked: true }).promise; })().catch(e => { docs.delete(id); throw e; })); return docs.get(id); };
  const key = bg => bg.blob + ':' + bg.n;
  function trim() { if (cache.size <= 10) return; const old = [...cache.entries()].sort((a, b) => a[1].t - b[1].t); while (cache.size > 10) cache.delete(old.shift()[0]); }
  const P = N.pdf = {
    // 캐시에 있으면 바로 돌려주고, 없거나 해상도가 모자라면 뒤에서 그린 뒤 cb 호출
    get(bg, pxW, cb) {
      pxW = Math.min(3000, Math.max(200, Math.round(pxW))); const k = key(bg), e = cache.get(k);
      if (e) e.t = performance.now();
      if ((!e || (e.w < pxW * 0.8 && !e.busy)) && !(e && e.failed)) {
        const ent = e || { w: 0, cv: null }; ent.busy = true; ent.t = performance.now(); cache.set(k, ent);
        P.load(bg, pxW).then(() => cb && cb(), err => { ent.failed = true; ent.busy = false; console.warn(err); N.toast(err.message || 'PDF를 표시하지 못했습니다.'); });
      }
      return e && e.cv;
    },
    load(bg, pxW) {
      pxW = Math.min(3000, Math.max(200, Math.round(pxW))); const k = key(bg);
      const job = chain.then(async () => {
        const e = cache.get(k); if (e && e.cv && e.w >= pxW * 0.8) { e.busy = false; return e.cv; }
        const d = await doc(bg.blob), pg = await d.getPage(bg.n), v0 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: pxW / v0.width });
        const cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
        await pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
        cache.set(k, { cv, w: cv.width, t: performance.now(), busy: false }); trim(); return cv;
      });
      chain = job.catch(() => { }); return job;
    },
    async sizes(blobId) { const d = await doc(blobId), out = []; for (let i = 1; i <= d.numPages; i++) { const v = (await d.getPage(i)).getViewport({ scale: 1 }); out.push([v.width, v.height]); } return out; },
    // PDF 를 문서형 노트로 가져오기: 원본은 그대로 두고 쪽마다 배경으로만 참조
    async import(file, folder) {
      N.toast('PDF를 여는 중입니다…');
      try {
        const id = await S.putBlob(file, 'application/pdf'), sz = await P.sizes(id);
        const pages = sz.map(([w, h], i) => ({ ...S.blankPage(null, 'blank', 1000, Math.round(1000 * h / w)), bg: { blob: id, n: i + 1 } }));
        const n = await S.newNote(folder, file.name.replace(/\.pdf$/i, ''), { pages, pdf: id, paper: 'line' });
        N.app.open(n.id);
      } catch (e) { console.error(e); N.toast('PDF를 열 수 없습니다: ' + (e.message || e)); }
    },
    // PDF 쪽들을 화이트보드(또는 지금 페이지)에 그림처럼 올리기
    async toBoard(ed, file) {
      N.toast('PDF를 올리는 중입니다…');
      try {
        const id = await S.putBlob(file, 'application/pdf'), sz = await P.sizes(id), pv = ed.cur(), c = ed.center(pv);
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
