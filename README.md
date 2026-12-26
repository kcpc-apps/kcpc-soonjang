# KCPC 순장 서포트 앱 (kcpc-soonjang)

와싱톤중앙장로교회(KCPC) 목양사역원이 순장들을 서포트하는 Google Apps Script 웹앱의 **코드와 플랜 문서의 정본**을 보관하는 저장소입니다. 버전 이력과 백업이 목적이며, 실제 배포와 운영은 아래 Apps Script 프로젝트에서 이뤄집니다.

**처음 맡은 사람은 `START-HERE.md`부터 읽으세요.** 필요한 계정, 읽는 순서, AI 도구로 시작하는 법이 거기 있습니다. 이 저장소는 GitHub 조직 **kcpc-apps** 아래 임원 공동 소유입니다 (2026-12-24 개인 계정에서 이전).

- 앱 주소: https://tinyurl.com/kcpc-soonjang
- 배포 계정: youngmin.ma@kcpc.org (교회 구글 계정)

## 데이터에 대해

이 저장소에는 **코드와 문서만** 있습니다. 회원 명단 등 실제 데이터는 교회 구글 시트에 있으며, 이 저장소로 옮기지 않습니다.

- 운영 시트: "순장 서포트 파일럿 시트" (ID `1OoWyshJ3SEJrFsHTOZvFD6kADk7N17GwTpx-nDlDO7M`, 탭: members·breaks·messages·notes·backup_log)

## 식별자

- Apps Script 프로젝트: "순장 서포트 대시보드"
- Script ID: `1bvErZ92i82Hea5TGn_bVkmMLd-CLUwpyJJa3PQYG7boPp9PsjGrgGyff`
- Deployment ID: `AKfycbzOEo_9QOLGqgPiWxsn2r7_yvMJn7uWPTkX0ZYanIgm4w69guDDfT8SUZyIkOcAfEAF`
- 편집기: https://script.google.com/d/1bvErZ92i82Hea5TGn_bVkmMLd-CLUwpyJJa3PQYG7boPp9PsjGrgGyff/edit

## 파일 구성

- `START-HERE.md` — 이어받기 안내 (처음 맡은 사람용)
- `HANDOVER.md` — 인수인계 체크리스트 (운영을 다른 사람에게 넘길 때의 전체 목록과 당일 순서)
- `SOP.md` — 운영 절차 (일상 운영, 배포, 백업과 복원, 장애 대응)
- `DAILY-CHECK.md` — 매일 콘텐츠 점검 절차 (자동화 지시문을 겸하는 운영 핵심 문서)
- `AI-INSTRUCTIONS.md` — AI 도구로 작업할 때의 결정과 규칙
- `CHANGELOG.md` — 변경 기록
- `deploy.sh` — 배포 스크립트 (1단계 백업+diff, --push 시 배포+검증+GitHub 동기화)
- `snapshot.sh` — 시트 일일 스냅샷 스크립트 (5개 탭 CSV, 30일 보관)
- `Code.gs` — 서버 로직 (게이트, 가입·승인, 백업 등)
- `index.html` — 메인 대시보드 (순장 홈·목사님 뷰·목양사역원 대시보드)
- `gate.html`, `gateclient.html` — 접속 게이트와 클라이언트
- `signup.html` — 가입 폼
- `notice.html` — 안내 화면
- `appsscript.json`, `.clasp.json` — Apps Script / clasp 설정
- `plan/` — 플랜 문서 정본 (아래 "문서 정본" 참조)

## 배포 절차

배포는 이 저장소가 아니라 로컬 소스 폴더에서 합니다. `deploy.sh vNN "변경 설명"` (1단계: 라이브 백업+diff) 후 `--push` 를 붙이면 아래 절차 전체와 GitHub 동기화까지 수행합니다. 스크립트 없이 손으로 할 때는:

1. `clasp push --force`
2. `clasp create-version`
3. 같은 Deployment ID에 `clasp update-deployment` (앱 주소 불변)
4. 임시 폴더로 `clasp pull` 해 md5가 로컬 소스와 일치하는지 대조

## 문서 정본

- 현재 상태(라이브 버전, 자동화와 백업 상태)는 `START-HERE.md`의 "현재 상태" 절이 정본입니다. 다른 문서의 상태 서술이 어긋나면 그 절이 우선합니다

- 플랜의 정본은 이 저장소의 `plan/` 입니다 (PLAN.md, USE_CASES.md, DASHBOARD_CANDIDATES.md와 준비 문서들). 승계 기준은 "이 저장소만 보고 이어받을 수 있어야 한다"이며, 그래서 정본을 저장소에 둡니다.
- 운영 에이전트의 작업 폴더(`~/workspace/church-leader-app/`)에 같은 문서의 미러가 있을 수 있습니다. 내용이 어긋나면 저장소가 우선합니다. 미러에서 수정했으면 배포·커밋 전에 저장소 `plan/`으로 복사해 맞추고, `deploy.sh`가 배포 회차에 `plan/`을 GitHub에 동기화합니다.

## 동기화 규칙 (2026-12-20 사용자 상시 허락)

- 범위: 이 저장소에는 코드와 플랜 문서만 올립니다. 데이터는 올리지 않습니다.
- 매일 콘텐츠 체크에서 배포가 실제로 나간 회차에는, 배포 직후 변경분을 커밋(메시지에 배포 버전과 변경 요약)하고 push합니다. 배포가 없는 회차에는 push하지 않습니다.
- push가 실패하면 배포 보고에 그 사실을 한 줄로 명시합니다.

© 2026 Young Ma Studio
x
