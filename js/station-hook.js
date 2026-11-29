/* 게임 스테이션 연결: 각 게임 파일에 들어가 점수 보고(완료 +1, 성공 +2)와 접속 신호를 맡는다.
 * 게임의 끝나는 함수에서 window.GameStation.report(성공여부)를 한 번 호출한다. */
(function () {
  "use strict";
  const cfg = window.APP_CONFIG || {};
  const URL = /^https:\/\//.test(cfg.GAME_API_URL || "") ? cfg.GAME_API_URL : "";
  const store = window.API.store;
  const deviceId = window.API.participantId();
  const gameId = document.documentElement.getAttribute("data-game") || ((location.pathname.match(/(g\d+)\.html/) || [])[1]) || "station";
  const PENDING = "game-pending";

  /* ---------- 서버 ---------- */
  async function post(body) {
    if (!URL) throw Object.assign(new Error("demo"), { code: "demo" });
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 30000);
    try {
      const r = await fetch(URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body), signal: ctl.signal, redirect: "follow" });
      const j = await r.json();
      if (!j.ok) throw Object.assign(new Error(j.message || "실패"), { code: j.error || "error" });
      return j;
    } finally { clearTimeout(t); }
  }
  const pending = () => store.get(PENDING, []) || [];
  function savePending(list) { store.set(PENDING, list.slice(-40)); }
  async function flush() {
    const list = pending(); if (!list.length) return null;
    const left = []; let last = null;
    for (const p of list) {
      try { last = await post(p); }
      catch (e) { if (e.code !== "locked" && e.code !== "bad") left.push(p); }
    }
    savePending(left);
    if (last && typeof last.score === "number") store.set("game-score", last.score);
    return last;
  }

  /* ---------- 알림 (게임 화면을 가리지 않게 잠깐만, 이후 작은 버튼으로) ---------- */
  const FONT = "-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic',sans-serif";
  let toastEl = null, chipEl = null, toastT = null;
  function homeLink(text, css) {
    const a = document.createElement("a");
    a.href = "../games.html"; a.textContent = text;
    a.style.cssText = css;
    return a;
  }
  function chip(show) {
    if (!chipEl) {
      chipEl = homeLink("스테이션으로", "position:fixed;right:10px;bottom:calc(10px + env(safe-area-inset-bottom,0px));z-index:2147483646;" +
        "padding:8px 12px;border-radius:999px;background:#ffd166;color:#1d2b45;border:2px solid #1d2b45;text-decoration:none;" +
        "font:900 13px/1 " + FONT + ";box-shadow:0 3px 10px #0005");
      document.body.appendChild(chipEl);
    }
    chipEl.style.display = show ? "block" : "none";
  }
  function hideToast() { if (toastEl) toastEl.style.display = "none"; }
  function toast(text, opts) {
    opts = opts || {};
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.setAttribute("role", "status");
      toastEl.style.cssText = "position:fixed;left:0;right:0;margin:0 auto;width:max-content;max-width:calc(100% - 24px);" +
        "bottom:calc(14px + env(safe-area-inset-bottom,0px));z-index:2147483647;display:flex;align-items:center;gap:10px;" +
        "padding:9px 9px 9px 16px;border-radius:999px;background:#1d2b45;color:#fff6df;font:800 14px/1.35 " + FONT + ";" +
        "box-shadow:0 6px 20px #0006;word-break:keep-all";
      toastEl.addEventListener("click", e => { if (e.target === toastEl || e.target.tagName === "SPAN") { hideToast(); chip(true); } });
      document.body.appendChild(toastEl);
    }
    toastEl.replaceChildren();
    const span = document.createElement("span"); span.textContent = text; toastEl.appendChild(span);
    if (opts.home) toastEl.appendChild(homeLink("스테이션으로", "flex:none;padding:7px 12px;border-radius:999px;background:#ffd166;color:#1d2b45;text-decoration:none;font-weight:900;white-space:nowrap"));
    toastEl.style.display = "flex"; chip(false);
    clearTimeout(toastT);
    toastT = setTimeout(() => { hideToast(); if (opts.thenChip) chip(true); }, opts.ms || 3000);
  }

  /* ---------- 점수 보고 ---------- */
  let lastReport = 0;
  function report(won) {
    const now = Date.now();
    if (now - lastReport < 1500) return;            // 같은 판에서 두 번 불리는 것 방지
    lastReport = now;
    const pts = won ? 2 : 1;
    const play = { action: "play", deviceId, gameId, won: !!won, playId: deviceId + "-" + gameId + "-" + now.toString(36) + Math.random().toString(36).slice(2, 6) };
    if (!URL) {
      store.set("game-score", (store.get("game-score", 0) || 0) + pts);
      toast((won ? "성공! " : "완료! ") + "+" + pts + "점 (데모 모드 · 내 점수 " + store.get("game-score", 0) + "점)", { home: true, thenChip: true, ms: 5000 });
      return;
    }
    savePending(pending().concat([play]));
    toast((won ? "성공! " : "완료! ") + "+" + pts + "점 기록 중…", { home: true, thenChip: true, ms: 5000 });
    flush().then(last => {
      const left = pending().some(p => p.playId === play.playId);
      if (left) toast("점수를 아직 못 보냈어요. 잠시 후 자동으로 다시 보내요.", { home: true, thenChip: true, ms: 5000 });
      else toast((won ? "성공! " : "완료! ") + "+" + pts + "점 · 내 점수 " + (last && last.score != null ? last.score : store.get("game-score", 0)) + "점", { home: true, thenChip: true, ms: 5000 });
    }).catch(e => {
      if (e && e.code === "locked") { savePending(pending().filter(p => p.playId !== play.playId)); toast("지금은 게임 스테이션이 닫혀 있어 점수가 기록되지 않아요.", { home: true, thenChip: true, ms: 5000 }); }
    });
  }

  /* ---------- 접속 신호 (현황의 '지금 접속 인원'용) ---------- */
  function ping() {
    if (!URL || document.hidden) return;
    post({ action: "ping", deviceId, gameId }).catch(() => {});
    if (pending().length) flush().catch(() => {});
  }
  if (URL) {
    setTimeout(ping, 1500);
    setInterval(ping, 25000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) ping(); });
  }

  window.GameStation = { report, flush, deviceId, gameId, enabled: !!URL };
  if (gameId !== "station") {
    window.addEventListener("load", () => toast("끝까지 하면 +1점, 성공하면 +2점!", { ms: 2500 }));
  }
})();
