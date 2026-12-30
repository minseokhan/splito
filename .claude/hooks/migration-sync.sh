#!/bin/bash
# 마이그레이션 동기화 게이트 — Stop
# 레포의 마이그레이션이 로컬 DB에 빠져 있으면 턴 종료를 막는다.
# - 자동 적용은 하지 않는다: 작성 중인 SQL이 적용되면 버전만 같고 내용이 갈라진다.
# - DB가 앞선 것은 막지 않는다: 로컬 DB는 워크트리들이 공유해 다른 브랜치 것이 있을 수 있다.
# - 로컬 DB가 꺼져 있으면 건너뛴다. 원격은 검사하지 않는다.
# 테스트: python3 -m pytest scripts/test_migration_sync.py

INPUT=$(cat)
PATH="$PATH:/usr/local/bin:/opt/homebrew/bin"
pass() { echo '{}'; exit 0; }

# 이미 한 번 Stop 훅으로 이어진 턴이면 재차단하지 않는다(무한 루프 방지).
[ "$(jq -r '.stop_hook_active // false' <<<"$INPUT")" = "true" ] && pass

ROOT=$(git -C "$(jq -r '.cwd // "."' <<<"$INPUT")" rev-parse --show-toplevel 2>/dev/null) || pass
[ -d "$ROOT/supabase/migrations" ] || pass

APPLIED=$(docker exec supabase_db_splito psql -U postgres -Atc \
  'select version from supabase_migrations.schema_migrations' 2>/dev/null) || pass

MISSING=$(comm -23 \
  <(ls "$ROOT/supabase/migrations" | sed -nE 's/^([0-9]+)_.*\.sql$/\1/p' | sort) \
  <(sort <<<"$APPLIED"))
[ -z "$MISSING" ] && pass

jq -cn --arg r "로컬 DB에 빠진 마이그레이션이 있다:
$MISSING
SQL이 완성됐는지 확인한 뒤 '$ROOT'에서 'supabase migration up --local'을 실행하라(이미 적용된 것보다 앞선 버전이면 --include-all 추가). 원격 DB에는 사용자 확인 없이 적용하지 말 것." \
  '{decision: "block", reason: $r}'
