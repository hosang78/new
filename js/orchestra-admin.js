/* 수협 AI 오케스트라 — 진행자 화면 (관리자만) */
(function () {
  "use strict";
  const cfg = window.APP_CONFIG || {};
  const URL = /^https:\/\//.test(cfg.ORCH_API_URL || "") ? cfg.ORCH_API_URL : "";
  const O = window.ORCH, store = window.API.store;
  const TOKEN = "orch-admin-token", POLL_MS = 3000;
  const $ = id => document.getElementById(id);
  const num = n => Number(n || 0).toLocaleString("ko-KR");
  const PALETTE = ["#5fe3b8", "#74c7ff", "#b9a8ff", "#f6c97f", "#ff9fb4", "#6fdddf", "#a5d38d", "#f3a875"];

  let rows = [], rev = null, locked = null, timer = null, seen = null, sample = !URL, lastPrompt = "", sel = null;
  let seed = Number(store.get("orch-seed", 1)) || 1;
  const token = () => store.get(TOKEN, null);

  async function post(body) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), body.action === "admin_track_put" ? 180000 : 30000);
    try {
      const r = await fetch(URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body), signal: ctl.signal, redirect: "follow" });
      const j = await r.json();
      if (!j.ok) throw Object.assign(new Error(j.message || "실패"), { code: j.error });
      return j;
    } finally { clearTimeout(t); }
  }

  /* ---------- 로그인 ---------- */
  function showLogin(msg) {
    clearTimeout(timer);
    $("dash").hidden = true; $("login").hidden = false;
    $("loginErr").textContent = msg || "";
    $("pw").value = ""; $("pw").focus();
  }
  $("loginForm").addEventListener("submit", async e => {
    e.preventDefault();
    const b = $("loginBtn"); b.disabled = true; b.textContent = "확인 중…"; $("loginErr").textContent = "";
    try { const j = await post({ action: "admin_login", password: $("pw").value }); store.set(TOKEN, j.token); start(); }
    catch (err) { $("loginErr").textContent = err.code ? err.message : "연결하지 못했어요. 다시 시도해 주세요."; }
    b.disabled = false; b.textContent = "로그인";
  });
  $("logout").addEventListener("click", () => {
    const t = token(); store.set(TOKEN, null);
    if (URL && t) post({ action: "admin_logout", token: t }).catch(() => {});
    if (URL) showLogin("로그아웃했어요."); else location.href = "index.html";
  });

  /* ---------- 불러오기 ---------- */
  async function poll() {
    clearTimeout(timer);
    try {
      const j = await post({ action: "admin_data", token: token(), rev });
      live(true);
      setLock(j.locked);
      if (!j.same) { rev = j.rev; rows = j.rows || []; render(); }
    } catch (err) {
      if (err.code === "auth") { store.set(TOKEN, null); showLogin("로그인이 만료됐어요. 다시 로그인해 주세요."); return; }
      live(false);
    }
    timer = setTimeout(poll, document.hidden ? POLL_MS * 4 : POLL_MS);
  }
  function live(ok) {
    $("live").classList.toggle("bad", !ok);
    $("live").querySelector("span").textContent = sample ? "샘플 보기" : ok ? "실시간 · 3초마다" : "연결 끊김 · 다시 시도 중";
  }
  function start() {
    $("login").hidden = true; $("dash").hidden = false;
    $("sampleBar").hidden = !sample;
    if (sample) {
      live(true); setLock(false);
      const make = () => { rows = O.sampleRows(Number($("sampleN").value)); seen = null; render(); };
      $("sampleN").onchange = make; make(); renderSlots([]);
      return;
    }
    rev = null; poll(); loadTracks();
  }

  /* ---------- 열기 / 닫기 ---------- */
  let armed = false;
  function setLock(v) {
    locked = !!v;
    $("state").classList.toggle("off", locked);
    $("stateText").textContent = locked ? "닫힘" : "열림";
    const b = $("lockBtn"); b.disabled = sample; armed = false;
    b.className = "btn " + (locked ? "primary" : "danger");
    b.textContent = sample ? "시트 연결 후 사용" : locked ? "활성화 (응답 비우고 시작)" : "비활성화 (마감)";
  }
  $("lockBtn").addEventListener("click", async () => {
    const b = $("lockBtn");
    if (locked && !armed) { armed = true; b.className = "btn warn"; b.textContent = "응답을 모두 비우고 시작할까요? 한 번 더"; setTimeout(() => { if (armed) setLock(locked); }, 4000); return; }
    b.disabled = true; b.textContent = "바꾸는 중…";
    try { const j = await post({ action: "admin_lock", token: token(), locked: !locked }); setLock(j.locked); rev = null; seen = null; poll(); }
    catch (err) { if (err.code === "auth") { store.set(TOKEN, null); showLogin("다시 로그인해 주세요."); return; } setLock(locked); }
  });

  /* ---------- 그리기 ---------- */
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function setNum(id, value, unit) {
    const d = $(id), before = d.dataset.v;
    d.replaceChildren(document.createTextNode(value), el("small", "", unit));
    if (before != null && before !== String(value)) { d.classList.remove("bump"); void d.offsetWidth; d.classList.add("bump"); }
    d.dataset.v = String(value);
  }
  function bars(id, list, base, top) {
    const ol = $(id); ol.replaceChildren();
    if (!list.length) { ol.appendChild(el("li", "empty", "아직 없어요")); return; }
    list.slice(0, top).forEach((r, i) => {
      const li = el("li"); const tr = el("span", "track"); const bar = el("i");
      bar.style.width = (base ? r.count / base * 100 : 0) + "%"; tr.appendChild(bar);
      li.append(el("span", "no", String(i + 1)), el("span", "name", r.label), tr, el("span", "cnt", num(r.count) + "표 · " + Math.round(base ? r.count / base * 100 : 0) + "%"));
      ol.appendChild(li);
    });
  }
  const STATUS = { in: "가사에", dup: "같은 문구", cut: "이번엔 빠짐", similar: "비슷한 말", excluded: "제외" };
  function render() {
    const t = O.tally(rows);
    const genre = (t.genres[0] || {}).label;
    sel = O.selectLines(rows, seed, genre);
    const ly = O.buildLyrics(sel.rows);
    const est = O.estimateSeconds(ly, genre);

    setNum("kPeople", num(t.total), "명");
    setNum("kLines", num(sel.rows.length), "개");
    const ex = rows.filter(r => r.excluded).length;
    $("kLinesSub").textContent = [sel.dup ? "같은 문구 " + sel.dup : "", sel.cut ? "3분에 맞춰 빠짐 " + sel.cut : "", ex ? "제외 " + ex : ""].filter(Boolean).join(" · ") || "응답한 한마디가 모두 들어가요";
    setNum("kRows", num(ly.lines.length), "줄");
    $("kRowsSub").textContent = ly.pairs ? "두 사람씩 이어 붙인 줄 " + ly.pairs + "개" : O.SOLO_LINES + "줄까지 한 사람씩";
    $("kTime").textContent = sel.rows.length ? O.mmss(est) : "-";
    const m = $("kMeter"); m.style.width = Math.min(100, est / 180 * 100) + "%"; m.classList.remove("over");
    $("kTimeSub").textContent = sel.cut ? "3분 이내로 맞추려고 " + sel.cut + "개를 추첨에서 뺐어요" : est < 120 && sel.rows.length ? "인원이 적어 짧은 곡이에요 (모두 들어감)" : "한 곡 · 3분 이내로 맞춰요";
    $("drawNo").textContent = "추첨 #" + seed;
    $("drawInfo").textContent = sel.cut ? "다시 뽑으면 들어가는 한마디가 바뀌어요" : "지금은 모두 들어가요";
    $("reroll").disabled = !sel.cut;

    // 장르
    const total = t.total;
    $("ringPct").textContent = total && t.genres[0] ? Math.round(t.genres[0].count / total * 100) + "%" : "—";
    $("ringName").textContent = genre || "대기 중";
    const lg = $("legend"); lg.replaceChildren();
    let at = 0; const stops = [];
    t.genres.forEach((g, i) => {
      const c = PALETTE[i % PALETTE.length], to = at + g.count / total * 100;
      stops.push(c + " " + at + "% " + to + "%"); at = to;
      const li = el("li"); const sw = el("i"); sw.style.background = c;
      li.append(sw, el("span", "", g.label), el("em", "", g.count + "표 · " + Math.round(g.count / total * 100) + "%")); lg.appendChild(li);
    });
    if (!t.genres.length) lg.appendChild(el("li", "empty", "응답을 기다리는 중"));
    $("ring").style.background = stops.length ? "conic-gradient(" + stops.join(",") + ")" : "";
    bars("words", t.words, total, 10);
    bars("moods", t.moods, total, 3);
    bars("insts", t.instruments, t.instrumentVotes, 3);
    $("instSub").textContent = "고른 사람 " + t.instrumentVotes + "명 기준";

    renderFeed();
    renderSheet(ly);
    renderPrompt(est);
  }

  function renderFeed() {
    const q = $("search").value.trim();
    const list = rows.slice().sort((a, b) => String(b.at).localeCompare(String(a.at)));
    const shown = q ? list.filter(r => r.line.indexOf(q) >= 0) : list;
    const ol = $("feed"); ol.replaceChildren();
    const firstPaint = seen === null; seen = seen || new Set();
    shown.forEach(r => {
      const st = (sel && sel.status[r.id]) || "in";
      const li = el("li", st + (r.excluded ? " off" : "") + (!firstPaint && !seen.has(r.id + r.at) ? " new" : ""));
      const tm = el("time", "", String(r.at).slice(11, 16)); tm.dateTime = r.at;
      const meta = el("span", "meta"); meta.append(el("b", "st " + st, STATUS[st]), document.createTextNode([r.words.join(" · "), r.genre, r.mood, r.instrument].filter(Boolean).join(" / ")));
      const box = el("div"); box.append(el("span", "txt", r.line), meta);
      const b = el("button", "", r.excluded ? "되돌리기" : "제외"); b.type = "button";
      b.addEventListener("click", () => exclude(r, !r.excluded, b));
      li.append(tm, box, b); ol.appendChild(li);
    });
    rows.forEach(r => seen.add(r.id + r.at));
    $("feedEmpty").hidden = !!shown.length;
    $("feedEmpty").textContent = q ? "검색어와 맞는 한마디가 없어요." : "아직 들어온 한마디가 없어요.";
    $("feedSub").textContent = (q ? "검색 " + shown.length + "개 · " : "") + "전체 " + rows.length + "개 · 최신순 · [제외]하면 가사에서 빠져요";
  }
  $("search").addEventListener("input", renderFeed);

  async function exclude(r, on, btn) {
    btn.disabled = true;
    if (!sample) {
      try { await post({ action: "admin_exclude", token: token(), id: r.id, excluded: on }); }
      catch (err) { btn.disabled = false; btn.textContent = "실패 · 다시"; if (err.code === "auth") { store.set(TOKEN, null); showLogin("다시 로그인해 주세요."); } return; }
    }
    r.excluded = on; render();
  }

  function renderSheet(ly) {
    const box = $("sheet"); box.replaceChildren();
    if (!ly.lines.length) { box.appendChild(el("p", "empty", "한마디가 들어오면 여기에 가사지가 만들어져요.")); return; }
    const add = (name, lines, ai) => {
      box.appendChild(el("h3", "", name));
      if (ai) { box.appendChild(el("p", "ai", ai)); return; }
      lines.forEach(l => {
        const p = el("p", "us", l.text);
        if (l.paired) p.appendChild(el("sup", "", "2명"));
        const same = l.ids.reduce((n, id) => n + ((sel.sameAs[id] || 1) - 1), 0);
        if (same) p.appendChild(el("sup", "same", "같은 말 +" + same + "명"));
        box.appendChild(p);
      });
    };
    ly.sections.forEach((s, i) => { add(s.name, s.lines); if (i === 0) add("Chorus", null, "후렴 4줄 — Gemini가 상위 단어로 작사"); });
    if (ly.verse2ByAI) add("Verse 2", null, "참여 가사가 적어 Gemini가 작사");
    add("Chorus", null, "반복"); add("Final Chorus", null, "반복, 더 크게");
  }

  function renderPrompt(est) {
    const p = O.makePrompt(rows, { selection: sel, sample });
    const ta = $("prompt");
    if (p !== lastPrompt) { const keep = document.activeElement === ta ? ta.scrollTop : 0; ta.value = p; ta.scrollTop = keep; lastPrompt = p; }
    $("copyPrompt").disabled = !rows.filter(r => !r.excluded).length;
    $("tip").innerHTML = (sel.cut ? "<b>추첨:</b> 한 곡 3분 이내에 들어가도록 같은 문구는 하나로 합치고, 비슷한 말은 뒤로 미룬 뒤 무작위로 " + sel.rows.length + "개를 담았어요. <b>🎲 다시 뽑기</b>로 바꿀 수 있어요. "
      : "<b>참고:</b> 같은 문구는 하나로 합쳤어요. ") + "예상 길이는 장르 빠르기로 어림한 값이에요. 실제 곡이 가사를 빼먹으면 '가사지의 모든 줄을 빠짐없이' 다시 요청하세요.";
  }

  /* ---------- 다시 뽑기 · 복사 ---------- */
  $("reroll").addEventListener("click", () => {
    let n; do { n = 1 + Math.floor(Math.random() * 999); } while (n === seed);
    seed = n; store.set("orch-seed", seed); render();
    $("copied").textContent = "새로 뽑았어요 (추첨 #" + seed + ")";
  });
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); }
    catch (e) { const ta = $("prompt"); ta.focus(); ta.select(); document.execCommand("copy"); }
    $("copied").textContent = "복사했어요. Gemini에 붙여넣으세요.";
    setTimeout(() => { $("copied").textContent = ""; }, 4000);
  }
  $("copyPrompt").addEventListener("click", () => copy($("prompt").value));
  $("copySheet").addEventListener("click", () => {
    const v = $("prompt").value, i = v.indexOf("■ 가사지");
    copy(i >= 0 ? v.slice(v.indexOf("\n", i) + 1) : v);
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !sample && token() && !$("dash").hidden) poll(); });

  /* ---------- 완성곡 등록 ---------- */
  const SLOTS = 5;
  const kb = n => n > 1048576 ? (n / 1048576).toFixed(1) + "MB" : Math.max(1, Math.round(n / 1024)) + "KB";
  const MIME = { mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", wav: "audio/wav", ogg: "audio/ogg", flac: "audio/flac", mp4: "video/mp4", webm: "audio/webm" };
  async function loadTracks() {
    try { renderSlots((await post({ action: "admin_tracks", token: token() })).tracks || []); }
    catch (e) { $("trackStatus").textContent = "완성곡 목록을 불러오지 못했어요."; }
  }
  function renderSlots(tracks) {
    const by = {}; tracks.forEach(t => { by[t.no] = t; });
    const ul = $("slots"); ul.replaceChildren();
    const show = Math.min(SLOTS, Math.max(3, tracks.length ? tracks[tracks.length - 1].no + 1 : 1));
    for (let no = 1; no <= show; no++) {
      const t = by[no], li = el("li", "slot" + (t ? " on" : ""));
      const meta = el("div", "meta");
      if (t) {
        meta.append(el("strong", "", t.title || t.name), el("span", "", t.name + " · " + kb(t.size) + " · " + t.updatedAt + (t.url ? "" : " · 링크 공유가 막혀 앱을 거쳐 내려받아요")));
        if (t.url) { const au = el("audio"); au.controls = true; au.preload = "none"; au.src = t.url; meta.appendChild(au); }
      } else meta.appendChild(el("span", "", sample ? "시트 연결 후 올릴 수 있어요" : "비어 있음"));
      const acts = el("div", "acts");
      const lab = el("label", "btn" + (t ? "" : " primary"), t ? "교체" : "음원 올리기");
      const inp = el("input"); inp.type = "file"; inp.accept = "audio/*,.mp3,.m4a,.wav,.mp4"; inp.hidden = true; inp.disabled = sample;
      inp.addEventListener("change", () => upload(no, inp.files && inp.files[0]));
      lab.appendChild(inp); acts.appendChild(lab);
      if (t) {
        const del = el("button", "btn ghost", "삭제"); del.type = "button"; let armed = false;
        del.addEventListener("click", async () => {
          if (!armed) { armed = true; del.textContent = "정말 삭제?"; del.classList.add("danger"); setTimeout(() => { armed = false; del.textContent = "삭제"; del.classList.remove("danger"); }, 3000); return; }
          del.disabled = true;
          try { renderSlots((await post({ action: "admin_track_delete", token: token(), no })).tracks); $("trackStatus").textContent = no + "번 곡을 삭제했어요."; }
          catch (e) { $("trackStatus").textContent = e.message || "삭제하지 못했어요."; del.disabled = false; }
        });
        acts.appendChild(del);
      }
      li.append(el("b", "no", String(no)), meta, acts); ul.appendChild(li);
    }
  }
  function toBase64(file) {
    return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = () => no(r.error); r.readAsDataURL(file); });
  }
  async function upload(no, f) {
    if (!f || sample) return;
    const st = $("trackStatus");
    if (f.size > 30 * 1024 * 1024) { st.textContent = "30MB 이하 파일만 올릴 수 있어요."; return; }
    const mime = f.type || MIME[(f.name.split(".").pop() || "").toLowerCase()] || "";
    if (!/^(audio\/|video\/mp4)/.test(mime)) { st.textContent = "음원 파일(mp3, m4a, wav 등)만 올릴 수 있어요."; return; }
    st.textContent = no + "번에 올리는 중… (" + kb(f.size) + ", 잠시 걸려요)";
    try {
      const data = await toBase64(f);
      const j = await post({ action: "admin_track_put", token: token(), no, name: f.name, mime, title: $("trackTitle").value.trim(), data });
      renderSlots(j.tracks); $("trackTitle").value = "";
      st.textContent = no + "번에 등록했어요. 참여 화면에 " + no + " 버튼이 보여요.";
    } catch (e) { st.textContent = (e.code === "auth" ? "다시 로그인해 주세요." : e.message) || "올리지 못했어요."; }
  }

  /* ---------- 시작 ---------- */
  if (sample || token()) start(); else showLogin();
})();
