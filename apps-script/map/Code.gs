/**
 * 100명의 생각 지도 — 답변 중계 Apps Script (독립 프로젝트)
 *
 * 하는 일
 *  - 신입직원이 '기대하는 것' / '걱정하는 것'을 여러 번 보낼 수 있음 → 시트 '답변' 탭에 한 줄씩
 *  - 강의장 PC의 로컬 엔진(local/thought-map/engine.py)이 2초마다 새 답변을 가져가 Ollama로 묶고,
 *    그룹 번호·이름을 다시 이 시트에 써 줌 → 휴대폰에 '내 의견이 속한 그룹'이 보임
 *  - 참가자가 "내 의견은 저 그룹이 아닌데요" → 다른 그룹(또는 새 그룹)으로 옮기기 요청 → 엔진이 반영
 *  - 관리자가 메인 화면에서 [활성화]를 누르면 답변을 비우고 처음부터
 *
 * 처음 한 번만
 *  1. script.google.com → 새 프로젝트 → 이 코드 붙여 넣기 → 저장
 *  2. setup 실행 (권한 허용) → 내 드라이브에 '100명의 생각 지도_답변' 시트가 생깁니다.
 *  3. 프로젝트 설정(⚙) → 스크립트 속성 → ADMIN_PASSWORD (다른 메뉴와 같은 비밀번호 권장)
 *  4. 배포 → 새 배포 → 웹 앱 / 실행: 나 / 액세스: 모든 사용자 → 주소를 js/config.js 의 MAP_API_URL 과
 *     local/thought-map/config.json 의 api_url 에
 *  코드를 고친 뒤에는: 배포 → 배포 관리 → ✏️ → 버전 '새 버전' → 배포 (주소 그대로)
 */

const SHEET_NAME = '100명의 생각 지도_답변';
const TAB = '답변', GROUP_TAB = '그룹';
const HEAD = ['번호', '시각', '참여자', '종류', '내용', '그룹', '그룹 이름', '옮기기 요청', '숨김'];
const KINDS = ['기대', '걱정'];
const TEXT_MIN = 2, TEXT_MAX = 40;
const PER_DEVICE_MAX = 30, GAP_SEC = 4;
const TOKEN_DAYS = 30;
const BAD_WORDS = ['시발', '씨발', '씨바', 'ㅅㅂ', 'ㅆㅂ', '병신', 'ㅂㅅ', '개새', '새끼', '좆', '존나', '지랄', '염병', 'fuck', 'shit', 'bitch'];

/* ---------------- 처음 설정 ---------------- */
function setup() {
  const ss = book_(true);
  sheet_(ss); groupSheet_(ss);
  const p = props_();
  if (!p.getProperty('LOCKED')) p.setProperty('LOCKED', 'Y');
  Logger.log('준비 완료! 답변 시트: ' + ss.getUrl());
}
const props_ = () => PropertiesService.getScriptProperties();
const cache_ = () => CacheService.getScriptCache();
function book_(create) {
  const id = props_().getProperty('SHEET_ID');
  if (id) { try { return SpreadsheetApp.openById(id); } catch (e) {} }
  if (!create) throw new Error('답변 시트가 없습니다. setup을 먼저 실행하세요.');
  const ss = SpreadsheetApp.create(SHEET_NAME);
  props_().setProperty('SHEET_ID', ss.getId());
  return ss;
}
function sheet_(ss) {
  let sh = ss.getSheetByName(TAB);
  if (!sh) {
    const first = ss.getSheets()[0];
    sh = (first.getName() === '시트1' || first.getName() === 'Sheet1') && first.getLastRow() === 0 ? first.setName(TAB) : ss.insertSheet(TAB);
    sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold').setBackground('#263a6b').setFontColor('#ffffff');
    sh.getRange('B:B').setNumberFormat('@');
    sh.setFrozenRows(1); sh.setColumnWidth(5, 320); sh.setColumnWidth(7, 160);
  }
  return sh;
}
function groupSheet_(ss) {
  let sh = ss.getSheetByName(GROUP_TAB);
  if (!sh) { sh = ss.insertSheet(GROUP_TAB); sh.setColumnWidth(3, 180); sh.setColumnWidth(5, 520); }
  return sh;
}

/* ---------------- 웹 앱 ---------------- */
function doGet(e) {
  const p = (e && e.parameter) || {};
  try {
    if (p.action === 'status') return json_({ ok: true, locked: isLocked_(), count: count_() });
    if (p.action === 'board') return json_(Object.assign({ ok: true, locked: isLocked_(), count: count_() }, board_()));
    if (p.action === 'mine') return json_({ ok: true, mine: mine_(clean_(p.deviceId, 30)) });
    return json_({ ok: true, message: '100명의 생각 지도 작동 중', locked: isLocked_() });
  } catch (err) { return json_({ ok: false, error: 'server', message: String(err && err.message || err) }); }
}
function doPost(e) {
  try {
    const b = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    switch (b.action) {
      case 'submit': return json_(submit_(b));
      case 'move': return json_(move_(b));
      case 'admin_login': return json_(adminLogin_(b.password));
      case 'admin_logout': removeToken_(b.token); return json_({ ok: true });
    }
    if (String(b.action || '').indexOf('admin_') === 0 || String(b.action || '').indexOf('engine_') === 0) {
      if (!checkToken_(b.token)) return json_({ ok: false, error: 'auth', message: '다시 로그인해 주세요.' });
      if (b.action === 'admin_info') return json_({ ok: true, locked: isLocked_(), count: count_(), startedAt: props_().getProperty('STARTED_AT') || '' });
      if (b.action === 'admin_lock') return json_(setLock_(!!b.locked));
      if (b.action === 'engine_pull') return json_(pull_(b.rev));
      if (b.action === 'engine_push') return json_(push_(b));
      if (b.action === 'engine_hide') return json_(hide_(String(b.id || ''), !!b.hidden));
    }
    return json_({ ok: false, error: 'unknown', message: '알 수 없는 요청' });
  } catch (err) { return json_({ ok: false, error: 'server', message: String(err && err.message || err) }); }
}

/* ---------------- 답변 ---------------- */
function isLocked_() { return props_().getProperty('LOCKED') !== 'N'; }
const clean_ = (v, n) => String(v == null ? '' : v).replace(/[^\w\-가-힣]/g, '').slice(0, n);
const rev_ = () => Number(props_().getProperty('REV') || 0);
function bump_() { props_().setProperty('REV', String(rev_() + 1)); cache_().remove('count'); }
function count_() {
  const c = cache_(), v = c.get('count');
  if (v != null) return Number(v);
  const n = Math.max(0, sheet_(book_(false)).getLastRow() - 1);
  c.put('count', String(n), 30);
  return n;
}
function text_(t) { return String(t || '').replace(/[\u0000-\u001F<>]/g, ' ').replace(/\s+/g, ' ').trim(); }
function hasBad_(t) { const s = String(t).toLowerCase().replace(/\s/g, ''); return BAD_WORDS.some(w => s.indexOf(w) >= 0); }

function submit_(b) {
  const dev = clean_(b.deviceId, 30);
  const items = [['기대', text_(b.hope)], ['걱정', text_(b.worry)]].filter(x => x[1]);
  if (!dev || !items.length) return { ok: false, error: 'bad', message: '기대나 걱정 중 하나는 적어 주세요.' };
  for (const [k, t] of items) {
    const n = Array.from(t).length;
    if (n < TEXT_MIN || n > TEXT_MAX) return { ok: false, error: 'bad', message: k + '은(는) ' + TEXT_MIN + '~' + TEXT_MAX + '자로 적어 주세요.' };
    if (hasBad_(t)) return { ok: false, error: 'badword', message: '모두가 보는 화면이에요. 고운 말로 다시 적어 주세요.' };
  }
  if (isLocked_()) return { ok: false, error: 'locked', message: '아직 열리지 않았어요. 진행자가 열면 보내 주세요.' };
  const c = cache_();
  if (c.get('gap:' + dev)) return { ok: false, error: 'slow', message: '조금만 천천히! 몇 초 뒤에 다시 보내 주세요.' };
  const used = Number(c.get('n:' + dev) || 0);
  if (used + items.length > PER_DEVICE_MAX) return { ok: false, error: 'max', message: '한 사람당 ' + PER_DEVICE_MAX + '개까지 보낼 수 있어요.' };
  const tz = Session.getScriptTimeZone() || 'Asia/Seoul', at = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm:ss');
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const p = props_(); let seq = Number(p.getProperty('SEQ') || 0);
    const rows = items.map(([k, t]) => { seq++; return ['A' + seq, at, dev, k, /^[=+\-@]/.test(t) ? "'" + t : t, '', '', '', '']; });
    const sh = sheet_(book_(false));
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, HEAD.length).setValues(rows);
    p.setProperty('SEQ', String(seq));
    bump_();
    c.put('gap:' + dev, '1', GAP_SEC); c.put('n:' + dev, String(used + items.length), 21600);
    return { ok: true, items: rows.map(r => ({ id: r[0], kind: r[3], text: String(r[4]).replace(/^'/, ''), at })) };
  } finally { lock.releaseLock(); }
}
function rowObj_(v) {
  return { id: String(v[0]), at: String(v[1]), dev: String(v[2]), kind: String(v[3]), text: String(v[4]).replace(/^'/, ''),
           group: String(v[5] || ''), groupName: String(v[6] || ''), move: String(v[7] || ''), hidden: String(v[8]).toUpperCase() === 'Y' };
}
function rows_() {
  const sh = sheet_(book_(false));
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, HEAD.length).getDisplayValues().filter(v => v[0]).map(rowObj_);
}
function findRow_(sh, id) {
  if (sh.getLastRow() < 2) return 0;
  const c = sh.getRange(2, 1, sh.getLastRow() - 1, 1).createTextFinder(id).matchEntireCell(true).findNext();
  return c ? c.getRow() : 0;
}
function mine_(dev) {
  if (!dev) return [];
  return rows_().filter(r => r.dev === dev && !r.hidden).map(r => ({ id: r.id, kind: r.kind, text: r.text, at: r.at }));
}
// 참가자: 내 의견을 다른 그룹(그룹 번호) 또는 'new'(어디에도 안 맞아요)로 옮겨 달라고 요청
function move_(b) {
  const dev = clean_(b.deviceId, 30), id = clean_(b.id, 12), to = clean_(b.to, 20);
  if (!dev || !id || !to) return { ok: false, error: 'bad', message: '잘못된 요청' };
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = sheet_(book_(false)), r = findRow_(sh, id);
    if (!r) return { ok: false, error: 'missing', message: '의견을 찾지 못했어요.' };
    const v = sh.getRange(r, 1, 1, HEAD.length).getValues()[0];
    if (String(v[2]) !== dev) return { ok: false, error: 'owner', message: '내 의견만 옮길 수 있어요.' };
    sh.getRange(r, 8).setValue(to);
    bump_();
    return { ok: true };
  } finally { lock.releaseLock(); }
}

/* ---------------- 지도(엔진이 써 준 결과) — 휴대폰은 캐시만 읽음 ---------------- */
function board_() {
  const c = cache_(), s = c.get('board');
  if (s) { try { return JSON.parse(s); } catch (e) {} }
  const p = props_().getProperty('BOARD_GROUPS');
  return { groups: p ? JSON.parse(p) : [], assign: {} , engineAt: '' };
}
function pull_(knownRev) {
  const rev = rev_();
  const base = { ok: true, rev, locked: isLocked_(), startedAt: props_().getProperty('STARTED_AT') || '' };
  if (knownRev != null && Number(knownRev) === rev) { base.same = true; return base; }
  base.rows = rows_().map(r => ({ id: r.id, at: r.at, kind: r.kind, text: r.text, move: r.move, hidden: r.hidden }));
  return base;
}
// 엔진 → 그룹 목록·답변별 그룹 / 처리한 옮기기 요청은 지움
function push_(b) {
  const groups = (Array.isArray(b.groups) ? b.groups : []).slice(0, 80).map(g => ({ id: clean_(g.id, 20), kind: KINDS.indexOf(g.kind) >= 0 ? g.kind : '', name: text_(g.name).slice(0, 20), size: Number(g.size) || 0 }));
  const assign = {};
  Object.keys(b.assign || {}).slice(0, 3000).forEach(id => { assign[clean_(id, 12)] = clean_(b.assign[id], 20); });
  const tz = Session.getScriptTimeZone() || 'Asia/Seoul';
  const board = { groups, assign, engineAt: Utilities.formatDate(new Date(), tz, 'HH:mm:ss') };
  cache_().put('board', JSON.stringify(board), 21600);
  try { props_().setProperty('BOARD_GROUPS', JSON.stringify(groups)); } catch (e) {}
  if (b.writeSheet) {
    const lock = LockService.getScriptLock();
    lock.waitLock(25000);
    try {
      const ss = book_(false), sh = sheet_(ss);
      const names = {}; groups.forEach(g => { names[g.id] = g.name; });
      const done = {}; (b.movesDone || []).forEach(id => { done[clean_(id, 12)] = 1; });
      if (sh.getLastRow() > 1) {
        const n = sh.getLastRow() - 1, ids = sh.getRange(2, 1, n, 1).getValues(), mv = sh.getRange(2, 8, n, 1).getValues();
        const out = ids.map((v, i) => { const g = assign[String(v[0])] || ''; return [g, names[g] || '']; });
        sh.getRange(2, 6, n, 2).setValues(out);
        if (Object.keys(done).length) sh.getRange(2, 8, n, 1).setValues(mv.map((m, i) => [done[String(ids[i][0])] ? '' : m[0]]));
      }
      const gs = groupSheet_(ss); gs.clearContents();
      const rows = [['그룹', '종류', '이름', '답변 수', '대표 답변']].concat((b.report || []).slice(0, 80).map(g => [g.id, g.kind, g.name, g.size, String(g.samples || '').slice(0, 1500)]));
      gs.getRange(1, 1, rows.length, 5).setValues(rows);
      gs.getRange(1, 1, 1, 5).setFontWeight('bold').setBackground('#263a6b').setFontColor('#ffffff');
    } finally { lock.releaseLock(); }
  }
  return { ok: true };
}
function hide_(id, on) {
  const sh = sheet_(book_(false)), r = findRow_(sh, clean_(id, 12));
  if (!r) return { ok: false, error: 'missing' };
  sh.getRange(r, 9).setValue(on ? 'Y' : '');
  bump_();
  return { ok: true };
}

/* ---------------- 활성화(처음부터) · 비활성화 ---------------- */
function setLock_(locked) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const p = props_(), was = isLocked_();
    if (!locked && was) {
      const ss = book_(false), sh = sheet_(ss);
      if (sh.getLastRow() > 1) sh.deleteRows(2, sh.getLastRow() - 1);
      groupSheet_(ss).clearContents();
      p.setProperty('SEQ', '0'); p.deleteProperty('BOARD_GROUPS'); cache_().remove('board');
      p.setProperty('STARTED_AT', Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss'));
    }
    p.setProperty('LOCKED', locked ? 'Y' : 'N');
    bump_();
    return { ok: true, locked: isLocked_(), reset: !locked && was };
  } finally { lock.releaseLock(); }
}

/* ---------------- 관리자 로그인 (로컬 엔진도 같은 비밀번호로 로그인) ---------------- */
function hash_(s) { return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)); }
function adminPassword_() { return String(props_().getProperty('ADMIN_PASSWORD') || ''); }
function adminLogin_(password) {
  const cache = cache_();
  const fails = Number(cache.get('adminFails') || 0);
  if (fails >= 5) return { ok: false, error: 'wait', message: '비밀번호를 여러 번 틀렸습니다. 5분 뒤 다시 시도하세요.' };
  const real = adminPassword_();
  if (!real) return { ok: false, error: 'nopassword', message: '생각 지도 Apps Script의 스크립트 속성에 ADMIN_PASSWORD를 먼저 등록해 주세요.' };
  if (String(password || '') !== real) { cache.put('adminFails', String(fails + 1), 300); return { ok: false, error: 'wrong', message: '비밀번호가 맞지 않습니다.' }; }
  cache.remove('adminFails');
  const token = Utilities.getUuid() + Utilities.getUuid().slice(0, 8);
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try { const t = loadTokens_(); t[hash_(token)] = { exp: Date.now() + TOKEN_DAYS * 86400000, pw: hash_(real) }; saveTokens_(t); }
  finally { lock.releaseLock(); }
  return { ok: true, token };
}
function checkToken_(token) {
  if (!token) return false;
  const t = loadTokens_()[hash_(token)];
  return !!(t && t.exp > Date.now() && t.pw === hash_(adminPassword_()));
}
function removeToken_(token) { if (!token) return; const t = loadTokens_(); delete t[hash_(token)]; saveTokens_(t); }
function loadTokens_() { try { return JSON.parse(props_().getProperty('ADMIN_TOKENS') || '{}'); } catch (e) { return {}; } }
function saveTokens_(tokens) {
  const now = Date.now(), out = {};
  Object.keys(tokens).filter(k => tokens[k].exp > now).sort((a, b) => tokens[b].exp - tokens[a].exp).slice(0, 30).forEach(k => { out[k] = tokens[k]; });
  props_().setProperty('ADMIN_TOKENS', JSON.stringify(out));
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
