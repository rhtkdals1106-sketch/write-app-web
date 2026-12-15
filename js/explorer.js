// PC 탐색기 방식 폴더 화면: 왼쪽 폴더 트리 + 경로 + 목록/썸네일
(() => {
  const S = N.store, el = N.el;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = t => { const d = new Date(t), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
  const IC = {
    folder: '<svg viewBox="0 0 24 24" class="ic fol"><path d="M3 6.5A1.5 1.5 0 014.5 5h4.6l2 2.2h8.4A1.5 1.5 0 0121 8.7v9.8a1.5 1.5 0 01-1.5 1.5h-15A1.5 1.5 0 013 18.5z"/></svg>',
    note: '<svg viewBox="0 0 24 24" class="ic nt"><path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h7"/></svg>',
    pdf: '<svg viewBox="0 0 24 24" class="ic pdf"><path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><text x="12.5" y="17" text-anchor="middle">PDF</text></svg>',
    star: '<svg viewBox="0 0 24 24" class="ic sm"><path d="M12 4l2.5 5.2 5.7.8-4.1 4 1 5.6L12 17l-5.1 2.6 1-5.6-4.1-4 5.7-.8z"/></svg>',
    clock: '<svg viewBox="0 0 24 24" class="ic sm"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/></svg>',
    bin: '<svg viewBox="0 0 24 24" class="ic sm"><path d="M5 7h14M10 4h4M7 7l1 13h8l1-13M10 11v6M14 11v6"/></svg>',
    tag: '<svg viewBox="0 0 24 24" class="ic sm"><path d="M4 4h8l8 8-8 8-8-8z"/><circle cx="8.5" cy="8.5" r="1.3"/></svg>',
    chev: '<svg viewBox="0 0 24 24" class="chev"><path d="M9 6l6 6-6 6"/></svg>',
  };
  N.icons = IC;

  N.Explorer = class {
    constructor() {
      const st = N.ui.ex || (N.ui.ex = {});
      this.st = st; st.view = st.view || 'grid'; st.sort = st.sort || 'name'; st.asc = st.asc !== false; st.cur = S.get(st.cur) && !S.get(st.cur).del ? st.cur : 'root';
      this.open = new Set(['root', ...S.path(st.cur).map(n => n.id)]); this.q = ''; this.selId = null; this.results = null; this.sp = null;
      this.el = el('div', 'explorer');
      this.el.innerHTML = `
        <aside class="tree" aria-label="폴더"></aside>
        <section class="files">
          <div class="xbar">
            <button class="ib" data-act="tree" title="폴더 목록 보이기/숨기기" aria-label="폴더 목록"><svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button>
            <button class="ib" data-act="up" title="위 폴더로" aria-label="위 폴더로"><svg viewBox="0 0 24 24"><path d="M12 19V6M6 12l6-6 6 6"/></svg></button>
            <nav class="crumbs" aria-label="경로"></nav>
            <input id="x-search" class="search" type="search" placeholder="노트·폴더 검색" autocomplete="off">
          </div>
          <div class="xtools">
            <button class="pb pri" data-act="note">+ 새 노트</button>
            <button class="pb" data-act="folder">+ 새 폴더</button>
            <button class="pb" data-act="pdf">PDF 가져오기</button>
            <button class="pb dgr" data-act="empty" hidden>휴지통 비우기</button>
            <span class="sp"></span>
            <label class="sortl">정렬 <select id="x-sort"><option value="name">이름</option><option value="m">수정한 날짜</option><option value="c">만든 날짜</option></select></label>
            <button class="ib" data-act="dir" title="오름차순/내림차순" aria-label="정렬 방향"></button>
            <button class="ib" data-act="view" title="목록/썸네일 보기 전환" aria-label="보기 전환"></button>
          </div>
          <div class="items" tabindex="0"></div>
        </section>`;
      this.tree = this.el.querySelector('.tree'); this.crumbs = this.el.querySelector('.crumbs'); this.items = this.el.querySelector('.items');
      this.sortSel = this.el.querySelector('#x-sort'); this.sortSel.value = st.sort;
      this.sortSel.onchange = () => { st.sort = this.sortSel.value; N.saveUi(); this.render(); };
      const se = this.el.querySelector('.search'); let stm;
      se.oninput = () => { clearTimeout(stm); stm = setTimeout(async () => { this.q = se.value.trim(); this.results = this.q ? await S.search(this.q) : null; this.render(); }, 200); };
      this.el.addEventListener('click', e => this.click(e));
      this.el.addEventListener('dblclick', e => { const it = e.target.closest('.it'); if (it && !e.target.closest('[data-more]')) this.openItem(it.dataset.id); });
      this.el.addEventListener('contextmenu', e => { const it = e.target.closest('.it,.trow'); e.preventDefault(); if (it && it.dataset.id !== 'root') this.itemMenu(it.dataset.id, { x: e.clientX, y: e.clientY }); });
      this.el.addEventListener('pointerdown', e => this.dragDown(e));
      this.items.addEventListener('keydown', e => {
        if (!this.selId) return;
        if (S.get(this.selId).del) return;
        if (e.key === 'Delete') this.del(this.selId); else if (e.key === 'F2') this.rename(this.selId); else if (e.key === 'Enter') this.openItem(this.selId);
      });
      S.on(async w => {          // 필기할 때마다 오는 알림(dirty·sync)에는 다시 그리지 않고, 나머지도 한 번으로 모아 그림
        if (w === 'dirty' || w === 'sync') return;
        if (this.results && w === 'tree') this.results = await S.search(this.q);
        if (!this.rr) this.rr = requestAnimationFrame(() => { this.rr = 0; this.render(); });
      });
      this.render();
    }
    get cur() { return this.st.cur; }
    go(id) { this.el.classList.remove('showtree'); this.sp = null; this.st.cur = id; S.path(id).forEach(n => this.open.add(n.id)); this.selId = null; N.saveUi(); if (this.q) { this.q = ''; this.results = null; this.el.querySelector('.search').value = ''; } this.render(); }
    sorted(list) {
      const k = this.st.sort, dir = this.st.asc ? 1 : -1;
      const cmp = (a, b) => (k === 'name' ? a.name.localeCompare(b.name, 'ko', { numeric: true }) : (a[k] || 0) - (b[k] || 0)) * dir;
      return [...list.filter(n => n.t === 'f').sort(cmp), ...list.filter(n => n.t !== 'f').sort(cmp)];
    }
    render() {
      if (this.cur !== 'root' && (!S.get(this.cur) || S.get(this.cur).del)) this.st.cur = 'root';
      // 트리
      const row = (id, name, depth) => {
        const kids = S.children(id).filter(n => n.t === 'f').sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true })), op = this.open.has(id);
        return `<div class="trow${id === this.cur ? ' on' : ''}" data-id="${id}" data-nav="${id}" data-drop="${id}" style="padding-left:${6 + depth * 16}px">
          <span class="tg${kids.length ? '' : ' none'}${op ? ' op' : ''}" data-tog="${id}">${IC.chev}</span>${IC.folder}<span class="nm">${esc(name)}</span></div>` +
          (op ? kids.map(k => row(k.id, k.name, depth + 1)).join('') : '');
      };
      const sp = (k, ic, name, n) => `<div class="trow${this.sp === k ? ' on' : ''}" data-sp="${esc(k)}" style="padding-left:12px">${ic}<span class="nm">${esc(name)}</span>${n ? `<span class="cnt">${n}</span>` : ''}</div>`;
      const tags = S.allTags(); if (this.sp && this.sp.startsWith('tag:') && !tags.some(t => 'tag:' + t[0] === this.sp)) this.sp = null;
      this.tree.innerHTML = sp('recent', IC.clock, '최근 노트') + sp('fav', IC.star, '즐겨찾기') +
        '<div class="thead">폴더</div>' + row('root', '내 노트', 0).replace(/ on"/g, m => this.sp ? '"' : m) +
        (tags.length ? '<div class="thead">태그</div>' + tags.map(([t, n]) => sp('tag:' + t, IC.tag, t, n)).join('') : '') +
        '<div class="thead"></div>' + sp('trash', IC.bin, '휴지통', S.trash().length);
      const SPN = { recent: '최근 노트', fav: '즐겨찾기', trash: '휴지통' }, spName = this.sp && (SPN[this.sp] || '태그: ' + this.sp.slice(4)), inTrash = this.sp === 'trash';
      this.el.querySelectorAll('.xtools [data-act=note],.xtools [data-act=folder],.xtools [data-act=pdf]').forEach(b => b.hidden = !!this.sp);
      this.el.querySelector('[data-act=empty]').hidden = !inTrash;
      // 경로
      const path = [{ id: 'root', name: '내 노트' }, ...S.path(this.cur)];
      this.crumbs.innerHTML = this.results ? `<span class="crumb cur">"${esc(this.q)}" 검색 결과 ${this.results.length}개</span>` : this.sp ? `<span class="crumb cur">${esc(spName)}</span>` :
        path.map((n, i) => `<button class="crumb${i === path.length - 1 ? ' cur' : ''}" data-nav="${n.id}" data-drop="${n.id}">${esc(n.name)}</button>`).join('<span class="sep">›</span>');
      this.el.querySelector('[data-act=up]').disabled = this.cur === 'root';
      this.el.querySelector('[data-act=dir]').innerHTML = `<svg viewBox="0 0 24 24"><path d="${this.st.asc ? 'M12 19V5M6 11l6-6 6 6' : 'M12 5v14M6 13l6 6 6-6'}"/></svg>`;
      this.el.querySelector('[data-act=view]').innerHTML = this.st.view === 'grid' ? '<svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/></svg>';
      // 항목
      const why = new Map(); let list;
      const live = [...S.nodes.values()].filter(n => !n.del);
      if (this.results) { list = this.results.map(r => (why.set(r.n.id, r.why), r.n)); }
      else if (this.sp === 'recent') list = (N.ui.recent || []).map(id => S.get(id)).filter(n => n && !n.del);
      else if (this.sp === 'fav') list = live.filter(n => n.fav);
      else if (inTrash) list = S.trash().sort((a, b) => (b.dt || b.m) - (a.dt || a.m));
      else if (this.sp) list = live.filter(n => (n.tags || []).includes(this.sp.slice(4)));
      else list = S.children(this.cur);
      const flat = this.results || this.sp;
      if (this.sp !== 'recent' && !inTrash) list = this.sorted(list);
      const grid = this.st.view === 'grid';
      this.items.className = 'items ' + (grid ? 'grid' : 'list');
      const kind = n => n.t === 'f' ? '폴더' : n.pdf ? 'PDF 노트' : '노트';
      const sub = n => n.t === 'f' ? `항목 ${n.del ? S.family(n.id).length - 1 : S.children(n.id).length}개` : n.board ? '화이트보드' : `${n.pages.length}쪽`;
      const where = n => (flat ? `<span class="where">${esc(['내 노트', ...S.path(n.p).filter(x => !x.del).map(x => x.name)].join(' › '))}${why.get(n.id) ? ' · “' + esc(why.get(n.id)) + '”' : ''}</span>` : '') +
        (n.tags && !inTrash ? `<span class="tags">${n.tags.map(t => `<i>#${esc(t)}</i>`).join('')}</span>` : '');
      const star = n => n.fav && !inTrash ? '<b class="star" title="즐겨찾기">★</b>' : '';
      const more = '<button class="ib more" data-more title="이름 바꾸기·이동·삭제" aria-label="더 보기"><svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/></svg></button>';
      const html = list.map(n => {
        const ic = n.t === 'f' ? IC.folder : n.pdf ? IC.pdf : IC.note, sel = n.id === this.selId ? ' sel' : '', drop = n.t === 'f' ? ` data-drop="${n.id}"` : '';
        if (grid) {
          const th = n.t !== 'f' && N.thumbs.get(n.id);
          return `<div class="it card${sel}" data-id="${n.id}"${drop}><div class="thumb ${n.t === 'f' ? 'f' : 'n'}">${th ? `<img src="${th}" alt="">` : ic}</div>
            <div class="meta"><span class="nm" title="${esc(n.name)}">${star(n)}${esc(n.name)}</span>${more}</div><div class="sub">${sub(n)} · ${fmt(n.m).slice(0, 10)}</div>${where(n)}</div>`;
        }
        return `<div class="it row${sel}" data-id="${n.id}"${drop}>${ic}<span class="nm">${star(n)}${esc(n.name)}${where(n)}</span><span class="c2">${fmt(n.m)}</span><span class="c3">${kind(n)}</span><span class="c4">${sub(n)}</span>${more}</div>`;
      }).join('');
      const head = grid ? '' : '<div class="lhead"><span></span><span>이름</span><span class="c2">수정한 날짜</span><span class="c3">종류</span><span class="c4">크기</span><span></span></div>';
      this.items.innerHTML = list.length ? head + html : `<div class="empty">${this.results ? '검색 결과가 없습니다.' : inTrash ? '휴지통이 비어 있습니다.' : this.sp ? '여기에 해당하는 노트가 없습니다.' : '비어 있는 폴더입니다. 위의 “새 노트”로 시작하세요.'}</div>`;
    }
    click(e) {
      const t = e.target;
      const tog = t.closest('[data-tog]'); if (tog && !tog.classList.contains('none')) { const id = tog.dataset.tog; this.open.has(id) ? this.open.delete(id) : this.open.add(id); this.render(); return; }
      const more = t.closest('[data-more]'); if (more) { this.itemMenu(more.closest('.it').dataset.id, more); return; }
      const spr = t.closest('[data-sp]'); if (spr) { this.el.classList.remove('showtree'); this.sp = spr.dataset.sp; this.selId = null; this.q = ''; this.results = null; this.el.querySelector('.search').value = ''; this.render(); return; }
      const nav = t.closest('[data-nav]'); if (nav) { this.go(nav.dataset.nav); return; }
      const act = t.closest('[data-act]'); if (act) return this.action(act.dataset.act);
      const it = t.closest('.it');
      if (it) { if (this.lastType === 'mouse') { this.selId = it.dataset.id; this.items.querySelectorAll('.it.sel').forEach(x => x.classList.remove('sel')); it.classList.add('sel'); this.items.focus({ preventScroll: true }); } else this.openItem(it.dataset.id); }
      else if (t.closest('.items') && this.selId) { this.selId = null; this.render(); }
    }
    openItem(id) { const n = S.get(id); if (!n) return; if (n.del) return N.toast('휴지통에 있는 항목입니다. 먼저 복원해 주세요.'); n.t === 'f' ? this.go(id) : N.app.open(id); }
    async action(a) {
      const st = this.st;
      if (a === 'tree') { this.el.classList.toggle('notree'); this.el.classList.toggle('showtree'); }
      else if (a === 'up') { const n = S.get(this.cur); this.go(n ? n.p : 'root'); }
      else if (a === 'dir') { st.asc = !st.asc; N.saveUi(); this.render(); }
      else if (a === 'view') { st.view = st.view === 'grid' ? 'list' : 'grid'; N.saveUi(); this.render(); }
      else if (a === 'folder') { const name = await N.dlg.prompt('새 폴더', '새 폴더', '만들기'); if (name) S.newFolder(this.cur, name); }
      else if (a === 'note') { const r = await N.dlg.newNote(); if (r) { const n = await S.newNote(this.cur, r.name, { paged: r.paged }); N.app.open(n.id); } }
      else if (a === 'empty') { const n = S.trash().length; if (n && await N.dlg.confirm('휴지통 비우기', `휴지통의 항목 ${n}개를 완전히 지웁니다. 되돌릴 수 없습니다.`, '비우기')) S.trash().forEach(x => S.purge(x.id)); }
      else if (a === 'pdf') N.app.pickFile('application/pdf', f => N.pdf.import(f, this.cur));
    }
    itemMenu(id, at) {
      const n = S.get(id); if (!n) return;
      if (n.del) return N.menu(at, [
        { label: '복원', fn: () => { S.restore(id); N.toast(`“${n.name}” 을(를) 되살렸습니다.`); } },
        { label: '완전히 삭제', danger: true, fn: async () => { if (await N.dlg.confirm(`“${n.name}” 완전히 삭제`, '휴지통에서도 지워지며 되돌릴 수 없습니다.', '삭제')) S.purge(id); } },
      ]);
      const note = n.t === 'n';
      N.menu(at, [
        { label: '열기', fn: () => this.openItem(id) },
        ...(n.t === 'n' ? [{ label: '새 창으로 열기', fn: () => N.app.newWin(id) }] : []),
        { label: n.fav ? '즐겨찾기 해제' : '즐겨찾기에 추가', fn: () => S.setFav(id, !n.fav) },
        { label: '태그 편집', fn: async () => { const v = await N.dlg.prompt('태그 (쉼표로 구분)', (n.tags || []).join(', '), '저장', true); if (v != null) S.setTags(id, v.split(',')); } },
        ...(note ? [{ label: '이전 버전', fn: () => N.app.versions(id) }, { label: '링크 복사', fn: () => N.app.copyLink(id) }] : []),
        { label: '이름 바꾸기', fn: () => this.rename(id) },
        { label: '다른 폴더로 이동', fn: async () => { const to = await N.dlg.pickFolder(`“${n.name}” 이동`, id); if (to) { if (!S.move(id, to)) N.toast('그 폴더로는 옮길 수 없습니다.'); } } },
        { label: '삭제', danger: true, fn: () => this.del(id) },
      ]);
    }
    async rename(id) { const n = S.get(id); const name = await N.dlg.prompt('이름 바꾸기', n.name, '바꾸기'); if (name) S.rename(id, name); }
    async del(id) {
      const n = S.get(id), cnt = n.t === 'f' ? S.children(id).length : 0;
      if (await N.dlg.confirm(`“${n.name}” 삭제`, n.t === 'f' && cnt ? `폴더 안의 항목 ${cnt}개도 함께 휴지통으로 옮깁니다.` : '휴지통으로 옮깁니다. 휴지통에서 되살릴 수 있습니다.', '삭제')) { if (this.selId === id) this.selId = null; S.remove(id); }
    }
    // 끌어서 폴더로 이동 (마우스·펜은 바로, 손가락은 길게 누른 뒤)
    dragDown(e) {
      this.lastType = e.pointerType;
      const it = e.target.closest('.it'); if (!it || e.target.closest('[data-more]') || e.button > 0 || this.sp === 'trash') return;
      const id = it.dataset.id, sx = e.clientX, sy = e.clientY, touch = e.pointerType === 'touch'; let drag = null, armed = !touch, hot = null;
      const lp = touch ? setTimeout(() => { armed = true; start(sx, sy); }, 450) : 0;
      const start = (x, y) => {
        drag = el('div', 'ghost', document.body, S.get(id).name); it.classList.add('dragging'); this.el.classList.add('dragmode'); mv(x, y);
        if (navigator.vibrate && touch) try { navigator.vibrate(10); } catch (_) { }
      };
      const mv = (x, y) => {
        drag.style.transform = `translate(${x + 12}px,${y + 12}px)`;
        const t = document.elementFromPoint(x, y), d = t && t.closest('[data-drop]');
        const ok = d && d.dataset.drop !== id && d.dataset.drop !== S.get(id).p ? d : null;
        if (hot !== ok) { hot && hot.classList.remove('drop'); ok && ok.classList.add('drop'); hot = ok; }
      };
      const move = ev => {
        if (ev.pointerId !== e.pointerId) return;
        if (!drag) { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 8) { if (armed) start(ev.clientX, ev.clientY); else { clearTimeout(lp); done(); } } return; }
        mv(ev.clientX, ev.clientY);
      };
      const tm = ev => { if (drag) ev.preventDefault(); };
      const done = ev => {
        clearTimeout(lp); removeEventListener('pointermove', move); removeEventListener('pointerup', done); removeEventListener('pointercancel', done); removeEventListener('touchmove', tm);
        if (!drag) return;
        drag.remove(); it.classList.remove('dragging'); this.el.classList.remove('dragmode');
        if (hot) { hot.classList.remove('drop'); if (ev && ev.type === 'pointerup' && !S.move(id, hot.dataset.drop)) N.toast('그 폴더로는 옮길 수 없습니다.'); }
        const stop = c => { c.stopPropagation(); c.preventDefault(); }; addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => removeEventListener('click', stop, { capture: true }), 50);
      };
      addEventListener('pointermove', move); addEventListener('pointerup', done); addEventListener('pointercancel', done); addEventListener('touchmove', tm, { passive: false });
    }
  };
})();
