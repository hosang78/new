/* 100명의 생각 지도 — 참여 화면 */
(function () {
  "use strict";
  const cfg = window.APP_CONFIG || {};
  const API = /^https:\/\//.test(cfg.MAP_API_URL || "") ? cfg.MAP_API_URL : "";
  const store = window.API.store, deviceId = window.API.participantId();
  const $ = id => document.getElementById(id);
  const MAX = 40, MIN = 2, MINE = "map-mine", MOVES = "map-moves";
  let locked = !!API, sending = false, board = { groups: [], assign: {} }, seen = new Set();
  $("me").textContent = deviceId;

  /* ---------- 머리 그림: 흩어진 점이 모였다 흩어짐 ---------- */
  (function dots() {
    const cv = $("dots"), ctx = cv.getContext("2d"); if (!ctx) return;
    const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    let W, H, P = [];
    function size() {
      const r = cv.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1);
      W = r.width; H = r.height; cv.width = W * d; cv.height = H * d; ctx.setTransform(d, 0, 0, d, 0, 0);
      const hubs = [[W * .72, H * .3, "#ffb27a"], [W * .86, H * .62, "#9db0ff"], [W * .6, H * .72, "#9db0ff"], [W * .9, H * .2, "#ffb27a"]];
      P = Array.from({ length: 46 }, (_, i) => { const h = hubs[i % hubs.length]; return { x: Math.random() * W, y: Math.random() * H, hx: h[0], hy: h[1], c: h[2], r: 2 + Math.random() * 2.2, a: Math.random() * 6.28 }; });
    }
    size(); addEventListener("resize", size);
    let t = 0;
    (function loop() {
      t += 0.006; const k = (Math.sin(t) + 1) / 2;
      ctx.clearRect(0, 0, W, H);
      P.forEach(p => {
        const tx = p.hx + Math.cos(p.a + t * 3) * 26, ty = p.hy + Math.sin(p.a + t * 2) * 20;
        p.x += (tx - p.x) * 0.02 * k + (Math.random() - .5) * .3; p.y += (ty - p.y) * 0.02 * k + (Math.random() - .5) * .3;
        ctx.globalAlpha = .55; ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.29); ctx.fill();
      });
      if (!reduce) requestAnimationFrame(loop);
    })();
  })();

  /* ---------- 입력 ---------- */
  const len = t => Array.from(String(t || "").replace(/\s+/g, " ").trim()).length;
  ["hope", "worry"].forEach(k => {
    const ta = $(k);
    const on = () => {
      if (/[\r\n]/.test(ta.value)) ta.value = ta.value.replace(/[\r\n]+/g, " ");
      const n = len(ta.value); const o = $(k + "N"); o.textContent = n + "/" + MAX; o.classList.toggle("over", n > MAX);
      $("msg").textContent = "";
    };
    ta.addEventListener("input", on);
    ta.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); if (k === "hope") $("worry").focus(); else $("form").requestSubmit(); } });
  });

  async function post(body) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 30000);
    try {
      const r = await fetch(API, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body), signal: ctl.signal, redirect: "follow" });
      const j = await r.json();
      if (!j.ok) throw Object.assign(new Error(j.message || "실패"), { code: j.error });
      return j;
    } finally { clearTimeout(t); }
  }
  const mine = () => store.get(MINE, []) || [];
  const moves = () => store.get(MOVES, {}) || {};

  $("form").addEventListener("submit", async e => {
    e.preventDefault();
    if (sending) return;
    const msg = $("msg"); msg.className = "msg";
    if (locked) { msg.textContent = "아직 열리지 않았어요."; $("closed").classList.remove("shake"); void $("closed").offsetWidth; $("closed").classList.add("shake"); return; }
    const hope = $("hope").value.replace(/\s+/g, " ").trim(), worry = $("worry").value.replace(/\s+/g, " ").trim();
    if (!hope && !worry) { msg.textContent = "기대나 걱정 중 하나는 적어 주세요."; $("hope").focus(); return; }
    for (const [k, t] of [["기대", hope], ["걱정", worry]]) if (t && (len(t) < MIN || len(t) > MAX)) { msg.textContent = k + "은(는) " + MIN + "~" + MAX + "자로 적어 주세요."; return; }
    sending = true; $("send").disabled = true; $("send").textContent = "올리는 중…";
    try {
      let items;
      if (API) items = (await post({ action: "submit", deviceId, hope, worry })).items;
      else { const at = new Date().toISOString(); items = [["기대", hope], ["걱정", worry]].filter(x => x[1]).map(([kind, text], i) => ({ id: "L" + Date.now() + i, kind, text, at })); }
      store.set(MINE, mine().concat(items).slice(-60));
      $("hope").value = ""; $("worry").value = ""; $("hopeN").textContent = "0/" + MAX; $("worryN").textContent = "0/" + MAX;
      msg.className = "msg ok"; msg.textContent = API ? "올렸어요! 강의장 화면을 보세요 👀" : "데모 모드라 이 휴대폰에만 저장됐어요.";
      renderMine();
      if (API) setTimeout(() => refresh(), 2500);
    } catch (err) {
      if (err.code === "locked") setLocked(true);
      msg.textContent = err.code ? err.message : "보내지 못했어요. 인터넷 연결을 확인해 주세요.";
    } finally { sending = false; $("send").disabled = false; $("send").textContent = "지도에 올리기"; }
  });

  /* ---------- 내 생각 · 그룹 ---------- */
  const groupOf = id => { const g = board.assign && board.assign[id]; return g ? (board.groups || []).find(x => x.id === g) : null; };
  function renderMine() {
    const list = $("list"), items = mine().slice().reverse(), mv = moves();
    list.replaceChildren();
    $("empty").hidden = items.length > 0;
    items.forEach(it => {
      const li = document.createElement("li"); li.className = "item" + (seen.has(it.id) ? "" : " new"); seen.add(it.id);
      const k = document.createElement("span"); k.className = "kind " + (it.kind === "기대" ? "hope" : "worry"); k.textContent = it.kind;
      const p = document.createElement("p"); p.textContent = it.text;
      const w = document.createElement("div"); w.className = "where";
      const g = groupOf(it.id), want = mv[it.id];
      const pending = want && !(g && (g.id === want || (want === "new" && g.id.indexOf("N") === 0)));
      if (pending) { const s = document.createElement("span"); s.className = "wait"; s.textContent = "옮기는 중… 곧 지도에 반영돼요"; w.appendChild(s); }
      else if (g) {
        const s = document.createElement("span"); s.append("📍 ", Object.assign(document.createElement("b"), { textContent: g.name || "이름 짓는 중" }), " 그룹");
        const b = document.createElement("button"); b.type = "button"; b.textContent = "이 그룹이 아니에요";
        b.addEventListener("click", () => openSheet(it, g));
        w.append(s, b);
        if (want) { const m = moves(); delete m[it.id]; store.set(MOVES, m); }
      } else { const s = document.createElement("span"); s.className = "wait"; s.textContent = API ? "지도에 놓는 중…" : "데모 모드"; w.appendChild(s); }
      li.append(k, p, w); list.appendChild(li);
    });
  }

  let sheetItem = null;
  function openSheet(it, cur) {
    sheetItem = it;
    $("sheetQuote").textContent = "“" + it.text + "”";
    const opts = $("opts"); opts.replaceChildren();
    (board.groups || []).filter(g => g.kind === it.kind && g.name).sort((a, b) => b.size - a.size).forEach(g => {
      const b = document.createElement("button"); b.type = "button"; b.className = "opt" + (cur && g.id === cur.id ? " cur" : "");
      const s = document.createElement("span"); s.textContent = g.name; const sm = document.createElement("small"); sm.textContent = cur && g.id === cur.id ? "지금 여기" : g.size + "명";
      b.append(s, sm); b.disabled = !!(cur && g.id === cur.id);
      b.addEventListener("click", () => moveTo(g.id)); opts.appendChild(b);
    });
    const n = document.createElement("button"); n.type = "button"; n.className = "opt newg"; n.textContent = "어디에도 안 맞아요 → 새 그룹 만들기";
    n.addEventListener("click", () => moveTo("new")); opts.appendChild(n);
    $("sheetBg").hidden = false;
  }
  function closeSheet() { $("sheetBg").hidden = true; sheetItem = null; }
  $("cancel").addEventListener("click", closeSheet);
  $("sheetBg").addEventListener("click", e => { if (e.target === $("sheetBg")) closeSheet(); });
  async function moveTo(to) {
    const it = sheetItem; if (!it) return;
    closeSheet();
    const m = moves(); m[it.id] = to; store.set(MOVES, m); renderMine();
    try { if (API) await post({ action: "move", deviceId, id: it.id, to }); }
    catch (e) { const m2 = moves(); delete m2[it.id]; store.set(MOVES, m2); $("msg").className = "msg"; $("msg").textContent = e.message || "옮기지 못했어요."; renderMine(); }
  }

  /* ---------- 열림 상태 · 지도 결과 받기 ---------- */
  function setLocked(v) {
    locked = !!v; $("closed").hidden = !locked;
    const s = $("state"); s.classList.toggle("off", locked); s.querySelector("span").textContent = locked ? "아직 닫혀 있어요" : "참여 중";
  }
  async function refresh() {
    if (!API) { setLocked(false); $("count").textContent = mine().length; renderMine(); return; }
    try {
      const r = await fetch(API + "?action=board&_=" + Date.now(), { redirect: "follow" });
      const j = await r.json(); if (!j.ok) return;
      setLocked(j.locked);
      if (typeof j.count === "number") {
        if (j.count === 0 && mine().length) { store.set(MINE, []); store.set(MOVES, {}); }   // 진행자가 새로 시작
        $("count").textContent = j.count;
      }
      board = { groups: j.groups || [], assign: j.assign || {} };
      renderMine();
    } catch (e) { /* 다음에 */ }
  }
  async function recoverMine() {     // 휴대폰 기록이 지워졌을 때 서버에서 내 생각 되찾기
    if (!API || mine().length) return;
    try { const j = await (await fetch(API + "?action=mine&deviceId=" + encodeURIComponent(deviceId) + "&_=" + Date.now(), { redirect: "follow" })).json(); if (j.ok && j.mine && j.mine.length) { store.set(MINE, j.mine); renderMine(); } } catch (e) {}
  }
  renderMine();
  refresh(); recoverMine();
  setInterval(() => { if (!document.hidden) refresh(); }, 6000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
})();
