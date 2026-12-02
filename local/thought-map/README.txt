100명의 생각 지도 — 강의장 PC 프로그램

[준비 (처음 한 번)]
1. Python 설치: https://www.python.org/downloads/  (설치 화면에서 "Add python.exe to PATH" 체크)
2. Ollama 켜 두기 + 모델 확인 (이미 있음):  ollama list  →  bge-m3, exaone3.5:7.8b
3. config.json 을 메모장으로 열어 api_url 에 '생각 지도' Apps Script 주소(…/exec)를 넣고 저장

[실행]
- start.bat 더블클릭 → 처음 한 번 관리자 비밀번호 입력 → 브라우저에 대형 화면(http://localhost:8787)이 열림
- rehearsal.bat → 시트 없이 가짜 답변이 계속 들어오는 리허설 (Ollama는 실제로 사용)
- 화면에서 F = 전체화면, / = 요청 입력, Esc = 전체 보기
- 끝낼 때: 검은 창에서 Ctrl+C → reports 폴더에 결과(HTML·JSON) 자동 저장 (화면의 [결과 저장]으로도 저장)

[화면에서 할 수 있는 것]
- 신입직원이 보낸 기대(주황)·걱정(파랑)이 점으로 등장하고 비슷한 것끼리 묶여 그룹 이름이 붙음
- 빨간 점선 = 서로 부딪히는 생각 (AI가 판단)
- 요청: "소수 의견만 보여줘", "교육으로 해결할 수 있는 걱정을 찾아줘" 등 아무 말이나 → 해당 그룹이 가운데로 모이고 이유가 오른쪽에
- 점에 마우스를 올리면 내용, [화면에서 숨기기]로 부적절한 답 제거
- 흰 점 = 참가자가 "이 그룹이 아니에요"로 직접 옮긴 생각 (분류 기준에 반영됨)

[조절 (config.json)]
- llm_model: 그룹 이름·충돌·요청 판단 모델 (exaone3.5:7.8b 추천, qwen3:8b 도 가능)
- join_threshold: 높이면 더 잘게, 낮추면 더 크게 묶음 (0.55~0.68)
- merge_threshold: 비슷한 그룹 합치는 기준 / max_groups_per_kind: 종류별 최대 그룹 수
