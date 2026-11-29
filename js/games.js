/* 신입직원 게임 스테이션 — 목록·내 점수·열림 상태 */
(function () {
  "use strict";
  const cfg = window.APP_CONFIG || {};
  const URL = /^https:\/\//.test(cfg.GAME_API_URL || "") ? cfg.GAME_API_URL : "";
  const GAMES = [
    ["g1", "밀린 서류 싹둑! 닌자 신입", "날아오는 서류를 손가락으로 싹둑"],
    ["g2", "마감 직전 · 서류함 결재", "서류를 쌓고 마감 전에 도장 쾅"],
    ["g3", "사수님 자리로 결재판 날리기", "바람을 읽고 결재판 슛"],
    ["g4", "오후 3시 탕비실 간식 쟁탈전", "들키지 말고 간식 사수"],
    ["g5", "폭주 복사기 서류 깨기", "60초 안에 복사기를 멈춰라"],
    ["g6", "김신입의 칼퇴 러시", "5시 59분, 사무실 탈출"],
    ["g7", "6시 땡! 퇴근 엘리베이터 질주", "엘리베이터 문 닫히기 전에"],
    ["g8", "회전의자 컬링", "의자를 밀어 문 앞까지 슛"]
  ];
  const $ = id => document.getElementById(id);
  const isAdmin = () => !!(window.API.store.get("games-admin-token", null));
  let locked = !!URL;            // 시트 연결 시 상태를 확인하기 전까지는 닫힘으로
  $("myCode").textContent = window.API.participantId();

  const grid = $("grid");
  GAMES.forEach(([id, title, sub], i) => {
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.className = "game"; a.href = "games/" + id + ".html"; a.style.setProperty("--i", i);
    const img = document.createElement("img"); img.src = "assets/games/" + id + ".webp"; img.alt = ""; img.loading = "lazy";
    const no = document.createElement("span"); no.className = "no"; no.textContent = String(i + 1).padStart(2, "0");
    const h = document.createElement("strong"); h.textContent = title;
    const p = document.createElement("span"); p.className = "sub"; p.textContent = sub;
    a.append(img, no, h, p);
    a.addEventListener("click", e => {
      if (locked && !isAdmin()) { e.preventDefault(); $("closed").classList.remove("shake"); void $("closed").offsetWidth; $("closed").classList.add("shake"); }
    });
    li.appendChild(a); grid.appendChild(li);
  });

  function paint(score) {
    if (typeof score === "number") {
      const el = $("myScore"); if (el.textContent !== String(score)) { el.textContent = String(score); el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); }
      window.API.store.set("game-score", score);
    }
    $("state").textContent = locked ? "닫힘" : "참여 중";
    $("state").classList.toggle("off", locked);
    $("closed").hidden = !locked;
    document.body.classList.toggle("is-locked", locked);
  }
  async function refresh() {
    if (!URL) { locked = false; paint(window.API.store.get("game-score", 0) || 0); return; }
    try {
      if (window.GameStation) await window.GameStation.flush().catch(() => {});
      const r = await fetch(URL + "?action=status&deviceId=" + encodeURIComponent(window.API.participantId()) + "&_=" + Date.now(), { redirect: "follow" });
      const j = await r.json();
      if (j.ok) { locked = !!j.locked; paint(typeof j.score === "number" ? j.score : undefined); }
    } catch (e) { paint(); }
  }
  paint(window.API.store.get("game-score", 0) || 0);
  refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, 12000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
})();
