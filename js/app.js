// 앱 뼈대: 탭, 좌우 분할, 도구 막대, 메뉴·대화상자
(() => {
  const S = N.store, el = N.el;
  const PALETTE = ['#16181c', '#6b7280', '#d62828', '#f08c00', '#f6c400', '#1b8a4b', '#1f5fd6', '#8e44ad'];
  const SIZES = { pen: [1.2, 2, 3, 4.5], fnt: [1.4, 2.4, 3.6, 5], hl: [2, 3, 4.5, 6], text: [18, 24, 34, 48] };
  const DEF = {
    mode: 'write', tool: 'pen', lastPen: 'pen', eraser: 'stroke', finger: false,
    pens: { pen: { c: '#16181c', s: 2 }, fnt: { c: '#1f5fd6', s: 2.4 }, hl: { c: '#f6c400', s: 3 } }, text: { c: '#16181c', s: 20.17 },
    tabs: [], panes: ['home', null], active: 0, split: false, ratio: 0.5, ex: {}, theme: 'auto',
    quick: [{ t: 'pen', c: '#16181c', s: 2 }, { t: 'pen', c: '#d62828', s: 2 }, { t: 'fnt', c: '#1f5fd6', s: 2.4 }, { t: 'hl', c: '#f6c400', s: 4.5 }],
  };
  let saved = {}; try { saved = JSON.parse(localStorage.getItem('sjnote.ui') || '{}'); } catch (e) { }
  const ui = N.ui = { ...DEF, ...saved, pens: { ...DEF.pens, ...(saved.pens || {}) } };
  { const old = { 18: 11, 24: 14, 34: 20, 48: 28 }[ui.text.s]; if (old) ui.text = { ...ui.text, s: Math.round(old / 0.595 * 100) / 100 }; }   // 예전 4단계 크기를 pt 로 옮김
  // 덧창(새 창으로 연 노트 창): 주소 끝이 #wn-<노트id>. 열린 탭 목록은 창마다 따로 두고, 저장은 첫 창 것만 남긴다
  N.win = /^#wn-/.test(location.hash);
  if (N.win) Object.assign(ui, { tabs: [], panes: ['home', null], split: false, active: 0 });
  const KEEP = ['tabs', 'panes', 'split', 'active', 'ratio'];
  let st; N.saveUi = () => { clearTimeout(st); st = setTimeout(() => { try { let o = ui; if (N.win) { const cur = JSON.parse(localStorage.getItem('sjnote.ui') || '{}'); o = { ...ui }; for (const k of KEEP) if (k in cur) o[k] = cur[k]; else delete o[k]; } localStorage.setItem('sjnote.ui', JSON.stringify(o)); } catch (e) { } }, 300); };
  const layer = () => document.getElementById('layer');
  N.theme = () => { const t = ui.theme; if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; }; N.theme();
  const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const IC = {
    pen: svg('<path d="M4 20l4-1L19 8l-3-3L5 16z"/><path d="M14 7l3 3"/>'),
    fnt: svg('<path d="M12 3l5 9-5 9-5-9z"/><path d="M12 12v9"/>'),
    hl: svg('<path d="M9 14l-3 3v3h3l3-3"/><path d="M9 14l7-9 4 4-8 8z"/>'),
    eraser: svg('<path d="M8 20h12"/><path d="M4 15l9-9 6 6-8 8H8z"/>'),
    lasso: svg('<ellipse cx="12" cy="10" rx="8" ry="5.5" stroke-dasharray="3 2.5"/><path d="M8 15c-1 2 0 4 2 5"/>'),
    shape: svg('<rect x="3.5" y="10" width="10" height="10" rx="1"/><circle cx="15.5" cy="8.5" r="5"/>'),
    undo: svg('<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/>'),
    redo: svg('<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 000 12h3"/>'),
    paper: svg('<path d="M6 3h12v18H6z"/><path d="M9 8h6M9 12h6M9 16h6"/>'),
    plus: svg('<path d="M12 5v14M5 12h14"/>'),
    sticky: svg('<path d="M4 4h16v10l-6 6H4z"/><path d="M20 14h-6v6"/>'),
    more: svg('<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>'),
    line: svg('<path d="M4 19L20 5"/><path d="M4 19l3-.6M20 5l-3 .6"/>'),
    mark: svg('<path d="M7 4h10v16l-5-4-5 4z"/>'),
    theme: svg('<path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z"/>'),
    split: svg('<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M12 4.5v15"/>'),
    home: svg('<path d="M3 6.5A1.5 1.5 0 014.5 5h4.6l2 2.2h8.4A1.5 1.5 0 0121 8.7v9.8a1.5 1.5 0 01-1.5 1.5h-15A1.5 1.5 0 013 18.5z"/>'),
  };

  // ---------- 알림·메뉴·대화상자 ----------
  N.toast = msg => { const t = el('div', 'toast', layer(), msg); setTimeout(() => t.remove(), 3500); };
  N.menu = (at, items) => {
    document.querySelectorAll('.menu').forEach(m => m._close());
    const m = el('div', 'menu', layer()); m.setAttribute('role', 'menu');
    for (const it of items) {
      if (it.head) { el('div', 'mhead', m, it.head); continue; }
      const b = el('button', it.danger ? 'danger' : '', m, (it.checked ? '✓ ' : '') + it.label); b.disabled = !!it.disabled;
      b.onclick = () => { m._close(); it.fn(); };
    }
    const r = at.getBoundingClientRect ? at.getBoundingClientRect() : { left: at.x, bottom: at.y, top: at.y };
    const w = m.offsetWidth, h = m.offsetHeight;
    m.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + 'px';
    m.style.top = (r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4) + 'px';
    const out = e => { if (!m.contains(e.target)) m._close(); };
    m._close = () => { m.remove(); removeEventListener('pointerdown', out, true); };
    setTimeout(() => addEventListener('pointerdown', out, true), 0);
  };
  const modal = (title, body, okLabel, danger, getVal) => new Promise(res => {
    const bg = el('div', 'modal', layer()), d = el('div', 'dialog', bg); d.setAttribute('role', 'dialog');
    el('h2', '', d, title); if (body) d.appendChild(body);
    const row = el('div', 'drow', d), no = el('button', 'pb', row, '취소'), ok = el('button', 'pb pri' + (danger ? ' dgr' : ''), row, okLabel || '확인');
    const close = v => { bg.remove(); res(v); };
    no.onclick = () => close(null); ok.onclick = () => close(getVal ? getVal() : true);
    bg.addEventListener('pointerdown', e => { if (e.target === bg) close(null); });
    d.addEventListener('keydown', e => { if (e.key === 'Escape') close(null); else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') ok.click(); });
    const f = d.querySelector('input'); if (f) { f.focus(); f.select(); } else ok.focus();
  });
  N.dlg = {
    prompt(title, def, okLabel, allowEmpty) { const i = el('input', 'field'); i.id = 'dlg-name'; i.value = def || ''; i.setAttribute('aria-label', title); return modal(title, i, okLabel, false, () => i.value.trim() || (allowEmpty ? '' : null)); },
    newNote() {
      const box = el('div', 'nform'), i = el('input', 'field', box); i.id = 'dlg-name'; i.value = '새 노트'; i.setAttribute('aria-label', '노트 이름');
      const seg = el('div', 'seg', box); let paged = false;
      const b1 = el('button', '', seg, '화이트보드'), b2 = el('button', '', seg, '페이지(A4)');
      const set = v => { paged = v; b1.setAttribute('aria-pressed', !v); b2.setAttribute('aria-pressed', v); }; set(false);
      b1.onclick = () => set(false); b2.onclick = () => set(true);
      el('p', '', box, '화이트보드는 쪽 구분 없이 사방으로 넓혀 씁니다. 페이지는 A4 종이를 세로로 이어 씁니다.');
      return modal('새 노트', box, '만들기', false, () => i.value.trim() ? { name: i.value.trim(), paged } : null);
    },
    confirm(title, msg, okLabel) { return modal(title, el('p', '', null, msg), okLabel, true); },
    pickFolder(title, moving) {
      let pick = null; const box = el('div', 'fpick');
      const draw = () => {
        const row = (id, name, depth) => (id === moving ? '' : `<button class="frow${pick === id ? ' on' : ''}" data-id="${id}" style="padding-left:${10 + depth * 18}px">${N.icons.folder}<span></span></button>` +
          S.children(id).filter(n => n.t === 'f').sort((a, b) => a.name.localeCompare(b.name, 'ko')).map(k => row(k.id, k.name, depth + 1)).join(''));
        box.innerHTML = row('root', '내 노트', 0);
        box.querySelectorAll('.frow').forEach(b => { b.lastChild.textContent = b.dataset.id === 'root' ? '내 노트' : S.get(b.dataset.id).name; b.onclick = () => { pick = b.dataset.id; draw(); }; });
      };
      draw(); return modal(title, box, '여기로 이동', false, () => pick);
    },
  };

  // ---------- 앱 ----------
  const A = N.app = {
    editors: new Map(),
    async init() {
      await S.init();
      for (const r of await N.db.all('kv')) if (r.id.startsWith('th:')) N.thumbs.set(r.id.slice(3), r.v);
      A.tabsEl = document.getElementById('tabs'); A.tb = document.getElementById('tb'); A.main = document.getElementById('main');
      A.paneEls = [el('div', 'pane', A.main), null, el('div', 'pane', A.main)];
      A.div = el('div', 'divider'); A.main.insertBefore(A.div, A.paneEls[2]); A.paneEls = [A.paneEls[0], A.paneEls[2]];
      A.hint = el('div', 'hint', null, '위쪽 탭을 누르면 이 칸에 열립니다.');
      A.paneEls.forEach((p, i) => p.addEventListener('pointerdown', () => { if (ui.split && ui.active !== i) { ui.active = i; A.renderTabs(); A.upd(); } }, true));
      A.dragDivider(); A.buildToolbar();
      A.ex = new N.Explorer();
      ui.tabs = ui.tabs.filter(id => S.get(id) && !S.get(id).del);
      for (const id of [...ui.tabs]) if (!await A.hold(id)) ui.tabs = ui.tabs.filter(t => t !== id);       // 다른 창이 이미 연 노트는 뺀다
      S.on(w => {
        if (w === 'sync') return A.renderTabs();
        if (w && w.remote) {
          for (const e of A.editors.values()) if (w.remote.has(e.id) || w.blob) e.remoteUpdate();
          (async () => { let n = 0; for (const id of w.remote) { const nd = S.get(id); if (!nd || nd.del || nd.t !== 'n' || A.editors.has(id) || n++ > 8) continue; try { await (await new N.Editor(id).load()).thumb(); } catch (e) { } } })();
        }
      });
      S.on(w => { if (w !== 'tree') return; const dead = ui.tabs.filter(id => !S.get(id) || S.get(id).del); dead.forEach(id => A.close(id, true)); A.renderTabs(); });
      A.tabsEl.addEventListener('click', e => {
        const x = e.target.closest('[data-close]'); if (x) return A.close(x.dataset.close);
        const t = e.target.closest('[data-tab]'); if (t) return A.show(t.dataset.tab);
        if (e.target.closest('#split')) A.toggleSplit();
        const sb = e.target.closest('#syncb'); if (sb) A.syncMenu(sb);
        const th = e.target.closest('#themeb'); if (th) N.menu(th, [{ head: '화면 밝기 (종이는 항상 흰색)' }, ...[['auto', '기기 설정 따름'], ['light', '밝게'], ['dark', '어둡게']].map(([k, n]) => ({ label: n, checked: (ui.theme || 'auto') === k, fn: () => { ui.theme = k; N.theme(); N.saveUi(); } }))]);
      });
      addEventListener('keydown', e => {
        const t = e.target; if (t.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(t.tagName)) return;
        const ed = A.ed(); if (!ed) return; const k = e.key.toLowerCase();
        if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? ed.redo() : ed.undo(); }
        else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); ed.redo(); }
        else if ((k === 'delete' || k === 'backspace') && ed.sel) { e.preventDefault(); ed.selDelete(); }
      });
      addEventListener('paste', e => {            // 복사한 이미지를 바로 붙여넣기
        const t = e.target; if (t.isContentEditable || /INPUT|TEXTAREA/.test(t.tagName)) return; const E = A.ed(); if (!E) return;
        const f = [...(e.clipboardData ? e.clipboardData.files : [])].find(x => /^image\//.test(x.type)); if (f) { e.preventDefault(); E.insertImage(f); } else if (N.clip && N.clip.length) E.paste();
      });
      document.addEventListener('contextmenu', e => { if (!e.target.closest('input,.tx')) e.preventDefault(); });
      await A.refresh();
      await N.sync.init();
      const dl = /^#w?n-(\w+)$/.exec(location.hash); if (dl && S.get(dl[1]) && !S.get(dl[1]).del) await A.open(dl[1]);   // 노트별 고정 링크
      addEventListener('hashchange', () => { const m = /^#w?n-(\w+)$/.exec(location.hash); if (m && S.get(m[1]) && !S.get(m[1]).del) A.open(m[1]); });
      if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
      if (!N.db.persistent) N.toast('이 브라우저에서는 저장소를 쓸 수 없어 노트가 저장되지 않습니다.');
    },
    fix() {
      const ok = t => t === 'home' || t === null || ui.tabs.includes(t);
      ui.panes = [ok(ui.panes[0]) ? ui.panes[0] : 'home', ok(ui.panes[1]) ? ui.panes[1] : null];
      if (!ui.split) { if (ui.panes[0] == null) ui.panes[0] = 'home'; ui.active = 0; }
      if (ui.split && ui.panes[0] === ui.panes[1]) ui.panes[1] = null;
    },
    async getEd(id) { let e = A.editors.get(id); if (!e) { e = new N.Editor(id); A.editors.set(id, e); e.el._ed = e; await e.load(); S.ver.snap(id).catch(() => { }); } return e; },
    ed() { const a = ui.panes[ui.active], b = ui.split ? ui.panes[1 - ui.active] : null; return A.editors.get(a) || (b && A.editors.get(b)) || null; },
    focus(ed) { const i = ui.panes.indexOf(ed.id); if (ui.split && i >= 0 && i !== ui.active) { ui.active = i; A.renderTabs(); A.upd(); } },
    async refresh() {
      A.fix(); N.saveUi(); A.renderTabs();
      const n = ui.split ? 2 : 1, want = [];
      for (let i = 0; i < n; i++) { const t = ui.panes[i]; want[i] = t === 'home' ? A.ex.el : t == null ? A.hint : (await A.getEd(t)).el; }
      for (const e of A.editors.values()) if (e.el.isConnected && e.z) e.ss = [e.sc.scrollLeft / e.z, e.sc.scrollTop / e.z];
      A.main.classList.toggle('split', ui.split);
      A.paneEls[0].style.flex = ui.split ? `${ui.ratio} 1 0` : '1 1 0'; A.paneEls[1].style.flex = `${1 - ui.ratio} 1 0`;
      A.paneEls.forEach((p, i) => { if (i >= n) p.replaceChildren(); else if (p.firstChild !== want[i]) p.replaceChildren(want[i]); });
      for (const e of A.editors.values()) if (e.el.isConnected) { e.layout(); if (e.ss) { e.sc.scrollLeft = e.ss[0] * e.z; e.sc.scrollTop = e.ss[1] * e.z; } }
      A.upd();
    },
    renderTabs() {
      const cls = t => { const i = ui.panes.indexOf(t); if (i < 0 || (!ui.split && i > 0)) return ''; return i === ui.active ? ' on' : ' on2'; };
      const side = t => { const i = ui.panes.indexOf(t); return ui.split && i >= 0 ? `<i class="side">${i ? '우' : '좌'}</i>` : ''; };
      A.tabsEl.innerHTML = `<button class="tab home${cls('home')}" data-tab="home">${IC.home}<span class="nm">내 노트</span>${side('home')}</button>` +
        ui.tabs.map(id => { const n = S.get(id); return `<div class="tab${cls(id)}" data-tab="${id}" role="button" tabindex="0"><span class="nm"></span>${side(id)}<button class="x" data-close="${id}" aria-label="탭 닫기">×</button></div>`; }).join('') +
        `<span class="sp"></span>${A.syncBtn()}<button id="themeb" class="tbtn" title="화면 밝기(밝게·어둡게)" aria-label="화면 밝기">${IC.theme}</button><button id="split" class="tbtn" aria-pressed="${ui.split}" title="화면을 좌우로 나눠 노트 두 개를 함께 봅니다">${IC.split}<span>좌우 분할</span></button>`;
      A.tabsEl.querySelectorAll('div.tab').forEach(d => { d.firstChild.textContent = S.get(d.dataset.tab).name; });
    },
    syncBtn() {
      const Y = N.sync, t = new Date(Y.last), hm = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
      const txt = { off: '동기화 꺼짐', idle: Y.last ? `동기화됨 ${hm}` : '동기화 켜짐', busy: '동기화 중…', auth: '다시 연결 필요', error: '동기화 오류', offline: '오프라인' }[Y.state];
      return `<button id="syncb" class="tbtn st-${Y.state}" title="${(Y.msg || '드라이브 동기화').replace(/"/g, '')}">${svg('<path d="M7 18a4.5 4.5 0 01-.6-8.96A6 6 0 0118 10.5a3.8 3.8 0 01.2 7.5z"/>')}<span>${txt}</span></button>`;
    },
    syncMenu(at) {
      const Y = N.sync, P = Y.providers, items = [];
      if (Y.prov) {
        items.push({ head: P[Y.prov].label + ' 연결됨' + (S.dirty.size ? ` · 올릴 것 ${S.dirty.size}개` : '') });
        if (Y.state === 'auth') items.push({ label: '다시 연결하기', fn: () => Y.renew() });
        items.push({ label: '지금 동기화', disabled: Y.state === 'auth', fn: () => Y.run(true) });
        if (Y.state === 'error') items.push({ head: '오류: ' + Y.msg.slice(0, 60) });
        items.push({ label: '연결 끊기', danger: true, fn: async () => { if (await N.dlg.confirm('동기화 연결 끊기', '이 기기의 노트와 드라이브의 노트는 그대로 남고, 자동으로 맞추는 것만 멈춥니다.', '끊기')) Y.disconnect(); } });
      } else {
        items.push({ head: '어디에 맞춰 둘까요?' });
        for (const k of Object.keys(P)) items.push({ label: P[k].label + '에 연결', fn: () => Y.connect(k) });
      }
      N.menu(at, items);
    },
    link: id => 'https://rhtkdals1106-sketch.github.io/write-app-web/#n-' + id,
    async copyLink(id) {
      const url = A.link(id);
      try { await navigator.clipboard.writeText(url); N.toast('링크를 복사했습니다. 노션 등에 붙여 넣으면 이 노트가 바로 열립니다.'); }
      catch (e) { const i = el('input', 'field'); i.value = url; i.readOnly = true; modal('노트 링크', i, '닫기'); }
    },
    async versions(id) {
      await S.ver.snap(id);
      const v = (await S.ver.list(id)).slice().reverse(), box = el('div', 'fpick'); let pick = null;
      const f = t => { const d = new Date(t), p = n => String(n).padStart(2, '0'); return `${d.getMonth() + 1}월 ${d.getDate()}일 ${p(d.getHours())}:${p(d.getMinutes())}`; };
      if (!v.length) el('p', '', box, '아직 보관된 버전이 없습니다. 노트를 열 때마다 그때 모습이 하나씩 보관됩니다.');
      v.forEach((x, i) => { const b = el('button', 'frow', box, `${f(x.t)} · 항목 ${x.cnt}개${i === 0 ? ' (지금)' : ''}`); b.disabled = i === 0; b.onclick = () => { pick = x.t; box.querySelectorAll('.frow').forEach(o => o.classList.toggle('on', o === b)); }; });
      el('p', '', box, '버전은 이 기기에만 최대 10개 보관됩니다. 되돌려도 지금 모습은 목록에 남습니다.');
      const t = await modal(`“${S.get(id).name}” 이전 버전`, box, '이 버전으로 되돌리기', false, () => pick);
      if (t && await S.ver.restore(id, t)) N.toast('선택한 버전으로 되돌렸습니다.');
    },
    // 같은 노트는 한 창에서만: 창이 닫히면 저절로 풀리는 잠금을 노트마다 잡는다
    held: new Map(),
    hold(id) {
      if (A.held.has(id) || !navigator.locks) return Promise.resolve(true);
      return new Promise(res => navigator.locks.request('sjnote-note-' + id, { ifAvailable: true }, l => { if (!l) return res(false); return new Promise(r => { A.held.set(id, r); res(true); }); }).catch(() => res(true)));
    },
    unhold(id) { const r = A.held.get(id); if (r) { A.held.delete(id); r(); } },
    async newWin(id) {
      const n = S.get(id); if (!n || n.t !== 'n') return;
      if (ui.tabs.includes(id)) await A.close(id); else if (!await A.hold(id)) return N.toast('이 노트는 이미 다른 창에서 열려 있습니다.');
      S.flush(); A.unhold(id);
      const url = location.origin + location.pathname + '#wn-' + id;
      if (N.native && N.native.newWindow) N.native.newWindow(url); else if (!window.open(url, '_blank', 'popup,width=1100,height=800')) N.toast('브라우저가 새 창을 막았습니다. 팝업 허용 후 다시 눌러 주세요.');
    },
    async open(id) {
      if (!await A.hold(id)) return N.toast('이 노트는 다른 창에서 열려 있습니다. 그 창에서 닫으면 여기서 열 수 있습니다.');
      ui.recent = [id, ...(ui.recent || []).filter(x => x !== id)].slice(0, 30);
      if (!ui.tabs.includes(id)) ui.tabs.push(id);
      const o = 1 - ui.active;
      if (ui.split && ui.panes[ui.active] === 'home' && !ui.panes.includes(id)) { ui.panes[o] = id; ui.active = o; return A.refresh(); }
      return A.show(id);
    },
    show(t) {
      const a = ui.active, o = 1 - a;
      if (ui.split && ui.panes[o] === t) ui.panes[o] = ui.panes[a];
      ui.panes[a] = t; return A.refresh();
    },
    close(id, silent) {
      const e = A.editors.get(id); if (e) { S.flush(); if (!silent) e.thumb(); A.editors.delete(id); }
      A.unhold(id);
      const idx = ui.tabs.indexOf(id); ui.tabs = ui.tabs.filter(t => t !== id);
      ui.panes = ui.panes.map((p, i) => p !== id ? p : ui.split ? (ui.panes[1 - i] === 'home' ? null : 'home') : (ui.tabs[Math.min(idx, ui.tabs.length - 1)] || 'home'));
      return A.refresh();
    },
    toggleSplit() {
      ui.split = !ui.split;
      if (ui.split) { const free = ui.tabs.find(t => t !== ui.panes[0]); ui.panes[1] = free || (ui.panes[0] === 'home' ? null : 'home'); }
      else { ui.panes = [ui.panes[ui.active] == null ? ui.panes[1 - ui.active] : ui.panes[ui.active], null]; ui.active = 0; }
      return A.refresh();
    },
    dragDivider() {
      A.div.addEventListener('pointerdown', e => {
        A.div.setPointerCapture(e.pointerId);
        const mv = ev => { const r = A.main.getBoundingClientRect(); ui.ratio = Math.max(0.2, Math.min(0.8, (ev.clientX - r.left) / r.width)); A.paneEls[0].style.flex = `${ui.ratio} 1 0`; A.paneEls[1].style.flex = `${1 - ui.ratio} 1 0`; };
        const up = () => { A.div.removeEventListener('pointermove', mv); A.div.removeEventListener('pointerup', up); N.saveUi(); };
        A.div.addEventListener('pointermove', mv); A.div.addEventListener('pointerup', up);
      });
    },
    pickFile(accept, cb) { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.onchange = () => { if (i.files[0]) cb(i.files[0]); }; i.click(); },

    // ---------- 도구 막대 ----------
    penKey() { return ui.mode === 'text' ? 'text' : ui.pens[ui.tool] ? ui.tool : ui.lastPen; },
    penCfg() { const k = A.penKey(); return k === 'text' ? ui.text : ui.pens[k]; },
    setTool(t) {
      if (t === 'eraser' && ui.tool === 'eraser') ui.eraser = ui.eraser === 'stroke' ? 'part' : 'stroke';
      ui.tool = t; if (ui.pens[t]) ui.lastPen = t;
      if (t !== 'lasso') A.editors.forEach(e => e.clearSel());
      N.saveUi(); A.upd();
    },
    setMode(m) { ui.mode = m; A.editors.forEach(e => e.setMode()); N.saveUi(); A.upd(); },
    buildToolbar() {
      const tools = [['pen', '펜'], ['fnt', '만년필'], ['hl', '형광펜'], ['eraser', '지우개'], ['lasso', '올가미'], ['shape', '도형'], ['line', '직선']];
      A.tb.innerHTML = `
        <div class="seg" role="group" aria-label="입력 방식"><button data-mode="write">필기</button><button data-mode="text">타자</button></div>
        <div class="grp" id="g-tools">${tools.map(([k, n]) => `<button class="tbtn" data-tool="${k}" title="${n}">${IC[k]}<span>${n}</span></button>`).join('')}</div>
        <div class="grp" id="g-quick" aria-label="즐겨 쓰는 펜"></div>
        <div class="grp" id="g-colors">${PALETTE.map(c => `<button class="dotb" data-color="${c}" aria-label="색 ${c}"><i style="background:${c}"></i></button>`).join('')}
          <label class="dotb cust" title="다른 색 고르기"><input type="color" id="tb-color" aria-label="다른 색"><i></i></label></div>
        <div class="grp" id="g-sizes"></div>
        <div class="grp"><button class="tbtn" id="b-undo" title="실행취소" aria-label="실행취소">${IC.undo}</button><button class="tbtn" id="b-redo" title="다시실행" aria-label="다시실행">${IC.redo}</button></div>
        <div class="grp"><button class="tbtn" id="b-paper" title="속지 바꾸기">${IC.paper}<span>속지</span></button><button class="tbtn" id="b-add" title="지금 페이지 뒤에 새 페이지">${IC.plus}<span>페이지</span></button><button class="tbtn" id="b-sticky" title="포스트잇 붙이기">${IC.sticky}<span>포스트잇</span></button><button class="tbtn" id="b-mark" title="북마크: 저장해 둔 위치로 바로 이동">${IC.mark}<span>북마크</span></button><span id="pageind" class="ind"></span></div>
        <div class="grp"><button class="tbtn" id="b-zo" aria-label="축소">−</button><button class="tbtn ind" id="b-z" title="화면 너비에 맞춤">100%</button><button class="tbtn" id="b-zi" aria-label="확대">+</button></div>
        <button class="tbtn" id="b-more" title="더 보기" aria-label="더 보기">${IC.more}</button>`;
      const q = s => A.tb.querySelector(s), ed = () => A.ed();
      A.tb.addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
        if (d.mode) return A.setMode(d.mode);
        if (d.quick != null) { const p = ui.quick[+d.quick]; if (!p) return; ui.pens[p.t] = { c: p.c, s: p.s }; if (ui.mode !== 'write') A.setMode('write'); return A.setTool(p.t); }
        if (b.id === 'q-add') { const k = ui.lastPen, p = ui.pens[k]; if (ui.quick.length >= 4) ui.quick.shift(); ui.quick.push({ t: k, c: p.c, s: p.s }); N.saveUi(); N.toast('지금 펜을 즐겨 쓰는 펜에 넣었습니다. 길게 누르면 뺄 수 있습니다.'); return A.upd(); }
        if (d.tool) return A.setTool(d.tool);
        if (d.color) return A.setColor(d.color);
        if (d.size) { A.penCfg().s = +d.size; if (ui.tool === 'eraser' || ui.tool === 'lasso') A.setTool(ui.lastPen); N.saveUi(); return A.upd(); }
      });
      q('#tb-color').oninput = e => A.setColor(e.target.value);
      A.tb.addEventListener('change', async e => {
        if (e.target.id !== 'pt-sel') return; let v = e.target.value;
        if (v === 'x') { const t = await N.dlg.prompt('글자 크기 (pt)', String(A.ptNow()), '적용'); v = parseFloat(t); if (!(v >= 4 && v <= 300)) return A.upd(); }
        A.setPt(+v);
      });
      const qrm = e => { const b = e.target.closest('[data-quick]'); if (!b) return; e.preventDefault(); const i = +b.dataset.quick; N.menu(b, [{ label: '즐겨 쓰는 펜에서 빼기', danger: true, fn: () => { ui.quick.splice(i, 1); N.saveUi(); A.upd(); } }]); };
      q('#g-quick').addEventListener('contextmenu', qrm);
      let qt; q('#g-quick').addEventListener('pointerdown', e => { clearTimeout(qt); if (e.pointerType !== 'mouse') qt = setTimeout(() => qrm(e), 600); }); ['pointerup', 'pointerleave', 'pointercancel'].forEach(n => q('#g-quick').addEventListener(n, () => clearTimeout(qt)));
      q('#b-mark').onclick = async e => {
        const E = ed(); if (!E) return; const ms = E.marks(), at = e.currentTarget;
        N.menu(at, [
          ...(ms.length ? [{ head: '이동' }, ...ms.map(m => ({ label: m.name + (E.board ? '' : ` (${m.i + 1}쪽)`), fn: () => E.goMark(m) }))] : [{ head: '저장한 위치가 없습니다' }]),
          { head: '관리' },
          { label: '지금 보는 위치를 북마크', fn: async () => { const name = await N.dlg.prompt('북마크 이름', `위치 ${ms.length + 1}`, '저장'); if (name) { E.addMark(name); N.toast('북마크를 저장했습니다.'); } } },
          ...(ms.length ? [{ label: '북마크 지우기…', fn: () => N.menu(at, [{ head: '지울 북마크' }, ...ms.map(m => ({ label: m.name, danger: true, fn: () => E.delMark(m.id) }))]) }] : []),
        ]);
      };
      q('#b-undo').onclick = () => ed() && ed().undo(); q('#b-redo').onclick = () => ed() && ed().redo();
      q('#b-sticky').onclick = () => ed() && ed().newSticky();
      q('#b-add').onclick = () => ed() && ed().addPage(ed().curIdx() + 1);
      q('#b-zo').onclick = () => ed() && ed().setZoom(ed().zoom / 1.25); q('#b-zi').onclick = () => ed() && ed().setZoom(ed().zoom * 1.25);
      q('#b-z').onclick = () => ed() && ed().setZoom(1);
      q('#b-paper').onclick = e => {
        const E = ed(); if (!E) return; const cur = E.cur().pg.paper, P = [['blank', '무지'], ['line', '줄'], ['grid', '모눈']];
        N.menu(e.currentTarget, [{ head: '이 페이지' }, ...P.map(([k, n]) => ({ label: n, checked: cur === k, fn: () => E.setPaper(k) })), { head: '모든 페이지' }, ...P.map(([k, n]) => ({ label: n + '로 통일', fn: () => E.setPaper(k, true) }))]);
      };
      q('#b-more').onclick = e => {
        const E = ed(); if (!E) return; const i = E.curIdx();
        N.menu(e.currentTarget, [
          ...(N.penDiag ? [{ head: '펜 신호: ' + N.penDiag }] : []),
          { label: '손가락으로 쓰기', checked: ui.finger, fn: () => { ui.finger = !ui.finger; N.saveUi(); N.toast(ui.finger ? '손가락으로도 씁니다. 화면 이동은 두 손가락으로 하세요.' : '펜으로만 씁니다. 손가락은 화면 이동·확대에 씁니다.'); } },
          { label: '새 창으로 열기', disabled: !E, fn: () => A.newWin(E.id) },
          { label: '쪽 미리보기 보기', checked: ui.strip !== false, disabled: !(E.node && E.node.pdf), fn: () => { ui.strip = ui.strip === false; N.saveUi(); A.editors.forEach(x => { x.buildStrip(); x.layout(); }); } },
          { label: '이미지 넣기', fn: () => A.pickFile('image/*', f => E.insertImage(f)) },
          { label: 'PDF를 이 위에 올리기', fn: () => A.pickFile('application/pdf', f => N.pdf.toBoard(E, f)) },
          { label: '붙여넣기', disabled: !(N.clip && N.clip.length), fn: () => E.paste() },
          { head: `페이지 ${i + 1}` },
          { label: '위로 옮기기', disabled: i === 0, fn: () => E.movePage(i, -1) },
          { label: '아래로 옮기기', disabled: i === E.pages.length - 1, fn: () => E.movePage(i, 1) },
          { label: '이 페이지 삭제', danger: true, fn: async () => { if (await N.dlg.confirm(`${i + 1}쪽 삭제`, '이 페이지의 필기가 모두 지워지고 되돌릴 수 없습니다.', '삭제')) E.delPage(i); } },
          { head: '노트' },
          { label: 'PDF로 내보내기', fn: () => N.pdf.export(E) },
          { label: '선택한 구역만 PDF로', disabled: !E.sel, fn: () => { const b = E.sel.box; N.pdf.export(E, [b[0] - 20, b[1] - 20, b[2] + 20, b[3] + 20]); } },
        ]);
      };
    },
    // 글자 크기는 pt 로 다룬다. 페이지 너비 1000 단위 = A4 너비 595pt
    ptNow() { return Math.round(ui.text.s * 0.595 * 2) / 2; },
    setPt(pt) { ui.text.s = Math.round(pt / 0.595 * 100) / 100; const E = A.ed(); if (E) E.setTxSize(ui.text.s); N.saveUi(); A.upd(); },
    setColor(c) {
      const E = A.ed();
      if (ui.mode === 'write' && ui.tool === 'lasso' && E && E.sel) { ui.pens[ui.lastPen].c = c; E.selColor(); }
      else { A.penCfg().c = c; if (ui.mode === 'write' && (ui.tool === 'eraser' || ui.tool === 'lasso')) ui.tool = ui.lastPen; }
      N.saveUi(); A.upd();
    },
    upd() {
      const E = A.ed(), tb = A.tb; tb.hidden = !E; if (!E) return;
      const text = ui.mode === 'text', key = A.penKey(), cfg = A.penCfg();
      tb.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === ui.mode));
      tb.querySelector('#g-tools').classList.toggle('off', text);
      tb.querySelectorAll('[data-tool]').forEach(b => { b.setAttribute('aria-pressed', !text && b.dataset.tool === ui.tool); if (b.dataset.tool === 'eraser') b.lastChild.textContent = ui.eraser === 'part' ? '부분 지우개' : '획 지우개'; });
      let hit = false; tb.querySelectorAll('[data-color]').forEach(b => { const on = b.dataset.color === cfg.c; hit = hit || on; b.setAttribute('aria-pressed', on); });
      const cu = tb.querySelector('.cust'); cu.classList.toggle('on', !hit); cu.lastChild.style.background = hit ? '' : cfg.c; if (!hit) tb.querySelector('#tb-color').value = cfg.c;
      tb.querySelector('#g-quick').innerHTML = (ui.quick || []).map((p, i) => `<button class="dotb qp" data-quick="${i}" aria-pressed="${!text && ui.tool === p.t && ui.pens[p.t].c === p.c && ui.pens[p.t].s === p.s}" title="즐겨 쓰는 펜 ${i + 1}: ${{ pen: '펜', fnt: '만년필', hl: '형광펜' }[p.t]}" aria-label="즐겨 쓰는 펜 ${i + 1}"><i class="q-${p.t}" style="background:${p.c}"></i></button>`).join('') + `<button class="dotb" id="q-add" title="지금 펜을 즐겨 쓰는 펜에 넣기" aria-label="즐겨 쓰는 펜에 넣기">＋</button>`;
      const PTS = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72], pt = A.ptNow(); if (text && !PTS.includes(pt)) { PTS.push(pt); PTS.sort((a, b) => a - b); }
      tb.querySelector('#g-sizes').innerHTML = text ? `<label class="ptl">크기 <select id="pt-sel" aria-label="글자 크기(pt)">${PTS.map(v => `<option value="${v}"${v === pt ? ' selected' : ''}>${v}pt</option>`).join('')}<option value="x">직접 입력…</option></select></label>` : SIZES[key].map((s, i) => `<button class="dotb sz" data-size="${s}" aria-pressed="${s === cfg.s}" aria-label="굵기 ${i + 1}단계">${text ? `<b style="font-size:${11 + i * 3}px">가</b>` : `<i style="width:${5 + i * 4}px;height:${5 + i * 4}px"></i>`}</button>`).join('');
      tb.querySelector('#b-undo').disabled = !E.undoS.length; tb.querySelector('#b-redo').disabled = !E.redoS.length;
      tb.querySelector('#b-add').hidden = tb.querySelector('#pageind').hidden = E.board;
      tb.querySelector('#b-z').textContent = Math.round(E.zoom * 100) + '%';
      A.updPage(E);
    },
    updPage(E) { if (E !== A.ed()) return; clearTimeout(A.pt); A.pt = setTimeout(() => { const i = document.getElementById('pageind'); if (i && E.pv.length) i.textContent = `${E.curIdx() + 1} / ${E.pv.length}쪽`; }, 60); },
  };
  addEventListener('DOMContentLoaded', () => A.init().catch(e => { console.error(e); document.body.insertAdjacentHTML('beforeend', `<p class="fatal">앱을 시작하지 못했습니다: ${e.message}</p>`); }));
})();
