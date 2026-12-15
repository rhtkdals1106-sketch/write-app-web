// 획 그리기·기하·도형 보정. 좌표는 모두 페이지 단위(가로 1000).
(() => {
  const HL = 7, HLA = 0.38;
  const r2 = v => Math.round(v * 100) / 100;
  const I = N.ink = {
    widthOf(s, p) {
      if (s.tool === 'f') return s.s * (0.25 + 1.5 * Math.pow(p, 0.8));   // 만년필: 필압 변화 큼
      return s.s * (0.6 + 0.8 * p);                                        // 펜: 완만
    },
    seg(c, s, i) {            // i번째 점 근처 한 구간 (실시간 그리기와 전체 그리기가 같은 결과)
      const P = s.pts, o = i * 3;
      if (i === 1) {
        c.lineWidth = I.widthOf(s, P[2]); c.beginPath(); c.moveTo(P[0], P[1]);
        c.lineTo((P[0] + P[3]) / 2, (P[1] + P[4]) / 2); c.stroke(); return;
      }
      const ax = (P[o - 6] + P[o - 3]) / 2, ay = (P[o - 5] + P[o - 2]) / 2;
      const bx = (P[o - 3] + P[o]) / 2, by = (P[o - 2] + P[o + 1]) / 2;
      c.lineWidth = I.widthOf(s, P[o - 1]); c.beginPath(); c.moveTo(ax, ay);
      c.quadraticCurveTo(P[o - 3], P[o - 2], bx, by); c.stroke();
    },
    tail(c, s) {
      const P = s.pts, n = P.length / 3, o = (n - 1) * 3;
      if (n === 1) { c.beginPath(); c.arc(P[0], P[1], I.widthOf(s, P[2]) / 2, 0, 7); c.fill(); return; }
      c.lineWidth = I.widthOf(s, P[o + 2]); c.beginPath();
      c.moveTo((P[o - 3] + P[o]) / 2, (P[o - 2] + P[o + 1]) / 2); c.lineTo(P[o], P[o + 1]); c.stroke();
    },
    style(c, s) { c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = s.c; c.fillStyle = s.c; },
    stroke(c, s) {
      const P = s.pts, n = P.length / 3; if (!n) return;
      I.style(c, s);
      if (s.tool === 'h' || s.poly) {
        c.save();
        if (s.tool === 'h') { c.globalAlpha = HLA; c.globalCompositeOperation = 'multiply'; c.lineWidth = s.s * HL; c.lineCap = 'butt'; }
        else c.lineWidth = s.s;
        c.beginPath(); c.moveTo(P[0], P[1]);
        if (s.poly || n < 3) { for (let i = 1; i < n; i++) c.lineTo(P[i * 3], P[i * 3 + 1]); if (n === 1) c.lineTo(P[0] + .01, P[1]); }
        else {
          for (let i = 1; i < n - 1; i++) c.quadraticCurveTo(P[i * 3], P[i * 3 + 1], (P[i * 3] + P[i * 3 + 3]) / 2, (P[i * 3 + 1] + P[i * 3 + 4]) / 2);
          c.lineTo(P[n * 3 - 3], P[n * 3 - 2]);
        }
        if (s.closed) c.closePath();
        c.stroke(); c.restore(); return;
      }
      for (let i = 1; i < n; i++) I.seg(c, s, i);
      I.tail(c, s);
    },
    paper(c, pg, x0, y0, x1, y1) {      // 영역(항목 좌표)만 칠함. 무늬는 좌표에 고정
      c.fillStyle = '#fff'; c.fillRect(x0, y0, x1 - x0, y1 - y0);
      if (pg.bg || pg.paper === 'blank') return;
      const up = (v, st) => Math.ceil(v / st) * st, B = pg.board;
      c.strokeStyle = '#dbe3ee'; c.fillStyle = '#c3cddb'; c.lineWidth = 1; c.beginPath();
      if (pg.paper === 'line') { const l = B ? x0 : Math.max(x0, 40), r = B ? x1 : Math.min(x1, pg.w - 40); for (let y = Math.max(up(y0, 40), B ? -1e9 : 80); y < (B ? y1 : Math.min(y1, pg.h - 20)); y += 40) { c.moveTo(l, y); c.lineTo(r, y); } }
      else if (pg.paper === 'grid') {
        for (let y = up(y0, 25); y < y1; y += 25) { c.moveTo(x0, y); c.lineTo(x1, y); }
        for (let x = up(x0, 25); x < x1; x += 25) { c.moveTo(x, y0); c.lineTo(x, y1); }
      } else if (pg.paper === 'dot') { for (let y = up(y0, 40); y < y1; y += 40) for (let x = up(x0, 40); x < x1; x += 40) c.fillRect(x - 1.1, y - 1.1, 2.2, 2.2); }
      c.stroke();
    },
    bbox(it) {
      if (it.k === 's') {
        let a = 1e9, b = 1e9, c = -1e9, d = -1e9; const P = it.pts;
        for (let i = 0; i < P.length; i += 3) { if (P[i] < a) a = P[i]; if (P[i] > c) c = P[i]; if (P[i + 1] < b) b = P[i + 1]; if (P[i + 1] > d) d = P[i + 1]; }
        const m = (it.tool === 'h' ? it.s * HL : it.s * 1.5) / 2;
        return [a - m, b - m, c + m, d + m];
      }
      if (it.k === 'i') return [it.x, it.y, it.x + it.w, it.y + it.h];
      if (it.st) return [it.x, it.y, it.x + it.w, it.y + Math.max(it.bh || 0, it.w * 0.75)];
      const lines = (it.text || '').split('\n');
      const w = it.bw || Math.max(40, ...lines.map(l => l.length * it.fs * 0.8)), h = it.bh || lines.length * it.fs * 1.4;
      return [it.x, it.y, it.x + w, it.y + h];
    },
    union(items) {
      let B = [1e9, 1e9, -1e9, -1e9];
      for (const it of items) { const b = I.bbox(it); B = [Math.min(B[0], b[0]), Math.min(B[1], b[1]), Math.max(B[2], b[2]), Math.max(B[3], b[3])]; }
      return B;
    },
    dseg(x, y, ax, ay, bx, by) {
      const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
      let t = l ? ((x - ax) * dx + (y - ay) * dy) / l : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
      return Math.hypot(x - ax - t * dx, y - ay - t * dy);
    },
    hit(s, x, y, r) {
      const P = s.pts, n = P.length / 3, rr = r + (s.tool === 'h' ? s.s * HL / 2 : s.s / 2);
      if (n === 1) return Math.hypot(P[0] - x, P[1] - y) < rr;
      for (let i = 1; i < n; i++) if (I.dseg(x, y, P[i * 3 - 3], P[i * 3 - 2], P[i * 3], P[i * 3 + 1]) < rr) return true;
      if (s.closed && I.dseg(x, y, P[n * 3 - 3], P[n * 3 - 2], P[0], P[1]) < rr) return true;
      return false;
    },
    dense(s, step) {          // 점 간격을 step 이하로
      const P = s.closed ? s.pts.concat(s.pts.slice(0, 3)) : s.pts, out = [P[0], P[1], P[2]];
      for (let i = 3; i < P.length; i += 3) {
        const d = Math.hypot(P[i] - P[i - 3], P[i + 1] - P[i - 2]), k = Math.ceil(d / step);
        for (let j = 1; j <= k; j++) { const t = j / k; out.push(P[i - 3] + (P[i] - P[i - 3]) * t, P[i - 2] + (P[i + 1] - P[i - 2]) * t, P[i - 1] + (P[i + 2] - P[i - 1]) * t); }
      }
      return out;
    },
    split(s, x, y, r) {       // 부분 지우개: 원 안의 점을 빼고 남은 조각들을 돌려줌 (안 닿으면 null)
      if (!I.hit(s, x, y, r)) return null;
      const P = I.dense(s, 3), rr = r + s.s / 2, out = []; let cur = [];
      for (let i = 0; i < P.length; i += 3) {
        if (Math.hypot(P[i] - x, P[i + 1] - y) < rr) { if (cur.length >= 6) out.push(cur); cur = []; }
        else cur.push(P[i], P[i + 1], P[i + 2]);
      }
      if (cur.length >= 6) out.push(cur);
      return out.map(pts => ({ k: 's', id: N.store.uid(), tool: s.tool, c: s.c, s: s.s, pts, ...(s.poly ? { poly: 1 } : {}) }));
    },
    inPoly(x, y, poly) {
      let c = false;
      for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
        const xi = poly[i], yi = poly[i + 1], xj = poly[j], yj = poly[j + 1];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
      }
      return c;
    },
    inLasso(it, poly) {
      if (it.k !== 's') { const b = I.bbox(it); return I.inPoly((b[0] + b[2]) / 2, (b[1] + b[3]) / 2, poly); }
      const P = it.pts, n = P.length / 3, st = Math.max(1, Math.floor(n / 40)); let a = 0, t = 0;
      for (let i = 0; i < n; i += st) { t++; if (I.inPoly(P[i * 3], P[i * 3 + 1], poly)) a++; }
      return a / t > 0.6;
    },
    // 이동·확대: (x,y) -> o + (p - o) * f + d
    xform(it, ox, oy, f, dx, dy) {
      const X = x => r2(ox + (x - ox) * f + dx), Y = y => r2(oy + (y - oy) * f + dy), n = { ...it };
      if (it.k === 's') { n.pts = it.pts.slice(); for (let i = 0; i < n.pts.length; i += 3) { n.pts[i] = X(it.pts[i]); n.pts[i + 1] = Y(it.pts[i + 1]); } n.s = r2(it.s * f); }
      else { n.x = X(it.x); n.y = Y(it.y); if (it.k === 'i') { n.w = r2(it.w * f); n.h = r2(it.h * f); } else { n.fs = r2(it.fs * f); if (it.bw) { n.bw = it.bw * f; n.bh = it.bh * f; } if (it.st) n.w = r2(it.w * f); } }
      return n;
    },
    // ---- 도형 보정 ----
    rdp(pts, eps) {           // pts: [[x,y],...]
      if (pts.length < 3) return pts;
      let md = 0, mi = 0; const a = pts[0], b = pts[pts.length - 1];
      for (let i = 1; i < pts.length - 1; i++) { const d = I.dseg(pts[i][0], pts[i][1], a[0], a[1], b[0], b[1]); if (d > md) { md = d; mi = i; } }
      if (md <= eps) return [a, b];
      return I.rdp(pts.slice(0, mi + 1), eps).slice(0, -1).concat(I.rdp(pts.slice(mi), eps));
    },
    recognize(s) {            // 획 -> 보정된 도형 획 (못 알아보면 null)
      const pts = []; for (let i = 0; i < s.pts.length; i += 3) pts.push([s.pts[i], s.pts[i + 1]]);
      if (pts.length < 4) return null;
      let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      const b = I.bbox({ k: 's', pts: s.pts, s: 0 }), w = b[2] - b[0], h = b[3] - b[1], D = Math.hypot(w, h);
      if (D < 15) return null;
      const A = pts[0], Z = pts[pts.length - 1], gap = Math.hypot(A[0] - Z[0], A[1] - Z[1]);
      const mk = (list, closed) => ({ k: 's', id: s.id, tool: s.tool === 'h' ? 'h' : 'p', c: s.c, s: s.s, poly: 1, ...(closed ? { closed: 1 } : {}), pts: list.flatMap(p => [r2(p[0]), r2(p[1]), 0.5]) });
      if (gap > 0.25 * L) {   // 열린 선
        const simp = I.rdp(pts, Math.max(6, 0.05 * L));
        if (simp.length === 2 || L < gap * 1.12) {
          let [x1, y1] = A, [x2, y2] = Z; const ang = Math.abs(Math.atan2(y2 - y1, x2 - x1)) * 180 / Math.PI;
          if (ang < 5 || ang > 175) y2 = y1 = (y1 + y2) / 2; else if (Math.abs(ang - 90) < 5) x2 = x1 = (x1 + x2) / 2;
          return mk([[x1, y1], [x2, y2]]);
        }
        if (simp.length <= 5) return mk(simp);       // 꺾은선
        return null;
      }
      // 닫힌 도형: 타원 적합도
      const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2; let err = 0;
      for (const p of pts) err += Math.abs(Math.hypot((p[0] - cx) / (w / 2 || 1), (p[1] - cy) / (h / 2 || 1)) - 1);
      err /= pts.length;
      let poly = I.rdp(pts.concat([A]), 0.07 * D).slice(0, -1);
      if (poly.length > 2 && Math.hypot(poly[0][0] - poly[poly.length - 1][0], poly[0][1] - poly[poly.length - 1][1]) < 0.15 * D) poly.pop();
      if (err < 0.09 || poly.length > 5 || poly.length < 3) {
        let rx = w / 2, ry = h / 2; if (Math.abs(rx - ry) / Math.max(rx, ry) < 0.15) rx = ry = (rx + ry) / 2;
        const el = []; for (let i = 0; i < 64; i++) el.push([cx + rx * Math.cos(i / 64 * 6.2832), cy + ry * Math.sin(i / 64 * 6.2832)]);
        return mk(el, true);
      }
      if (poly.length === 4) {
        const axis = poly.every((p, i) => { const q = poly[(i + 1) % 4], a = Math.abs(Math.atan2(q[1] - p[1], q[0] - p[0])) * 180 / Math.PI % 90; return a < 14 || a > 76; });
        if (axis) { let x0 = b[0], y0 = b[1], x1 = b[2], y1 = b[3]; if (Math.abs(w - h) / Math.max(w, h) < 0.12) { const m = (w + h) / 2; x1 = x0 + m; y1 = y0 + m; } return mk([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], true); }
      }
      return mk(poly, true);
    },
    wrap(c, text, maxW) {     // 내보내기용 줄바꿈
      const out = [];
      for (const para of text.split('\n')) {
        let line = '';
        for (const ch of para) { if (line && c.measureText(line + ch).width > maxW) { out.push(line); line = ch; } else line += ch; }
        out.push(line);
      }
      return out;
    },
    text(c, it, pw) {
      if (it.st) {       // 포스트잇
        const b = I.bbox(it), pad = it.w * 0.06; c.save(); c.fillStyle = '#fff'; c.fillRect(b[0], b[1], it.w, b[3] - b[1]); c.globalAlpha = 0.38; c.fillStyle = it.bg; c.fillRect(b[0], b[1], it.w, b[3] - b[1]); c.restore();
        c.fillStyle = it.c; c.font = `${it.fs}px system-ui, "Noto Sans KR", sans-serif`; c.textBaseline = 'top';
        I.wrap(c, it.text, it.w - pad * 2).forEach((l, i) => c.fillText(l, it.x + pad, it.y + pad + i * it.fs * 1.4 + it.fs * 0.2)); return;
      }
      c.fillStyle = it.c; c.font = `${it.fs}px system-ui, "Noto Sans KR", sans-serif`; c.textBaseline = 'top';
      I.wrap(c, it.text, pw - it.x - 10).forEach((l, i) => c.fillText(l, it.x, it.y + i * it.fs * 1.4 + it.fs * 0.2));
    },
  };
})();
