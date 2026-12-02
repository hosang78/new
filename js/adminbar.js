/* 관리자 메뉴 활성화 띠: 관리자로 로그인된 기기의 메인 화면 메뉴 카드 위에 [활성화 / 비활성화]를 보여 준다.
 * 사용: <div data-adminbar="roleplay"></div> 또는 data-adminbar="draw"
 * 잠금이 바뀌면 document에 'adminlock' 이벤트({kind, locked})를 보낸다. */
(function () {
  const cfg = window.APP_CONFIG || {};
  const DRAW_URL = /^https:\/\//.test(cfg.DRAW_API_URL || "") ? cfg.DRAW_API_URL : "";
  const GAME_URL = /^https:\/\//.test(cfg.GAME_API_URL || "") ? cfg.GAME_API_URL : "";
  const ORCH_URL = /^https:\/\//.test(cfg.ORCH_API_URL || "") ? cfg.ORCH_API_URL : "";
  const MAP_URL = /^https:\/\//.test(cfg.MAP_API_URL || "") ? cfg.MAP_API_URL : "";
  const store = window.API.store;

  const KINDS = {
    roleplay: {
      label: "AI 상황극", open: "활성", closed: "비활성",
      token: () => window.API.isConnected() && window.API.admin.token(),
      get: async () => { const v = await window.API.getLocked(); if (v == null) throw new Error("확인 실패"); return v; },
      set: async v => (await window.API.admin.setLocked(v)).locked,
      clear: () => store.set("admin-token", null)
    },
    draw: {
      label: "수협의 미래", open: "활성", closed: "비활성",
      token: () => DRAW_URL && store.get("draw-admin-token", null),
      get: async () => {
        const r = await fetch(DRAW_URL + "?action=pages&_=" + Date.now(), { redirect: "follow" });
        const j = await r.json(); if (!j.ok) throw new Error(j.message || "확인 실패"); return !!j.locked;
      },
      set: async v => {
        const r = await fetch(DRAW_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, redirect: "follow",
          body: JSON.stringify({ action: "admin_lock", token: store.get("draw-admin-token", null), locked: !!v }) });
        const j = await r.json();
        if (!j.ok) { const e = new Error(j.message || "바꾸지 못했어요"); e.code = j.error; throw e; }
        return !!j.locked;
      },
      clear: () => store.set("draw-admin-token", null)
    },
    games: {
      label: "게임 스테이션", confirmOpen: "0점부터 시작할까요?",
      token: () => GAME_URL && store.get("games-admin-token", null),
      get: async () => {
        const r = await fetch(GAME_URL + "?action=status&_=" + Date.now(), { redirect: "follow" });
        const j = await r.json(); if (!j.ok) throw new Error(j.message || "확인 실패"); return !!j.locked;
      },
      set: async v => {
        const r = await fetch(GAME_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, redirect: "follow",
          body: JSON.stringify({ action: "admin_lock", token: store.get("games-admin-token", null), locked: !!v }) });
        const j = await r.json();
        if (!j.ok) { const e = new Error(j.message || "바꾸지 못했어요"); e.code = j.error; throw e; }
        return !!j.locked;
      },
      clear: () => store.set("games-admin-token", null)
    },
    orchestra: {
      label: "AI 오케스트라", adminHref: "orchestra-admin.html", confirmOpen: "응답을 비우고 시작할까요?", openLabel: "활성화 (새로 시작)",
      token: () => ORCH_URL && store.get("orch-admin-token", null),
      get: async () => {
        const r = await fetch(ORCH_URL + "?action=status&_=" + Date.now(), { redirect: "follow" });
        const j = await r.json(); if (!j.ok) throw new Error(j.message || "확인 실패"); return !!j.locked;
      },
      set: async v => {
        const r = await fetch(ORCH_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, redirect: "follow",
          body: JSON.stringify({ action: "admin_lock", token: store.get("orch-admin-token", null), locked: !!v }) });
        const j = await r.json();
        if (!j.ok) { const e = new Error(j.message || "바꾸지 못했어요"); e.code = j.error; throw e; }
        return !!j.locked;
      },
      clear: () => store.set("orch-admin-token", null)
    },
    map: {
      label: "생각 지도", confirmOpen: "답변을 비우고 시작할까요?", openLabel: "활성화 (새로 시작)",
      token: () => MAP_URL && store.get("map-admin-token", null),
      get: async () => {
        const r = await fetch(MAP_URL + "?action=status&_=" + Date.now(), { redirect: "follow" });
        const j = await r.json(); if (!j.ok) throw new Error(j.message || "확인 실패"); return !!j.locked;
      },
      set: async v => {
        const r = await fetch(MAP_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, redirect: "follow",
          body: JSON.stringify({ action: "admin_lock", token: store.get("map-admin-token", null), locked: !!v }) });
        const j = await r.json();
        if (!j.ok) { const e = new Error(j.message || "바꾸지 못했어요"); e.code = j.error; throw e; }
        return !!j.locked;
      },
      clear: () => store.set("map-admin-token", null)
    }
  };

  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  async function mount(box) {
    const k = KINDS[box.dataset.adminbar];
    if (!k) { box.hidden = true; return; }
    if (!k.token()) {
      // 다른 메뉴로는 관리자 로그인이 돼 있는데 이 메뉴만 로그인 정보가 없을 때
      const anyAdmin = Object.keys(KINDS).some(n => KINDS[n].token());
      const configured = { roleplay: window.API.isConnected(), draw: !!DRAW_URL, games: !!GAME_URL, orchestra: !!ORCH_URL, map: !!MAP_URL }[box.dataset.adminbar];
      if (!anyAdmin || !configured) { box.hidden = true; return; }
      box.hidden = false; box.className = "adminbar is-locked"; box.replaceChildren();
      const a = el("a", "ab-btn", "로그인"); a.href = "admin.html#relogin";
      box.append(el("span", "ab-tag", "관리자"), el("span", "ab-text", "이 메뉴는 다시 로그인이 필요해요"), a);
      return;
    }
    box.hidden = false;
    box.className = "adminbar";
    box.replaceChildren();
    const tag = el("span", "ab-tag", "관리자");
    const dot = el("i", "ab-dot");
    const txt = el("span", "ab-text", "확인 중…");
    const btn = el("button", "ab-btn", "…"); btn.type = "button"; btn.disabled = true;
    const acts = el("span", "ab-acts");      // 버튼 묶음: 자리가 모자라면 통째로 다음 줄로
    box.append(tag, dot, txt, acts);
    if (k.adminHref) {          // 활성화/비활성화 왼쪽: 그 메뉴의 관리자(진행자) 화면 열기
      const adm = el("a", "ab-btn ab-admin", "관리자 화면"); adm.href = k.adminHref; adm.target = "_blank"; adm.rel = "noopener";
      adm.setAttribute("aria-label", k.label + " 관리자 화면 열기");
      adm.addEventListener("click", ev => ev.stopPropagation());
      acts.appendChild(adm);
    }
    acts.appendChild(btn);
    let locked = null;
    const paint = () => {
      box.classList.toggle("is-locked", !!locked);
      txt.textContent = locked ? "비활성 (닫힘)" : "활성 (참여 중)";
      btn.textContent = locked ? (k.openLabel || (k.confirmOpen ? "활성화 (0점부터)" : "활성화")) : "비활성화";
      btn.disabled = false; armed = false;
    };
    let armed = false;
    try { locked = await k.get(); paint(); }
    catch (e) { txt.textContent = "상태를 확인하지 못했어요"; }
    btn.addEventListener("click", async ev => {
      ev.preventDefault(); ev.stopPropagation();
      if (locked && k.confirmOpen && !armed) {          // 점수 초기화가 따르는 활성화는 한 번 더 눌러 확인
        armed = true; btn.textContent = k.confirmOpen;
        setTimeout(() => { if (armed) paint(); }, 4000);
        return;
      }
      btn.disabled = true; btn.textContent = "바꾸는 중…";
      try {
        locked = await k.set(!locked);
        paint();
        document.dispatchEvent(new CustomEvent("adminlock", { detail: { kind: box.dataset.adminbar, locked } }));
      } catch (e) {
        if (e && e.code === "auth") { k.clear(); box.hidden = true; return; }
        txt.textContent = "바꾸지 못했어요. 다시 눌러 주세요";
        btn.disabled = false; btn.textContent = locked ? "활성화" : "비활성화";
      }
    });
  }

  window.AdminBar = { mountAll: () => document.querySelectorAll("[data-adminbar]").forEach(mount) };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", window.AdminBar.mountAll);
  else window.AdminBar.mountAll();
})();
