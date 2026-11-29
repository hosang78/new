/**
 * 신입직원 게임 스테이션 — 점수 기록 Apps Script (독립 프로젝트)
 *
 * 하는 일
 *  - 8개 게임에서 한 판이 끝날 때마다 점수를 쌓습니다. 끝까지 하면 +1, 성공하면 +2.
 *  - '점수' 탭: 참여자(익명 코드) | 점수   ← 다른 프로그램이 읽어 갈 탭
 *  - '현황' 탭: 접속 인원·완료 게임 수 등 실시간 정보를 계속 덮어씁니다.
 *  - '메시지' 탭: 한 판이 끝난 뒤 동료에게 남긴 한마디(선택, 20자)가 쌓입니다.
 *  - 관리자가 메인 화면에서 [활성화]를 누르면 점수·메시지 탭을 비우고 0부터 시작합니다.
 *  - 로컬 영상 프로그램은 ?action=board&since=N 으로 총점과 새 메시지를 2~3초마다 읽어 갑니다.
 *
 * 처음 한 번만
 *  1. script.google.com → 새 프로젝트 → 이 코드 붙여 넣기 → 저장
 *  2. setup 실행 (권한 허용) → 내 드라이브에 '신입 게임 스테이션_점수' 시트가 생깁니다.
 *  3. 프로젝트 설정(⚙) → 스크립트 속성 → ADMIN_PASSWORD 추가 (다른 메뉴와 같은 비밀번호 권장)
 *  4. 배포 → 새 배포 → 웹 앱 / 실행: 나 / 액세스: 모든 사용자 → 주소를 js/config.js 의 GAME_API_URL 에
 */

const SHEET_NAME = '신입 게임 스테이션_점수';
const SCORE_TAB = '점수';
const STATUS_TAB = '현황';
const MSG_TAB = '메시지';
const MSG_MAX = 20;
const BAD_WORDS = ['시발','씨발','씨바','시바','ㅅㅂ','ㅆㅂ','병신','ㅂㅅ','개새','새끼','좆','존나','졸라','지랄','닥쳐','꺼져','미친','염병','fuck','shit','bitch'];
const ONLINE_SEC = 75;              // 이 시간 안에 신호가 온 기기를 '접속 중'으로 셈
const TOKEN_DAYS = 30;
const GAMES = {
  g1: '밀린 서류 싹둑! 닌자 신입',
  g2: '마감 직전 · 서류함 결재 게임',
  g3: '사수님 자리로 결재판 날리기!',
  g4: '오후 3시 탕비실 간식 쟁탈전',
  g5: '폭주 복사기 서류 깨기',
  g6: '김신입의 칼퇴 러시: 5시 59분',
  g7: '6시 땡! 퇴근 엘리베이터 질주',
  g8: '회전의자 컬링 · 문 앞까지 슛'
};

/* ---------------- 처음 설정 ---------------- */
function setup() {
  const ss = book_(true);
  scoreSheet_(ss); statusSheet_(ss); msgSheet_(ss);
  const p = props_();
  if (!p.getProperty('LOCKED')) p.setProperty('LOCKED', 'Y');   // 처음엔 비활성
  writeStatus_();
  Logger.log('준비 완료! 점수 시트: ' + ss.getUrl());
}
const props_ = () => PropertiesService.getScriptProperties();
function book_(create) {
  const id = props_().getProperty('SHEET_ID');
  if (id) { try { return SpreadsheetApp.openById(id); } catch (e) {} }
  if (!create) throw new Error('점수 시트가 없습니다. setup을 먼저 실행하세요.');
  const ss = SpreadsheetApp.create(SHEET_NAME);
  props_().setProperty('SHEET_ID', ss.getId());
  return ss;
}
function scoreSheet_(ss) {
  let sh = ss.getSheetByName(SCORE_TAB);
  if (!sh) {
    sh = ss.getSheets()[0].getName() === '시트1' || ss.getSheets()[0].getName() === 'Sheet1' ? ss.getSheets()[0].setName(SCORE_TAB) : ss.insertSheet(SCORE_TAB);
    sh.getRange(1, 1, 1, 2).setValues([['참여자', '점수']]).setFontWeight('bold').setBackground('#1d2b45').setFontColor('#ffffff');
    sh.setFrozenRows(1); sh.setColumnWidth(1, 160);
  }
  return sh;
}
function msgSheet_(ss) {
  let sh = ss.getSheetByName(MSG_TAB);
  if (!sh) {
    sh = ss.insertSheet(MSG_TAB);
    sh.getRange(1, 1, 1, 4).setValues([['시각', '참여자', '게임', '메시지']]).setFontWeight('bold').setBackground('#1d2b45').setFontColor('#ffffff');
    sh.setFrozenRows(1); sh.setColumnWidth(4, 320);
  }
  return sh;
}
function statusSheet_(ss) {
  let sh = ss.getSheetByName(STATUS_TAB);
  if (!sh) { sh = ss.insertSheet(STATUS_TAB); sh.setColumnWidth(1, 220); sh.setColumnWidth(2, 160); }
  return sh;
}

/* ---------------- 웹 앱 ---------------- */
function doGet(e) {
  const p = (e && e.parameter) || {};
  try {
    if (p.action === 'board') return json_(board_(Number(p.since) || 0));
    if (p.action === 'status') return json_({ ok: true, locked: isLocked_(), score: p.deviceId ? myScore_(String(p.deviceId)) : null });
    return json_({ ok: true, message: '게임 스테이션 작동 중', locked: isLocked_() });
  } catch (err) { return json_({ ok: false, error: 'server', message: String(err && err.message || err) }); }
}

function doPost(e) {
  try {
    const b = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    switch (b.action) {
      case 'play': return json_(play_(b));
      case 'ping': return json_(ping_(b));
      case 'message': return json_(message_(b));
      case 'admin_login': return json_(adminLogin_(b.password));
      case 'admin_logout': removeToken_(b.token); return json_({ ok: true });
    }
    if (String(b.action || '').indexOf('admin_') === 0) {
      if (!checkToken_(b.token)) return json_({ ok: false, error: 'auth', message: '다시 로그인해 주세요.' });
      if (b.action === 'admin_info') return json_({ ok: true, locked: isLocked_(), stats: summary_() });
      if (b.action === 'admin_lock') return json_(setLock_(!!b.locked));
    }
    return json_({ ok: false, error: 'unknown', message: '알 수 없는 요청' });
  } catch (err) { return json_({ ok: false, error: 'server', message: String(err && err.message || err) }); }
}

/* ---------------- 점수 ---------------- */
function isLocked_() { return props_().getProperty('LOCKED') !== 'N'; }
const clean_ = (v, n) => String(v == null ? '' : v).replace(/[^\w\-가-힣]/g, '').slice(0, n);

function play_(b) {
  const deviceId = clean_(b.deviceId, 30), gameId = clean_(b.gameId, 10), playId = clean_(b.playId, 80);
  if (!deviceId || !GAMES[gameId] || !playId) return { ok: false, error: 'bad', message: '잘못된 요청' };
  if (isLocked_()) return { ok: false, error: 'locked', message: '게임 스테이션이 닫혀 있습니다.' };
  const pts = b.won ? 2 : 1;
  const cache = CacheService.getScriptCache();
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    if (cache.get('play:' + playId)) return { ok: true, duplicate: true, score: myScore_(deviceId) };   // 재전송
    const sh = scoreSheet_(book_(false));
    const row = findRow_(sh, deviceId);
    let score;
    if (row) { score = Number(sh.getRange(row, 2).getValue() || 0) + pts; sh.getRange(row, 2).setValue(score); }
    else { score = pts; sh.appendRow([deviceId, score]); }
    const st = stats_();
    st.plays++; if (b.won) st.wins++; st.points += pts;
    const g = st.games[gameId] || (st.games[gameId] = { plays: 0, wins: 0 });
    g.plays++; if (b.won) g.wins++;
    saveStats_(st);
    addDevice_(deviceId);
    cache.put('play:' + playId, '1', 21600);
    cache.put('seen:' + deviceId, gameId, ONLINE_SEC);
    if (!cache.get('statusAt')) { cache.put('statusAt', '1', 5); writeStatus_(); }   // 현황은 5초에 한 번
    return { ok: true, score, points: pts };
  } finally { lock.releaseLock(); }
}

function ping_(b) {
  const deviceId = clean_(b.deviceId, 30), where = clean_(b.gameId, 10) || 'station';
  if (!deviceId) return { ok: false, error: 'bad' };
  const cache = CacheService.getScriptCache();
  cache.put('seen:' + deviceId, where, ONLINE_SEC);
  if (devices_().indexOf(deviceId) < 0) {
    const lock = LockService.getScriptLock();
    if (lock.tryLock(5000)) { try { addDevice_(deviceId); } finally { lock.releaseLock(); } }
  }
  if (!cache.get('statusAt')) {                 // 현황은 5초에 한 번만 다시 씀
    cache.put('statusAt', '1', 5);
    const lock = LockService.getScriptLock();
    if (lock.tryLock(3000)) { try { writeStatus_(); } finally { lock.releaseLock(); } }
  }
  return { ok: true, locked: isLocked_() };
}

function myScore_(deviceId) {
  const sh = scoreSheet_(book_(false));
  const row = findRow_(sh, deviceId);
  return row ? Number(sh.getRange(row, 2).getValue() || 0) : 0;
}

function findRow_(sh, deviceId) {
  if (sh.getLastRow() < 2) return 0;
  const c = sh.getRange(2, 1, sh.getLastRow() - 1, 1).createTextFinder(deviceId).matchEntireCell(true).findNext();
  return c ? c.getRow() : 0;
}

/* ---------------- 동료 메시지 · 로컬 영상 프로그램용 ---------------- */
function maskBad_(t) {
  let out = t;
  BAD_WORDS.forEach(w => { out = out.split(w).join('♡'.repeat(Math.min(w.length, 3))); });
  return out;
}
function message_(b) {
  const deviceId = clean_(b.deviceId, 30), gameId = clean_(b.gameId, 10), playId = clean_(b.playId, 80);
  let text = String(b.text || '').replace(/[\u0000-\u001F<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, MSG_MAX);
  if (!deviceId || !playId || !text) return { ok: false, error: 'bad', message: '메시지가 비어 있습니다.' };
  if (isLocked_()) return { ok: false, error: 'locked', message: '게임 스테이션이 닫혀 있습니다.' };
  const cache = CacheService.getScriptCache();
  if (cache.get('msg:' + playId)) return { ok: true, duplicate: true };       // 한 판에 메시지 하나
  text = maskBad_(text);
  if (/^[=+\-@]/.test(text)) text = "'" + text;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (cache.get('msg:' + playId)) return { ok: true, duplicate: true };
    const tz = Session.getScriptTimeZone() || 'Asia/Seoul';
    msgSheet_(book_(false)).appendRow([Utilities.formatDate(new Date(), tz, 'HH:mm:ss'), deviceId, GAMES[gameId] || '', text]);
    cache.put('msg:' + playId, '1', 21600);
  } finally { lock.releaseLock(); }
  return { ok: true };
}
// 로컬 프로그램: 총점과 since 이후의 새 메시지 (메시지 번호 = 시트 행 번호 - 1)
function board_(since) {
  const s = summary_();
  const sh = msgSheet_(book_(false));
  const last = sh.getLastRow() - 1;
  let messages = [];
  if (last > since) {
    const from = Math.max(since, last - 30);                     // 한 번에 최근 30개까지
    messages = sh.getRange(from + 2, 1, last - from, 4).getDisplayValues()
      .map((r, i) => ({ id: from + i + 1, at: r[0], game: r[2], text: String(r[3]).replace(/^'/, '') }));
  }
  return { ok: true, locked: isLocked_(), points: s.points, plays: s.plays, wins: s.wins, participants: s.participants,
    online: s.online, startedAt: s.startedAt, lastMessageId: Math.max(last, 0), messages };
}

/* ---------------- 현황 (덮어쓰기) ---------------- */
function stats_() {
  try { return Object.assign({ plays: 0, wins: 0, points: 0, games: {} }, JSON.parse(props_().getProperty('STATS') || '{}')); }
  catch (e) { return { plays: 0, wins: 0, points: 0, games: {} }; }
}
function saveStats_(st) { props_().setProperty('STATS', JSON.stringify(st)); }
function devices_() { try { return JSON.parse(props_().getProperty('DEVICES') || '[]'); } catch (e) { return []; } }
function addDevice_(id) { const d = devices_(); if (d.indexOf(id) < 0) { d.push(id); props_().setProperty('DEVICES', JSON.stringify(d)); } }

function summary_() {
  const st = stats_(), devs = devices_();
  const seen = devs.length ? CacheService.getScriptCache().getAll(devs.map(d => 'seen:' + d)) : {};
  const where = Object.keys(seen).map(k => seen[k]);
  const games = Object.keys(GAMES).map(id => ({
    id, title: GAMES[id], plays: (st.games[id] || {}).plays || 0, wins: (st.games[id] || {}).wins || 0,
    now: where.filter(w => w === id).length
  }));
  return { online: where.length, onStation: where.filter(w => w === 'station').length, participants: devs.length,
    plays: st.plays, wins: st.wins, fails: st.plays - st.wins, points: st.points, startedAt: props_().getProperty('STARTED_AT') || '', games };
}

function writeStatus_() {
  const ss = book_(false), sh = statusSheet_(ss), s = summary_();
  const tz = Session.getScriptTimeZone() || 'Asia/Seoul';
  const now = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm:ss');
  const rows = [
    ['항목', '값', '', ''],
    ['갱신 시각', now, '', ''],
    ['메뉴 상태', isLocked_() ? '비활성' : '활성', '', ''],
    ['시작 시각(0점 초기화)', s.startedAt, '', ''],
    ['지금 접속 인원(최근 ' + ONLINE_SEC + '초)', s.online, '', ''],
    ['스테이션 화면에 있는 인원', s.onStation, '', ''],
    ['누적 참여자 수', s.participants, '', ''],
    ['완료한 게임 수(전체 판수)', s.plays, '', ''],
    ['성공', s.wins, '', ''],
    ['실패', s.fails, '', ''],
    ['총점 합계', s.points, '', ''],
    ['', '', '', ''],
    ['게임', '완료한 판수', '성공', '지금 하는 인원']
  ].concat(s.games.map(g => [g.title, g.plays, g.wins, g.now]));
  sh.getRange(1, 1, rows.length, 4).setValues(rows);
  if (sh.getMaxRows() > rows.length) sh.getRange(rows.length + 1, 1, sh.getMaxRows() - rows.length, 4).clearContent();
}

/* ---------------- 활성화(0부터) · 비활성화 ---------------- */
function setLock_(locked) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const p = props_();
    const wasLocked = isLocked_();
    if (!locked && wasLocked) {
      // 활성화 → 점수 0부터 다시
      const sh = scoreSheet_(book_(false));
      if (sh.getLastRow() > 1) sh.deleteRows(2, sh.getLastRow() - 1);
      saveStats_({ plays: 0, wins: 0, points: 0, games: {} });
      const ms = msgSheet_(book_(false));
      if (ms.getLastRow() > 1) ms.deleteRows(2, ms.getLastRow() - 1);
      p.setProperty('DEVICES', '[]');
      p.setProperty('STARTED_AT', Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss'));
    }
    p.setProperty('LOCKED', locked ? 'Y' : 'N');
    writeStatus_();
    return { ok: true, locked: isLocked_(), reset: !locked && wasLocked };
  } finally { lock.releaseLock(); }
}

/* ---------------- 관리자 로그인 ---------------- */
function hash_(s) { return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)); }
function adminPassword_() { return String(props_().getProperty('ADMIN_PASSWORD') || ''); }
function adminLogin_(password) {
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('adminFails') || 0);
  if (fails >= 5) return { ok: false, error: 'wait', message: '비밀번호를 여러 번 틀렸습니다. 5분 뒤 다시 시도하세요.' };
  const real = adminPassword_();
  if (!real) return { ok: false, error: 'nopassword', message: '게임 스테이션 Apps Script의 스크립트 속성에 ADMIN_PASSWORD를 먼저 등록해 주세요.' };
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
