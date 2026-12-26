#!/bin/bash
# 순장 서포트 앱 배포 스크립트
# 사용법: ./deploy.sh vNN "변경 설명"          → 1단계: 라이브 백업 + diff까지만
#         ./deploy.sh vNN "변경 설명" --push   → 2단계까지: PR 병합 → GitHub Actions 자동 배포 + 검증
#         DEPLOY_LOCAL=1 을 붙이면 비상용으로 clasp 직접 배포 (SOP 배포 절 참조)
set -euo pipefail
V=${1:?버전 라벨 필요 (예: v69)}
DESC=${2:?변경 설명 필요}
PUSH=${3:-}
WORK=${WORK_DIR:-~/workspace/clasp-soonjang}
CLASP=${CLASP:-~/workspace/tools/clasp-cli/node_modules/.bin/clasp}
if [ ! -x "$CLASP" ]; then CLASP=$(command -v clasp || echo clasp); fi
DEPLOY_ID=AKfycbzOEo_9QOLGqgPiWxsn2r7_yvMJn7uWPTkX0ZYanIgm4w69guDDfT8SUZyIkOcAfEAF
STAMP=$(TZ=America/New_York date +%Y%m%d-%H%M)
CODE_FILES="Code.gs index.html gate.html gateclient.html signup.html notice.html appsscript.json"

pull_live() {
  local dest=$1
  mkdir -p "$dest"
  cp "$WORK/.clasp.json" "$WORK/appsscript.json" "$dest/"
  (cd "$dest" && "$CLASP" pull >/dev/null)
}

live_name() { [ "$1" = "Code.gs" ] && echo "Code.js" || echo "$1"; }

echo "== 1단계: 라이브 코드 백업 + diff =="
TMP=$(mktemp -d)
pull_live "$TMP"
BACKUP_DIR=~/workspace/clasp-soonjang-backups-live
mkdir -p "$BACKUP_DIR/$STAMP"
for f in $CODE_FILES; do
  lf=$(live_name "$f")
  [ -f "$TMP/$lf" ] && cp "$TMP/$lf" "$BACKUP_DIR/$STAMP/$lf"
done
echo "백업 저장: clasp-soonjang-backups-live/$STAMP/ (프로젝트 폴더 밖에 둔다. 안에 두면 clasp push가 중복 파일로 인식해 실패한다)"
CHANGED=0
for f in $CODE_FILES; do
  lf=$(live_name "$f")
  if ! diff -q "$TMP/$lf" "$WORK/$f" >/dev/null 2>&1; then
    n=$(diff "$TMP/$lf" "$WORK/$f" 2>/dev/null | grep -c '^[<>]' || true)
    echo "변경: $f (${n}줄)"
    CHANGED=1
  fi
done
if [ "$CHANGED" = "0" ] && [ "${4:-}" != "--force" ]; then
  echo "차이 없음 — 배포할 변경이 없습니다. 내용이 같아도 재배포하려면 --force 를 붙이세요."
  exit 0
fi
if [ "$PUSH" != "--push" ]; then
  echo "1단계까지만 실행했습니다. 실제 배포는 --push 를 붙여 다시 실행하세요."
  exit 0
fi

SYNC_FILES="$CODE_FILES README.md START-HERE.md START-HERE-ALL.md HANDOVER.md SOP.md DAILY-CHECK.md AI-INSTRUCTIONS.md CHANGELOG.md deploy.sh snapshot.sh plan/PLAN.md plan/DASHBOARD_CANDIDATES.md plan/USE_CASES.md plan/HISTORY.md plan/PILOT-ANNOUNCEMENT.md plan/LEADERS-SUBDOMAIN-REQUEST.md plan/ENTRANCE-SPLIT-DESIGN.md .github/workflows/deploy.yml .github/CODEOWNERS"
cd "$WORK"
git add $SYNC_FILES 2>/dev/null || true
git commit -m "$V $DESC" >/dev/null 2>&1 || echo "(로컬 커밋: 변경 없음)"

verify_md5() {
  echo "== 검증: 배포본 pull + md5 대조 =="
  local tmp2=$(mktemp -d)
  pull_live "$tmp2"
  local fail=0
  for f in $CODE_FILES; do
    lf=$(live_name "$f")
    a=$(md5sum "$tmp2/$lf" | cut -d' ' -f1)
    b=$(md5sum "$WORK/$f" | cut -d' ' -f1)
    if [ "$a" != "$b" ]; then echo "불일치: $f"; fail=1; fi
  done
  [ "$fail" = "0" ] && echo "전 파일 md5 일치" || { echo "검증 실패 — 배포 상태를 직접 확인하세요"; exit 1; }
}

if [ "${DEPLOY_LOCAL:-}" = "1" ]; then
  echo "== 2단계: clasp 직접 배포 (DEPLOY_LOCAL=1, 비상용 로컬 경로) =="
  "$CLASP" push --force
  VER_OUT=$("$CLASP" create-version "$V $DESC")
  VER_NUM=$(echo "$VER_OUT" | grep -oE 'version [0-9]+' | grep -oE '[0-9]+' | tail -1)
  echo "새 버전: $VER_NUM"
  "$CLASP" update-deployment "$DEPLOY_ID" --versionNumber "$VER_NUM" --description "$V $DESC"
  verify_md5
  echo "주의: 로컬 경로로 배포했습니다. 소스는 다음 PR 동기화 때 GitHub에 반영됩니다."
  echo "배포 완료: $V — https://tinyurl.com/kcpc-soonjang"
  exit 0
fi

echo "== 2단계: PR 병합 → GitHub Actions 자동 배포 =="
REPO=kcpc-apps/kcpc-soonjang
CLONE=$(mktemp -d)/repo
gh repo clone "$REPO" "$CLONE" -- --depth 50 >/dev/null 2>&1 || { echo "저장소 클론 실패 — gh 로그인과 권한을 확인하세요"; exit 1; }
SRC_CHANGED=0
for f in $SYNC_FILES; do
  [ -f "$WORK/$f" ] || continue
  mkdir -p "$CLONE/$(dirname "$f")"
  if ! diff -q "$WORK/$f" "$CLONE/$f" >/dev/null 2>&1; then
    cp "$WORK/$f" "$CLONE/$f"
    case " $CODE_FILES " in *" $f "*) SRC_CHANGED=1 ;; esac
  fi
done
cd "$CLONE"
git add -A
if git diff --cached --quiet; then
  echo "GitHub와 차이 없음 — 수동 실행으로 자동 배포만 다시 돌립니다"
  gh workflow run deploy.yml --repo "$REPO"
  sleep 10
  RUN_ID=$(gh run list --repo "$REPO" --workflow deploy.yml --limit 1 --json databaseId --jq '.[0].databaseId')
else
  BR="auto/$V-$STAMP"
  git checkout -b "$BR" >/dev/null 2>&1
  git -c user.name="Young Ma" -c user.email="young.min.ma@gmail.com" commit -m "$V $DESC" >/dev/null
  git push origin "$BR" >/dev/null 2>&1 || { echo "브랜치 push 실패"; exit 1; }
  PR_URL=$(gh pr create --repo "$REPO" --title "$V $DESC" --body "deploy.sh 자동 생성 PR입니다. 병합하면 GitHub Actions가 배포합니다." --head "$BR" 2>&1) || { echo "PR 생성 실패: $PR_URL"; exit 1; }
  echo "PR: $PR_URL"
  gh pr merge --repo "$REPO" "$PR_URL" --merge --delete-branch >/dev/null 2>&1 || { echo "PR 병합 실패 — GitHub에서 직접 확인하세요: $PR_URL"; exit 1; }
  echo "PR 병합 완료"
  if [ "$SRC_CHANGED" = "1" ]; then
    MERGE_SHA=$(gh pr view --repo "$REPO" "$PR_URL" --json mergeCommit --jq '.mergeCommit.oid')
    RUN_ID=""
    for i in $(seq 1 12); do
      sleep 5
      RUN_ID=$(gh run list --repo "$REPO" --workflow deploy.yml --limit 5 --json databaseId,headSha --jq "[.[] | select(.headSha==\"$MERGE_SHA\")][0].databaseId // empty")
      [ -n "$RUN_ID" ] && break
    done
    [ -n "$RUN_ID" ] || { echo "자동 배포 실행을 찾지 못했습니다 (merge $MERGE_SHA) — Actions 탭에서 확인하세요"; exit 1; }
  else
    RUN_ID=""
    echo "배포 소스 변경 없음 (문서만) — 자동 배포는 돌지 않습니다"
  fi
fi
if [ -n "${RUN_ID:-}" ]; then
  echo "Actions 실행 감시: $RUN_ID"
  if gh run watch "$RUN_ID" --repo "$REPO" --exit-status >/dev/null 2>&1; then
    echo "자동 배포 성공 (run $RUN_ID)"
  else
    echo "자동 배포 실패 — GitHub Actions 로그를 확인하세요 (run $RUN_ID). 소스는 main에 병합된 상태입니다"
    exit 1
  fi
fi
verify_md5
echo "배포 완료: $V — https://tinyurl.com/kcpc-soonjang"
