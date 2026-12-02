# -*- coding: utf-8 -*-
"""
100명의 생각 지도 — 로컬 엔진 (강의장 PC에서 실행)

  휴대폰 → (GitHub Pages) → Apps Script 시트 ──2초마다──▶ 이 엔진 ──▶ 대형 화면 http://localhost:8787
                                         ◀── 그룹 번호·이름 ───┘

  - 새 답변을 Ollama 임베딩(bge-m3)으로 바꿔 의미가 가까운 그룹에 바로 넣음 (점이 즉시 등장)
  - 그룹 이름 · 충돌 관계 · 진행자 요청("소수 의견만 보여줘")은 Ollama LLM(exaone3.5 등)이 판단
  - 참가자가 휴대폰에서 "이 그룹이 아니에요"로 옮기면 그 답변을 고정하고 분류 기준(그룹 중심)에 반영

실행:  python engine.py            (config.json 의 api_url 사용, 처음에 관리자 비밀번호를 물어봄)
       python engine.py --demo     (시트 없이 가짜 답변이 계속 들어오는 리허설 모드)
       python engine.py --mock-ai  (Ollama 없이 글자 기반으로 흉내 — 화면 점검용)
필요:  Python 3.9+ , numpy  (pip install numpy)
"""
import argparse, json, math, os, queue, random, re, sys, threading, time, urllib.request, urllib.error, webbrowser, getpass, html
from datetime import datetime
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

import numpy as np

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

HERE = os.path.dirname(os.path.abspath(__file__))
KINDS = ["기대", "걱정"]
DEFAULTS = {
    "api_url": "",
    "participant_url": "https://hosang78.github.io/new/map.html",
    "ollama_url": "http://localhost:11434",
    "embed_model": "bge-m3",
    "llm_model": "exaone3.5:7.8b",
    "port": 8787,
    "poll_sec": 2.0,
    "join_threshold": 0.60,      # 이 이상 비슷하면 기존 그룹에 넣음
    "merge_threshold": 0.84,     # 그룹 중심끼리 이 이상 비슷하면 합침
    "max_groups_per_kind": 10,
    "minority_ratio": 0.08,      # 같은 종류 답변의 8% 이하 그룹 = 소수 의견
}
MOCK_THRESHOLDS = {"join_threshold": 0.2, "merge_threshold": 0.42}


def log(*a):
    print(datetime.now().strftime("%H:%M:%S"), *a, flush=True)


def load_config(args):
    cfg = dict(DEFAULTS)
    path = os.path.join(HERE, "config.json")
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            cfg.update({k: v for k, v in json.load(f).items() if not k.startswith("_")})
    if args.mock_ai:
        for k, v in MOCK_THRESHOLDS.items():
            cfg[k] = v
    if args.port:
        cfg["port"] = args.port
    return cfg


# ---------------------------------------------------------------- HTTP helpers
def http_json(url, body=None, timeout=60):
    data = None if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "text/plain;charset=utf-8" if "script.google" in url else "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


# ---------------------------------------------------------------- AI (Ollama / 흉내)
class AI:
    def __init__(self, cfg, mock):
        self.cfg, self.mock = cfg, mock
        self.ok_embed = self.ok_llm = None
        self.busy = ""

    def embed(self, texts):
        if not texts:
            return []
        if self.mock:
            return [self._mock_vec(t) for t in texts]
        try:
            j = http_json(self.cfg["ollama_url"].rstrip("/") + "/api/embed", {"model": self.cfg["embed_model"], "input": texts, "keep_alive": "60m"}, timeout=120)
            self.ok_embed = True
            return [self._unit(np.array(v, dtype=np.float32)) for v in j["embeddings"]]
        except Exception as e:
            if self.ok_embed is not False:
                log("⚠ 임베딩 실패 → 글자 기반으로 대신합니다:", e)
            self.ok_embed = False
            return [self._mock_vec(t) for t in texts]

    def chat_json(self, system, user, what):
        """LLM에 JSON으로 답을 받음. 실패하면 None"""
        if self.mock:
            return None
        self.busy = what
        model = self.cfg["llm_model"]
        body = {"model": model, "stream": False, "format": "json", "keep_alive": "60m",
                "options": {"temperature": 0.2, "num_ctx": 4096},
                "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]}
        if re.search(r"qwen3|deepseek-r1|gpt-oss", model):
            body["think"] = False          # 생각 과정 없이 바로 답 (빠르게)
        try:
            t0 = time.time()
            j = http_json(self.cfg["ollama_url"].rstrip("/") + "/api/chat", body, timeout=180)
            txt = j.get("message", {}).get("content", "")
            self.ok_llm = True
            m = re.search(r"\{.*\}", txt, re.S)
            out = json.loads(m.group(0) if m else txt)
            log("🤖 %s (%.1f초)" % (what, time.time() - t0))
            return out
        except Exception as e:
            log("⚠ LLM 실패(%s):" % what, e)
            self.ok_llm = False
            return None
        finally:
            self.busy = ""

    @staticmethod
    def _unit(v):
        n = float(np.linalg.norm(v))
        return v / n if n else v

    def _mock_vec(self, t, dim=512):
        s = re.sub(r"[\s.,!?~…'\"]", "", t)
        v = np.zeros(dim, dtype=np.float32)
        for i in range(len(s)):
            for g in (s[i:i + 2], s[i:i + 3]):
                if len(g) >= 2:
                    v[hash(g) % dim] += 1.0
        return self._unit(v)


# ---------------------------------------------------------------- 지도 상태
class MapState:
    def __init__(self, cfg, ai):
        self.cfg, self.ai = cfg, ai
        self.lock = threading.RLock()
        self.items = {}       # id -> dict(id, kind, text, at, vec, group, pin, hidden)
        self.groups = {}      # gid -> dict(id, kind, members:set, c, name, named_for, x, y)
        self.alias = {}       # 합쳐진 그룹 번호 -> 남은 그룹 번호
        self.seq = 0
        self.conflicts = []   # [{a,b,reason}]
        self.view = {"mode": "all", "title": "", "match": {}, "summary": ""}
        self.version = 0
        self.dirty = False
        self.names_changed_at = 0.0
        self.conflicts_for = ""
        self.recent = []      # 최근 들어온 답변 id
        self.pending_moves = []
        self.status = {"source": "대기", "rev": None, "locked": None, "lastPull": "", "count": 0}
        self.cmd_busy = ""

    # -- 그룹 기본 도구
    def resolve(self, gid):
        seen = set()
        while gid in self.alias and gid not in seen:
            seen.add(gid)
            gid = self.alias[gid]
        return gid

    def new_group(self, kind, gid=None):
        if gid is None:
            self.seq += 1
            gid = "G%d" % self.seq
        g = {"id": gid, "kind": kind, "members": set(), "c": None, "name": "", "named_for": frozenset(), "x": None, "y": None}
        self.groups[gid] = g
        return g

    def centroid(self, g):
        vs = [self.items[i]["vec"] for i in g["members"] if i in self.items]
        if not vs:
            g["c"] = None
            return
        c = np.mean(np.stack(vs), axis=0)
        n = float(np.linalg.norm(c))
        g["c"] = c / n if n else c

    def put(self, it, gid):
        old = it.get("group")
        if old == gid:
            return
        if old in self.groups:
            self.groups[old]["members"].discard(it["id"])
            self.centroid(self.groups[old])
        it["group"] = gid
        self.groups[gid]["members"].add(it["id"])
        self.centroid(self.groups[gid])

    def best_group(self, it, exclude_new=True):
        best, bs = None, -1.0
        for g in self.groups.values():
            if g["kind"] != it["kind"] or g["c"] is None or not g["members"]:
                continue
            if exclude_new and g["id"].startswith("N") and it.get("pin") != "new":
                continue
            s = float(np.dot(g["c"], it["vec"]))
            if s > bs:
                best, bs = g, s
        return best, bs

    # -- 답변 들어옴
    def add_items(self, rows):
        rows = [r for r in rows if r["id"] not in self.items and not r.get("hidden") and r.get("kind") in KINDS]
        if not rows:
            return 0
        vecs = self.ai.embed([r["text"] for r in rows])
        with self.lock:
            for r, v in zip(rows, vecs):
                it = {"id": r["id"], "kind": r["kind"], "text": r["text"], "at": r.get("at", ""), "vec": v, "group": None, "pin": None, "born": time.time()}
                self.items[it["id"]] = it
                self.place(it)
                if r.get("move"):
                    self.apply_move(it["id"], r["move"])
                self.recent.append(it["id"])
            self.recent = self.recent[-12:]
            self.dirty = True
            self.version += 1
        return len(rows)

    def place(self, it):
        pin = it.get("pin")
        if pin == "new":
            gid = "N" + it["id"]
            if gid not in self.groups:
                self.new_group(it["kind"], gid)
            self.put(it, gid)
            return
        if pin:
            gid = self.resolve(pin)
            if gid in self.groups and self.groups[gid]["kind"] == it["kind"]:
                self.put(it, gid)
                return
        g, s = self.best_group(it)
        if g is None or s < self.cfg["join_threshold"]:
            g = self.new_group(it["kind"])
            near, ns = self.best_group(it)
            self.spawn_pos(g, near)
        self.put(it, g["id"])

    def spawn_pos(self, g, near):
        lo, hi = (60, 470) if g["kind"] == "기대" else (530, 940)
        if near is not None and near.get("x") is not None:
            a = random.random() * 6.283
            g["x"], g["y"] = near["x"] + math.cos(a) * 90, near["y"] + math.sin(a) * 70
        else:
            g["x"], g["y"] = random.uniform(lo + 40, hi - 40), random.uniform(120, 520)

    def apply_move(self, iid, to):
        it = self.items.get(iid)
        if not it or not to:
            return
        if it.get("pin") == to:
            return
        it["pin"] = to
        self.place(it)
        log("↪ 참가자가 옮김: '%s' → %s" % (it["text"], self.groups[it["group"]]["name"] or it["group"]))
        self.dirty = True
        self.version += 1

    def hide(self, iid):
        with self.lock:
            it = self.items.pop(iid, None)
            if it and it["group"] in self.groups:
                g = self.groups[it["group"]]
                g["members"].discard(iid)
                self.centroid(g)
            self.dirty = True
            self.version += 1

    # -- 정리: 비슷한 그룹 합치기 · 다시 배치 · 빈 그룹 정리
    def tidy(self):
        with self.lock:
            changed = False
            # 1) 더 잘 맞는 그룹으로 옮기기 (고정된 답변은 그대로, 차이가 클 때만)
            for it in self.items.values():
                if it.get("pin"):
                    continue
                cur = self.groups.get(it["group"])
                if not cur or cur["c"] is None:
                    continue
                g, s = self.best_group(it)
                if g and g["id"] != cur["id"] and s - float(np.dot(cur["c"], it["vec"])) > 0.06:
                    self.put(it, g["id"])
                    changed = True
            # 2) 빈 그룹 지우기
            for gid in [k for k, g in self.groups.items() if not g["members"]]:
                del self.groups[gid]
                changed = True
            # 3) 합치기: 너무 비슷하거나, 그룹이 너무 많을 때 가장 가까운 것끼리
            for kind in KINDS:
                while True:
                    gs = [g for g in self.groups.values() if g["kind"] == kind and g["c"] is not None and not g["id"].startswith("N")]
                    if len(gs) < 2:
                        break
                    C = np.stack([g["c"] for g in gs])
                    S = C @ C.T
                    np.fill_diagonal(S, -1)
                    i, j = np.unravel_index(int(np.argmax(S)), S.shape)
                    too_many = len(gs) > self.cfg["max_groups_per_kind"]
                    if S[i, j] < self.cfg["merge_threshold"] and not too_many:
                        break
                    a, b = gs[i], gs[j]
                    if len(b["members"]) > len(a["members"]):
                        a, b = b, a
                    for iid in list(b["members"]):
                        self.put(self.items[iid], a["id"])
                    self.alias[b["id"]] = a["id"]
                    for it in self.items.values():
                        if it.get("pin") == b["id"]:
                            it["pin"] = a["id"]
                    del self.groups[b["id"]]
                    changed = True
            self.layout()
            if changed:
                self.version += 1
            return changed

    def layout(self):
        """그룹 중심 위치: 비슷한 그룹은 가깝게, 겹치지 않게 (화면 좌표 1000 x 600)"""
        gs = [g for g in self.groups.values() if g["members"]]
        for g in gs:
            if g.get("x") is None:
                near = None
                best = -1
                for h in gs:
                    if h is not g and h["kind"] == g["kind"] and h.get("x") is not None and h["c"] is not None and g["c"] is not None:
                        s = float(np.dot(h["c"], g["c"]))
                        if s > best:
                            near, best = h, s
                self.spawn_pos(g, near)
        for _ in range(40):
            for g in gs:
                fx = fy = 0.0
                rg = self.radius(g)
                for h in gs:
                    if h is g:
                        continue
                    dx, dy = g["x"] - h["x"], g["y"] - h["y"]
                    d = math.hypot(dx, dy) or 0.01
                    need = rg + self.radius(h) + 48                 # 이름표 자리까지 띄움
                    if d < need:                                  # 겹치면 밀어냄
                        push = (need - d) / d * 0.5
                        fx += dx * push
                        fy += dy * push
                    elif h["kind"] == g["kind"] and g["c"] is not None and h["c"] is not None:
                        s = float(np.dot(g["c"], h["c"]))          # 비슷하면 살짝 끌어당김
                        pull = max(0.0, s - 0.45) * 0.02
                        fx -= dx * pull
                        fy -= dy * pull
                lo, hi = (40, 480) if g["kind"] == "기대" else (520, 960)
                g["x"] = min(hi - rg, max(lo + rg, g["x"] + fx))
                g["y"] = min(575 - rg, max(95 + rg, g["y"] + fy))

    @staticmethod
    def radius(g):
        return 16 + 8.5 * math.sqrt(len(g["members"]))

    # -- 화면·시트로 보낼 모양
    def snapshot(self):
        with self.lock:
            total = {k: sum(1 for i in self.items.values() if i["kind"] == k) for k in KINDS}
            groups = []
            for g in self.groups.values():
                if not g["members"]:
                    continue
                groups.append({"id": g["id"], "kind": g["kind"], "name": g["name"], "size": len(g["members"]),
                               "x": round(g["x"] or 0, 1), "y": round(g["y"] or 0, 1), "r": round(self.radius(g), 1),
                               "minority": len(g["members"]) <= max(1, math.floor(total[g["kind"]] * self.cfg["minority_ratio"])),
                               "userMade": g["id"].startswith("N")})
            items = [{"id": i["id"], "kind": i["kind"], "text": i["text"], "group": i["group"], "pinned": bool(i.get("pin")), "age": round(time.time() - i["born"], 1)}
                     for i in self.items.values()]
            return {"version": self.version, "groups": groups, "items": items, "conflicts": self.conflicts, "view": self.view,
                    "recent": [r for r in self.recent if r in self.items][-6:], "total": total,
                    "status": dict(self.status, embed=self.ai.ok_embed, llm=self.ai.ok_llm, busy=self.ai.busy or self.cmd_busy,
                                   model=self.cfg["llm_model"], embedModel=self.cfg["embed_model"], mock=self.ai.mock),
                    "participantUrl": self.cfg["participant_url"]}

    def board_payload(self, write_sheet):
        with self.lock:
            groups = [{"id": g["id"], "kind": g["kind"], "name": g["name"], "size": len(g["members"])} for g in self.groups.values() if g["members"]]
            assign = {i["id"]: i["group"] for i in self.items.values() if i["group"]}
            report = []
            for g in sorted(self.groups.values(), key=lambda g: (g["kind"], -len(g["members"]))):
                if g["members"]:
                    report.append({"id": g["id"], "kind": g["kind"], "name": g["name"], "size": len(g["members"]),
                                   "samples": " / ".join(self.items[i]["text"] for i in list(g["members"])[:12])})
            return {"groups": groups, "assign": assign, "writeSheet": write_sheet, "report": report}

    def samples(self, g, n=8):
        its = [self.items[i] for i in g["members"] if i in self.items]
        if g["c"] is not None:
            its.sort(key=lambda it: -float(np.dot(it["vec"], g["c"])))
        return [it["text"] for it in its[:n]]


# ---------------------------------------------------------------- LLM 작업 (그룹 이름 · 충돌 · 진행자 요청)
SYS = "너는 신입직원 교육 진행을 돕는 분석가다. 반드시 한국어로, 요청한 JSON 형식으로만 답한다."


class Brain(threading.Thread):
    def __init__(self, st):
        super().__init__(daemon=True)
        self.st, self.q = st, queue.Queue()

    def run(self):
        while True:
            try:
                cmd = self.q.get(timeout=0.5)
            except queue.Empty:
                cmd = None
            try:
                if cmd:
                    self.command(cmd)
                    continue
                if self.name_one():
                    continue
                self.maybe_conflicts()
            except Exception as e:
                log("⚠ 처리 중 오류:", e)
                time.sleep(1)

    # -- 그룹 이름
    def name_one(self):
        st = self.st
        with st.lock:
            todo = None
            for g in sorted(st.groups.values(), key=lambda g: -len(g["members"])):
                if not g["members"]:
                    continue
                mem = frozenset(g["members"])
                if not g["name"]:
                    todo = g
                    break
                old = g["named_for"]
                if len(mem ^ old) >= max(2, 0.35 * len(old)):     # 구성이 많이 바뀌면 다시 짓기
                    todo = g
                    break
            if not todo:
                return False
            gid, kind, samples, mem = todo["id"], todo["kind"], st.samples(todo), frozenset(todo["members"])
            others = [g["name"] for g in st.groups.values() if g["name"] and g["id"] != gid and g["kind"] == kind]
        name = None
        out = st.ai.chat_json(SYS, (
            "신입직원들에게 '회사에서 %s하는 것'을 물었다. 아래 답변들은 의미가 비슷해 한 그룹으로 묶였다.\n"
            "이 그룹을 대표하는 짧은 이름을 지어라. 규칙: 2~10자 명사구, 따옴표·이모지 없이, 다른 그룹 이름과 겹치지 않게.\n"
            "다른 그룹 이름: %s\n답변:\n- %s\n\n형식: {\"name\": \"...\"}") % (kind, ", ".join(others) or "없음", "\n- ".join(samples)), "그룹 이름 짓기")
        if out and isinstance(out.get("name"), str):
            name = re.sub(r"[\"'“”‘’<>]", "", out["name"]).strip()[:14]
        if not name:
            name = self.fallback_name(samples, kind)
        with st.lock:
            g = st.groups.get(gid)
            if g:
                g["name"], g["named_for"] = name, mem
                st.names_changed_at = time.time()
                st.dirty = True
                st.version += 1
        return True

    @staticmethod
    def fallback_name(samples, kind):
        stop = set("것 수 좀 더 잘 그 이 저 것이 거 게 하는 하고 해서 있는 없는 너무 정말 많이 같은 대한".split())
        cnt = {}
        for s in samples:
            for w in re.findall(r"[가-힣A-Za-z]{2,}", s):
                w = re.sub(r"(을|를|이|가|은|는|에|의|도|와|과|로|으로|에서|하기|해서|하는|할까|까봐|봐|요)$", "", w)
                if len(w) >= 2 and w not in stop:
                    cnt[w] = cnt.get(w, 0) + 1
        top = sorted(cnt.items(), key=lambda x: -x[1])[:2]
        return " · ".join(w for w, _ in top) or (kind + " 그룹")

    # -- 충돌 연결선 (그룹 이름이 자리 잡은 뒤 몇 초 기다렸다가)
    def maybe_conflicts(self):
        st = self.st
        with st.lock:
            named = [g for g in st.groups.values() if g["members"] and g["name"]]
            sig = "|".join(sorted(g["id"] + ":" + g["name"] for g in named))
            if sig == st.conflicts_for or time.time() - st.names_changed_at < 6 or len(named) < 2 or st.ai.mock:
                if st.ai.mock and sig != st.conflicts_for:
                    st.conflicts_for = sig
                    self.mock_conflicts(named)
                return
            lines = ["%s | %s | %s | 예: %s" % (g["id"], g["kind"], g["name"], " / ".join(st.samples(g, 2))) for g in named]
        out = st.ai.chat_json(SYS, (
            "신입직원의 기대·걱정 그룹 목록이다. 서로 부딪히거나 긴장 관계인 그룹 쌍을 최대 6개 골라라.\n"
            "예) '빨리 실무를 맡고 싶다'(기대) ↔ '업무 부담이 걱정'(걱정), '자유로운 분위기 기대' ↔ '위계 문화 걱정'.\n"
            "억지로 만들지 말고 정말 부딪히는 것만. reason은 15자 이내.\n그룹:\n%s\n\n"
            "형식: {\"pairs\": [{\"a\": \"그룹번호\", \"b\": \"그룹번호\", \"reason\": \"...\"}]}") % "\n".join(lines), "충돌 찾기")
        pairs = []
        ids = {g["id"] for g in named}
        for p in (out or {}).get("pairs", [])[:6]:
            a, b = str(p.get("a", "")).strip(), str(p.get("b", "")).strip()
            if a in ids and b in ids and a != b:
                pairs.append({"a": a, "b": b, "reason": str(p.get("reason", ""))[:24]})
        with st.lock:
            st.conflicts, st.conflicts_for = pairs, sig
            st.version += 1

    def mock_conflicts(self, named):
        hopes = [g for g in named if g["kind"] == "기대"]
        worries = [g for g in named if g["kind"] == "걱정"]
        pairs = []
        for h in hopes:
            for w in worries:
                if h["c"] is not None and w["c"] is not None and float(np.dot(h["c"], w["c"])) > 0.1 and len(pairs) < 3:
                    pairs.append({"a": h["id"], "b": w["id"], "reason": "기대와 걱정이 맞닿음"})
        self.st.conflicts = pairs
        self.st.version += 1

    # -- 진행자 요청 → 지도 재구성
    def command(self, text):
        st = self.st
        t = text.strip()
        if not t:
            return
        st.cmd_busy = "요청 처리: " + t[:20]
        st.version += 1
        try:
            if re.search(r"전체|처음|원래|초기화|다 보여", t):
                st.view = {"mode": "all", "title": "", "match": {}, "summary": ""}
            elif re.search(r"소수", t):
                with st.lock:
                    snap = st.snapshot()
                kind = "걱정" if "걱정" in t else "기대" if "기대" in t else ""
                match = {g["id"]: "%d명만 적은 생각" % g["size"] for g in snap["groups"] if g["minority"] and (not kind or g["kind"] == kind)}
                st.view = {"mode": "focus", "title": "소수 의견" + (" · " + kind if kind else ""), "match": match,
                           "summary": "적은 사람이 많지 않은 생각 %d묶음이에요. 놓치기 쉬운 목소리를 먼저 들어 보세요." % len(match)}
            else:
                self.llm_focus(t)
            log("🗺 지도 재구성:", st.view["title"] or "전체 보기")
        finally:
            st.cmd_busy = ""
            st.version += 1

    def llm_focus(self, t):
        st = self.st
        with st.lock:
            named = [g for g in st.groups.values() if g["members"]]
            lines = ["%s | %s | %s(%d명) | 예: %s" % (g["id"], g["kind"], g["name"] or "이름 없음", len(g["members"]), " / ".join(st.samples(g, 3))) for g in named]
        out = st.ai.chat_json(SYS, (
            "진행자 요청: \"%s\"\n아래는 신입직원 기대·걱정 그룹 목록이다. 요청에 해당하는 그룹만 골라라.\n"
            "각 그룹마다 왜 해당하는지 reason(20자 이내)을 쓰고, 전체를 한두 문장으로 summary에 정리해라. title은 10자 이내.\n그룹:\n%s\n\n"
            "형식: {\"title\": \"...\", \"match\": [{\"id\": \"그룹번호\", \"reason\": \"...\"}], \"summary\": \"...\"}") % (t, "\n".join(lines)), "진행자 요청")
        if out is None:          # LLM이 없으면 낱말로 찾기
            words = [w for w in re.findall(r"[가-힣]{2,}", t) if w not in ("보여줘", "찾아줘", "있는", "수", "그룹", "의견", "걱정", "기대")]
            with st.lock:
                match = {g["id"]: "낱말 일치" for g in st.groups.values() if g["members"] and any(w[:2] in " ".join(st.samples(g, 20)) for w in words)}
            st.view = {"mode": "focus", "title": t[:14], "match": match, "summary": "AI 없이 낱말로 찾은 결과예요."}
            return
        ids = {g["id"] for g in named}
        match = {}
        for m in out.get("match", []) if isinstance(out.get("match"), list) else []:
            gid = str(m.get("id", "")).strip()
            if gid in ids:
                match[gid] = str(m.get("reason", ""))[:30]
        st.view = {"mode": "focus", "title": str(out.get("title") or t)[:16], "match": match, "summary": str(out.get("summary", ""))[:160]}


# ---------------------------------------------------------------- 답변 가져오기 (Apps Script / 리허설)
class Source(threading.Thread):
    def __init__(self, st, cfg, token):
        super().__init__(daemon=True)
        self.st, self.cfg, self.token = st, cfg, token
        self.rev = None
        self.last_board = ""
        self.last_sheet = 0.0
        self.last_sheet_sig = ""
        self.seen_moves = {}

    def run(self):
        while True:
            t0 = time.time()
            try:
                self.pull()
                self.push()
            except urllib.error.URLError as e:
                self.st.status["source"] = "연결 끊김"
                log("⚠ 시트 연결 실패:", e)
            except Exception as e:
                self.st.status["source"] = "오류"
                log("⚠ 시트 처리 오류:", e)
            time.sleep(max(0.3, self.cfg["poll_sec"] - (time.time() - t0)))

    def pull(self):
        j = http_json(self.cfg["api_url"], {"action": "engine_pull", "token": self.token, "rev": self.rev}, timeout=30)
        if not j.get("ok"):
            if j.get("error") == "auth":
                log("⚠ 로그인이 만료됐어요. 엔진을 다시 실행해 비밀번호를 넣어 주세요.")
            raise RuntimeError(j.get("message"))
        st = self.st
        st.status.update(source="연결됨", locked=j.get("locked"), lastPull=datetime.now().strftime("%H:%M:%S"))
        if j.get("same"):
            return
        self.rev = j["rev"]
        rows = j.get("rows", [])
        st.status["count"] = len(rows)
        ids = {r["id"] for r in rows if not r.get("hidden")}
        if not rows and st.items:                       # 진행자가 새로 시작
            with st.lock:
                st.items.clear(); st.groups.clear(); st.alias.clear(); st.conflicts = []; st.seq = 0
                st.view = {"mode": "all", "title": "", "match": {}, "summary": ""}
                st.version += 1
            self.seen_moves = {}
            log("🔄 새로 시작 — 지도를 비웠어요")
        for iid in [i for i in list(st.items) if i not in ids]:
            st.hide(iid)
        n = st.add_items(rows)
        if n:
            log("＋ 새 생각 %d개 (전체 %d)" % (n, len(st.items)))
        with st.lock:
            for r in rows:
                if r.get("move") and self.seen_moves.get(r["id"]) != r["move"] and r["id"] in st.items:
                    self.seen_moves[r["id"]] = r["move"]
                    st.apply_move(r["id"], r["move"])

    def push(self):
        st = self.st
        if st.dirty:
            st.tidy()
            st.dirty = False
        body = st.board_payload(False)
        sig = json.dumps([body["groups"], body["assign"]], sort_keys=True, ensure_ascii=False)
        board_due = sig != self.last_board                                   # 휴대폰용(캐시): 바뀌면 바로
        sheet_due = sig != self.last_sheet_sig and time.time() - self.last_sheet > 12   # 시트 기록: 12초에 한 번
        if not (board_due or sheet_due):
            return
        body.update(action="engine_push", token=self.token, writeSheet=sheet_due)
        j = http_json(self.cfg["api_url"], body, timeout=60)
        if j.get("ok"):
            self.last_board = sig
            if sheet_due:
                self.last_sheet, self.last_sheet_sig = time.time(), sig


class Demo(threading.Thread):
    """리허설: 시트 없이 가짜 답변이 1~2초마다 들어옴. 가끔 참가자가 그룹을 옮김"""
    HOPE = ["좋은 선배들에게 일 배우기", "선배님들께 업무 배우는 것", "동기들과 친해지기", "동기들이랑 같이 성장하기", "첫 월급 받기", "월급으로 부모님 선물",
            "어민분들께 도움이 되는 일", "어촌을 살리는 일 하기", "전문성 쌓기", "금융 자격증 따기", "칼퇴하고 운동하기", "워라밸 지키기", "해외 연수 기회",
            "다양한 지점 경험하기", "고객에게 인정받기", "내 이름으로 된 첫 업무", "회식에서 맛있는 것 먹기", "자유로운 분위기", "빨리 실무 맡아 보기",
            "수산물 공부하기", "바다 관련 일 하기", "안정적인 직장 생활", "좋은 팀 만나기", "디지털 업무 혁신 참여", "멘토 선배 만나기"]
    WORRY = ["실수해서 민폐 끼칠까 봐", "업무 실수할까 봐 걱정", "선배들과 잘 지낼 수 있을지", "사람들과 어울리기", "회식 문화가 걱정", "술자리 강요",
             "지방 발령", "집에서 먼 곳으로 발령", "업무량이 너무 많을까 봐", "야근이 많을까 봐", "금융 지식이 부족해서", "전산 시스템 익히기",
             "고객 응대가 무서워요", "민원 고객 대응", "위계적인 분위기", "보고서 쓰는 법을 몰라서", "실적 압박", "영업 목표 부담", "적응 못 할까 봐",
             "내가 잘할 수 있을지", "수산 용어가 어려워요", "빨리 일을 맡게 될까 봐"]

    def __init__(self, st):
        super().__init__(daemon=True)
        self.st, self.n = st, 0

    def run(self):
        st = self.st
        st.status.update(source="리허설", locked=False)
        pool = [("기대", t) for t in self.HOPE] + [("걱정", t) for t in self.WORRY]
        random.shuffle(pool)
        while True:
            time.sleep(random.uniform(0.6, 1.8))
            if self.n < len(pool) * 3:
                k, t = pool[self.n % len(pool)]
                if self.n >= len(pool):
                    t = t + random.choice(["", "요", "!", " 기대돼요" if k == "기대" else " 걱정돼요"])
                self.n += 1
                st.add_items([{"id": "D%d" % self.n, "kind": k, "text": t, "at": datetime.now().isoformat()}])
                st.status["count"] = len(st.items)
            if self.n > 20 and random.random() < 0.06:          # 참가자가 '이 그룹이 아니에요'
                with st.lock:
                    it = random.choice(list(st.items.values()))
                    others = [g for g in st.groups.values() if g["kind"] == it["kind"] and g["id"] != it["group"] and g["members"]]
                    if others:
                        st.apply_move(it["id"], random.choice(others)["id"] if random.random() < 0.8 else "new")
            if st.dirty:
                st.tidy()
                st.dirty = False


# ---------------------------------------------------------------- 결과 저장
def export_report(st):
    snap = st.snapshot()
    os.makedirs(os.path.join(HERE, "reports"), exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M")
    base = os.path.join(HERE, "reports", "생각지도_" + stamp)
    with st.lock:
        groups = sorted([g for g in st.groups.values() if g["members"]], key=lambda g: (g["kind"], -len(g["members"])))
        data = {"savedAt": stamp, "total": snap["total"], "conflicts": st.conflicts, "view": st.view,
                "groups": [{"id": g["id"], "kind": g["kind"], "name": g["name"], "size": len(g["members"]),
                            "answers": [st.items[i]["text"] for i in g["members"] if i in st.items]} for g in groups]}
    with open(base + ".json", "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    names = {g["id"]: g["name"] for g in data["groups"]}
    e = html.escape
    parts = ["<!doctype html><meta charset=utf-8><title>생각 지도 결과 %s</title>" % stamp,
             "<style>body{font-family:'Malgun Gothic',sans-serif;max-width:960px;margin:24px auto;padding:0 16px;color:#1c2340}h1{margin:0}"
             ".k{display:grid;grid-template-columns:1fr 1fr;gap:16px}.g{border:1px solid #dfe3f2;border-radius:12px;padding:10px 14px;margin:8px 0}"
             ".g h3{margin:0 0 4px}.h h3{color:#c05a1c}.w h3{color:#2e45b8}li{margin:2px 0}small{color:#7c84a3}</style>",
             "<h1>100명의 생각 지도 — 결과</h1><p><small>%s · 기대 %d개 · 걱정 %d개</small></p>" % (stamp, data["total"]["기대"], data["total"]["걱정"])]
    if st.conflicts:
        parts.append("<h2>부딪히는 생각</h2><ul>" + "".join("<li><b>%s</b> ↔ <b>%s</b> <small>%s</small></li>" % (e(names.get(c["a"], c["a"])), e(names.get(c["b"], c["b"])), e(c["reason"])) for c in st.conflicts) + "</ul>")
    if st.view.get("mode") == "focus":
        parts.append("<h2>마지막 요청: %s</h2><p>%s</p><ul>%s</ul>" % (e(st.view["title"]), e(st.view["summary"]),
                     "".join("<li><b>%s</b> <small>%s</small></li>" % (e(names.get(k, k)), e(v)) for k, v in st.view["match"].items())))
    parts.append("<div class=k>")
    for kind, cls in (("기대", "h"), ("걱정", "w")):
        parts.append("<section><h2>%s</h2>" % kind)
        for g in [g for g in data["groups"] if g["kind"] == kind]:
            parts.append("<div class='g %s'><h3>%s <small>%d명</small></h3><ul>%s</ul></div>" % (cls, e(g["name"] or g["id"]), g["size"], "".join("<li>%s</li>" % e(a) for a in g["answers"])))
        parts.append("</section>")
    parts.append("</div>")
    with open(base + ".html", "w", encoding="utf-8") as f:
        f.write("".join(parts))
    log("💾 결과 저장:", base + ".html")
    return base + ".html"


# ---------------------------------------------------------------- 대형 화면 서버
def make_handler(st, brain, src_token, cfg):
    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def send(self, code, body, ctype="application/json; charset=utf-8"):
            b = body if isinstance(body, bytes) else json.dumps(body, ensure_ascii=False).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(b)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(b)

        def do_GET(self):
            if self.path in ("/", "/index.html"):
                with open(os.path.join(HERE, "screen.html"), "rb") as f:
                    return self.send(200, f.read(), "text/html; charset=utf-8")
            if self.path.startswith("/qr.svg"):
                try:
                    import io, qrcode, qrcode.image.svg
                    img = qrcode.make(cfg["participant_url"], image_factory=qrcode.image.svg.SvgPathImage, box_size=10, border=1)
                    buf = io.BytesIO()
                    img.save(buf)
                    return self.send(200, buf.getvalue(), "image/svg+xml")
                except Exception:
                    return self.send(404, {"ok": False})
            if self.path.startswith("/api/state"):
                return self.send(200, st.snapshot())
            if self.path.startswith("/events"):
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream; charset=utf-8")
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                last = -1
                try:
                    while True:
                        if st.version != last:
                            last = st.version
                            self.wfile.write(("data: " + json.dumps(st.snapshot(), ensure_ascii=False) + "\n\n").encode("utf-8"))
                            self.wfile.flush()
                        else:
                            self.wfile.write(b": ping\n\n")
                            self.wfile.flush()
                        time.sleep(0.4 if st.version != last else 0.8)
                except Exception:
                    return
            return self.send(404, {"ok": False})

        def do_POST(self):
            n = int(self.headers.get("Content-Length") or 0)
            try:
                b = json.loads(self.rfile.read(n).decode("utf-8") or "{}")
            except Exception:
                b = {}
            if self.path == "/api/command":
                brain.q.put(str(b.get("text", ""))[:120])
                return self.send(200, {"ok": True})
            if self.path == "/api/hide":
                iid = str(b.get("id", ""))
                st.hide(iid)
                if src_token and cfg["api_url"]:
                    try:
                        http_json(cfg["api_url"], {"action": "engine_hide", "token": src_token, "id": iid, "hidden": True}, timeout=30)
                    except Exception as e:
                        log("⚠ 숨김을 시트에 쓰지 못함:", e)
                return self.send(200, {"ok": True})
            if self.path == "/api/export":
                return self.send(200, {"ok": True, "path": export_report(st)})
            return self.send(404, {"ok": False})
    return H


def login(cfg):
    tok_path = os.path.join(HERE, ".token")
    if os.path.exists(tok_path):
        tok = open(tok_path, encoding="utf-8").read().strip()
        j = http_json(cfg["api_url"], {"action": "admin_info", "token": tok}, timeout=30)
        if j.get("ok"):
            return tok
    for _ in range(3):
        pw = getpass.getpass("관리자 비밀번호 (입력해도 화면에 안 보여요): ")
        j = http_json(cfg["api_url"], {"action": "admin_login", "password": pw}, timeout=30)
        if j.get("ok"):
            with open(tok_path, "w", encoding="utf-8") as f:
                f.write(j["token"])
            return j["token"]
        print("  →", j.get("message"))
    sys.exit("로그인하지 못했어요.")


def check_ollama(cfg):
    try:
        j = http_json(cfg["ollama_url"].rstrip("/") + "/api/tags", timeout=5)
        names = [m["name"] for m in j.get("models", [])]
        for need in (cfg["embed_model"], cfg["llm_model"]):
            if not any(n == need or n.split(":")[0] == need for n in names):
                log("⚠ Ollama에 '%s' 모델이 없어요 → ollama pull %s" % (need, need))
        log("✓ Ollama 연결됨 (%s + %s)" % (cfg["embed_model"], cfg["llm_model"]))
        return True
    except Exception as e:
        log("⚠ Ollama에 연결하지 못했어요(%s). Ollama를 켜 두세요. 지금은 글자 기반으로 대신합니다." % e)
        return False


def main():
    ap = argparse.ArgumentParser(description="100명의 생각 지도 로컬 엔진")
    ap.add_argument("--demo", action="store_true", help="시트 없이 가짜 답변으로 리허설")
    ap.add_argument("--mock-ai", action="store_true", help="Ollama 없이 글자 기반으로 흉내")
    ap.add_argument("--port", type=int, default=0)
    ap.add_argument("--no-browser", action="store_true")
    args = ap.parse_args()
    cfg = load_config(args)
    ai = AI(cfg, args.mock_ai)
    if not args.mock_ai:
        check_ollama(cfg)
        ai.embed(["준비"])                 # 모델을 미리 올려 둠 (첫 답변이 늦지 않게)
    st = MapState(cfg, ai)
    brain = Brain(st)
    brain.start()
    token = ""
    if args.demo or not cfg["api_url"]:
        if not args.demo:
            log("config.json 에 api_url 이 없어 리허설 모드로 시작해요.")
        Demo(st).start()
    else:
        token = login(cfg)
        log("✓ 시트 연결 — %s초마다 새 생각을 가져와요" % cfg["poll_sec"])
        Source(st, cfg, token).start()
    srv = ThreadingHTTPServer(("127.0.0.1", cfg["port"]), make_handler(st, brain, token, cfg))
    url = "http://localhost:%d" % cfg["port"]
    log("🗺 대형 화면:", url, " (끄려면 Ctrl+C)")
    if not args.no_browser:
        threading.Timer(1.0, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        log("끝 — 결과 저장 중")
        export_report(st)


if __name__ == "__main__":
    main()
