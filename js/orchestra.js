/* 수협 AI 오케스트라 — 참여 화면 */
(function () {
  "use strict";
  const cfg = window.APP_CONFIG || {};
  const URL = /^https:\/\//.test(cfg.ORCH_API_URL || "") ? cfg.ORCH_API_URL : "";
  const O = window.ORCH, store = window.API.store;
  const deviceId = window.API.participantId();
  const $ = id => document.getElementById(id);
  const DRAFT = "orch-draft", SENT = "orch-sent";
  const state = { words: [], genre: "", mood: "", instrument: "" };
  let locked = !!URL, composing = false, sending = false;
  $("me").textContent = deviceId;

  /* ---------- 선택지 ---------- */
  function chip(label, field, cls) {
    const b = document.createElement("button");
    b.type = "button"; b.className = cls || "chip"; b.dataset.field = field; b.dataset.value = label;
    b.setAttribute("aria-pressed", "false");
    return b;
  }
  O.OPTIONS.wordGroups.forEach(([title, words], i) => {
    const g = document.createElement("div"); g.className = "group";
    const h = document.createElement("h3"); h.id = "wg" + i; h.textContent = title;
    const row = document.createElement("div"); row.className = "row"; row.setAttribute("role", "group"); row.setAttribute("aria-labelledby", h.id);
    words.forEach(w => { const b = chip(w, "words"); b.textContent = w; row.appendChild(b); });
    g.append(h, row); $("words").appendChild(g);
  });
  O.OPTIONS.genres.forEach(([name, desc]) => {
    const b = chip(name, "genre", "genre");
    const t = document.createElement("b"); t.textContent = name;
    const s = document.createElement("small"); s.textContent = desc;
    b.append(t, s); $("genres").appendChild(b);
  });
  O.OPTIONS.moods.forEach(m => { const b = chip(m, "mood"); b.textContent = m; $("moods").appendChild(b); });
  O.OPTIONS.instruments.forEach(m => { const b = chip(m, "instrument"); b.textContent = m; $("insts").appendChild(b); });
  ["처음이라 서툴러도 괜찮아", "함께라서 든든한 첫걸음", "바다처럼 넓은 마음으로", "동기들아 끝까지 가자"].forEach(t => {
    const b = document.createElement("button"); b.type = "button"; b.textContent = t;
    b.addEventListener("click", () => { $("line").value = t; onLine(); $("line").focus(); });
    $("ideas").appendChild(b);
  });

  function paintChoices() {
    document.querySelectorAll("[data-field]").forEach(b => {
      const f = b.dataset.field, v = b.dataset.value;
      b.setAttribute("aria-pressed", String(f === "words" ? state.words.indexOf(v) >= 0 : state[f] === v));
    });
    $("wordCount").textContent = state.words.length + "/3";
  }
  $("form").addEventListener("click", e => {
    const b = e.target.closest("button[data-field]"); if (!b) return;
    const f = b.dataset.field, v = b.dataset.value;
    if (f === "words") {
      const i = state.words.indexOf(v);
      if (i >= 0) state.words.splice(i, 1);
      else if (state.words.length >= 3) {
        $("n-words").textContent = "3개까지 고를 수 있어요. 바꾸려면 고른 단어를 한 번 더 눌러 주세요.";
        b.classList.remove("nope"); void b.offsetWidth; b.classList.add("nope");
        return;
      } else state.words.push(v);
      $("n-words").textContent = "";
    } else {
      state[f] = state[f] === v ? "" : v;
      const n = $("n-" + f); if (n) n.textContent = "";
    }
    paintChoices(); progress(); saveDraft();
  });

  /* ---------- 나의 한마디 ---------- */
  const lineEl = $("line");
  function onLine() {
    if (!composing && /[\r\n\t]/.test(lineEl.value)) lineEl.value = lineEl.value.replace(/[\r\n\t]/g, " ");
    const c = O.checkLine(lineEl.value);
    $("lineCount").textContent = c.count + "/" + O.RULES.lineMax;
    $("lineCount").classList.toggle("over", c.count > O.RULES.lineMax);
    const p = $("preview");
    p.textContent = c.text || "한마디를 적으면 여기에 가사처럼 보여요";
    p.classList.toggle("empty", !c.text);
    lineEl.removeAttribute("aria-invalid"); $("n-line").textContent = "";
    progress(); saveDraft();
  }
  lineEl.addEventListener("compositionstart", () => { composing = true; });
  lineEl.addEventListener("compositionend", () => { composing = false; onLine(); });
  lineEl.addEventListener("input", onLine);
  lineEl.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); lineEl.blur(); } });

  /* ---------- 진행 ---------- */
  function done() {
    return { words: state.words.length === 3, genre: !!state.genre, mood: !!state.mood, line: O.checkLine(lineEl.value).ok };
  }
  function progress() {
    const d = done(), keys = ["words", "genre", "mood", "line"];
    $("steps").querySelectorAll("i").forEach((el, i) => el.classList.toggle("on", d[keys[i]]));
    keys.forEach(k => $("t-" + k).classList.toggle("done", d[k]));
    $("msg").textContent = "";
    paintSend();
  }
  function paintSend() {
    const btn = $("send");
    btn.classList.toggle("wait", sending);
    btn.disabled = sending;
    btn.textContent = sending ? "보내는 중…" : locked ? "진행자가 열면 보낼 수 있어요" : (store.get(SENT, null) ? "수정해서 다시 보내기 ♪" : "노래에 보내기 ♪");
  }
  function saveDraft() { store.set(DRAFT, { words: state.words, genre: state.genre, mood: state.mood, instrument: state.instrument, line: lineEl.value }); }
  function load(d) {
    if (!d) return;
    state.words = (d.words || []).filter(w => O.WORDS.indexOf(w) >= 0).slice(0, 3);
    state.genre = O.GENRES.indexOf(d.genre) >= 0 ? d.genre : "";
    state.mood = O.OPTIONS.moods.indexOf(d.mood) >= 0 ? d.mood : "";
    state.instrument = O.OPTIONS.instruments.indexOf(d.instrument) >= 0 ? d.instrument : "";
    lineEl.value = d.line || "";
    paintChoices(); onLine();
  }

  /* ---------- 보내기 ---------- */
  const MSGS = { words: "단어를 3개 골라 주세요.", genre: "장르를 하나 골라 주세요.", mood: "분위기를 하나 골라 주세요.", line: "한마디를 6~16자로 적어 주세요." };
  async function post(body) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 30000);
    try {
      const r = await fetch(URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body), signal: ctl.signal, redirect: "follow" });
      const j = await r.json();
      if (!j.ok) throw Object.assign(new Error(j.message || "실패"), { code: j.error });
      return j;
    } finally { clearTimeout(t); }
  }
  $("form").addEventListener("submit", async e => {
    e.preventDefault();
    if (sending || composing) return;
    if (locked) { $("closed").classList.remove("shake"); void $("closed").offsetWidth; $("closed").classList.add("shake"); $("closed").scrollIntoView({ block: "center", behavior: "smooth" }); return; }
    const miss = Object.entries(done()).find(([, ok]) => !ok);
    if (miss) {
      const k = miss[0];
      $("msg").textContent = MSGS[k]; $("n-" + k).textContent = MSGS[k];
      if (k === "line") { lineEl.setAttribute("aria-invalid", "true"); }
      $("t-" + k).scrollIntoView({ block: "start", behavior: "smooth" });
      return;
    }
    const body = { action: "submit", deviceId, words: state.words.slice(), genre: state.genre, mood: state.mood, instrument: state.instrument, line: O.checkLine(lineEl.value).text };
    sending = true; paintSend();
    try {
      let updated = !!store.get(SENT, null);
      if (URL) { const j = await post(body); updated = j.updated; if (typeof j.count === "number") $("count").textContent = j.count; }
      store.set(SENT, body);
      showDone(body, updated);
    } catch (err) {
      if (err.code === "locked") { setLocked(true); }
      if (err.code === "badword") { lineEl.setAttribute("aria-invalid", "true"); $("n-line").textContent = err.message; $("t-line").scrollIntoView({ block: "start", behavior: "smooth" }); }
      $("msg").textContent = err.code ? err.message : "보내지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.";
    } finally { sending = false; paintSend(); }
  });

  function showDone(b, updated) {
    $("myLine").textContent = b.line;
    const dl = $("picked"); dl.replaceChildren();
    [["단어", b.words.join(" · ")], ["장르", b.genre], ["분위기", b.mood], ["악기", b.instrument || "고르지 않음"]].forEach(([k, v]) => {
      const dt = document.createElement("dt"); dt.textContent = k; const dd = document.createElement("dd"); dd.textContent = v; dl.append(dt, dd);
    });
    $("h-done").textContent = updated ? "수정했어요! 새 한마디로 바뀌었어요" : "내 한마디가 노래에 들어가요!";
    $("doneSub").textContent = URL ? "진행자 화면의 가사지에 바로 올라갔어요." : "데모 모드라 이 휴대폰에만 저장됐어요.";
    $("demo").hidden = !!URL;
    $("form").hidden = true; $("done").hidden = false;
    window.scrollTo({ top: 0 }); $("done").focus({ preventScroll: true });
  }
  $("edit").addEventListener("click", () => {
    $("done").hidden = true; $("form").hidden = false; paintSend();
    $("t-line").scrollIntoView({ block: "start" });
  });

  /* ---------- 열림 상태 · 참여 인원 ---------- */
  function setLocked(v) {
    locked = !!v;
    $("closed").hidden = !locked;
    const s = $("state"); s.classList.toggle("off", locked); s.querySelector("span").textContent = locked ? "아직 닫혀 있어요" : "참여 중";
    paintSend();
  }
  async function refresh(first) {
    if (!URL) { setLocked(false); $("count").textContent = store.get(SENT, null) ? 1 : 0; return; }
    try {
      const r = await fetch(URL + "?action=" + (first ? "mine&deviceId=" + encodeURIComponent(deviceId) : "status") + "&_=" + Date.now(), { redirect: "follow" });
      const j = await r.json();
      if (!j.ok) return;
      setLocked(j.locked);
      if (typeof j.count === "number") $("count").textContent = j.count;
      if (first) {
        if (j.mine) { const m = { words: j.mine.words, genre: j.mine.genre, mood: j.mine.mood, instrument: j.mine.instrument, line: j.mine.line }; store.set(SENT, m); load(m); showDone(m, false); $("h-done").textContent = "이미 참여했어요!"; $("doneSub").textContent = "고치고 싶으면 [내 선택 수정]을 눌러 다시 보내 주세요."; }
        else store.set(SENT, null);   // 관리자가 새로 시작했으면 예전 기록은 지움
        paintSend();
      }
    } catch (e) { /* 다음에 다시 */ }
  }

  load(store.get(DRAFT, null));
  paintChoices(); progress();
  refresh(true);
  setInterval(() => { if (!document.hidden) refresh(false); }, 10000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(false); });
})();
