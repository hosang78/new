/**
 * 수협 AI 오케스트라 — 응답 저장 Apps Script (독립 프로젝트)
 *
 * 하는 일
 *  - 신입직원이 고른 단어 3개·장르·분위기·악기와 '나의 한마디'(6~16자)를 시트 '응답' 탭에 1인 1줄로 저장 (다시 내면 덮어씀)
 *  - 관리자 화면(orchestra-admin.html)이 3초마다 전체 응답을 읽어 실시간 집계 · 가사지 · Gemini 프롬프트를 만듦
 *  - 관리자가 메인 화면에서 [활성화]를 누르면 응답을 비우고 0명부터 시작
 *  - 관리자는 부적절한 한마디를 '제외'할 수 있음 (가사지에서 빠짐)
 *  - 관리자가 완성곡(음원)을 1~5번에 올리면 참여 화면에 [1][2] 버튼이 생기고 듣기·내려받기 가능
 *    (내 드라이브 '수협 AI 오케스트라_완성곡' 폴더에 저장, '링크가 있는 모든 사용자 보기'로 공유)
 *
 * 처음 한 번만
 *  1. script.google.com → 새 프로젝트 → 이 코드 붙여 넣기 → 저장
 *  2. setup 실행 (권한 허용) → 내 드라이브에 '수협 AI 오케스트라_응답' 시트가 생깁니다.
 *  3. 프로젝트 설정(⚙) → 스크립트 속성 → ADMIN_PASSWORD 추가 (다른 메뉴와 같은 비밀번호 권장)
 *  4. 배포 → 새 배포 → 웹 앱 / 실행: 나 / 액세스: 모든 사용자 → 주소를 js/config.js 의 ORCH_API_URL 에
 *  코드를 고친 뒤에는: 배포 → 배포 관리 → ✏️ → 버전 '새 버전' → 배포 (주소 그대로)
 */

const SHEET_NAME = '수협 AI 오케스트라_응답';
const TAB = '응답';
const HEAD = ['참여자', '제출 시각', '단어1', '단어2', '단어3', '장르', '분위기', '악기', '나의 한마디', '제외'];
const LINE_MIN = 6, LINE_MAX = 16;
const TOKEN_DAYS = 30;
const TRACK_FOLDER = '수협 AI 오케스트라_완성곡';
const MAX_TRACKS = 5;
const MAX_TRACK_BYTES = 30 * 1024 * 1024;   // 30MB (업로드가 base64라 Apps Script 한도 안에 들어가게)
// js/orchestra-data.js 의 선택지와 같아야 합니다
const OPTIONS = {
  words: ['바다', '파도', '수평선', '등대', '항해', '푸른빛', '첫걸음', '설렘', '도전', '새로운 시작', '꿈', '청춘',
          '우리', '함께', '동행', '믿음', '수협', '웃음', '미래', '희망', '가능성', '열정', '여행', '별빛', '자유'],
  genres: ['밴드', 'K-POP', '발라드', '뮤지컬', '힙합', '어쿠스틱', '신스팝', 'R&B'],
  moods: ['벅차오르는', '신나는', '감동적인', '따뜻한', '유쾌한', '웅장한', '청량한', '몽환적인', '잔잔한', '당당한'],
  instruments: ['기타', '피아노', '드럼', '바이올린', '베이스', '신시사이저', '색소폰', '우쿨렐레']
};
const BAD_WORDS = ['시발', '씨발', '씨바', '시바', 'ㅅㅂ', 'ㅆㅂ', '병신', 'ㅂㅅ', '개새', '새끼', '좆', '존나', '졸라', '지랄', '닥쳐', '꺼져', '염병', 'fuck', 'shit', 'bitch'];

/* ---------------- 처음 설정 ---------------- */
function setup() {
  const ss = book_(true);
  sheet_(ss);
  trackFolder_();
  const p = props_();
  if (!p.getProperty('LOCKED')) p.setProperty('LOCKED', 'Y');   // 처음엔 비활성
  Logger.log('준비 완료! 응답 시트: ' + ss.getUrl());
}
const props_ = () => PropertiesService.getScriptProperties();
function book_(create) {
  const id = props_().getProperty('SHEET_ID');
  if (id) { try { return SpreadsheetApp.openById(id); } catch (e) {} }
  if (!create) throw new Error('응답 시트가 없습니다. setup을 먼저 실행하세요.');
  const ss = SpreadsheetApp.create(SHEET_NAME);
  props_().setProperty('SHEET_ID', ss.getId());
  return ss;
}
function sheet_(ss) {
  let sh = ss.getSheetByName(TAB);
  if (!sh) {
    const first = ss.getSheets()[0];
    sh = (first.getName() === '시트1' || first.getName() === 'Sheet1') && first.getLastRow() === 0 ? first.setName(TAB) : ss.insertSheet(TAB);
    sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold').setBackground('#0f4c41').setFontColor('#ffffff');
    sh.getRange('B:B').setNumberFormat('@');   // 제출 시각을 글자 그대로 (정렬용)
    sh.setFrozenRows(1); sh.setColumnWidth(1, 110); sh.setColumnWidth(2, 150); sh.setColumnWidth(9, 260);
  }
  return sh;
}

/* ---------------- 웹 앱 ---------------- */
function doGet(e) {
  const p = (e && e.parameter) || {};
  try {
    if (p.action === 'status') return json_({ ok: true, locked: isLocked_(), count: count_(), tracks: listTracks_() });
    if (p.action === 'mine') return json_({ ok: true, locked: isLocked_(), count: count_(), tracks: listTracks_(), mine: mine_(clean_(p.deviceId, 30)) });
    if (p.action === 'track') return json_(getTrack_(Number(p.no)));
    return json_({ ok: true, message: '수협 AI 오케스트라 작동 중', locked: isLocked_() });
  } catch (err) { return json_({ ok: false, error: 'server', message: String(err && err.message || err) }); }
}

function doPost(e) {
  try {
    const b = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    switch (b.action) {
      case 'submit': return json_(submit_(b));
      case 'admin_login': return json_(adminLogin_(b.password));
      case 'admin_logout': removeToken_(b.token); return json_({ ok: true });
    }
    if (String(b.action || '').indexOf('admin_') === 0) {
      if (!checkToken_(b.token)) return json_({ ok: false, error: 'auth', message: '다시 로그인해 주세요.' });
      if (b.action === 'admin_info') return json_({ ok: true, locked: isLocked_(), count: count_(), startedAt: props_().getProperty('STARTED_AT') || '' });
      if (b.action === 'admin_lock') return json_(setLock_(!!b.locked));
      if (b.action === 'admin_data') return json_(adminData_(b.rev));
      if (b.action === 'admin_tracks') return json_({ ok: true, tracks: listTracks_() });
      if (b.action === 'admin_track_put') return json_(putTrack_(b));
      if (b.action === 'admin_track_delete') return json_(deleteTrack_(Number(b.no)));
      if (b.action === 'admin_exclude') return json_(exclude_(clean_(b.id, 30), !!b.excluded));
    }
    return json_({ ok: false, error: 'unknown', message: '알 수 없는 요청' });
  } catch (err) { return json_({ ok: false, error: 'server', message: String(err && err.message || err) }); }
}

/* ---------------- 응답 ---------------- */
function isLocked_() { return props_().getProperty('LOCKED') !== 'N'; }
const clean_ = (v, n) => String(v == null ? '' : v).replace(/[^\w\-가-힣]/g, '').slice(0, n);
const rev_ = () => Number(props_().getProperty('REV') || 0);
function bump_() { props_().setProperty('REV', String(rev_() + 1)); CacheService.getScriptCache().remove('count'); }
function count_() {
  const c = CacheService.getScriptCache(), v = c.get('count');
  if (v != null) return Number(v);
  const sh = sheet_(book_(false)), n = Math.max(0, sh.getLastRow() - 1);
  c.put('count', String(n), 30);
  return n;
}
function findRow_(sh, id) {
  if (sh.getLastRow() < 2) return 0;
  const c = sh.getRange(2, 1, sh.getLastRow() - 1, 1).createTextFinder(id).matchEntireCell(true).findNext();
  return c ? c.getRow() : 0;
}
function chars_(t) { return Array.from(String(t || '')); }
function hasBad_(t) { const s = String(t).toLowerCase().replace(/\s/g, ''); return BAD_WORDS.some(w => s.indexOf(w) >= 0); }

function submit_(b) {
  const id = clean_(b.deviceId, 30);
  const words = Array.isArray(b.words) ? b.words.map(String) : [];
  const genre = String(b.genre || ''), mood = String(b.mood || ''), inst = String(b.instrument || '');
  const line = String(b.line || '').replace(/[\u0000-\u001F<>]/g, ' ').replace(/\s+/g, ' ').trim();
  const n = chars_(line).length, solid = chars_(line.replace(/\s/g, '')).length;
  if (!id) return { ok: false, error: 'bad', message: '잘못된 요청입니다.' };
  if (words.length !== 3 || new Set(words).size !== 3 || !words.every(w => OPTIONS.words.indexOf(w) >= 0)) return { ok: false, error: 'bad', message: '단어를 3개 골라 주세요.' };
  if (OPTIONS.genres.indexOf(genre) < 0) return { ok: false, error: 'bad', message: '장르를 골라 주세요.' };
  if (OPTIONS.moods.indexOf(mood) < 0) return { ok: false, error: 'bad', message: '분위기를 골라 주세요.' };
  if (inst && OPTIONS.instruments.indexOf(inst) < 0) return { ok: false, error: 'bad', message: '악기를 다시 골라 주세요.' };
  if (solid < LINE_MIN || n > LINE_MAX) return { ok: false, error: 'bad', message: '한마디는 ' + LINE_MIN + '~' + LINE_MAX + '자로 적어 주세요.' };
  if (hasBad_(line)) return { ok: false, error: 'badword', message: '노래에 들어갈 말이에요. 고운 말로 다시 적어 주세요.' };
  if (isLocked_()) return { ok: false, error: 'locked', message: '지금은 참여할 수 없어요. 진행자가 열면 다시 보내 주세요.' };
  const safe = /^[=+\-@]/.test(line) ? "'" + line : line;
  const tz = Session.getScriptTimeZone() || 'Asia/Seoul';
  const row = [id, Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm:ss'), words[0], words[1], words[2], genre, mood, inst, safe, ''];
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const sh = sheet_(book_(false));
    const r = findRow_(sh, id);
    if (r) sh.getRange(r, 1, 1, HEAD.length).setValues([row]);   // 다시 내면 덮어쓰기 (제외 표시도 풀림)
    else sh.appendRow(row);
    bump_();
    return { ok: true, updated: !!r, count: Math.max(0, sh.getLastRow() - 1) };
  } finally { lock.releaseLock(); }
}
function rowObj_(v) {
  return { id: String(v[0]), at: String(v[1]), words: [v[2], v[3], v[4]].map(String).filter(Boolean), genre: String(v[5]), mood: String(v[6]),
           instrument: String(v[7] || ''), line: String(v[8]).replace(/^'/, ''), excluded: String(v[9]).toUpperCase() === 'Y' };
}
function rows_() {
  const sh = sheet_(book_(false));
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, HEAD.length).getDisplayValues().filter(v => v[0]).map(rowObj_);
}
function mine_(id) {
  if (!id) return null;
  const sh = sheet_(book_(false)), r = findRow_(sh, id);
  if (!r) return null;
  const o = rowObj_(sh.getRange(r, 1, 1, HEAD.length).getDisplayValues()[0]);
  delete o.excluded;
  return o;
}

/* ---------------- 관리자 ---------------- */
function adminData_(knownRev) {
  const rev = rev_();
  const base = { ok: true, rev, locked: isLocked_(), startedAt: props_().getProperty('STARTED_AT') || '' };
  if (knownRev != null && Number(knownRev) === rev) { base.same = true; return base; }   // 바뀐 게 없으면 가볍게
  base.rows = rows_();
  return base;
}
function exclude_(id, on) {
  if (!id) return { ok: false, error: 'bad', message: '잘못된 요청' };
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = sheet_(book_(false)), r = findRow_(sh, id);
    if (!r) return { ok: false, error: 'missing', message: '응답을 찾지 못했어요.' };
    sh.getRange(r, HEAD.length).setValue(on ? 'Y' : '');
    bump_();
    return { ok: true, id, excluded: on };
  } finally { lock.releaseLock(); }
}
function setLock_(locked) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const p = props_(), was = isLocked_();
    if (!locked && was) {
      // 활성화 → 응답을 비우고 0명부터
      const sh = sheet_(book_(false));
      if (sh.getLastRow() > 1) sh.deleteRows(2, sh.getLastRow() - 1);
      p.setProperty('STARTED_AT', Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss'));
    }
    p.setProperty('LOCKED', locked ? 'Y' : 'N');
    bump_();
    return { ok: true, locked: isLocked_(), reset: !locked && was };
  } finally { lock.releaseLock(); }
}

/* ---------------- 완성곡 (번호별 음원) ---------------- */
function tracksMeta_() { try { return JSON.parse(props_().getProperty('TRACKS') || '{}'); } catch (e) { return {}; } }
function saveTracksMeta_(m) { props_().setProperty('TRACKS', JSON.stringify(m)); }
function trackFolder_() {
  const id = props_().getProperty('TRACK_FOLDER_ID');
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  const f = DriveApp.createFolder(TRACK_FOLDER);
  props_().setProperty('TRACK_FOLDER_ID', f.getId());
  return f;
}
const dl_ = id => 'https://drive.google.com/uc?export=download&id=' + id;
function listTracks_() {
  const m = tracksMeta_();
  return Object.keys(m).map(Number).sort((a, b) => a - b).map(no => ({ no, title: m[no].title || '', name: m[no].name || '', mime: m[no].mime || '',
    size: m[no].size || 0, updatedAt: m[no].updatedAt || '', url: m[no].shared ? dl_(m[no].fileId) : '' }));
}
function getTrack_(no) {
  const m = tracksMeta_()[no];
  if (!m) return { ok: false, error: 'not_found', message: '등록된 곡이 없습니다.' };
  try {
    const blob = DriveApp.getFileById(m.fileId).getBlob();
    return { ok: true, no, name: m.name, mime: m.mime, data: Utilities.base64Encode(blob.getBytes()) };
  } catch (e) { return { ok: false, error: 'not_found', message: '파일을 찾을 수 없습니다.' }; }
}
function putTrack_(b) {
  const no = Math.floor(Number(b.no));
  if (!(no >= 1 && no <= MAX_TRACKS)) return { ok: false, error: 'bad', message: '번호는 1~' + MAX_TRACKS + ' 사이여야 합니다.' };
  const mime = String(b.mime || '');
  if (!/^(audio\/|video\/mp4)/.test(mime)) return { ok: false, error: 'bad', message: '음원 파일(mp3, m4a, wav 등)만 올릴 수 있어요.' };
  let bytes;
  try { bytes = Utilities.base64Decode(String(b.data || '')); } catch (e) { return { ok: false, error: 'bad', message: '파일을 읽지 못했습니다.' }; }
  if (!bytes.length) return { ok: false, error: 'bad', message: '파일이 비어 있습니다.' };
  if (bytes.length > MAX_TRACK_BYTES) return { ok: false, error: 'too_large', message: '30MB 이하 파일만 올릴 수 있어요.' };
  const name = String(b.name || ('track-' + no)).replace(/[\\/:*?"<>|\u0000-\u001F]/g, '_').slice(0, 80);
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const m = tracksMeta_(), prev = m[no] || {};
    if (prev.fileId) { try { DriveApp.getFileById(prev.fileId).setTrashed(true); } catch (e) {} }
    const file = trackFolder_().createFile(Utilities.newBlob(bytes, mime, name));
    let shared = false;
    try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); shared = true; } catch (e) {}   // 회사 정책상 막히면 앱을 거쳐 내려받음
    const tz = Session.getScriptTimeZone() || 'Asia/Seoul';
    m[no] = { fileId: file.getId(), name, mime, size: bytes.length, shared,
      title: String(b.title || '').replace(/[\u0000-\u001F<>]/g, '').trim().slice(0, 40) || prev.title || '',
      updatedAt: Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm') };
    saveTracksMeta_(m);
  } finally { lock.releaseLock(); }
  return { ok: true, tracks: listTracks_() };
}
function deleteTrack_(no) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const m = tracksMeta_();
    if (m[no]) { try { DriveApp.getFileById(m[no].fileId).setTrashed(true); } catch (e) {} delete m[no]; saveTracksMeta_(m); }
  } finally { lock.releaseLock(); }
  return { ok: true, tracks: listTracks_() };
}

/* ---------------- 관리자 로그인 ---------------- */
function hash_(s) { return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)); }
function adminPassword_() { return String(props_().getProperty('ADMIN_PASSWORD') || ''); }
function adminLogin_(password) {
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('adminFails') || 0);
  if (fails >= 5) return { ok: false, error: 'wait', message: '비밀번호를 여러 번 틀렸습니다. 5분 뒤 다시 시도하세요.' };
  const real = adminPassword_();
  if (!real) return { ok: false, error: 'nopassword', message: '오케스트라 Apps Script의 스크립트 속성에 ADMIN_PASSWORD를 먼저 등록해 주세요.' };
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
