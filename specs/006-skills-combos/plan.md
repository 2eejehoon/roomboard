# Implementation Plan: 스킬 구성과 콤보

**Branch**: `claude/006-skills-combos-plan` | **Date**: 2026-11-29 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/006-skills-combos/spec.md`

## Summary

004 넉백 난투의 구조(순수 판정 모듈 `src/core/brawl/`, 조정표 `TUNING` 한 곳, 방 DO가 판정, 같은 궤적 함수, 2D 옆 그림)를 그대로 넓힌다.
방향 + 버튼을 서버가 기술 표로 기술로 바꾸고(`moves.ts`), 상·중·하단 결과는 자세표(`posture.ts`), 콤보 창·감쇠 타수 N·실제로 맞은 수·재포위 보호는
시각 값만 쓰는 순수 함수 하나(`combo.ts`, research R2)가 정한다. 새 메시지 종류는 없다: 앉기는 `move.a`, 게이지·판정·"N HIT"는 `swing`에 싣는다(R1).
궤적에 중력 배율 `g`가 더해져 프로토콜은 v3이다(R3). 가짜 클라이언트 측정(R1)에서 006 판정을 더해도 20명 채널의 서버 몫 지연은 004 기준선과 같은 범위라
한 판 상한은 20명 그대로다. 재포위 보호의 경계 경우는 tasks.md T010의 표로 먼저 못 박는다.

## Technical Context

**Language/Version**: TypeScript 6.0, Node 22 (004와 같음)

**Primary Dependencies**: 004 그대로. 새 의존성 없음. 기술 동작 그림·이펙트는 CC0 또는 생성 스크립트(헌법 2.1.0). 캐릭터 몸 동작은 005 몫(FR-030)이라 이 기능은 판정 표시(색·모양)와 기존 모습으로 보인다.

**Storage**: 변경 없음(FR-028). 게이지·자세·콤보 상태는 소켓 attachment의 `fighter`(2KB 상한 안, R3).

**Testing**: Vitest(core: 기술 표·자세표·콤보 표·캔슬·게이지·궤적, worker: 방 DO), Playwright(브라우저 2개: PC + 휴대폰 화면, 2D), 부하 `tests/bench/brawl-load`(R1)

**Target Platform**: 004와 같음

**Project Type**: web (Vite SPA + Cloudflare Worker)

**Performance Goals**: SC-005 = 004 SC-002(입력 → 이펙트 0.1초)·SC-003(착지 한 칸 이내). 서버 몫 p95 ≤ 50ms·p99 ≤ 100ms, 클라이언트당 ≤ 50KB/s(N = 20, R1)

**Constraints**: 004 제약 그대로. 메시지 2KB, attachment 2KB, i18n 키(FR-027), 휴대폰 버튼 44×44px, 2D에서 모든 기술(FR-029)

**Scale/Scope**: 기술 15종(data-model "기술 표") + 버스트·가드 캔슬 밀쳐내기, 판정 4종, 자세 4종, 게이지 3칸

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 원칙 | 판정 | 근거 |
|------|------|------|
| I. 클라우드 전용 | 통과 | 측정·테스트는 클라우드 세션과 CI. 측정 절차는 research R1과 quickstart |
| II. 개인정보 미수집 | 통과 | 새 데이터는 게이지·자세·콤보 수뿐이고 사람이 있는 동안만 attachment에(FR-028). PR에 "개인정보 아님" |
| III. 테스트 우선 | 통과 | 기술 표·자세표·콤보 표(T010)·캔슬·게이지를 core 단위 테스트로 먼저. SC-004는 시드 고정 난수 속성 테스트 |
| IV. 렌더링과 방 상태 분리 | 통과 | 판정은 `src/core/brawl/`의 순수 모듈. 화면은 `swing`·`launch`를 보여 줄 뿐 콤보·게이지를 계산하지 않는다(FR-026) |
| V. 2D 대체 화면 | 통과 | 2D에 기술 방향 순환·앉기·필살 버튼, 깊이 줄 = 옆걸음, 글 기록에 판정·"N HIT"(R3, FR-029) |
| VI. 재발 방지는 구조로 | 통과 | 수치는 `TUNING` 하나(004 린트 그대로 `src/core/brawl/**` 숫자 금지). 재포위 보호 경계는 리뷰에서 여러 번 나와 표 테스트로 고정(T010) |
| VII. 에이전트 안전 경계 | 해당 없음 | 워크플로 변경 없음 |
| 제품 제약 | 통과 | 스택 변경 없음. 새 그림·이펙트는 CC0 또는 생성 스크립트, CREDITS.md. 특정 게임의 기술 이름·연출을 쓰지 않음 |

Phase 1 뒤 다시 봄: 위반 없음.

## Project Structure

### Documentation (this feature)

```text
specs/006-skills-combos/
├── plan.md
├── research.md            # R1 부하 측정, 콤보 창 시간 모델, v3 입력, 직선·넓은, 궤적, 추격·돌진, 연속기 거리, 초기값, 캔슬 지연
├── data-model.md          # 조정표 항목, 기술 표, Fighter 더함, ComboState, Launch.g, LOOKS 더함
├── quickstart.md
├── contracts/websocket.md # v3 바뀐 메시지
└── tasks.md               # /speckit-tasks
```

### Source Code (repository root)

```text
src/core/brawl/tuning.ts     # 기술 표·combo·cancel·gauge·burst·guardCancel·chase·dash·area·sidestep·touch 항목 (FR-025)
src/core/brawl/moves.ts      # 새: 방향 + 버튼 + 공중 + 연속기 단계 → 기술 id (FR-001·002·005·006)
src/core/brawl/posture.ts    # 새: 판정 × 자세 → 맞음·막음·빗나감 (FR-013), 직선·넓은·사방 범위 (FR-014, R4)
src/core/brawl/combo.ts      # 새: ComboState, comboHit (FR-010·011·012), 띄우기·바닥 튕김 횟수, 중력 배율 (FR-007·008·009)
src/core/brawl/knockback.ts  # resolveHit: 기술 표 값, 필살·캔슬 타격 정지 (FR-024), 연속기 속도 계수 (R7)
src/core/brawl/flight.ts     # simulate: gravity × g (FR-008, R5)
src/core/brawl/fighter.ts    # gauge·crouching·chain·cancel·chase·guardCancel·combo, trySkill(버튼, 방향) (FR-016~021)
src/core/brawl/brawl-session.ts  # 기술 결정 → 범위 → 자세 → 콤보 → 게이지, 버스트·가드 캔슬, 바닥 튕김 사건, 추격·돌진 (FR-026)
src/core/protocol.ts         # v3 (contracts/websocket.md). 001·004 문서 예시의 v도 같은 PR에서 고친다
src/client/brawl/input.ts    # 버튼 + 방향, 캔슬 들고 있기 (R9), 휴대폰 밀기 방향 (R3)
src/client/brawl/looks.ts    # LOOKS.height·comboHit·gauge
src/client/brawl/store.ts    # 게이지·"N HIT"·판정 표시 상태
src/client/room/room3d/      # Q·C·Z·X·O 키, 판정 표시, "N HIT", 게이지, 필살 버튼(TouchControls)
src/client/room/room2d/      # 기술 방향 순환·앉기·필살 버튼, 글 기록
src/client/i18n/ko.ts        # 기술·판정 이름, "N HIT", 게이지, 버튼 문구
tests/core/brawl/            # moves·posture·combo(표 T010)·cancel·gauge·flight 단위 테스트
tests/worker/brawl*.test.ts  # 방 DO에서 v3 메시지
tests/e2e/us*-combo*.spec.ts # 브라우저 2개(PC + 휴대폰 화면), 2D
tests/bench/brawl-load/      # COMBO=1 측정(R1), real.mjs에 006 입력 섞기
```

**Structure Decision**: 004 구조를 그대로 넓힌다. 규칙이 여러 갈래로 늘어난 판정(기술 결정, 자세, 콤보)은 각자 순수 모듈 하나로 나누어
`BrawlSession.swing`은 그 순서로 부르기만 한다. 방 DO는 바뀌지 않는다(새 사건·저장소 없음, R2).

## Complexity Tracking

없음.
