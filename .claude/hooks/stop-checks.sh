#!/bin/bash
# Stop 훅 — 턴 종료 시 lint/build/test 를 실행해 품질 게이트를 강제한다.
# Stop 훅은 exit 0 + stdout JSON 으로 결정을 전달한다.
# 검사 실패 시 decision:"block" 으로 Claude 가 수정을 이어가도록 한다.

INPUT=$(cat)

# 이미 한 번 Stop 훅으로 이어진 턴이면 재차단하지 않는다(무한 루프 방지).
if [ "$(echo "$INPUT" | jq -r '.stop_hook_active // false')" = "true" ]; then
  echo '{}'
  exit 0
fi

# package.json 이 없으면(템플릿 초기 상태) 검사를 건너뛴다.
if [ ! -f package.json ]; then
  echo '{}'
  exit 0
fi

# 전체 로그는 파일에 두고 요약만 넘긴다 — jest 로그는 한 건만 실패해도 수백 줄이라 컨텍스트를 채운다.
LOG=$(mktemp "${TMPDIR:-/tmp}/splito-stop-checks.XXXXXX")
if { npm run lint && npm run build && npm run test; } >"$LOG" 2>&1; then
  rm -f "$LOG"
  echo '{}'
  exit 0
fi

# jest는 같은 실패를 두 번 찍으므로 중복을 없앤다. 끝부분만 넘기면 앞쪽 실패가 잘리므로 이름은 따로 모은다.
FAILED=$(grep -E '^(FAIL |[[:space:]]*● )' "$LOG" | grep -v '● Console$' | sed -E 's/^[[:space:]]+//; s/ \([0-9.]+ m?s\)$//' | sort -u)
SUMMARY=""
[ -n "$FAILED" ] && SUMMARY="실패 목록($(wc -l <<<"$FAILED" | tr -d ' ')건, 최대 50건 표시):
$(head -50 <<<"$FAILED")

"

jq -cn --arg r "품질 검사(lint/build/test) 실패. 아래 오류를 모두 수정한 뒤 계속하라.
${SUMMARY}로그 전체 $(wc -l <"$LOG" | tr -d ' ')줄 중 마지막 60줄(나머지는 $LOG 에서 필요한 부분만 찾아 읽을 것):
$(tail -60 "$LOG")" '{decision: "block", reason: $r}'
exit 0
