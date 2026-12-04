# Tasks: 스킬 구성과 콤보

**Input**: `specs/006-skills-combos/` (plan.md, spec.md, research.md R1~R9, data-model.md, contracts/websocket.md, quickstart.md)

**Tests**: 헌법 III. 각 이야기의 테스트를 먼저 쓰고 실패를 확인한 뒤 구현한다. 실패 확인 결과(어떤 검사가 왜 실패했는지)를 각 항목 끝에 적는다.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 다른 파일, 끝나지 않은 작업에 기대지 않음 → 병렬 가능
- **[Story]**: US1(방향 + 네 버튼), US2(연속기), US3(띄우고 쫓기), US4(상·중·하단), US5(캔슬·게이지·필살), US6(탈출)

## 모든 작업에 걸리는 규칙

- 004 tasks.md의 "모든 작업에 걸리는 규칙"(TUNING·LOOKS 한 곳, `src/core/brawl/**` 순수 모듈·숫자 금지 린트, 판정은 서버만, i18n 키, 테스트 훅, 게임 이름 금지,
  `claude/` 브랜치 미리보기, alarm 하나)을 그대로 따른다. 새 데이터(게이지·자세·콤보 수)는 개인정보가 아니다. 이런 필드를 더하는 PR 본문에 "개인정보 아님"을 적는다.
- 기대값은 조정표 값으로 계산한 **정수 ms**를 표에 그대로 적는다(SC-003). 값이 바뀌면 표도 같이 바뀐다.
- 콤보 판정(`comboHit`)의 규칙은 data-model "ComboState" 1~5가 진실의 원천이다. 표와 스펙이 실제로 모순될 때만 스펙을 고치고 판례를 남긴다.
- 004 E2E·001 방 이동·채팅 E2E는 계속 통과해야 한다(SC-006). `us3-brawl-blocks`(3D F키 놓기)가 문서만 바꾼 PR에서 한 번 실패했다. 다시 보이면 재실행하지 말고 원인을 찾아 따로 고친다.

---

## Phase 1: Setup — 조정표와 프로토콜 v3

- [x] T001 [P] `tests/core/brawl/tuning.test.ts`: data-model "조정표에 더하는 항목"과 "기술 표"의 키·초기값이 `TUNING`과 하나씩 대응한다. 감쇠 열
  `round(600 × 0.9^(n−1))` = 600·540·486·437·394·354·319(n = 1~7), 잽 이음 350 < 3타 경직 486, 마무리 뒤 새 잽 150 + 350 = 500 > 4타 경직 437(FR-011 문장)을 확인한다. 실패 확인.
  → 실패 확인: 키 목록이 82개 대 문서 263개로 달랐고(새 기술·항목 없음), `area.wideArcDeg` undefined, 기술 id 5개 대 17개, `TUNING.combo` undefined로 새 검사 4개가 실패.
- [x] T002 `src/core/brawl/tuning.ts`: 위 항목을 더한다(004 항목은 그대로). T001 통과.
- [x] T003 [P] `tests/core/protocol.test.ts`: 006 `contracts/websocket.md`도 예시 수집에 더한다. `skill.k` = `special`, `skill.d` 다섯 값만, `move.a = crouch`, `swing.move`·`gauge`·`to`,
  `hits[].height`·`stunMs`·`real`·`gauge`, `launch.g`·`cause` `bounce|chase|dash`가 파싱되고 `join.v` 2는 `unsupported_version`. 실패 확인.
  → 실패 확인: `PROTOCOL_VERSION` 2 ≠ 3, `special`·`crouch`가 bad_message, 범위 밖 `d`가 통과(모르는 키를 버림), swing 새 필드가 스키마에 없어 006 예시가 실패(새 검사 5개).
    `join.v` 2 → `unsupported_version`은 `tests/core/room-session.test.ts`(v 1 → 2)가 본다. 004 swing 예시도 v3 필드를 더했다(스키마가 진실의 원천).
- [x] T004 `src/core/protocol.ts`: v3(`PROTOCOL_VERSION` 3), 위 필드. 001·004 `contracts/websocket.md`의 `join`·`welcome` 예시를 `"v": 3`으로, 004 welcome의 `fighters`에 `gauge`. T003 통과.
  → 서버는 Phase 2 전까지 `special`을 무시하고 `d`를 보지 않으며, 새 필드는 004 값으로 채운다(`move` = 쓴 기술, `gauge` 0, `height` 기술 표, `stunMs` 004 경직, `real` 맞으면 1·막으면 0).
    3D 다른 사람의 `crouch`는 Phase 6 전까지 Idle 동작.

**Checkpoint**: 기존 테스트 통과. 이 Phase만 머지돼도 화면은 바뀌지 않는다(서버가 `d`·`special`을 아직 무시).

---

## Phase 2: Foundational — 기술 결정·자세·콤보 판정 (모든 이야기의 전제)

### Tests (먼저 작성, 실패 확인)

- [x] T005 [P] `tests/core/brawl/moves.test.ts`(FR-001·002·005·006): `moveOf(button, dir, airborne, chain)` 표 전체. 땅: 약 → jab1(연속기 단계는 chain), 아래 + 약 → lowKick,
  강 → smash, 위 + 강 → launcher, 아래 + 강 → sweep, 잡기 → throw, 필살 → dash, 위 + 필살 → quake, 앞·뒤 + 버튼은 방향 없음과 같음. 공중: 약·아래 + 약 → airJab, 강 → airSmash,
  위 + 강 → airLauncher, 아래 + 강 → spike, 필살 → dash, 잡기·위 + 필살 → null. 연속기 2·3타 다음 이음 간격 안: 앞·위·아래 + 약 → push·rise·lowSweep, 방향 없음 → 다음 단계, 3타 다음 방향 없음 → 새 jab1(4타째는 분기만).
  → 실패 확인: `moves.ts`가 없어 모듈을 찾지 못함.
- [x] T006 [P] `tests/core/brawl/posture.test.ts`(FR-013·014, R4): 아래 **표 P**의 16칸 + 정면 밖 "막음"은 맞음 + 날아가는 사람은 서 있음 + 경직 중 받은 `crouch`는 자세를 바꾸지 않음.
  범위: 직선은 수직 거리 0.5m 이하(0.5 맞음, 0.51 빗나감), 옆걸음 1칸 뒤 빗나감, 넓은은 앞쪽 반(옆 90° 맞음, 뒤 빗나감), 사방은 뒤도 맞지만 공중의 사람(궤적·발 아래 빈칸)은 빗나감.
  → 실패 확인: `posture.ts`·`setCrouch`가 없어 모듈을 찾지 못함.
- [x] T007 [P] `tests/core/brawl/flight.test.ts`에 더함(FR-008, R5): `g` 없음 = 1과 모든 점이 같음, `g` = 2면 같은 시각의 낙하량이 두 배(간격 계산 그대로), 두 번 돌려 같은 점.
  → 실패 확인: `simulate`가 `g`를 무시해 20번째 간격의 낙하량이 0.25(기대 0.5).
- [x] T008 [P] `tests/worker/room-do.test.ts`에 더함(R3): `room-do.ts`가 쓰는 attachment 전체(`peerId`·`connectedAt`·participant: 신원·자세·fighter)를 가장 크게(궤적·콤보 상태·캔슬·추격·게이지 모두, 피해 999.99…, 긴 닉네임) 만들어 `node:v8` `serialize` 길이 < 16,384(Cloudflare 문서 상한, research R3).
  → 워커 테스트 풀(workerd)에는 `nodejs_compat`이 없어 `node:v8`을 못 쓰므로 `tests/core/brawl/attachment.test.ts`에 둔다. 2KB는 plan 때 잘못 적은 상한이었다(문서는 16,384바이트, research R3를 고침).
    측정 863바이트. 실패 확인: Phase 1의 `fighter.ts`(9ab0b6e)로 돌리면 fighter 키 목록이 17개 대 22개로 달라 실패(테스트가 채운 `readyAt`·`chain`·`crouching`·`gauge`·`combo`가 없음). 크기 검사 자체는 처음부터 상한 안이다.
- [x] T009 [P] `tests/core/brawl/knockback.test.ts`에 더함(FR-006·FR-024, R7): 분기 마무리(push·rise·lowSweep)는 0%에서도 타격 정지 150(마무리, 004 FR-020의 세기 공식 64가 아님), 필살 200·초필살 300, 캔슬로 나간 기술 + 30(마무리 150이면 180). 연속기 속도 계수는 창 안 타격의 `v`에만(같은 입력의 `s`·경직·타격 정지는 계수 1과 같음, 창을 여는 첫 타는 계수 1).
  → 실패 확인: push 타격 정지 67(기대 150), dash 120(기대 200), 캔슬 smash 112(기대 142), `chainSpeedScale` 없음.
- [x] T010 [P] `tests/core/brawl/combo.test.ts`(FR-010·011·012·021·023, SC-003·SC-004): 아래 **표 C** 전부와 **속성 테스트 S**. 시각은 ms, 첫 타격 0. `comboHit`만 부른다(순수 함수).
  "경직"은 타격 시각부터의 ms, 콤보 기술은 jab, 단발은 캔슬 없는 smash(0%, s = 20.4, 타격 정지 112, 004 경직 300). 실패 확인.
  → 실패 확인: `combo.ts`가 없어 모듈을 찾지 못함. C1의 "350 간격"은 7타 경직 319보다 길어 8타가 창 밖이 되므로(2100 + 319 < 2450) 표의 다른 기대(real 1~8, "앞 타의 경직 안")에 맞게 300 간격으로 고쳤다(data-model 규칙은 그대로).

**표 P — 자세 × 판정 (FR-013)**

| 자세 | high | mid | low | grab |
|---|---|---|---|---|
| 서 있음 | 맞음 | 맞음 | 맞음 | 맞음 |
| 서서 방어(정면) | 막음 | 막음 | 맞음 | 맞음 |
| 앉음 | 빗나감 | 맞음 | 맞음 | 빗나감 |
| 앉아 방어(정면) | 빗나감 | 맞음 | 막음 | 빗나감 |

**표 C — 콤보 창·N·실제 수·경직 (각 행은 독립 시나리오, "→"는 그 타격의 결과)**

| # | 시나리오 | 기대 |
|---|---|---|
| C1 | jab 8번, 각 타가 앞 타의 경직 안(300 간격, 7타 경직 319보다 짧게) | N 1~8, real 1~8, 경직 600·540·486·437·394·354·319, 8타 경직 = 그 타격 정지 |
| C2 | C1의 8타(시각 T, 타격 정지 h) 뒤 | 창은 T + h에 닫힘, `invulnUntil` = T + h + 500. T + h + 499의 타격은 맞지 않음(무적). T + h + 500 → N 6·real 1·경직 354, 이어 N 7(319)·N 8(상한, 다시 무적) = 무적 뒤 3타만에 상한 |
| C3 | 7타에서 멈춤(창은 c = t7 + 319에 닫힘), c + 999에 jab | N 8(상한, 경직 = 타격 정지), real 1, "N HIT" 없음(real < 2) |
| C4 | C3과 같고 c + 1000에 jab | N 1, real 1, 경직 600(보호는 미만: 1000은 밖) |
| C5 | jab 한 대(경직 600), 정확히 600에 jab, 그 뒤로도 매번 경직이 끝나는 ms에 jab | 600 → 새 창, N 2·real 1·경직 540. 이어서 N 3·4…8(상한·무적). 경직 직후 단발로도 상한을 넘지 않음 |
| C6 | jab 한 대, 599에 jab | 같은 창, N 2·real 2·경직 540 |
| C7 | 보호 시간 밖(처음) 단발 smash | N 1·경직 300 = 004 그대로(FR-012, 004 US1 시나리오 7) |
| C8 | jab(경직 600, 창 닫힘 600), 1000에 단발 smash | 보호 안: N 2·real 1·경직 round(300 × 0.9) = 270 |
| C9 | 서서 정면 방어 중 jab을 막음(0%: s 0.212, 경직 31) | 콤보 상태 그대로(N·real·until·closedAt 불변), 경직 31 = 004 막은 경직 |
| C10 | C9의 막은 경직 중(10)에 low(lowKick)를 맞음 | 창 안이 아님 → 새 창. 처음이면 N 1·real 1·경직 600 |
| C11 | jab(닫힘 600), 800에 막음, 1500에 jab | 막음은 closedAt을 바꾸지 않음 → 1500 − 600 < 1000이라 N 2·real 1 |
| C12 | 공격자 둘이 175 간격으로 번갈아 jab, N 7(1050)에서 멈춤 | 갇힘 1050 + 319 = 1369(약 1.4초), 그 뒤 1000 동안의 타격은 N 8, 1369 + 1000 이후는 N 1(판례 2026-11-27-skills-combos-clarify의 1.4초·1.0초) |
| C13 | 같은 ms에 두 사람이 jab | 도착 순서대로: 첫째 N 1, 둘째 창 안 N 2·real 2 |
| C14 | 넓은 공격(sweep 캔슬)이 세 사람을 맞힘 | 각자 자기 N(한 사람은 N 3이어도 다른 사람은 N 1) |
| C15 | real 2·창 안·기력 50에 버스트 | 경직·창이 그 ms에 끝남, closedAt = 그 시각, 0.2초 무적, 기력 0. 그 뒤 999 안의 타격은 N + 1 |
| C16 | 버스트 거부: real 1(보호로 N 6이어도) / 기력 49 / 경직 아님 | 아무 일도 없음(기력·상태 그대로) |
| C17 | 밀쳐내기(버스트·가드 캔슬)를 맞음 | 창을 열거나 잇지 않음, N·real 불변, 게이지 0, 경직 = 004 공식(세기 6 → 240, 8 → 300) |
| C18 | 창이 열려 있을 때 벽·바닥 튕김 낙법(jab 0, 300에 낙법) | until·closedAt = 300, 보호는 거기서부터(1299의 타격 N 2, 1300은 N 1) |
| C18b | 창이 닫힌 뒤 날아가는 중 낙법(jab 0 → 창 600에 닫힘, 1300에 낙법) | closedAt 600 그대로 → 2100의 타격은 N 1(경직 600). 가드 캔슬은 막은 경직만 끝내고 콤보 상태 불변 |
| C19 | 콤보 중 넉아웃 → 재시작 | 새 콤보 상태(N 0), 재시작 뒤 첫 타 N 1 |
| C20 | 캔슬로 나간 smash가 맞음 | 콤보 경직(stunMaxMs × 감쇠), 타격 정지 + 30 |
| C21 | 띄우기 두 번 / 새 창 | 둘째는 각도 35°의 일반 타격. 새 창이면 다시 뜸. 바닥 튕김도 창마다 1번, 둘째는 착지 |
| C22 | 창 안 공중 타격 1·4·7번째 | 중력 배율 1.15·1.6·2(상한), 반올림 2자리 |
| C23 | FR-011 캔슬 길(0%, 게이지 100에서 시작): jab 0·jab 350·jab 700·push 1050, smash 캔슬 1200(push 타격 정지 150 끝), dash 캔슬 1380(smash 타격 정지 150 + 30 끝) | 경직 600·540·486·437·394·354, real 6, 창은 1734에 닫힘. 그다음 기술은 dash의 `readyAt` 1380 + 230 + 800 = 2410(다시 쓰기 시간은 하나, data-model)이라 창 밖 = 6타에서 끊김(PR #109 리뷰의 6타). 게이지가 300보다 적어 초필살 없음 |

**속성 테스트 S (SC-004)**: 시드 고정 난수(외부 의존성 없이 mulberry32)로 공격자 1~4명, 타격 간격 0~1500ms, 기술·막음·단발을 섞은 2,000개 흐름 × 50개.
매 타격 N ≤ 8, 상한 뒤 `invulnUntil` 전의 타격은 없음, real ≤ N, 앞 창이 닫힌 지 1000ms 이상 지나 열린 창은 N 1.

### Implementation

- [x] T011 `src/core/brawl/moves.ts`, `posture.ts`: T005·T006 통과.
- [x] T012 `src/core/brawl/combo.ts`: `ComboState`, `comboHit`(data-model 1~5), 띄우기·바닥 튕김 횟수, 중력 배율. `flight.ts`의 `gravity × (g ?? 1)`, `knockback.ts`의 타격 정지·속도 계수. T007·T009·T010 통과.
- [x] T013 [P] `tests/core/brawl/brawl-session.test.ts`에 더함(R7): 0% 상대 1m 앞, 제자리에서 jab·jab·jab·push(350 간격)가 모두 닿는다(각 타 판정 위치가 1.5m 안: 1.06·1.07·1.18m).
  계수 1인 `TUNING` 사본이면 4타가 빗나간다(값이 바뀌면 같이 바뀌게). 혼자 맞힌 잽의 밀림은 004 값 그대로(004 flight·feel 테스트가 그대로 통과). 실패 확인.
  → 실패 확인: 004 다시 쓰기 시간(타격 정지 뒤부터)이 350의 2타를 거부해 `swing`이 오지 않음. 그래서 FR-005의 "타격 시각부터"를 T014에서 구현했다(T018의 기대는 `fighter.test.ts`에 먼저 들어감).
- [x] T014 `src/core/brawl/fighter.ts`·`brawl-session.ts`: `skill {k, d}` → `moveOf` → 허용 검사(다시 쓰기 시간·캔슬·게이지·공중) → 범위(직선·넓은·사방) → 자세 → `resolveHit` → `comboHit` → 게이지 →
  `swing`(`move`, `gauge`, `hits[].height·stunMs·real·gauge`). 막음·빗나감 처리, 앉기(`move.a`). 다시 쓰기 시간 하나(data-model `readyAt`): 004 "헛친 강펀치는 잽을 막지 않음"(PR #84) 테스트는 006 규칙(막음)으로 바꾸고, 같은 PR에서 004 data-model의 `cooldownUntil` 행을 006 data-model `readyAt`으로 고친다(본문은 항상 최신).
  직선(R4) 때문에 004 단위·E2E 중 옆으로 비켜 선 사람을 잽으로 맞히던 경우는 직선 안으로 옮기고, E2E를 바꾸면 PR에 FR-014 때문이라고 적는다(SC-006).
  T013과 기존 brawl-session·worker 테스트 통과.
  → 공중 판정은 지금 위치의 발 아래 블록으로 한다(research R6를 고침: 윗면을 미끄러지는 사람은 땅). 004 US1-7 "잽 뒤 반격" 테스트는 006 FR-012대로 단발 강펀치로 바꾸고, 혼자 맞힌 잽은 콤보 경직 600을 확인한다.
    벽 낙법은 열린 콤보 창을 그 시각에 닫고(C18, `cutStun`), 벽 튕김·뚫림과 블록 재발사 궤적은 `g`를 이어받는다(data-model). 둘 다 테스트를 먼저 더해 실패를 확인했다(창 `until` 20600 그대로, `g` undefined).
    캔슬·게이지 소비·필살(`special`)은 Phase 7·8(T029·T032)에서 한다. 그때까지 서버는 `special`을 무시한다. 게이지는 쌓기만 한다(넉아웃 뒤 남기기는 T029).

**Checkpoint**: 서버가 006 판정을 한다. 화면은 004 버튼만 보내므로 그대로 동작한다.

---

## Phase 3: User Story 1 — 방향과 네 버튼으로 기술을 고른다 (P1) 🎯 MVP

**Independent Test**: T015 통과, quickstart 1.

- [x] T015 [P] [US1] `tests/client/brawl-input.test.ts`에 더함: PC 키 J·K·L·O + Q(위)·C(아래) → `skill {k, d}`, 앞·뒤는 이동 입력과 보는 방향의 내적(≥ 0.5 / ≤ −0.5), 위·아래 + 강은 `hold` 없이 바로.
  휴대폰: 버튼을 누른 뒤 0.1초 안에 버튼 크기의 절반 넘게 밀면 위·아래, 못 넘으면 방향 없음. 방어 버튼을 아래로 밀면 앉아 방어. 2D: 기술 방향 순환(없음 → 앞 → 위 → 아래) 값이 `d`. 실패 확인.
  → 실패 확인: `skillDir`·`pushOf`·`touchPush`·`SKILL_KEYS`·`SKILL_DIRS`가 없고, `skill`에 `d`가 없고, 위 + 강이 `hold`를 보냄(새 검사 9개, 기존 4개는 `d` 기대로 바뀜).
    0.1초와 내적 0.5는 조정표 `touch.holdMs`·`skillDir.dot`으로 더했다(data-model, 키 검사 실패 확인). 다시 쓰기 시간이 하나(Phase 2)라 화면의 `readyAt`도 내 모든 `swing`에서 받는다:
    `brawl-store.test.ts`의 "잽만 따름" 검사를 바꿔 실패 확인(0 ≠ 21000).
- [x] T016 [US1] `src/client/brawl/input.ts`, `room3d/Scene.tsx`(KEYS에 Q·C·Z·X·O), `room3d/TouchControls.tsx`(필살 버튼, 밀기 방향, 44×44px), `room2d/ArenaSide.tsx`(기술 방향·앉기·필살 버튼), `i18n/ko.ts`. T015 통과.
  → Z·X는 옆걸음 동작과 함께 T026에서 더한다(동작 없는 키를 두지 않음). 앉기: 3D는 C(또는 방어 버튼을 아래로 민 동안) 서서 걷지 않고 그동안 보내는 `move`는 모두 `crouch`, 2D는 앉기/일어서기 버튼이고 칸 이동은 일어선다.
    휴대폰 버튼은 56px. ecctrl 버튼이 `pointerdown` 전파를 막아 감싼 쪽은 capture 단계로 받는다. 브라우저가 `pointermove`를 다음 프레임에 넘기므로 0.1초가 지난 뒤 다음 프레임까지 온 밀기는 센다(E2E에서 긴 프레임 동안 타이머가 먼저 "방향 없음"으로 정한 것을 찾아 고침).
    필살 버튼은 보이지만 서버가 Phase 7·8 전까지 무시한다.
    PR #122 리뷰: 서버는 경직 중의 `move.a`를 버리므로, 화면이 내 경직 끝(`hits[].stunMs`)을 기억하고 그 전에 바꾼 앉기를 경직이 끝날 때 한 번 다시 보낸다(`resendAt`, 같은 자세도 보내는 `move(…, force)`).
    바뀜만이 아니라 앉은 채 보낸 모든 `crouch`(착지 때 다시 보내는 것 포함)를 기억한다(`crouchSend`, 리뷰: 경직 중 착지 때 보낸 앉기가 버려짐, 테스트 먼저 실패 확인).
    방어 버튼을 민 채 경기장을 떠나 버튼이 사라지면 앉기를 푼다. 날며 놓아 버려진 강의 모으기는 위·아래 + 강이 지운다(남으면 놓을 때 일반 강이 한 번 더 나감, 테스트 먼저 실패 확인).
    착지(`landed`)는 `pose.a`를 `idle`로 두므로 서버의 앉기도 끝낸다(2D는 `you.a`로 앉기를 읽음). 3D에서 C를 누르고 있으면 착지 뒤 다시 보내는 `move`가 `crouch`다. `brawl-session.test.ts`에 먼저 더해 실패 확인.
    휴대폰 기술 버튼도 밀기가 없으면 앞·뒤를 이동 방향과 보는 방향으로 정한다(FR-004 "앞·뒤는 조이스틱", PC와 같은 `skillDir`, `withSide` 테스트 먼저 실패 확인). 테스트를 먼저 더해 실패를 확인했다(`stunUntil` 없음, `resendAt` 없음, 같은 자세를 다시 보내지 않음).
- [x] T017 [US1] `tests/e2e/us1-combo-moves.spec.ts`(브라우저 2개: PC 3D + 휴대폰 화면 3D, US1 시나리오 1~4): 같은 조합에서 같은 `swing.move`(테스트 훅). 2D 하나로도 같다. 실패 확인 뒤 통과.
  → `swing.move`는 테스트 훅 대신 Playwright가 받은 소켓 프레임에서 읽는다(제품 코드 변경 없음). PC 3D는 desktop 프로젝트, 휴대폰 3D는 mobile 프로젝트(Pixel 7)에서 같은 테스트가 돌고, 둘 다 2D 화면과 짝이다.
    실패 확인: 화면 변경 없이 돌리면 C + J가 `lowKick` 대신 `jab1`. 통과: desktop·mobile 각각, 004 brawl·us1-move E2E 25개도 통과.
    CI(run 46584654022)에서 두 프로젝트가 실패했다(로컬은 통과). CPU를 6배 느리게(`Emulation.setCPUThrottlingRate`) 해 재현했다: 3D 화면이 매 프레임 키·버튼을 읽어
    한 프레임보다 짧은 누름(느린 휴대폰, CI의 소프트웨어 3D)을 놓쳤고, 첫 키는 3D 몸이 로드되기 전에 눌렸고, 잽·낮은 발차기가 1m 앞 상대를 밀어내 띄우기가 빗나갔다.
    고침: Scene이 키·버튼이 눌린 순간을 기록해 다음 프레임에 한 번 센다. E2E는 첫 잽을 될 때까지 다시 누르고, 상대는 띄우기 직전에만 1m 앞에 둔다. 6배 느리게 두 프로젝트 2회씩 통과.
    main의 #127(같은 원인, 키만)과 합칠 때 키·버튼을 모두 세는 이 방식 하나로 남겼다(#127의 us3 E2E 통과). CI 작업 시간 상한은 15분에서 25분으로 올렸다:
    main의 실행도 12~14.5분이었고, 이 PR의 E2E가 15분에 잘렸다(run 46588229384, 단위 918 통과 뒤 E2E 도중 취소).

## Phase 4: User Story 2 — 연속기 (P1)

**Independent Test**: T018·T019 통과, quickstart 2.

- [x] T018 [P] [US2] `tests/core/brawl/fighter.test.ts`에 더함(FR-005): 연속기 다음 타는 앞 타 **타격 시각** + 350부터 400 안(마무리 jab3 뒤의 분기도 타격 정지 150을 기다리지 않음), 1타는 004처럼 타격 정지 뒤부터,
  늦으면 1타, 분기 뒤 약은 새 jab1, 다시 쓰기 시간은 계열과 상관없이 하나(`readyAt`: 잽 뒤 강·잡기·필살도 기다림, 연속기 다음 타·캔슬만 예외). 실패 확인.
  → 서버 쪽은 T014에서 이미 구현돼 `fighter.test.ts`에 대부분 있다(T013 실패 확인). 빠진 경우 두 개만 더했다: 2타 다음 분기(위·아래 + 약), 이음 간격 안의 강·잡기·필살·낮은 발차기는 `readyAt`을 기다림.
    지금 코드에서 바로 통과한다. 검사가 실패할 수 있는지는 `chained`를 `step > 0`으로 바꿔 확인했다(2개 실패).
- [x] T019 [P] [US2] `tests/client/brawl-store.test.ts`에 더함(FR-023): `hits[].real` ≥ 2면 "real HIT", `at + stunMs`까지 다음 타가 없으면 `lingerMs` 뒤 지움, 넉아웃이면 바로 지움, 2D 글 기록에 한 줄. 실패 확인.
  → 실패 확인: `comboShown`·`LOOKS.comboHit`·`brawl.chain`이 없고, 글 기록에 `real`이 없음(새 검사 6개). 막은 타격(`real` 0)은 "N HIT"를 바꾸지 않는다(창을 바꾸지 않음).
    화면 쪽 연속기 보내기(FR-005)도 `brawl-input.test.ts`에 먼저 더해 실패를 확인했다: 잽2 뒤 잽이 1350(타격 시각 + 350) 대신 1500(`readyAt`, 타격 정지 포함)에 나감.
    3D 앞·뒤(`moveInput`)도 먼저 더해 실패 확인(함수 없음).
- [x] T020 [US2] `fighter.ts`(chain), `src/client/brawl/store.ts`·`looks.ts`(`comboHit`), 3D 머리 위 "N HIT", 2D 글 기록, i18n. T018·T019 통과.
  PR #122 리뷰 제안(넘겨받음): 3D의 앞·뒤는 지금 몸의 속도(`h.currLinVel`)로 정해 W와 J를 같은 프레임에 누르거나 내 타격 정지 중(속도 0)이면 `none`이 된다.
  분기(앞 + 약 → push)가 이 때문에 빗나가므로, 키·조이스틱 입력을 카메라 방향으로 바꾼 벡터로 정하게 고치고 T021의 분기 E2E로 확인한다(휴대폰 `touchRef.side`도 같은 함수).
  → `fighter.ts`는 바꿀 것이 없어 분기 판정(`chainsOn`)만 `moves.ts`로 옮겨 화면과 같이 쓴다. 화면은 내 swing의 `step`·`at`(`brawl.chain`)을 기억하고, 연속기 다음 타·분기는
    `at + cooldownMs`부터 보낸다(그 밖은 `readyAt`). "N HIT"는 맞은 사람마다 `combo { real, until = at + stunMs + lingerMs }`이고 화면이 매 프레임 읽는다(3D `ComboLabel`, 머리 위 % 위).
    2D는 맞은 줄에 "N HIT"를 붙인다(`brawl.log.combo`, 줄을 늘리지 않음). `lingerMs` 800과 글자색은 data-model 초기값에 적었다.
    3D 앞·뒤는 `moveInput`(키 또는 조이스틱 × 카메라 앞 방향)과 내 몸의 방향으로 정한다. PC 키와 휴대폰 `touchRef.side`가 같은 `dirOf`를 쓴다.
    T021에서 찾아 고친 것: 3D 화면이 두 프레임 사이에 떼고 다시 누른 키를 놓쳤다(앞 프레임에서 누른 채로 보였으면 변화가 없음). 지난 프레임 뒤 눌린 키(`taps`)는 누른 채였어도
    새 누름으로 센다(방어·강은 떼고 다시 누름). 60fps에서는 16ms 안의 두 번 누름이지만 느린 휴대폰·CI의 소프트웨어 3D에서는 연타가 사라진다(#127과 같은 계열).
- [x] T021 [US2] `tests/e2e/us2-combo-chain.spec.ts`(브라우저 2개, US2 시나리오 1·2): 0% 상대에게 4타 → 맞은 쪽 화면에 "4 HIT", 분기 방향마다 `swing.move`. 실패 확인 뒤 통과.
  → PC 3D(키)가 J J + W·Q·C + J로 push·rise·lowSweep(빗맞음도 연속기가 이어짐), 2D가 3D 상대(0%) 앞 1m에서 잽 3번 + 앞 + 잽 → `real` 1·2·3·4, 맞은 3D 화면에 "4 HIT", 2D 글 기록에 "4 HIT".
    바쁜 3D 화면에서는 Playwright 이벤트와 페이지 타이머가 수백 ms 늦어, 테스트가 누르는 시점을 정하면 매번 늦는다. 그래서 페이지 안에서 앞 `skill` 프레임이 나가는 즉시 다음 키를 누르고
    (플레이어가 앞서 누르는 것과 같음) 화면이 `at + 350`까지 들고 있게 한다. 4타는 각 타가 앞 타의 경직(600·540·486) 안이어야 해서 가벼운 2D 화면이 친다. 휴대폰 프로젝트는 건너뜀(같은 `moveInput`, 단위 테스트).
    실패 확인: 화면 변경 없이(`src` 되돌림) 첫 연속기에서 둘째 잽이 사라짐(프레임 사이 다시 누름). 3D 앞·뒤만 옛 방식(몸의 속도)으로 돌리면 이 환경에서는 통과한다:
    ecctrl이 같은 프레임에 W의 힘을 먼저 줘서 속도가 생긴다. 옛 방식이 실제로 틀리는 경우는 내 타격 정지 중(Scene이 속도를 0으로 둠)이고, E2E로 그 짧은 틈을 맞추기 어려워 `moveInput` 단위 테스트가 본다.
    통과: desktop 여러 번, 관련 E2E(us1-combo-moves·us1-brawl·us3-brawl-blocks·us2-brawl-feel·us5-brawl-steer-2d) 두 프로젝트 15개 통과.
    CPU 6배 느리게: 분기와 1~4 수는 3회 모두 통과, 3D "4 HIT" 기록은 3회 중 2회 실패(맞는 3D 화면의 한 프레임이 표시 시간 약 1.2초에 가까움). 표시는 페이지 안에서 기록해 확인한다.

## Phase 5: User Story 3 — 띄우고 쫓아가 공중에서 친다 (P2)

**Independent Test**: T022 통과, quickstart 3.

- [ ] T022 [P] [US3] `tests/core/brawl/brawl-session.test.ts`에 더함(FR-007·008·009, R5·R6): 띄우기 맞힘 → 500 안의 `air jump`는 땅에서도 `launch {cause: chase}`(목표 = 맞은 사람 궤적의 300 뒤 위치, 공중 점프 1번 씀),
  501이면 무시. 공중 타격의 `launch.g`(C22). 내려찍기 → 윗면 `land` 사건이 `launch {cause: bounce}`(v = [vx, −vy × 0.5, vz], s × 0.5, 뚫림 검사 없음), 둘째는 `landed`, 0.2초 안 방어는 `landed {end: tech}`·경직 끝. 옆면은 004 벽 규칙. 실패 확인.
- [ ] T023 [US3] `brawl-session.ts`(추격·바닥 튕김), 화면이 `g`로 궤적 재생(`store.ts`). T022 통과.
- [ ] T024 [US3] `tests/e2e/us3-combo-air.spec.ts`(브라우저 2개, US3 시나리오 1~3, 2D 하나 포함). 실패 확인 뒤 통과.

## Phase 6: User Story 4 — 상·중·하단을 읽고 막거나 피한다 (P2)

**Independent Test**: T006 통과(Phase 2), T025 통과, quickstart 4.

- [ ] T025 [P] [US4] `tests/client/brawl-store.test.ts`에 더함(FR-015): `hits[].height`마다 `LOOKS.height` 색·모양(서로 다르고 피해 % 색과 겹치지 않음), 2D 글 기록에 판정 이름. 실패 확인.
- [ ] T026 [US4] 3D 앉기 모습(004 아바타를 낮춤, 005 전까지), 옆걸음 Z·X(1칸 0.2초, 화면 이동), 판정 표시(3D·2D), i18n. T025 통과.
- [ ] T027 [US4] `tests/e2e/us4-combo-heights.spec.ts`(브라우저 2개, US4 시나리오 1~5, 2D 깊이 줄 = 옆걸음). 실패 확인 뒤 통과.

## Phase 7: User Story 5 — 캔슬과 게이지로 필살까지 (P2)

**Independent Test**: T028 통과, quickstart 5.

- [ ] T028 [P] [US5] `tests/core/brawl/fighter.test.ts`·`brawl-session.test.ts`에 더함(FR-016~020): 아래 **표 K**. 실패 확인.

**표 K — 캔슬·게이지·필살**

| # | 시나리오 | 기대 |
|---|---|---|
| K1 | jab 맞힘(타격 시각 0, 타격 정지 h), h ~ h + 150에 강 | 곧바로 나감(캔슬, 콤보 경직, 타격 정지 + 30). h + 151이면 캔슬 아님 → jab의 `readyAt`(h + 350)까지 거부되고(화면이 들고 있다가 보냄) 그때 단발 강펀치(004 경직) |
| K2 | 막힌 jab / 빗나간 jab 뒤 강 | 캔슬 아님 |
| K3 | 단계: 강 → 약 / 강 → 강 / 필살 → 초필살 | 거부 / 캔슬 / 게이지 300이면 캔슬 |
| K4 | 게이지 99에 필살, 0에 초필살, 공중에서 위 + 필살 | 나가지 않고 게이지 그대로 |
| K5 | 0%에 jab 맞힘 | 때린 사람 +6, 맞은 사람 +9. 막으면 실제 피해 0.6% → +1.2·+1.8. 상한 300 |
| K6 | 넉아웃 / 재시작 / 판 시작·끝 / 출구로 나감 / 평화 구역 | 남음 / 남음 / 0 / fighter 삭제(0) / 차지 않음 |
| K7 | 정면 방어로 막은 뒤 타격 정지 + 250 안에 필살, 게이지 100 | 게이지 −100, 때린 사람 `swing {move: guardPush}`(피해 0, 세기 8, 10°), 막은 경직 끝. +251이면 가드 캔슬이 아니다(막은 경직이 남았어도 창이 아니라 버스트도 거부, 경직이 끝났으면 보통 필살) |
| K8 | 돌진: 길 위 1.5칸에 사람 / 1칸 앞에 블록 / 아무도 없음 | 그 사람을 맞히고 `to`는 그 앞 / 블록 앞에서 멈춤 / `to` = 2칸 앞, 빈 `hits`, 게이지는 씀 |
| K9 | 초필살: 사방 2칸 안 땅의 셋 + 공중 하나 | 셋만 맞음, 타격 정지 300 |

- [ ] T029 [US5] `fighter.ts`(cancel·gauge·guardCancel), `brawl-session.ts`(돌진·땅울림·가드 캔슬), 화면 캔슬 들고 있기(R9), 게이지 표시(3D 머리 위·2D 가장자리), i18n. T028 통과.
- [ ] T030 [US5] `tests/e2e/us5-combo-cancel.spec.ts`(브라우저 2개, US5 시나리오 1~4). 실패 확인 뒤 통과.

## Phase 8: User Story 6 — 콤보를 맞는 쪽이 빠져나온다 (P3)

- [ ] T031 [P] [US6] `brawl-session.test.ts`에 더함(FR-021·022): C15·C16을 메시지로(버스트 `swing {move: burst}`, 1.5칸 안 밀어냄, 0.2초 무적), 콤보 중 이어 맞는 타격마다 방향 틀기 적용. 실패 확인.
- [ ] T032 [US6] 버스트 처리와 화면(필살 버튼이 경직 중에는 버스트). T031 통과. `tests/e2e/us6-combo-burst.spec.ts`(브라우저 2개, US6 시나리오 1~3).

## Phase 9: Polish

- [ ] T033 `tests/bench/brawl-load/real.mjs`: `COMBO=1`이면 006 입력(방향 섞은 `skill`, 앉기 `move.a`, 방어)을 보낸다. 구현 뒤 로컬 N = 20 모임·흩어짐 3회씩, PR 미리보기에서 같은 시나리오(SC-005, R1).
  기준(p95 50·p99 100ms, 50KB/s)을 넘으면 새 판례로 상한을 낮춘다. 결과를 research R1에 적는다.
- [ ] T034 휴대폰 SC-002: 004 T060처럼 운영자가 실제 휴대폰으로 미리보기를 본다(입력 → 이펙트 0.1초, 버튼 44px, 밀기 방향). 결과를 여기에 적는다.
- [ ] T035 SC-001·SC-002 시험(운영자와 지인 3명, 5분 안에 4타·띄우기 → 공중기, "타격이 다양하다" 2명 이상). 조정 후보(R9 캔슬 시간, R7 속도 계수)는 조정표로만 바꾸고 판례를 남긴다.
- [ ] T036 `public/assets/CREDITS.md`: 새 이펙트가 있으면 CC0 출처 또는 생성 스크립트. 004·001 E2E 전부, `npm run check:docs`. `/ponytail:ponytail-review`로 과잉 구현을 걷어낸 뒤 머지.

## Dependencies

- Phase 1 → Phase 2 → US1 → US2 → (US3, US4, US5 병렬) → US6 → Polish. US5의 게이지 표시는 US2의 store 위에 얹힌다.
- 한 PR에 한 Phase(또는 한 이야기)를 넣는다. 화면이 바뀌는 PR은 `claude/` 브랜치(미리보기).
