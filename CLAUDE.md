# 프로젝트: 스플리토 (Splito)

동행 공동 여행 가계부 앱. 영수증·카드 문자·음성으로 올린 지출을 AI가 품목 박스로 나누고, 결제일 환율로 원화를 확정하고, 최소 송금으로 정산한다. 상세 내용은 `docs/`(PRD, USER_FLOWS, ARCHITECTURE, ADR, UI_GUIDE)를 따른다.

## 기술 스택
- Expo SDK 57(고정) + Expo Router + React Native, TypeScript strict. 실행은 EAS Development Build로 한다(Expo Go 금지).
- NativeWind 4.x(Tailwind 3), TanStack Query v5, react-hook-form + zod.
- Supabase(서울): Postgres(RLS·RPC), Auth(카카오·네이버 커스텀 OIDC·Apple), Realtime, Storage, Edge Functions(Deno), Vault.
- Claude API `claude-sonnet-5`(Edge Function에서만 호출), 한국수출입은행 환율 API(`oapi.koreaexim.go.kr`), Vercel(정적 랜딩).

## 아키텍처 규칙
- CRITICAL: 금액은 원 단위 정수(DB `bigint`, TS 정수 `number`)로만 다룬다. 부동소수점 금액 연산은 금지다. 나눗셈은 floor로 한다.
- CRITICAL: 장부 테이블 쓰기는 `security definer` RPC로만 한다. 클라이언트가 직접 INSERT·UPDATE·DELETE하는 것은 금지다(예외: `comments`, 본인 `profiles`). RPC는 `set search_path = ''`, `auth.uid()` 확인, `anon` 실행 권한 회수를 지킨다.
- CRITICAL: 순잔액은 SQL `room_balances`가 유일한 정답이다. 원화 확정과 박스 배분은 `save_expense`(서버)가 한다. 클라이언트 TS는 미리보기·그리디 송금 매칭·표시만 한다.
- CRITICAL: 비밀값(ANTHROPIC·KEXIM·SERVICE_ROLE·계좌 암호화 키)은 Supabase Secrets/Vault에만 둔다. 앱 번들에는 `EXPO_PUBLIC_SUPABASE_URL`과 `EXPO_PUBLIC_SUPABASE_ANON_KEY`만 넣는다.
- CRITICAL: 새 테이블은 같은 단계에서 RLS를 켜고 pgTAP 테스트를 작성한다. 계좌번호는 암호화해서 저장한다. 영수증 사진은 EXIF를 제거한 JPEG만 업로드한다.
- 폴더 역할:
  - `app/`: 화면 조합만 한다.
  - `src/lib/`: 순수 로직이며 TDD가 필수다.
  - `src/services/`: 외부 호출을 맡는다.
  - `src/components/`: 표시만 한다.
  - `supabase/`: 마이그레이션·Edge Functions·pgTAP 테스트를 둔다.
- 색상·간격은 `docs/UI_GUIDE.md` 토큰만 쓴다. 대표색은 스카이(`primary` #1A8FE6, 링크·강조는 `primary-text` #1272BF)이고 그 위 글자는 `primary-on`(흰색)이다(2026-11-20 팔레트 교체). 반대로 틴트 배경(`sky-*`) 위에는 흰 글자를 쓰지 않는다(글자는 `ink` 또는 `primary-text`). 확정 시안은 `docs/design/`.

## 개발 프로세스
- CRITICAL: 새 기능 구현 시 반드시 테스트를 먼저 작성하고, 테스트가 통과하는 구현을 작성할 것(TDD). DB 로직은 pgTAP으로 한다.
- 커밋 메시지는 conventional commits 형식을 따를 것(feat:, fix:, docs:, refactor:).

## 브랜치·PR 규칙
- 흐름: `feat-<phase>`(dev에서 분기) → PR(base: **dev**) → 머지 → `dev` → PR(base: **main**, 사용자가 명시적으로 요청할 때만 머지).
- CRITICAL: `main`과 `dev`에 직접 커밋·push하지 말 것. 모든 변경은 feat 브랜치 → dev PR로만 들어간다. 하네스 `execute.py`는 새 feat 브랜치를 dev에서 만든다.
- CRITICAL: PR을 만든 뒤에는 멈추고 사용자 승인을 기다린다. 승인 없이 머지하지 않는다.
  - 사용자가 승인하면 Claude가 이어서 한다: dev에 squash 머지 → 연결된 GitHub 이슈 닫기 → 원격·로컬 브랜치와 워크트리 삭제.
  - dev → main 머지는 사용자가 명시적으로 요청할 때만 한다. main에 머지돼야 운영에 반영된다.
- CRITICAL: 새 세션에서 파일을 바꾸는 작업을 지시받으면, 사용자가 따로 말하지 않아도 **먼저 dev 기반 워크트리를 만들고** 그 안에서만 작업한다.
  - 명령:
    ```
    git fetch origin && git worktree add .claude/worktrees/<name> -b <branch> origin/dev
    ln -s /Users/hanms/splito/.env .claude/worktrees/<name>/.env   # .env는 gitignore라 안 딸려온다
    ```
  - `.env`는 복사하지 말고 **심링크**한다. 복사하면 키를 바꿀 때 워크트리마다 값이 갈라지고, 어긋난 것을 알아채기 어렵다. 워크트리별로 다른 환경이 필요해지면 그 하나만 실제 파일로 바꾼다.
  - 앱을 실행·빌드할 워크트리는 `npm install`도 필요하다(`node_modules`도 gitignore). 문서·SQL만 고치는 작업이면 생략해도 된다.
  - 메인 체크아웃(`/Users/hanms/splito`)에서 편집하면 `require-worktree.sh` 훅이 차단한다.
  - 읽기·조사만 하는 작업은 워크트리가 필요 없다.
- PR이 머지되면 원격 브랜치는 자동 삭제된다(레포 설정). 로컬 feat 브랜치와 워크트리도 정리한다: `git worktree remove <path>`, `git branch -d feat-<phase>`, `git fetch --prune`.

## 하네스 실행 규칙
- 하네스 `scripts/execute.py`는 각 step 실행 시 이 파일과 `docs/*.md`를 가드레일로 로드한다.
- 각 step은 이 파일에 명시된 작업만 수행하고, 요청되지 않은 기능/파일을 만들지 말 것.
- AC(Acceptance Criteria)를 직접 실행해 검증한 뒤 `phases/<phase>/index.json`의 step status를 갱신할 것.
- AC는 헤드리스 명령으로만 구성한다(아래 명령어). 다음이 필요한 검증은 수행하지 말고 즉시 `blocked` 처리한다(`blocked_reason: "manual QA"`):
  - EAS 빌드, 실기기, 로그인, 딥링크, 카메라, 음성 인식
  - 외부 계정·API 키
  - Docker가 없을 때의 `supabase` 명령

## 가드레일 (`.claude/settings.json`)
- `PreToolUse[Bash]`: 위험 명령(`rm -rf`, force push, `reset --hard`, `DROP TABLE`)을 차단한다.
- `PreToolUse[Edit|Write|NotebookEdit]`: 이 프로젝트의 메인 체크아웃에서 편집하면 차단한다(워크트리에서만 작업).
- `PreToolUse[Edit|Write]`: 소스 파일에 대응하는 테스트가 없으면 편집을 차단한다(TDD 강제).
  - 예외: `app/`(Expo Router 화면), `src/components/`, `src/hooks/`, `src/services/`, `src/theme/`, `types/`, `*.d.ts`, `web/`, 설정·스타일·SQL 파일.
- `Stop`: 턴이 끝날 때 `lint`/`build`/`test`를 실행하고, 실패하면 수정을 이어가도록 유도한다(`package.json`이 없으면 건너뛴다). 스크립트는 반드시 비대화형으로 끝나야 한다(`--watch` 금지).
- `Stop`: 레포의 마이그레이션이 로컬 DB에 빠져 있으면 턴 종료를 막는다(`supabase migration up --local`로 맞춘다). 로컬 DB가 꺼져 있으면 건너뛰고, 원격 DB는 검사하지 않는다.

## Metro(개발 서버) 운용
- CRITICAL: `app.config.ts`의 `web.output`은 `"single"`로 둔다. `"static"`으로 되돌리지 말 것.
  - `"static"`이면 dev 서버가 웹 요청(브라우저로 `localhost:8081` 열기, 앱 경로 딥링크)마다 서버 렌더를 돈다. 이때 supabase 세션 저장소가 `window`를 만지다 `ReferenceError: window is not defined`로 **Metro 프로세스째 죽는다**. 앱은 "Could not connect to development server" 빨간 화면이 된다.
  - 앱은 웹으로 배포하지 않는다. 랜딩은 `web/` 정적 HTML이다.
- 시뮬레이터 화면 이동에 앱 경로 딥링크(`splito://rooms/<id>/...`)를 `simctl openurl`로 열지 않는다. dev client는 이 링크로 화면을 열지 못한다. 재연결은 `splito://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8081`만 쓴다.
- 앱이 바뀐 코드를 반영하지 않으면, 먼저 Metro가 살아 있는지(`lsof -iTCP:8081 -sTCP:LISTEN`) 확인한다. 꺼진 Metro는 핫 리로드를 못 하고, 앱은 예전 번들로 계속 돈다.

## 스토어 심사용 기능 상태 (2026-12-30)
애플 심사는 미완성 기능을 반려하므로, 미완성 기능은 코드를 지우지 않고 주석 처리로 숨긴다. 상태가 바뀌면 이 표를 같이 고친다.

| 기능 | 상태 | 비고 |
|---|---|---|
| 패키지 여행(하나투어) | 주석 처리함 | API 연동 후 켠다. `패키지 숨김`으로 검색 |
| 여행 패스·결제 | 주석 처리함 | 결제 연동 후 켠다. `결제 숨김`으로 검색 |
| Apple 로그인 | 구현 예정 | 지금은 버튼이 "준비 중"만 띄운다(`app/(auth)/login.tsx`). `feat-apple-login` 브랜치 |
| 통계 탭 | **아직 주석 처리 안 함** | "준비 중" 안내만 있다(`app/(app)/stats.tsx`). 여행 안의 '내 통계'와는 다른 화면이다 |
| 여행 상세 검색 버튼 | **아직 주석 처리 안 함** | "준비 중" 토스트만 띄운다(`app/(app)/rooms/[roomId]/index.tsx`) |

- CRITICAL: 주석 처리된 패키지·결제 코드와, 그 때문에 지금 안 쓰이는 파일(`src/components/PassSheets.tsx`, `src/lib/pass.ts`, `src/services/hanatour.ts` 등)을 죽은 코드로 보고 지우지 말 것. 나중에 다시 켠다.
- 다시 켤 때는 주석을 푸는 것 말고 임시로 넣은 값도 되돌린다.
  - 패키지: `home.tsx`의 `goCreate` 경로(`/rooms/start`), `rooms/new.tsx` 제목, `useTripBooking`의 `enabled: false`, `api.ts`의 `hasBooking: false`, 두 `_layout.tsx`의 `Stack.Protected guard={false}`.
  - 결제: `my-stats.tsx`의 `const locked = false`(지금은 내 통계를 모두에게 무료로 연다), `expenses/new.tsx`의 `const select = onSelect`.

## 명령어
npm run lint                 # eslint . --max-warnings=0
npm run build                # tsc --noEmit (Expo에는 웹식 build가 없으므로 타입 검사로 대체)
npm run test                 # jest --ci --passWithNoTests
npx expo start --dev-client  # 개발 서버 (Development Build 필요)
npx expo export -p android   # 번들 스모크 테스트
npx expo prebuild --no-install --clean  # config plugin 검증 (ios/·android/는 .gitignore)
npx expo-doctor              # 의존성 호환 점검
supabase db reset && supabase test db   # 마이그레이션 + pgTAP (Docker 필요)

## 하네스
python3 scripts/execute.py <phase-dir> [--push]   # phase의 step을 순차 실행 (claude -p 호출)
python3 -m pytest scripts/test_execute.py         # 하네스 테스트
