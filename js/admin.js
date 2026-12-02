/* 관리자 화면: 한 번 로그인 → AI 상황극(답변 잠금·현황) + 내가 그리는 수협의 미래(제출 마감·결과 HTML 등록) */
(function () {
  const cfg = window.APP_CONFIG || {};
  const DRAW_URL = /^https:\/\//.test(cfg.DRAW_API_URL || "") ? cfg.DRAW_API_URL : "";
  const view = document.getElementById('view');
  const modeEl = document.getElementById('mode');
  const REFRESH_MS = 10000;
  const MAX_SLOTS = 30;
  let refreshTimer = null;
  let busy = false;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = n => Number(n || 0).toLocaleString('ko-KR');
  const timeText = iso => iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '아직 없음';
  const kb = n => n > 1024 * 1024 ? (n / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(n / 1024)) + 'KB';

  const hasRole = API.isConnected();
  const hasDraw = !!DRAW_URL;
  const GAME_URL = /^https:\/\//.test(cfg.GAME_API_URL || "") ? cfg.GAME_API_URL : "";
  const hasGame = !!GAME_URL;
  const gameToken = () => API.store.get('games-admin-token', null);
  const ORCH_URL = /^https:\/\//.test(cfg.ORCH_API_URL || "") ? cfg.ORCH_API_URL : "";
  const hasOrch = !!ORCH_URL;
  const orchToken = () => API.store.get('orch-admin-token', null);
  const MAP_URL = /^https:\/\//.test(cfg.MAP_API_URL || "") ? cfg.MAP_API_URL : "";
  const hasMap = !!MAP_URL;
  const mapToken = () => API.store.get('map-admin-token', null);
  async function mapPost(body) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 30000);
    try {
      const res = await fetch(MAP_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), signal: ctl.signal, redirect: 'follow' });
      const data = await res.json();
      if (!data.ok) { const e = new Error(data.message || '요청 실패'); e.code = data.error; throw e; }
      return data;
    } finally { clearTimeout(t); }
  }
  async function orchPost(body) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 30000);
    try {
      const res = await fetch(ORCH_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), signal: ctl.signal, redirect: 'follow' });
      const data = await res.json();
      if (!data.ok) { const e = new Error(data.message || '요청 실패'); e.code = data.error; throw e; }
      return data;
    } finally { clearTimeout(t); }
  }
  async function gamePost(body) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 30000);
    try {
      const res = await fetch(GAME_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), signal: ctl.signal, redirect: 'follow' });
      const data = await res.json();
      if (!data.ok) { const e = new Error(data.message || '요청 실패'); e.code = data.error; throw e; }
      return data;
    } finally { clearTimeout(t); }
  }
  modeEl.textContent = hasRole || hasDraw ? '시트 연결됨' : '데모 모드';
  modeEl.classList.toggle('on', hasRole || hasDraw);

  /* ---------- 그림 저장 API ---------- */
  const drawToken = () => API.store.get('draw-admin-token', null);
  async function drawPost(body) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 60000);
    try {
      const res = await fetch(DRAW_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), signal: ctl.signal, redirect: 'follow' });
      const data = await res.json();
      if (!data.ok) { const e = new Error(data.message || '요청 실패'); e.code = data.error; throw e; }
      return data;
    } finally { clearTimeout(t); }
  }
  const drawAdmin = (action, extra) => drawPost(Object.assign({ action, token: drawToken() }, extra || {}));

  function stopRefresh() { if (refreshTimer) { clearTimeout(refreshTimer); refreshTimer = null; } }
  const loggedIn = () => !!(API.admin.token() || drawToken() || gameToken() || orchToken() || mapToken());

  /* ---------- 로그인 ---------- */
  function renderLogin(message) {
    stopRefresh();
    view.innerHTML =
      '<section class="card"><h2>관리자 로그인</h2>' +
      '<p class="sub">관리자 비밀번호를 입력하세요. 모든 메뉴(상황극·수협의 미래·게임 스테이션·AI 오케스트라·생각 지도)에 함께 로그인되고, 이 기기에서는 30일 동안 다시 묻지 않아요.</p>' +
      '<form id="login" autocomplete="off">' +
        '<label class="sr-only" for="pw">비밀번호</label>' +
        '<input class="field" id="pw" type="password" autocomplete="current-password" placeholder="비밀번호" required>' +
        '<button class="btn" id="login-btn" type="submit">로그인</button>' +
        '<p class="status' + (message ? ' err' : '') + '" id="login-status">' + esc(message || '') + '</p>' +
      '</form></section>';
    const form = document.getElementById('login'), pw = document.getElementById('pw');
    const btn = document.getElementById('login-btn'), st = document.getElementById('login-status');
    pw.focus();
    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      if (!pw.value) return;
      btn.disabled = true; btn.textContent = '확인 중…'; st.className = 'status'; st.textContent = '';
      const tries = [];
      if (hasRole) tries.push(API.admin.login(pw.value).then(() => null, e => '상황극: ' + (e.code ? e.message : '연결 실패')));
      if (hasGame) tries.push(gamePost({ action: 'admin_login', password: pw.value }).then(d => { API.store.set('games-admin-token', d.token); return null; }, e => '게임 스테이션: ' + (e.code ? e.message : '연결 실패')));
      if (hasMap) tries.push(mapPost({ action: 'admin_login', password: pw.value }).then(d => { API.store.set('map-admin-token', d.token); return null; }, e => '생각 지도: ' + (e.code ? e.message : '연결 실패')));
      if (hasOrch) tries.push(orchPost({ action: 'admin_login', password: pw.value }).then(d => { API.store.set('orch-admin-token', d.token); return null; }, e => 'AI 오케스트라: ' + (e.code ? e.message : '연결 실패')));
      if (hasDraw) tries.push(drawPost({ action: 'admin_login', password: pw.value }).then(d => { API.store.set('draw-admin-token', d.token); return null; }, e => '수협의 미래: ' + (e.code ? e.message : '연결 실패')));
      const errs = (await Promise.all(tries)).filter(Boolean);
      if (loggedIn()) { renderDashboard(errs); return; }
      btn.disabled = false; btn.textContent = '로그인';
      st.className = 'status err'; st.textContent = errs.join(' / ') || '로그인하지 못했어요.';
    });
  }

  /* ---------- 대시보드 ---------- */
  function renderDashboard(notes) {
    stopRefresh();
    view.innerHTML =
      (notes && notes.length ? '<p class="status err" style="margin:0 0 12px">' + esc(notes.join(' / ')) + '</p>' : '') +
      '<h2 class="sec-title">AI 상황극</h2><div id="roleArea"></div>' +
      '<h2 class="sec-title">내가 그리는 수협의 미래</h2><div id="drawArea"></div>' +
      '<h2 class="sec-title">신입직원 게임 스테이션</h2><div id="gameArea"></div>' +
      '<h2 class="sec-title">수협 AI 오케스트라</h2><div id="orchArea"></div>' +
      '<h2 class="sec-title">100명의 생각 지도</h2><div id="mapArea"></div>' +
      '<p style="text-align:center"><button class="btn ghost" id="logout" type="button">로그아웃</button></p>';
    document.getElementById('logout').onclick = logout;
    loadRole();
    loadDraw();
    loadGame();
    loadOrch();
    loadMap();
  }
  async function logout() {
    stopRefresh();
    const t = drawToken(), gt = gameToken(), ot = orchToken();
    API.store.set('orch-admin-token', null);
    const mt = mapToken(); API.store.set('map-admin-token', null);
    if (mt && hasMap) mapPost({ action: 'admin_logout', token: mt }).catch(() => {});
    if (ot && hasOrch) orchPost({ action: 'admin_logout', token: ot }).catch(() => {});
    API.store.set('draw-admin-token', null);
    API.store.set('games-admin-token', null);
    if (gt && hasGame) gamePost({ action: 'admin_logout', token: gt }).catch(() => {});
    if (t && hasDraw) drawPost({ action: 'admin_logout', token: t }).catch(() => {});
    await API.admin.logout();
    renderLogin('로그아웃했어요.');
  }
  function areaMsg(id, title, text) {
    const el = document.getElementById(id); if (!el) return;
    el.innerHTML = '<section class="card"><p class="sub" style="margin:0"><b>' + esc(title) + '</b> ' + esc(text) + '</p></section>';
  }

  /* ----- AI 상황극 ----- */
  async function loadRole(silent) {
    const area = document.getElementById('roleArea'); if (!area) return;
    if (!hasRole) { areaMsg('roleArea', '시트 미연결.', 'js/config.js의 API_URL을 설정하세요.'); return; }
    if (!API.admin.token()) { areaMsg('roleArea', '로그인되지 않았어요.', '비밀번호가 상황극 시트(설정 탭)와 다를 수 있어요. 로그아웃 후 다시 로그인해 보세요.'); return; }
    if (!silent) area.innerHTML = '<p class="loading">불러오는 중…</p>';
    try {
      const data = await API.admin.stats();
      renderRole(data.locked, data.stats);
    } catch (e) {
      if (e.code === 'auth') { API.store.set('admin-token', null); areaMsg('roleArea', '로그인이 만료됐어요.', '로그아웃 후 다시 로그인해 주세요.'); return; }
      if (!silent) areaMsg('roleArea', '불러오지 못했어요.', e.message || '');
    }
    stopRefresh();
    refreshTimer = setTimeout(() => { if (!busy) loadRole(true); }, REFRESH_MS);
  }
  function renderRole(locked, st) {
    st = st || { scenarios: [] };
    const rows = (st.scenarios || []).map(s => '<tr><td>' + esc(s.title) + '</td><td>' + num(s.total) + '</td></tr>').join('');
    document.getElementById('roleArea').innerHTML =
      '<section class="card"><h2>메뉴 상태</h2>' +
        '<div class="lock-state' + (locked ? ' is-locked' : '') + '"><span class="light"></span><strong>' + (locked ? '비활성' : '활성') + '</strong></div>' +
        '<p class="sub">' + (locked ? '메인 화면에서 닫혀 있어 참여자가 들어올 수 없어요.' : '참여자가 들어와 답변할 수 있어요.') + '</p>' +
        '<button class="btn' + (locked ? '' : ' danger') + '" id="roleToggle" type="button">' + (locked ? '활성화' : '비활성화') + '</button>' +
        '<p class="status" id="roleStatus"></p></section>' +
      '<section class="card"><h2>제출 현황</h2>' +
        '<div class="tiles"><div class="tile"><span>전체 답변</span><b>' + num(st.total) + '</b></div><div class="tile"><span>참여자</span><b>' + num(st.participants) + '</b></div><div class="tile"><span>마지막 제출</span><b style="font-size:16px">' + esc(timeText(st.lastAt)) + '</b></div></div>' +
        '<table class="by-scene"><thead><tr><th>상황</th><th>답변</th></tr></thead><tbody>' + (rows || '<tr><td colspan="2">상황 없음</td></tr>') + '</tbody></table></section>';
    document.getElementById('roleToggle').onclick = async e => {
      const b = e.currentTarget; busy = true; b.disabled = true; b.textContent = '바꾸는 중…';
      try { await API.admin.setLocked(!locked); } catch (err) { document.getElementById('roleStatus').textContent = '바꾸지 못했어요.'; }
      busy = false; loadRole(true);
    };
  }

  /* ----- 내가 그리는 수협의 미래 ----- */
  async function loadDraw() {
    const area = document.getElementById('drawArea'); if (!area) return;
    if (!hasDraw) { areaMsg('drawArea', '드라이브 미연결.', 'js/config.js의 DRAW_API_URL을 설정하세요.'); return; }
    if (!drawToken()) { areaMsg('drawArea', '로그인되지 않았어요.', '그림 저장 Apps Script의 ADMIN_PASSWORD가 입력한 비밀번호와 같은지 확인하세요.'); return; }
    area.innerHTML = '<p class="loading">불러오는 중…</p>';
    try { renderDraw(await drawAdmin('admin_info')); }
    catch (e) {
      if (e.code === 'auth') { API.store.set('draw-admin-token', null); areaMsg('drawArea', '로그인이 만료됐어요.', '로그아웃 후 다시 로그인해 주세요.'); return; }
      areaMsg('drawArea', '불러오지 못했어요.', e.message || '');
    }
  }
  function renderDraw(d) {
    const pages = d.pages || [];
    const byNo = {}; pages.forEach(p => { byNo[p.no] = p; });
    const maxNo = Math.min(MAX_SLOTS, Math.max(3, pages.length ? pages[pages.length - 1].no + 1 : 1));
    let slots = '';
    for (let no = 1; no <= maxNo; no++) {
      const p = byNo[no];
      slots += '<li class="slot' + (p ? ' on' : '') + '"><b class="no">' + no + '</b>' +
        '<div class="meta">' + (p ? '<strong>' + esc(p.title || p.name) + '</strong><span>' + esc(p.name) + ' · ' + kb(p.size) + ' · ' + esc(p.updatedAt) + '</span>' : '<span>비어 있음</span>') + '</div>' +
        '<div class="acts"><label class="btn sm">' + (p ? '교체' : 'HTML 올리기') + '<input type="file" accept=".html,.htm,text/html" data-no="' + no + '" hidden></label>' +
        (p ? '<button class="btn sm ghost" type="button" data-del="' + no + '">삭제</button>' : '') + '</div></li>';
    }
    document.getElementById('drawArea').innerHTML =
      '<section class="card"><h2>메뉴 상태</h2>' +
        '<div class="lock-state' + (d.locked ? ' is-locked' : '') + '"><span class="light"></span><strong>' + (d.locked ? '비활성' : '활성') + '</strong></div>' +
        '<p class="sub">지금까지 저장된 작품 <b>' + num(d.count) + '</b>개. ' + (d.locked ? '메인 화면에서 닫혀 있어 그리기·제출을 할 수 없어요.' : '참여자가 들어와 그리고 제출할 수 있어요.') + '</p>' +
        '<button class="btn' + (d.locked ? '' : ' danger') + '" id="drawToggle" type="button">' + (d.locked ? '활성화' : '비활성화') + '</button>' +
        '<p class="status" id="drawStatus"></p></section>' +
      '<section class="card"><h2>결과 화면(HTML) 등록</h2>' +
        '<p class="sub">번호마다 HTML 파일을 올리면 참여자 화면 아래에 <b>1, 2, 3</b> 버튼이 생기고, 누르면 그 화면이 열려요. 파일이 있는 번호만 보여요.</p>' +
        '<label class="field-label" for="pageTitle">버튼 제목 (선택, 올릴 때 함께 저장)</label>' +
        '<input class="field" id="pageTitle" maxlength="40" placeholder="예: AI가 완성한 수협의 미래 갤러리">' +
        '<ul class="slots">' + slots + '</ul>' +
        '<p class="status" id="pageStatus"></p></section>';
    document.getElementById('drawToggle').onclick = async e => {
      const b = e.currentTarget; b.disabled = true; b.textContent = '바꾸는 중…';
      try { await drawAdmin('admin_lock', { locked: !d.locked }); loadDraw(); }
      catch (err) { b.disabled = false; document.getElementById('drawStatus').textContent = err.message || '바꾸지 못했어요.'; }
    };
    const ps = document.getElementById('pageStatus');
    document.querySelectorAll('#drawArea input[type=file]').forEach(inp => inp.addEventListener('change', async () => {
      const f = inp.files && inp.files[0]; if (!f) return;
      const no = Number(inp.dataset.no);
      if (f.size > 15 * 1024 * 1024) { ps.className = 'status err'; ps.textContent = '15MB 이하 파일만 올릴 수 있어요.'; return; }
      ps.className = 'status'; ps.textContent = no + '번에 올리는 중… (' + kb(f.size) + ')';
      try {
        const html = await f.text();
        await drawAdmin('admin_page_put', { no, name: f.name, title: document.getElementById('pageTitle').value.trim(), html });
        await loadDraw();
        const p2 = document.getElementById('pageStatus'); if (p2) p2.textContent = no + '번에 등록했어요. 참여자 화면에 ' + no + ' 버튼이 보여요.';
      } catch (err) { ps.className = 'status err'; ps.textContent = err.message || '올리지 못했어요.'; }
    }));
    document.querySelectorAll('#drawArea [data-del]').forEach(btn => {
      let armed = false;
      btn.addEventListener('click', async () => {
        const no = Number(btn.dataset.del);
        if (!armed) { armed = true; btn.textContent = '정말 삭제?'; btn.classList.add('danger'); setTimeout(() => { armed = false; btn.textContent = '삭제'; btn.classList.remove('danger'); }, 3000); return; }
        btn.disabled = true;
        try { await drawAdmin('admin_page_delete', { no }); loadDraw(); }
        catch (err) { ps.className = 'status err'; ps.textContent = err.message || '삭제하지 못했어요.'; }
      });
    });
  }

  /* ----- 신입직원 게임 스테이션 ----- */
  let gameTimer = null;
  async function loadGame(silent) {
    const area = document.getElementById('gameArea'); if (!area) return;
    clearTimeout(gameTimer);
    if (!hasGame) { areaMsg('gameArea', '시트 미연결.', 'js/config.js의 GAME_API_URL을 설정하세요.'); return; }
    if (!gameToken()) { areaMsg('gameArea', '로그인되지 않았어요.', '게임 스테이션 Apps Script의 ADMIN_PASSWORD가 입력한 비밀번호와 같은지 확인하세요.'); return; }
    if (!silent) area.innerHTML = '<p class="loading">불러오는 중…</p>';
    try { renderGame(await gamePost({ action: 'admin_info', token: gameToken() })); }
    catch (e) {
      if (e.code === 'auth') { API.store.set('games-admin-token', null); areaMsg('gameArea', '로그인이 만료됐어요.', '로그아웃 후 다시 로그인해 주세요.'); return; }
      if (!silent) areaMsg('gameArea', '불러오지 못했어요.', e.message || '');
    }
    gameTimer = setTimeout(() => { if (document.getElementById('gameArea')) loadGame(true); }, REFRESH_MS);
  }
  function renderGame(d) {
    const st = d.stats || { games: [] };
    const rows = (st.games || []).map(g => '<tr><td>' + esc(g.title) + '</td><td>' + num(g.plays) + '</td><td>' + num(g.wins) + '</td><td>' + num(g.now) + '</td></tr>').join('');
    document.getElementById('gameArea').innerHTML =
      '<section class="card"><h2>메뉴 상태</h2>' +
        '<div class="lock-state' + (d.locked ? ' is-locked' : '') + '"><span class="light"></span><strong>' + (d.locked ? '비활성' : '활성') + '</strong></div>' +
        '<p class="sub">' + (d.locked ? '활성화하면 점수 탭을 비우고 <b>0점부터</b> 시작해요.' : '시작: ' + esc(st.startedAt || '-') + ' · 참여자가 게임을 하며 점수를 쌓고 있어요.') + '</p>' +
        '<button class="btn' + (d.locked ? '' : ' danger') + '" id="gameToggle" type="button">' + (d.locked ? '활성화 (0점부터)' : '비활성화') + '</button>' +
        '<p class="status" id="gameStatus"></p></section>' +
      '<section class="card"><h2>실시간 현황</h2><p class="sub">10초마다 새로 고쳐요. 같은 내용이 시트 \'현황\' 탭에 계속 덮어써져요.</p>' +
        '<div class="tiles"><div class="tile"><span>지금 접속</span><b>' + num(st.online) + '</b></div><div class="tile"><span>참여자</span><b>' + num(st.participants) + '</b></div><div class="tile"><span>완료한 게임</span><b>' + num(st.plays) + '</b></div></div>' +
        '<div class="tiles"><div class="tile"><span>성공</span><b>' + num(st.wins) + '</b></div><div class="tile"><span>실패</span><b>' + num(st.fails) + '</b></div><div class="tile"><span>총점 합계</span><b>' + num(st.points) + '</b></div></div>' +
        '<table class="by-scene"><thead><tr><th>게임</th><th>완료</th><th>성공</th><th>지금</th></tr></thead><tbody>' + rows + '</tbody></table></section>';
    const btn = document.getElementById('gameToggle');
    let armed = false;
    btn.onclick = async () => {
      if (d.locked && !armed) { armed = true; btn.textContent = '정말 0점부터 시작할까요? (한 번 더 누르기)'; setTimeout(() => { if (armed) { armed = false; btn.textContent = '활성화 (0점부터)'; } }, 4000); return; }
      btn.disabled = true; btn.textContent = '바꾸는 중…';
      try { await gamePost({ action: 'admin_lock', token: gameToken(), locked: !d.locked }); loadGame(true); }
      catch (e) { btn.disabled = false; document.getElementById('gameStatus').textContent = e.message || '바꾸지 못했어요.'; }
    };
  }

  /* ----- 100명의 생각 지도 ----- */
  async function loadMap() {
    const area = document.getElementById('mapArea'); if (!area) return;
    const note = '<p class="sub">대형 화면(지도)은 강의장 PC에서 <b>local/thought-map/start.bat</b>을 실행하면 열려요. 같은 관리자 비밀번호로 로그인해요.</p>';
    if (!hasMap) { area.innerHTML = '<section class="card"><p class="sub"><b>시트 미연결.</b> js/config.js의 MAP_API_URL을 설정하세요.</p>' + note + '</section>'; return; }
    if (!mapToken()) { areaMsg('mapArea', '로그인되지 않았어요.', '생각 지도 Apps Script의 ADMIN_PASSWORD가 입력한 비밀번호와 같은지 확인하세요.'); return; }
    area.innerHTML = '<p class="loading">불러오는 중…</p>';
    let d;
    try { d = await mapPost({ action: 'admin_info', token: mapToken() }); }
    catch (e) {
      if (e.code === 'auth') { API.store.set('map-admin-token', null); areaMsg('mapArea', '로그인이 만료됐어요.', '로그아웃 후 다시 로그인해 주세요.'); return; }
      areaMsg('mapArea', '불러오지 못했어요.', e.message || ''); return;
    }
    area.innerHTML = '<section class="card"><h2>메뉴 상태</h2>' +
      '<div class="lock-state' + (d.locked ? ' is-locked' : '') + '"><span class="light"></span><strong>' + (d.locked ? '비활성' : '활성') + '</strong></div>' +
      '<p class="sub">지금까지 생각 <b>' + num(d.count) + '</b>개. ' + (d.locked ? '활성화하면 답변을 비우고 <b>새로 시작</b>해요.' : '시작: ' + esc(d.startedAt || '-')) + '</p>' + note +
      '<button class="btn' + (d.locked ? '' : ' danger') + '" id="mapToggle" type="button">' + (d.locked ? '활성화 (새로 시작)' : '비활성화') + '</button>' +
      '<p class="status" id="mapStatus"></p></section>';
    const btn = document.getElementById('mapToggle'); let armed = false;
    btn.onclick = async () => {
      if (d.locked && !armed) { armed = true; btn.textContent = '답변을 비우고 시작할까요? (한 번 더 누르기)'; setTimeout(() => { if (armed) { armed = false; btn.textContent = '활성화 (새로 시작)'; } }, 4000); return; }
      btn.disabled = true; btn.textContent = '바꾸는 중…';
      try { await mapPost({ action: 'admin_lock', token: mapToken(), locked: !d.locked }); loadMap(); }
      catch (e) { btn.disabled = false; document.getElementById('mapStatus').textContent = e.message || '바꾸지 못했어요.'; }
    };
  }

  /* ----- 수협 AI 오케스트라 ----- */
  async function loadOrch() {
    const area = document.getElementById('orchArea'); if (!area) return;
    const link = '<a class="btn" href="orchestra-admin.html" target="_blank" rel="noopener">진행자 화면 열기 (PC · 실시간 집계 · Gemini 프롬프트)</a>';
    if (!hasOrch) { area.innerHTML = '<section class="card"><p class="sub"><b>시트 미연결.</b> js/config.js의 ORCH_API_URL을 설정하세요. 지금은 진행자 화면을 샘플 응답으로 미리 볼 수 있어요.</p>' + link + '</section>'; return; }
    if (!orchToken()) { areaMsg('orchArea', '로그인되지 않았어요.', '오케스트라 Apps Script의 ADMIN_PASSWORD가 입력한 비밀번호와 같은지 확인하세요.'); return; }
    area.innerHTML = '<p class="loading">불러오는 중…</p>';
    let d;
    try { d = await orchPost({ action: 'admin_info', token: orchToken() }); }
    catch (e) {
      if (e.code === 'auth') { API.store.set('orch-admin-token', null); areaMsg('orchArea', '로그인이 만료됐어요.', '로그아웃 후 다시 로그인해 주세요.'); return; }
      areaMsg('orchArea', '불러오지 못했어요.', e.message || ''); return;
    }
    area.innerHTML = '<section class="card"><h2>메뉴 상태</h2>' +
      '<div class="lock-state' + (d.locked ? ' is-locked' : '') + '"><span class="light"></span><strong>' + (d.locked ? '비활성' : '활성') + '</strong></div>' +
      '<p class="sub">지금까지 응답 <b>' + num(d.count) + '</b>명. ' + (d.locked ? '활성화하면 응답을 비우고 <b>새로 시작</b>해요.' : '시작: ' + esc(d.startedAt || '-')) + '</p>' +
      '<button class="btn' + (d.locked ? '' : ' danger') + '" id="orchToggle" type="button">' + (d.locked ? '활성화 (새로 시작)' : '비활성화') + '</button> ' + link +
      '<p class="status" id="orchStatus"></p></section>';
    const btn = document.getElementById('orchToggle'); let armed = false;
    btn.onclick = async () => {
      if (d.locked && !armed) { armed = true; btn.textContent = '응답을 비우고 시작할까요? (한 번 더 누르기)'; setTimeout(() => { if (armed) { armed = false; btn.textContent = '활성화 (새로 시작)'; } }, 4000); return; }
      btn.disabled = true; btn.textContent = '바꾸는 중…';
      try { await orchPost({ action: 'admin_lock', token: orchToken(), locked: !d.locked }); loadOrch(); }
      catch (e) { btn.disabled = false; document.getElementById('orchStatus').textContent = e.message || '바꾸지 못했어요.'; }
    };
  }

  document.addEventListener('visibilitychange', () => { if (!document.hidden && API.admin.token() && document.getElementById('roleToggle')) loadRole(true); });

  if (!hasRole && !hasDraw && !hasGame && !hasOrch && !hasMap) {
    view.innerHTML = '<section class="card"><h2>연결된 시트가 없어요</h2><p class="sub">js/config.js의 API_URL, DRAW_API_URL을 설정하세요.</p><a class="btn ghost" href="index.html">메인으로</a></section>';
  } else if (location.hash === '#relogin') { history.replaceState(null, '', 'admin.html'); logout(); }
  else if (loggedIn()) renderDashboard();
  else renderLogin();
})();
