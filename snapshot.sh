#!/bin/bash
# 순장 서포트 앱 시트 일일 스냅샷 — 탭 5개 CSV를 snapshots/YYYY-MM-DD/ 에 저장
set -euo pipefail
SID=1OoWyshJ3SEJrFsHTOZvFD6kADk7N17GwTpx-nDlDO7M
BASE=~/workspace/clasp-soonjang
DAY=${1:-$(TZ=America/New_York date +%F)}
D=$BASE/snapshots/$DAY
mkdir -p "$D"
for tab in "members" "breaks" "messages" "notes" "backup_log"; do
  /opt/hatch/bin/hatch_gws_cli sheets spreadsheets values get \
    --params "{\"spreadsheetId\":\"$SID\",\"range\":\"$tab\"}" --format csv > "$D/$tab.csv"
done
# 30일 지난 스냅샷 정리
find "$BASE/snapshots" -maxdepth 1 -type d -mtime +30 -exec rm -rf {} + 2>/dev/null || true
echo "스냅샷 저장: $D"
