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
    const left = []; let last = null; const refused = [];
    for (const p of list) {
      try { last = await post(p); }
      catch (e) { if (e.code === "locked" || e.code === "bad") refused.push(p.playId); else left.push(p); }
    }
    savePending(left);
    if (last && typeof last.score === "number") store.set("game-score", last.score);
    flush.refused = refused;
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
    toastEl.style.top = opts.top ? "calc(12px + env(safe-area-inset-top,0px))" : "auto";
    toastEl.style.bottom = opts.top ? "auto" : "calc(14px + env(safe-area-inset-bottom,0px))";
    toastEl.style.display = "flex"; if (!opts.top) chip(false);
    clearTimeout(toastT);
    toastT = setTimeout(() => { hideToast(); if (opts.thenChip) chip(true); }, opts.ms || 3000);
  }

  /* ---------- 동료에게 한마디 (선택) ---------- */
  let msgEl = null;
  function askMessage(playId) {
    if (!msgEl) {
      msgEl = document.createElement("form");
      msgEl.setAttribute("aria-label", "동료에게 한마디");
      msgEl.style.cssText = "position:fixed;left:10px;right:10px;bottom:calc(10px + env(safe-area-inset-bottom,0px));z-index:2147483647;max-width:460px;margin:0 auto;" +
        "padding:12px;border-radius:18px;background:#fffdf7;color:#1d2b45;border:2px solid #1d2b45;box-shadow:0 8px 24px #0007;font:700 14px/1.35 " + FONT;
      msgEl.innerHTML = '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">' +
        '<b style="font-size:15px">동료에게 한마디 <small style="font-weight:700;color:#7a8396">(선택)</small></b><span data-r style="font-size:12px;color:#2f8a5b"></span></div>' +
        '<div style="display:flex;gap:6px"><input data-in maxlength="20" placeholder="예: 다 같이 칼퇴해요!" autocomplete="off" enterkeyhint="send" ' +
        'style="flex:1;min-width:0;padding:10px 12px;border:2px solid #1d2b45;border-radius:12px;font:600 16px ' + FONT + ';color:#1d2b45;background:#fff">' +
        '<button data-send type="submit" style="flex:none;padding:0 14px;border:2px solid #1d2b45;border-radius:12px;background:#1f6fb2;color:#fff;font:900 14px ' + FONT + '">보내기</button></div>' +
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px"><span data-c style="font-size:12px;color:#7a8396">0/20</span>' +
        '<button data-skip type="button" style="border:0;background:none;color:#4a5872;font:800 13px ' + FONT + ';text-decoration:underline;padding:4px">건너뛰기</button></div>';
      ["keydown", "keyup", "keypress", "touchstart", "pointerdown", "mousedown", "touchmove"].forEach(t => msgEl.addEventListener(t, e => e.stopPropagation()));
      document.body.appendChild(msgEl);
      const inp = msgEl.querySelector("[data-in]");
      inp.addEventListener("input", () => { msgEl.querySelector("[data-c]").textContent = inp.value.length + "/20"; });
      msgEl.querySelector("[data-skip]").addEventListener("click", () => { msgEl.style.display = "none"; chip(true); });
    }
    const inp = msgEl.querySelector("[data-in]"), send = msgEl.querySelector("[data-send]");
    inp.value = ""; msgEl.querySelector("[data-c]").textContent = "0/20"; send.disabled = false; send.textContent = "보내기";
    msgEl.onsubmit = async e => {
      e.preventDefault();
      const text = inp.value.trim();
      if (!text) { inp.focus(); return; }
      send.disabled = true; send.textContent = "…";
      try {
        if (URL) await post({ action: "message", deviceId, gameId, playId, text });
        msgEl.style.display = "none"; hideToast();
        toast("메시지를 보냈어요! 큰 화면에 곧 올라가요.", { home: true, thenChip: true, ms: 3500 });
      } catch (err) {
        send.disabled = false; send.textContent = "다시";
        msgEl.querySelector("[data-r]").textContent = "보내지 못했어요";
      }
    };
    msgEl.querySelector("[data-r]").textContent = "";
    msgEl.style.display = "block"; chip(false);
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
      toast((won ? "성공! " : "완료! ") + "+" + pts + "점 (데모 모드 · 내 점수 " + store.get("game-score", 0) + "점)", { ms: 4000, top: true });
      askMessage(play.playId);
      return;
    }
    savePending(pending().concat([play]));
    toast((won ? "성공! " : "완료! ") + "+" + pts + "점 기록 중…", { ms: 4000, top: true });
    flush().then(last => {
      if ((flush.refused || []).indexOf(play.playId) >= 0) {
        toast("지금은 게임 스테이션이 닫혀 있어 점수가 기록되지 않아요.", { home: true, thenChip: true, ms: 5000 });
        return;
      }
      const left = pending().some(p => p.playId === play.playId);
      if (left) toast("점수를 아직 못 보냈어요. 잠시 후 자동으로 다시 보내요.", { ms: 4000, top: true });
      else toast((won ? "성공! " : "완료! ") + "+" + pts + "점 · 내 점수 " + (last && last.score != null ? last.score : store.get("game-score", 0)) + "점", { ms: 4000, top: true });
      askMessage(play.playId);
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
