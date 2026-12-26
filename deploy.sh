#!/bin/bash
# 순장 서포트 앱 배포 스크립트
# 사용법: ./deploy.sh vNN "변경 설명"          → 1단계: 라이브 백업 + diff까지만
#         ./deploy.sh vNN "변경 설명" --push   → 2단계까지: clasp 배포 + 검증 + GitHub 동기화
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

echo "== 2단계: clasp 배포 =="
cd "$WORK"
"$CLASP" push --force
VER_OUT=$("$CLASP" create-version "$V $DESC")
VER_NUM=$(echo "$VER_OUT" | grep -oE 'version [0-9]+' | grep -oE '[0-9]+' | tail -1)
echo "새 버전: $VER_NUM"
"$CLASP" update-deployment "$DEPLOY_ID" --versionNumber "$VER_NUM" --description "$V $DESC"

echo "== 검증: 배포본 pull + md5 대조 =="
TMP2=$(mktemp -d)
pull_live "$TMP2"
FAIL=0
for f in $CODE_FILES; do
  lf=$(live_name "$f")
  a=$(md5sum "$TMP2/$lf" | cut -d' ' -f1)
  b=$(md5sum "$WORK/$f" | cut -d' ' -f1)
  if [ "$a" != "$b" ]; then echo "불일치: $f"; FAIL=1; fi
done
[ "$FAIL" = "0" ] && echo "전 파일 md5 일치" || { echo "검증 실패 — 배포 상태를 직접 확인하세요"; exit 1; }

echo "== GitHub 동기화 (kcpc-apps/kcpc-soonjang) =="
git add $CODE_FILES plan/PLAN.md plan/DASHBOARD_CANDIDATES.md plan/USE_CASES.md plan/HISTORY.md plan/PILOT-ANNOUNCEMENT.md plan/LEADERS-SUBDOMAIN-REQUEST.md plan/ENTRANCE-SPLIT-DESIGN.md README.md START-HERE.md START-HERE-ALL.md HANDOVER.md SOP.md DAILY-CHECK.md AI-INSTRUCTIONS.md CHANGELOG.md deploy.sh snapshot.sh 2>/dev/null || true
git commit -m "$V $DESC" >/dev/null 2>&1 || echo "(로컬 커밋: 변경 없음)"
PATHS_FILE=$(mktemp)
for f in $CODE_FILES README.md START-HERE.md START-HERE-ALL.md HANDOVER.md SOP.md DAILY-CHECK.md AI-INSTRUCTIONS.md CHANGELOG.md deploy.sh snapshot.sh plan/PLAN.md plan/DASHBOARD_CANDIDATES.md plan/USE_CASES.md plan/HISTORY.md plan/PILOT-ANNOUNCEMENT.md plan/LEADERS-SUBDOMAIN-REQUEST.md plan/ENTRANCE-SPLIT-DESIGN.md; do
  [ -f "$WORK/$f" ] && printf '%s\0' "$f" >> "$PATHS_FILE"
done
OUT=$(/opt/hatch/bin/github push-files --owner kcpc-apps --repo kcpc-soonjang --branch main \
  --message "$V $DESC" --source-dir "$WORK" --paths-file "$PATHS_FILE")
SHA=$(echo "$OUT" | grep -oE '"sha":\\?"[0-9a-f]{40}' | grep -oE '[0-9a-f]{40}' | head -1)
echo "원격 커밋: ${SHA:-파싱 실패 — 동기화 기록 파일에 수동 기록 필요}"
echo "배포 완료: $V — https://tinyurl.com/kcpc-soonjang"
echo "동기화 기록($WORK/../clasp-soonjang.muse-github-snapshot-sync.json)에 commit ${SHA} 를 append 하세요."
