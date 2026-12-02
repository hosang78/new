/*
 * 슬기로운 신입생활 — 설정 파일
 * ------------------------------------------------------------
 * 1) API_URL : 구글 시트 Apps Script "웹 앱" 배포 주소(…/exec)를 넣으세요.
 *              비워 두면 '데모 모드'로 동작하고, 답변은 휴대폰에만 저장됩니다.
 * 2) DRAW_API_URL : '내가 그리는 수협의 미래' 그림 저장용 Apps Script 웹 앱 주소(…/exec).
 *              비워 두면 그림판이 '데모 모드'로 동작하고, 드라이브에 저장되지 않습니다.
 * 3) MENUS   : 메인 화면 카드 메뉴. 항목을 추가/삭제하면 바로 반영됩니다.
 *              status: 'open'  → 누르면 href로 이동
 *                      'soon'  → '준비 중' 카드로 표시(누를 수 없음)
 */
window.APP_CONFIG = {
  API_URL: 'https://script.google.com/macros/s/AKfycbzOBZqMMyR-nVOGu1NKP-vl9V7UktMqSDc4XyWUyCHF9jC0t0hzKYXYyRmMNNp2vF-l/exec',

  // 신입직원 게임 스테이션 점수 기록용 Apps Script 웹 앱 주소 (비우면 데모 모드)
  GAME_API_URL: 'https://script.google.com/macros/s/AKfycbxszleY3CFEfWJp_ohUlFr5H0JZV3yYbOLHteZyHTP-n_4kXgQG0CXjvS8qJhaBnmYd/exec',

  // 수협 AI 오케스트라 응답 저장용 Apps Script 웹 앱 주소 (비우면 데모/샘플 모드)
  ORCH_API_URL: 'https://script.google.com/macros/s/AKfycbxQV7ZhWmM5GgsnsKHGvoN_o5oFcf4HTXO2S-LkhWtAkPj7kziWMxN-LeYTaefvfkK6Ag/exec',

  // 100명의 생각 지도 답변 중계 Apps Script 웹 앱 주소 (비우면 데모 모드)
  MAP_API_URL: '',

  DRAW_API_URL: 'https://script.google.com/macros/s/AKfycbzliHfTOk9uUoLYARKzr_-iu8m8xVaxi450AlpQeluIxeFDh4fq85ThcHdgJ5KO0hgnoA/exec',

  // 답변 제출 후 AI 반응(시트의 AI반응/AI대사 칸)을 확인하는 주기
  POLL_INTERVAL_MS: 5000,
  POLL_MAX_MINUTES: 30,

  MENUS: [
    {
      id: 'roleplay',
      status: 'open',
      badge: 'AI 상황극',
      title: '슬기로운 신입생활',
      desc: '까다로운 고객, 업무를 맡기는 상사, 협업이 어려운 동료. 세 가지 상황에 직접 답해 보세요.',
      href: 'roleplay.html',
      art: 'trio'
    },
    {
      id: 'draw',
      status: 'open',
      badge: '그림 그리기',
      title: '내가 그리는 수협의 미래',
      desc: '10년 뒤 바다와 어촌, 그리고 수협의 모습을 손가락으로 그려 보세요. AI가 멋진 작품으로 완성해 줘요.',
      href: 'draw.html',
      art: 'sea'
    },
    {
      id: 'games',
      status: 'open',
      badge: '게임 스테이션',
      title: '신입직원 게임 스테이션',
      desc: '퇴근 전 미니게임 8종! 끝까지 하면 +1점, 성공하면 +2점. 할 때마다 점수가 쌓여요.',
      href: 'games.html',
      art: 'games'
    },
    {
      id: 'orchestra',
      status: 'open',
      badge: 'AI 오케스트라',
      title: '수협 AI 오케스트라',
      desc: '단어·장르·분위기와 나의 한마디를 골라 동기들의 입사 기념곡을 함께 만들어요. 내 한마디가 가사에 그대로 들어가요.',
      href: 'orchestra.html',
      art: 'orchestra'
    },
    {
      id: 'map',
      status: 'open',
      badge: '생각 지도',
      title: '100명의 생각 지도',
      desc: '회사에 와서 기대하는 것과 걱정하는 것을 남겨요. 강의장 화면에 점으로 나타나 비슷한 생각끼리 모여 지도가 돼요.',
      href: 'map.html',
      art: 'map'
    }
  ]
};
