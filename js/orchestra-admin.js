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

  let rows = [], rev = null, locked = null, timer = null, parts = 1, part = 1, seen = null, sample = !URL, lastPrompt = "";
  const token = () => store.get(TOKEN, null);

  async function post(body) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 30000);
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
      $("sampleN").onchange = make; make();
      return;
    }
    rev = null; poll();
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
  function render() {
    const t = O.tally(rows);
    const live = rows.filter(r => !r.excluded);
    const ly = O.buildLyrics(rows);
    const genre = (t.genres[0] || {}).label;
    const chunks = parts > 1 ? O.splitRows(rows, parts).map(O.buildLyrics) : [ly];
    const secs = chunks.map(c => O.estimateSeconds(c, genre));
    const est = Math.max.apply(null, secs.concat(0));

    setNum("kPeople", num(t.total), "명");
    setNum("kLines", num(live.length), "개");
    $("kLinesSub").textContent = "제외 " + (t.total - live.length) + "개 · 한 글자도 바꾸지 않고 들어가요";
    setNum("kRows", num(chunks.reduce((s, c) => s + c.lines.length, 0)), "줄");
    const pairs = chunks.reduce((s, c) => s + c.pairs, 0);
    $("kRowsSub").textContent = pairs ? "두 사람씩 이어 붙인 줄 " + pairs + "개" + (parts > 1 ? " · " + parts + "곡" : "") : O.SOLO_LINES + "줄까지 한 사람씩" + (parts > 1 ? " · " + parts + "곡" : "");
    $("kTime").textContent = live.length ? O.mmss(est) : "-";
    const m = $("kMeter"); m.style.width = Math.min(100, est / 180 * 100) + "%"; m.classList.toggle("over", est > 180);
    $("kTimeSub").textContent = est > 180 ? "3분을 넘을 수 있어요 → 아래 '2곡으로 나누기' 추천" : (parts > 1 ? "곡마다 · " : "") + "Gemini Pro 최대 3분";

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
    renderSheet(chunks);
    renderPrompt(est);
  }

  function renderFeed() {
    const q = $("search").value.trim();
    const list = rows.slice().sort((a, b) => String(b.at).localeCompare(String(a.at)));
    const shown = q ? list.filter(r => r.line.indexOf(q) >= 0) : list;
    const ol = $("feed"); ol.replaceChildren();
    const firstPaint = seen === null; seen = seen || new Set();
    shown.forEach(r => {
      const li = el("li", (r.excluded ? "off" : "") + (!firstPaint && !seen.has(r.id + r.at) ? " new" : ""));
      const tm = el("time", "", String(r.at).slice(11, 16)); tm.dateTime = r.at;
      const box = el("div"); box.append(el("span", "txt", r.line), el("span", "meta", [r.words.join(" · "), r.genre, r.mood, r.instrument].filter(Boolean).join(" / ")));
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

  function renderSheet(chunks) {
    const box = $("sheet"); box.replaceChildren();
    const idx = Math.min(part, chunks.length) - 1, ly = chunks[idx];
    $("sheetPart").hidden = parts < 2; $("sheetPart").textContent = part + "번 곡";
    if (!ly.lines.length) { box.appendChild(el("p", "empty", "한마디가 들어오면 여기에 가사지가 만들어져요.")); return; }
    const add = (name, lines, ai) => {
      box.appendChild(el("h3", "", name));
      if (ai) { box.appendChild(el("p", "ai", ai)); return; }
      lines.forEach(l => { const p = el("p", "us", l.text); if (l.paired) p.appendChild(el("sup", "", "2명")); box.appendChild(p); });
    };
    ly.sections.forEach((s, i) => { add(s.name, s.lines); if (i === 0) add("Chorus", null, "후렴 4줄 — Gemini가 상위 단어로 작사"); });
    if (ly.verse2ByAI) add("Verse 2", null, "참여 가사가 적어 Gemini가 작사");
    add("Chorus", null, "반복"); add("Final Chorus", null, "반복, 더 크게");
  }

  function renderPrompt(est) {
    const p = O.makePrompt(rows, { parts, part, sample });
    const ta = $("prompt");
    if (p !== lastPrompt) { const keep = document.activeElement === ta ? ta.scrollTop : 0; ta.value = p; ta.scrollTop = keep; lastPrompt = p; }
    $("copyPrompt").disabled = !rows.filter(r => !r.excluded).length;
    $("tip").innerHTML = est > 180 && parts === 1
      ? "<b>참고:</b> 지금 가사 양이면 3분을 넘을 수 있어요. 한마디가 잘리지 않게 <b>2곡으로 나누기</b>를 누르면 곡마다 따로 프롬프트가 만들어져요."
      : "<b>참고:</b> 예상 길이는 장르 빠르기로 어림한 값이에요. 실제 곡이 가사를 빼먹으면 '가사지의 모든 줄을 빠짐없이' 다시 요청하세요.";
  }

  /* ---------- 곡 나누기 · 복사 ---------- */
  $("partsSeg").addEventListener("click", e => {
    const b = e.target.closest("button[data-parts]"); if (!b) return;
    parts = Number(b.dataset.parts); part = 1;
    $("partsSeg").querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
    $("partSeg").hidden = parts < 2;
    $("partSeg").querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", String(x.dataset.part === "1")));
    render();
  });
  $("partSeg").addEventListener("click", e => {
    const b = e.target.closest("button[data-part]"); if (!b) return;
    part = Number(b.dataset.part);
    $("partSeg").querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
    render();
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

  /* ---------- 시작 ---------- */
  if (sample || token()) start(); else showLogin();
})();
