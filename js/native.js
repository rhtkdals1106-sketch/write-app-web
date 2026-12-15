// 안드로이드 앱 안에서 열렸을 때만 동작하는 연결부. 앱이 window.SJNative 를 넣어 준다.
// 펜 옆 버튼은 앱이 N.penBtn 을 true/false 로 바꿔 알려 준다.
(() => {
  const B = window.SJNative; if (!B) return;
  const wait = new Map(); let seq = 0;
  const call = (fn, ...a) => new Promise((res, rej) => { const id = ++seq; wait.set(id, [res, rej]); try { B[fn](id, ...a); } catch (e) { wait.delete(id); rej(e); } });
  // 획들을 줄 단위로 묶는다(세로로 겹치는 것끼리). 줄은 위에서 아래로, 줄 안에서는 쓴 순서 그대로
  const lines = strokes => {
    const L = [];
    for (const s of strokes) {
      const b = N.ink.bbox(s), h = b[3] - b[1]; let best = null, ov = 0;
      for (const l of L) { const o = Math.min(l.b, b[3]) - Math.max(l.t, b[1]); if (o > ov && o > 0.35 * Math.min(h || 1, l.b - l.t || 1)) { ov = o; best = l; } }
      if (best) { best.s.push(s); if (h > 6) { best.t = Math.min(best.t, b[1]); best.b = Math.max(best.b, b[3]); } }
      else L.push({ t: b[1], b: b[3], s: [s] });
    }
    return L.sort((a, b) => a.t - b.t).map(l => l.s.map(s => { const o = []; for (let i = 0; i < s.pts.length; i += 3) o.push(Math.round(s.pts[i] * 10) / 10, Math.round(s.pts[i + 1] * 10) / 10); return o; }));
  };
  N.native = {
    app: true,
    _cb(id, ok, v) { const w = wait.get(id); if (!w) return; wait.delete(id); ok ? w[0](v) : w[1](new Error(v)); },
    recognize: strokes => call('recognize', JSON.stringify(lines(strokes))),
    // 토큰은 2분간만 기억해 두고 다시 묻는다(만료는 기기의 구글 서비스가 알아서 갱신)
    async googleToken(interactive) { const c = N.native._tok; if (c && !interactive && c.at > Date.now() - 120000) return c.t; const t = (await call('googleToken', !!interactive)) || null; N.native._tok = t ? { t, at: Date.now() } : null; return t; },
    async saveFile(blob, name) {
      const buf = new Uint8Array(await blob.arrayBuffer()), id = ++seq, STEP = 300000;
      B.saveBegin(id, name, blob.type || 'application/octet-stream');
      for (let i = 0; i < buf.length; i += STEP) { let s = ''; const part = buf.subarray(i, i + STEP); for (let j = 0; j < part.length; j += 8192) s += String.fromCharCode.apply(null, part.subarray(j, j + 8192)); B.saveChunk(id, btoa(s)); }
      return new Promise((res, rej) => { wait.set(id, [res, rej]); B.saveEnd(id); });
    },
  };
})();
