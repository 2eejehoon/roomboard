# Tasks: 자체 제작 맵

**Input**: `specs/007-self-made-map/` (spec.md, plan.md, research.md R1~R9, data-model.md, quickstart.md)

**Tests**: 헌법 III에 따라 각 단위의 테스트를 먼저 쓰고 실패를 확인한 뒤 구현한다. 실패 확인 결과를 항목 끝에 적는다.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 다른 파일, 끝나지 않은 작업에 기대지 않음 → 병렬 가능
- **[Story]**: US1(경기장 섬·블록), US2(방 인테리어), US3(저사양·4G 성능)

## 모든 작업에 걸리는 규칙

- 판정·테마 판정 필드·방 데이터·프로토콜은 바꾸지 않는다(spec 범위). 블록 모습은 `LOOKS`, 조명 수치는 테마 `look`, 그림자 설정은 `SHADOW`, 예산 숫자는 `budget.ts` 한 곳.
- 에셋은 저장소 코드·스크립트로 만든다(R2). 생성 AI·유료 도구·무료 에셋 팩 금지. 새 에셋(런타임 포함)은 같은 PR에서 `CREDITS.md` 행을 더한다.
- 기존 게임의 이름·생김새를 흉내 내지 않는다. 화면 문구는 i18n 키. E2E용 상태 접근은 개발 빌드 전용 훅만(헌법 IV).
- 한 단위 = 한 PR(`claude/007-...` 브랜치). PR마다 `subscribe_pr_activity` + `enable_pr_auto_merge`(SQUASH). 구현 뒤 `/ponytail:ponytail-review`로 과잉 구현을 걷어낸다.
- 바꾼 스펙 결정은 판례로 남긴다. 측정 값(기준선 대비)은 해당 항목 끝과 PR 본문에 적는다.
- CI E2E `us3-brawl-blocks` "a 3D key places too"는 PR #127에서 고쳤다: 한 프레임 안에 누르고 뗀 키를 장면이 놓쳤다(PR #121의 진단 문구가 "보낸 block 없음"을 보여 줌).
  키 입력은 `KeyboardControls onChange`로 모아 다음 프레임에 한 번 센다. 다시 실패하면 그 진단 문구부터 본다.
- 005 스타일 가이드는 main에 있다(`specs/005-own-characters/style-guide.md`, PR #119): 매끈한 면·따뜻한 음영, 텍스처는 없거나 작게, 키·필·림, 캐릭터 키 1.55m,
  의자 앉는 높이 약 0.42m·카운터 약 0.95m. 생성 도구는 005 plan과 같은 `bpy==5.2.5`(Python 3.13). 005와 합의: 실기기 프레임은 007 `?perf`를 같이 쓰고,
  005 구현 PR이 캐릭터당 드로우 1이 되면 `scene-budget.spec`의 `AVATAR_DRAWS`(지금 2)를 함께 고친다.
- 블록·섬·조명(Phase 3~5)은 005 가이드 전에 스펙 기준으로 만들고 가이드가 나오면 T046에서 맞춘다(FR-002). 인테리어·가구(Phase 6)는 005 스타일 가이드 확정 뒤,
  그림자 bias(Phase 7)는 005 캐릭터 GLB가 저장소에 들어온 뒤 시작한다. 그 전에 시작하지 않는다.

---

## Phase 1: 예산 PR 검사 + 보이는 곳만, 그림자는 있는 곳에 (US3, US1 시나리오 5) — 첫 구현 PR

- [X] T001 [US3] `tests/bench/perf-scene/probe.ts`: `perf-scene.spec.ts`의 `probe`·`sample`을 옮긴다. bench는 이 파일을 import한다.
  버퍼 업로드 바이트는 그것을 쓰는 T011에서 더한다.
  - 처음 계획한 그림자 패스 인스턴스 드로우 수는 뺐다: 그림자 카메라 밖의 인스턴스 메시도 그려져서(main에서 경기장 1) 블록 그림자가 실제로 지는지 증명하지 못한다.
    그림자 범위는 T004의 단위 테스트가 본다.
- [X] T002 [P] [US3] `tests/scripts/scene-budget-table.test.ts` 먼저: `budget.ts`의 항목마다 `row`가 spec "성능 예산" 표의 행이고 숫자가 그 행에 있다(60k·2,000 표기 허용).
  - 실패 확인: 파일이 없어 모듈 오류. 작성 뒤 통과, `mainDraws`를 41로 바꾸면 그 항목만 실패.
- [X] T003 [US3] `tests/e2e/scene-budget.spec.ts`(모바일만): 테마마다 스폰 시점(드로우 40, 삼각형 60k/60k, 텍스처 24MB)과 경기장 시작 시점(본 드로우 ≤ 블록 종류 수 + 섬·배경 15 + 내 아바타 2,
  그림자 ≤ 본 패스 드로우·삼각형, 텍스처 24MB). 실패 문구 `<시점> <항목> <값> > <상한>`. `themeRoom`은 visual.spec과 같이 `helpers.ts`에서 쓴다(방 만들기 한도를 한 번만 씀).
  - 실패 확인(main 코드, 2026-11-30): `cafe arena shadow triangles over main 10170 > 10152`, `library arena shadow draws over main 41 > 9`(삼각형 45014 > 13560),
    `garden arena shadow draws over main 21 > 10`(삼각형 20638 > 11858).
- [X] T004 [US1] `room3d/lights.ts`의 `SHADOW`, `shadowArea`(방 경계, 또는 경기장 바닥부터 + 여백 2m), `fitShadow`(영역을 감싸는 구 → 정사영 카메라),
  `Scene.tsx`에서 `inArena`로 방·경기장 그룹 `visible`(충돌체는 그대로). 방에서는 판이 진행 중이면 경기장도 그린다(탈락자 관전, 004 FR-026, 순수 함수 `drawn`). 단위 테스트 `tests/client/map-shadow.test.ts` 먼저(모듈 없음으로 실패 확인): 테마 × 방/경기장마다 영역 모서리 8개가 그림자 카메라 안, `drawn`의 네 경우.
  - 구현 중 찾은 두 버그(검사가 잡음): 해의 `target`이 장면 밖이라 matrixWorld가 원점에 머묾(방 중심이 원점이라 지금까지 우연히 맞음), R3F가 `shadow-camera-left` 등을 바꿔도
    `updateProjectionMatrix`를 부르지 않아 처음 방 크기가 남음(카페 경기장에서 아바타 그림자 없음). `aim` 객체를 장면에 두고 범위가 바뀌면 투영을 다시 만든다.
  - 결과(2026-11-30, 컨테이너): 경기장 본/그림자 드로우 카페 9/7, 도서관 9/7, 정원 10/8, 삼각형은 그림자 = 본 − 24(출구·가장자리는 그림자 없음).
    방 스폰 그림자 드로우 카페 12, **도서관 46 > 40**, 정원 21, 그림자 삼각형이 본보다 큼(카페 9.8k 대 8.8k, 도서관 43.6k 대 8.3k, 정원 15.6k 대 14.9k).
    방 시점의 그림자 드로우(≤ 40, ≤ 본)와 그림자 ≤ 본 삼각형은 이 PR 검사에 넣지 않았고 T043에서 켠다.
- [X] T005 [US3] CI 시간: T003을 더한 `ci` 작업 시간을 재서 15분 상한 안인지 본다. 넘으면 R7대로 E2E를 병렬 작업으로 나누고 결과를 모으는 작업이 `ci` 이름을 갖게 한다.
  - 확인(PR #118, 실행 46330244538): `ci` 작업 13분 08초(그 전 main 실행 약 13~14분). 상한 안이라 나누지 않았다. 다음 E2E를 더하는 PR에서 다시 본다.
  - 다시 잼(PR #133, 2026-12-04): 섬·하늘·블록 모음·SC-006 화면을 더하자 `ci` 작업이 16분 22초·20분 31초. R7대로 나눴다: `checks`(타입·린트·단위·번들), `e2e`(desktop·mobile 병렬), 둘을 모으는 필수 검사 `ci`(실패·취소·건너뜀이면 실패).
- [ ] T006 [US3] bench 다시 재기(R1 표와 같은 열): 그림자 패스 값이 줄었는지, 경기장 그림자에 블록이 들어갔는지 research R1 아래에 적는다.

## Phase 2: `?perf` 표시 (FR-016, US3)

- [X] T007 [US3] 단위 테스트 먼저(`tests/client/perf-overlay.test.ts`): `?perf`일 때만, 프레임 간격 → p50·p95, 한 줄 문구. 모듈 없음으로 실패 확인.
- [X] T008 [US3] `room3d/perf.ts` + `Scene.tsx`의 `PerfProbe`: 최근 120프레임 p50·p95와 `renderer.info` 드로우·삼각형을 30프레임마다 화면 왼쪽 아래 한 줄에 쓴다(React 렌더 없음),
  i18n 키 `perf.line`, 저장·전송 없음. `scene-budget.spec`이 `?perf`로 들어가 줄이 보이는지 확인한다. 005 세션에 같은 표시를 쓰도록 알린다(R8).
  - 확인(2026-11-30, 컨테이너 Pixel 7 에뮬레이션): `프레임 p50 78ms · p95 111ms · 드로우 28 · 삼각형 19.0k`(본·그림자 패스 합). 머리 영역 버튼을 가려 왼쪽 아래로 옮겼다.
  - [ ] 미리보기에서 운영자 휴대폰으로 열어 값을 적는다(T061과 함께).

## Phase 3: 블록 — 인스턴싱, 내구 단계, 바뀐 칸만 (US1, FR-007~009)

- [X] T010 [P] [US1] 단위 테스트 먼저(`tests/client/map-blocks.test.ts`): `blockDelta`가 바뀐 칸만(놓기·부수기·내구 감소·종류 바뀜), `stageOf` 경계(돌 4·3·2·1 → 0~3, 흙 1 → 0),
  종류마다 지오메트리 삼각형 ≤ 30이고 정확히 1m 칸, 종류마다 모양이 다름, 아틀라스 칸이 겹치지 않고 ≤ 512², 같은 아틀라스가 매번 같음, 흙·돌 밝기 차이, 돌 단계마다 더 어두움,
  `updateBlocks`가 한 칸 변경에 인스턴스 하나만 쓰고 지운 칸에 마지막 인스턴스를 옮김. 모듈 없음으로 실패 확인(`updateBlocks`는 옮기는 줄을 지우면 실패하는 것도 확인).
- [X] T011 [US1] spec 표 "20명 블록 변경" 행에 한 칸 변경 업로드 1KB를 먼저 적고, `probe`에 `bufferData`·`bufferSubData` 바이트, 개발 훅 `block(cell, kind, hp)`(이 화면의 가게 상태만),
  `scene-budget.spec` 첫 테마 경기장에서 한 칸 변경 업로드 ≤ 1KB, 2,000칸에서 본 드로우 ≤ 종류 수 + 15 + 아바타, 더한 블록 하나당 삼각형 ≤ 30, 그림자 ≤ 본.
  - 실패 확인(main의 `Arena.tsx`): `one block change uploaded bytes 37768 > 1024`.
  - 같이 찾은 버그: `RoomStore.apply`가 `block`·`arena_reset`에서 구독자에게 알리지 않아, 블록 변경이 다음 이동 메시지가 올 때까지 화면에 늦게 보였다.
    `tests/client/room-store.test.ts`에 먼저 넣고(실패 확인) 고쳤다.
- [X] T012 [US1] `Arena.tsx` + `map/blocks.ts`의 `blockMeshes`·`updateBlocks`: 종류별 고정 용량(경기장 칸 수) `InstancedMesh`, 지운 칸에 마지막 인스턴스를 옮기고 쓴 칸만 `addUpdateRange`.
  충돌체는 칸 키 그대로(React가 바뀐 칸만 붙이고 뗀다).
  - 결과(2026-11-30, 컨테이너): 한 칸 변경 68바이트(행렬 64 + 칸 4). 2,000칸 본 드로우 11(블록 2), 본 삼각형 49.7k(블록 약 42.8k: 돌 20·흙 22삼각형).
- [X] T013 [US1] `map/blocks.ts`: 흙(넓게 깎고 가운데가 부푼 윗면, 알갱이·자갈)·돌(좁은 모따기, 줄눈 벽돌 무늬) 지오메트리, 시드 고정 아틀라스 256², `aTile` 인스턴스 속성으로 금 간 단계.
  `LOOKS.blocks`에 `shape`·`tile`·`stages`. 2D 옆 그림은 그대로 `color`를 읽는다. `CREDITS.md`에 런타임 생성 행.
- [X] T014 [US1] visual.spec에 블록 모음 기준 화면(종류 × 단계)과 흑백 변환 화면을 더한다(US1 시나리오 2·3, SC-001·SC-005 운영자 판정 자료).
  - `blocks-<phone|desktop>.png`·`blocks-grey-…png`: 첫 테마 경기장, 내 앞 6m 한 칸 위에 흙·돌 4단계 한 줄(개발 훅 `block`). 판정은 운영자, 기계 검사는 T010 단위 테스트.
  - 처음 쓴 화면은 줄이 화면 밖이었다(두 번째 `move`를 서버가 정정해 입구 칸에 남음). 내가 선 칸 기준으로 놓아 고쳤다. 흑백에서 흙은 더 어둡고 돌 단계는 금으로 갈린다(2026-12-02, 컨테이너).
- [ ] T015 [US3] 텍스처 증가 원인(R9): bench에서 19명 입장·퇴장만 반복해 텍스처 수가 돌아오는지 보고, 원인 쪽에서 고친다. 결과를 R1 아래에 적는다.

## Phase 4: 섬·하늘·배경 (US1 시나리오 1, FR-010·011)

- [ ] T020 [US1] `scene-budget.spec` 줄 먼저: 경기장 시점 섬·배경 드로우 ≤ 15·삼각형 ≤ 15k(블록·아바타 몫을 뺀 값). 섬이 없는 main에서는 통과하므로 대신
  `tests/client/map-island.test.ts`로 섬 지오메트리 삼각형·메시 수 상한과 섬이 경기장 판·넉아웃 높이·경기장 영역 안에 들어오지 않음(FR-010)을 먼저 쓰고 실패 확인.
- [ ] T021 [US1] `room3d/map/island.ts`(땅·바위·풀, 시드 고정, 충돌체 없음)와 `sky.ts`(정점 색 돔 하나). 테마 `look.arena`(카페 해 질 녘, 도서관 밤, 정원 낮).
- [ ] T022 [US1] visual.spec 경기장 시작 시점 기준 화면 3장(SC-001), `CREDITS.md` 행.
- [ ] T023 [US3] perf.spec에 경기장 입장 단계: 입구를 밟고 섬이 보이기까지 Fast 4G 3초. 프로덕션 빌드라 훅 없이 `probe`의 본 패스 드로우 변화로 본다.

## Phase 5: 조명 — 키·필·림 (FR-012·012a, SC-006)

- [ ] T030 [US1] `tests/core/themes.test.ts` 'themes differ in sun or ambient colour'를 SC-006 계산 검사로 바꾼다(R6, CIEDE2000 도우미는 Sharma 기준쌍으로 검증).
  지금 따뜻한 해·반구광에서 실패하는 테마와 값을 적는다.
- [ ] T031 [US1] `look`을 `key`·`fill`·`rim`·`point?`·`arena`로(data-model), 모든 사용처(Scene, 2D 배경, theme-previews) 같은 PR. 흰빛 가까운 값으로 T030 통과.
- [ ] T032 [US1] `Lights.tsx`: 림(그림자 없음, 프레임마다 카메라 반대쪽), 점광 ≤ 1. 단위 테스트로 조명 수(그림자 1, 점광 ≤ 1) 확인. bench 프레임이 기준선 +20% 안인지 적는다.
- [ ] T033 [US1] 개발 훅 `whiteLights(on)` + visual.spec 렌더 비교(SC-006: 색차·날린 픽셀·바닥 대비). 005 모델 전에는 지금 캐릭터로 잰 값을 적는다.

## Phase 6: 방 인테리어·가구 (US2) — 005 스타일 확정 뒤

- [ ] T040 [US2] `scripts/map/`: `bpy` 생성 스크립트 골격과 README(명령·005와 같은 고정 버전), 같은 명령이 같은 파일을 만드는지 해시로 확인(FR-003). 005와 팔레트·재질 규칙을 맞춘다.
- [ ] T041 [US2] 가구 12종 테스트 먼저: 새 GLB의 바닥 접점·경계 상자가 지금 충돌 상자와 맞음(FR-005, SC-004), 테마 assets 테스트 그대로. 그다음 모델.
- [ ] T042 [US2] 테마별 고정 인테리어(바닥재·벽·창·장식·조명 기구, 충돌체 없음, 경계·스폰·입구를 가리지 않음, FR-004). 테마 아틀라스 1장. 벽 너머 보기(US2 시나리오 3).
- [ ] T043 [US2] `scene-budget.spec`에 T004에서 남긴 방 시점 줄(그림자 ≤ 본 패스 등)을 켠다.
- [ ] T044 [US2] perf.spec: 맵 몫(`models/`)과 캐릭터 몫(`characters/`)을 나눠 1.5MB씩(FR-017), 테마 미리보기 다시 만들기(FR-006), Quaternius 가구 행 삭제.
- [ ] T046 [US1] 005 가이드가 나오면 블록·섬·하늘·조명의 색·재질·디테일 밀도를 가이드에 맞추고 기준 화면을 다시 찍는다(FR-002). 예산 검사는 그대로 통과해야 한다.
- [ ] T045 [US2] 운영자 판정: 방 기준 화면 3장(SC-001), 처음 보는 사람 3명 테마 맞히기(SC-005). 결과를 적는다.

## Phase 7: 그림자 줄무늬 (FR-013a) — 005 캐릭터 GLB가 들어온 뒤

- [ ] T050 [US1] 005 모델(`scripts/characters/generate.py`, 사용법은 `scripts/characters/README.md`)로 `SHADOW.bias`·`normalBias`를 맞추고 visual.spec 기준 화면(몸·가구 줄무늬, 발 그림자)으로 확인한다. 값과 화면을 PR에 남긴다.

## Phase 8: 마무리

- [ ] T060 [US3] bench 전체(20명 줄 포함)를 다시 재 R1 기준선과 나란히 적는다. 전체 본 패스 100·150k, 블록 변경 긴 작업 5%·프레임 +5ms.
- [ ] T061 [US3] 기준 기기(또는 운영자 휴대폰)에서 미리보기 `?perf`로 방·경기장 20명 1분 p95(33ms). 기기와 값을 적는다.
- [ ] T062 기존 E2E·perf.spec 통과(FR-018, SC-003), 2D 화면 그대로(Edge Cases).
