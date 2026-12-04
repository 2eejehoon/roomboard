# Tasks: 자체 제작 캐릭터

**Input**: `specs/005-own-characters/` (spec.md, plan.md, research.md R1~R6, style-guide.md)

**Tests**: 헌법 III에 따라 각 단위의 테스트(또는 측정 스크립트)를 먼저 쓰고 실패를 확인한 뒤 구현한다. 실패 확인 결과를 항목 끝에 적는다.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 다른 파일, 끝나지 않은 작업에 기대지 않음 → 병렬 가능
- **[Story]**: US1(방에서 보이는 캐릭터), US2(기술 동작), US3(휴대폰 성능·LOD), US4(2D 얼굴 아이콘)

## 모든 작업에 걸리는 규칙

- 운영자가 정한 것: 유료 도구·생성 AI·외부 에셋 팩 금지. 대표 캐릭터 v2의 스타일·품질 유지(목표 "다듬어진 스타일라이즈드 격투 게임"). 값은 `style-guide.md`, 어긋나면 스크립트를 고친다.
- 생성 도구 고정: `bpy==5.2.5`, `scikit-image==0.25.2`(`python3 -m venv` 가상환경에 pip), `@gltf-transform/cli@4.5.1`. 생성 결과 GLB·PNG는 저장소에 넣고 `CREDITS.md`에 스크립트·명령을 적는다.
- 판정·조정표 수치는 바꾸지 않는다(spec 범위 밖). 동작 길이는 조정표에서 읽는다(FR-014). 예산 숫자는 `scripts/characters/budget.json` 한 곳.
- 한 단위 = 한 PR(`claude/005-...` 브랜치). PR마다 `subscribe_pr_activity` + auto-merge(SQUASH). 구현 뒤 `/ponytail:ponytail-review`로 과잉 구현을 걷어낸다.
- 시각 확인: 개발 서버 + 다른 참가자를 2D 화면으로 여러 명 넣고 테스트 훅 `move`로 배치 → Playwright로 데스크톱·휴대폰 3D 화면. 휴대폰을 찍을 때는 데스크톱 참가자를 먼저 빼서 같은 자리에 겹치지 않게 한다.
- 맵(007) 세션과 맞출 것: 실기기 프레임은 007의 `?perf`(`src/client/room/room3d/perf.ts`와 Scene의 `PerfProbe`)를 같이 쓴다. 새 캐릭터를 넣는 PR에서 `tests/e2e/scene-budget.spec.ts`의 `AVATAR_DRAWS`를 1로.
  대표 캐릭터 GLB가 main에 들어오면 007 세션에 알린다(그림자 bias 조정용).

---

## Phase 1: Setup — tasks와 스펙 정리 (이 PR)

- [X] T001 `specs/005-own-characters/tasks.md` 작성. spec FR-013 표의 "잽 4타"를 지운다: 006 FR-005에서 4타째는 분기 마무리만 있다(분기 마무리 3종 행이 그 동작).

## Phase 2: Foundational — 예산 검사, 부위·팔레트 생성, 모습·동작 선택 (모든 이야기의 전제)

**⚠️ 이 Phase가 끝나야 US1~US4를 시작한다.**

- [X] T002 [P] `scripts/characters/budget.json`(FR-020~024 값: 합계 1.0MB, 한 사람 0.55MB, LOD0 10,000·LOD1 2,500 삼각형, 텍스처 0장 또는 64×64·8KB 1장, 뼈 24, 재질 1)과
  `scripts/characters/check.mjs`(GLB의 JSON 조각을 직접 읽어(새 의존성 없음) 부위 조합마다 삼각형·재질·뼈·텍스처·바이트를 재고, 넘으면 `<파일> <항목> <값> > <상한>`으로 실패). 측정 기준은 plan "성능 측정" 표.
  `tests/scripts/character-budget.test.ts` 먼저: 예산 표의 숫자가 spec FR-020~024 본문에 있다(007 표 일치 테스트와 같은 방식), 작은 가짜 GLB로 넘는 항목만 실패한다.
  지금 Quaternius 8개로 돌려 실패를 확인하고(재질 6~7 > 1 예상, research R2) 값을 여기 적는다. CI 연결은 새 파일이 들어오는 T004에서.
  부위는 런타임에 한 메시로 합치므로(`mergeGeometries`) 부위마다 몸과 같은 속성·모양 키 수·뼈 이름 목록인지도 본다.
  - 실패 확인: 모듈 없음 → 작성 뒤 통과, `lod0`을 10001로 바꾸면 표 일치 테스트가 실패. 기준값(2026-12-01): char-01~07 `materials 6 > 1`, char-08 `materials 7 > 1`.
    대표 캐릭터 v2(지금 generate.py, meshopt 뒤)는 통과: 삼각형 9,184, 재질 1, 뼈 21, 모양 키 1, 0.28MB. 생성은 이 컨테이너(Python 3.13.18)에서 약 1분.
- [X] T003 [P] `scripts/characters/style.json`: style-guide.md의 비율·팔레트(칸마다 색 목록, 장식 세트 4묶음, 고정색)를 옮긴다. `tests/scripts/character-style.test.ts`: style.json의 모든 색이 style-guide.md 표에 있고 칸별 개수가 FR-010 초기 수(피부 6, 머리 7, 윗옷 8, 아래옷 5, 장식 4, 눈 4)와 같다. 실패 확인.
  - 실패 확인: 처음 쓴 행 찾기가 "머리 높이" 행을 잡아 실패 → 칸 이름을 `|`·`(`·`/`까지 맞춰 통과.
- [X] T004 `scripts/characters/generate.py`를 부위·팔레트 분리로 바꾼다(research R3):
  - 정점 색 R = 칸 번호(피부·머리·윗옷·보조·아래옷·장갑·신발·밑창·눈·흰자·동공·속눈썹·입 … 를 `style.json` 순서로, /255), G = 굽은 AO, B = 무늬 세기(머리 광택 띠·볼 터치). 색은 칠하지 않는다.
  - 출력: `public/assets/characters/characters.glb` 하나에 메시 `body`(몸 + 눈·입·눈썹, 깜빡임 모양 키), `hair-0..4`(머리 모양 5, 크라운 스파이크는 모든 모양에 남김)와 동작. 모든 메시가 한 skin(21개 뼈).
    파일을 나누지 않는 이유는 research R3(meshopt 양자화가 파일마다 skin에 구워짐).
  - 윗옷 모양 3(긴소매 지퍼 재킷 / 반소매 / 민소매)은 파일이 아니라 몸의 **구역** 번호 → 칸 매핑이다. 몸 하나를 위팔 위·위팔 아래·아래팔·몸통 앞 가운데(지퍼) 등 구역으로 잘라(bisect) 두고,
    모습의 윗옷 모양이 구역마다 윗옷·보조·피부 칸 중 무엇을 쓸지 uniform으로 정한다. 몸 파일이 하나라 FR-020 합계를 지킨다.
    옷 4mm 부풀림은 모든 모양에서 옷인 구역(몸통·반바지·장갑)에만 남긴다. 이 결정과 이유를 research R3에 적는다(spec FR-010 "윗옷 모양"의 뜻도 같이).
  - 정점 색 R은 칸·구역 번호를 `k·17/255`처럼 띄워 넣는다(meshopt가 COLOR_0을 양자화해도 격자에 남게, 셰이더는 반올림). 경계에서 정점을 갈라 한 삼각형은 한 칸만 갖는다.
    meshopt 뒤 `.glb`에서 R을 읽어 격자에 있는지 확인한다.
  - 합치기 조건: 머리 부위도 몸과 같은 속성(`COLOR_0`·`JOINTS_0`·`WEIGHTS_0`·`NORMAL`), 0인 `Blink` 모양 키, 같은 뼈 순서를 갖는다(T002 `check.mjs`가 본다).
  - 머리 모양·윗옷 모양 수·이름과 칸·구역 순서는 style.json에서 읽는다. 명령 하나(`generate.py --all <outdir>`)로 전부 만들고 끝에 meshopt를 건다(README 갱신).
  - Python 자체 검사(`generate.py` 끝 `assert`): 몸 + 가장 큰 머리 삼각형 ≤ 10,000, 뼈 21, 칸 번호가 style.json 범위 안.
  - 확인: T002 `check.mjs`가 새 파일에서 통과. 대표 캐릭터 v2 색을 uniform으로 다시 칠해 v2 스크린샷과 나란히 찍어 차이가 없는지 본다(AO·볼·광택 띠).
  - 결과(2026-12-01): `characters.glb` 0.149MB(몸 8,100 + 머리 1,400씩, 동작 7, 뼈 21, 재질 0·모양 키 1). 몸 정점 13,464 → 약 4,800, meshopt 뒤 R 오차 0. 생성 약 5분.
    - 부위를 파일마다 나눴더니 meshopt 양자화가 파일마다 skin에 구워져 머리카락이 6cm 내려앉음 → 한 파일·scene 양자화로 바꿈(판례 2026-12-01-character-parts-one-file).
    - 동작을 모든 채널 강제 샘플링으로 내보내면 JSON이 88KB(동작 7개) → 키를 넣은 채널만 내보내 29KB.
    - v2와 같은 색으로 나란히 찍어 같음을 확인. 목둘레 어깨 쪽 들쭉날쭉한 피부 조각(v2에도 있음)은 목둘레 옆 평면·진동 평면으로 잘라 곧게 고침. 밝은 옷의 AO 줄무늬는 이웃 평균 두 번으로 줄임.
    - 미리보기는 PR 5의 셰이더(`characterMaterial`) 초안으로 찍었다. 운영자 판정은 T010 기준 화면에서 받는다.
- [X] T005 [P] `src/core/look.ts` + `tests/core/look.test.ts` 먼저(R4, FR-010·011): `lookFor(deviceKey) → Look`(피부·머리 모양·머리 색·윗옷 모양·윗옷 색·아래옷 색·장식 세트·눈 색, 8개 정수).
  `identity.ts`의 해시를 부위마다 다른 접두어로. 칸별 개수는 `src/core/looks-table.ts`(style.json에서 오는 수, 테스트가 style.json과 같은지 본다). 테스트: 같은 키 → 같은 모습, 각 칸 범위, 10만 개 키로 칸별 분포가 고르다(카이제곱),
  FR-011 확률(20명 전부 같음 ≤ 1%, 5명 머리 모양·머리 색·윗옷 색 같음 ≤ 5%)을 조합 수에서 계산해 확인. 실패 확인.
- [X] T006 [P] `src/core/brawl/pose.ts` + `tests/core/brawl/pose.test.ts` 먼저(FR-013~016, R6): `poseOf(input, now, tuning) → { clip, phase: 'windup'|'active'|'recover'|'loop', t, blendMs }`.
  input = 이동 `a`, 공중 여부, 마지막 `swing`(k·move·step·at·hitstopMs·readyAt), 내가 맞은 정보(stun 끝·launch cause·at), `landed.end`, 넉아웃·다시 서기 시각, stance(guard·roll·charge 시작 시각).
  테스트: 잽 1·2·3타 → 0프레임째 active, 타격 정지 동안 active 유지, readyAt까지 recover(진행률 = 경과/길이). 강펀치 모으기 비율 = windup 진행률. FR-015 우선순위 표 전부(넉아웃 > 날아가기 > 움찔 > 낙법 > 구르기 > 공격 > 방어 > 점프 > 이동),
  맞는 동작은 blendMs 0, 나머지 100. `launch.cause` 매핑(FR-016: hit·dash 날아가기, wall 벽 튕김, air·chase 공중 점프, recover 복귀기, bounce 바닥 튕김, block 유지). 다시 서기 400ms. 조정표 값을 바꾸면 길이가 따라 바뀜. 실패 확인.
  `Clip` 이름 목록은 이 파일의 `CLIPS` 상수 하나(타입이 여기서 나온다), generate.py가 만드는 동작 이름과 같아야 한다(T011의 테스트).
  - 결과(2026-12-02): `lookFor`·`colorsOf`(모습 → 정점 색 칸마다 색, 윗옷 모양의 구역 포함)는 `style.json`을 import해 생성 스크립트와 한 원천. 칸 수는 style.json에서 바로 읽어 `looks-table.ts`는 만들지 않았다.
    FR-011 확률(조합 403,200): 20명 전부 같음 약 0.05%, 5명 머리·머리 색·윗옷 색 약 3.5%.
  - `poseOf` 입력은 `a`·`aAt`(이동 상태와 시작 시각), `air`, `landAt`(내 점프 착지), `swing`, `hit`(맞은 순간), `launch`(서버 `Launch`의 t·cause·s, block 원인 제외), `landed`, `ko`, `stance`, `place`.
    `launch.cause` `wall`은 벽 튕김 클립이 없어(PR #123 리뷰) 바닥 튕김과 같은 `Bounce` 0.1초 뒤 `Fly`로 정하고 spec FR-013·016에 적었다. 넉백이 `pose.flyFrom`(20)보다 약하면 날지 않고 움찔만.
    동작 길이 상수는 `src/core/brawl` 숫자 금지 규칙대로 조정표 `pose.*`에 두고 `data-model.md`(이 PR에서 먼저 씀)의 "조정표"에 행을 더했다(`tuning.test.ts`가 005 표도 읽는다).
    옆걸음(`Sidestep`)은 006이 이동 상태로 아직 보내지 않아 고르지 않는다(Edge Case: 006 미구현 동작은 쓰이지 않음).

**Checkpoint**: 부위 GLB와 예산 검사, 모습·동작 선택 순수 함수가 준비됨. 화면은 아직 옛 캐릭터.

---

## Phase 3: User Story 1 — 방에 들어가면 우리만의 캐릭터가 보인다 (P1) 🎯 MVP

**Goal**: 모든 아바타가 부위 조합 + 팔레트 uniform의 새 캐릭터(그리기 1번)로, 이동 동작과 함께 보인다. 옛 캐릭터는 지운다.

**Independent Test**: 5명 카페 방 기준 화면(데스크톱·휴대폰), `check.mjs` CI 통과, scene-budget의 아바타 그리기 1.

- [X] T007 [US1] 프로토콜 v4(R4·R5): `src/core/protocol.ts` `PROTOCOL_VERSION` 3 → 4, identity의 `avatarId: string`을 `look: z.array(z.int().min(0)).length(8)`로, 서버 → 클라이언트 `stance {peerId, s: 'guard'|'guard_off'|'roll'|'charge', at}` 추가.
  `src/core/room-session.ts`는 `lookFor`로 정한다. `src/core/brawl/brawl-session.ts`는 `guard`(켜기·끄기 바뀔 때만)·`roll`(받아들였을 때)·`hold smash`(모으기 시작)마다 같은 채널 경기장 참가자에게 `stance`를 한 번 보낸다(입력 제한 안).
  `specs/005-own-characters/contracts/websocket.md`(v4: 바뀐 필드와 메시지만) 작성(`data-model.md`는 T006에서 씀).
  테스트 먼저: `tests/core/room-session.test.ts`(welcome·peer_joined에 look, 같은 키 같은 look), `tests/core/brawl/brawl-session.test.ts`(stance 세 경우, 경기장 밖·다른 채널은 안 받음, 같은 guard 반복은 한 번). 실패 확인. 옛 v3 클라이언트는 `unsupported_version`.
  PR 본문에 "look·stance는 개인정보 아님(기기 키에서 계산한 모습 번호·경기장 입력 상태)"을 적는다(헌법 II).
- [X] T008 [US1] `src/client/room/room3d/Character.tsx`(RemoteAvatar의 `Avatar`를 대체): `characters.glb`의 `body` + `hair-N` 메시를 `mergeGeometries`로 한 메시(같은 skeleton, 인스턴스마다 `SkeletonUtils.clone`), `MeshStandardMaterial` 하나에 `onBeforeCompile`로
  정점 색 R → 칸·구역 번호 → (윗옷 모양의 구역 매핑) → `uniform vec3 palette[N]`, G → 따뜻한 AO(style-guide: k = 0.5 + 0.5·ao^0.8, 초록 k^1.2·파랑 k^1.3), B → 무늬 세기, 눈은 AO 없음. 거칠기 0.6·금속 0.
  같은 모습 조합의 merged 지오메트리는 캐시해서 나눠 쓴다. 동작은 `characters.glb`에서 이동 4개(Idle·Walk·Run·Jump)와 경기장 Stance만 먼저 연결(나머지는 US2). 그림자 받기·드리우기(`shadowed`).
  파일을 못 받으면 3D 방은 이름표만 보이고 계속 쓸 수 있다(Edge Case, `Character` 안의 작은 오류 경계, E2E `us2-fallback` "005"). 파일이 하나라 FR-025의 "내 것 먼저"는 방 모델보다 먼저 받는 것으로 지킨다(`useGLTF.preload`).
- [X] T009 [US1] FR-042 삭제: `public/assets/characters/char-0*.glb` 8개, `CREDITS.md`의 그 행, `scripts/fetch-assets.sh`·`scripts/assets.sha256`의 캐릭터 줄, `identity.ts`의 `AVATAR_IDS`·`AVATAR_SKINS`·`avatarFor`, `paintSkin`, `AVATAR_SCALE`(새 캐릭터는 UNITS로 맞춘 크기), 클라이언트 상태의 `avatarId`(→ `look`). `CREDITS.md`에 새 파일 행(스크립트·명령).
  `tests/e2e/scene-budget.spec.ts`의 `AVATAR_DRAWS`를 1로(주석도 "새 캐릭터 1번"으로).
  E2E·단위 테스트에서 `avatarId`를 쓰는 곳을 `look`으로. `npm run typecheck`·`lint`·`test`·E2E 전부 통과.
- [ ] T010 [US1] 시각 확인과 기준 화면: 개발 서버, 2D 참가자 4명 + 3D 1명을 테마 3개 방에 넣고 `move` 훅으로 배치해 데스크톱·휴대폰 3D를 찍는다. `tests/e2e/visual.spec.ts`에 5명 첫 화면 기준 화면(FR-040 첫 줄, 003 FR-013 방식으로 `test-results/visual/`).
  얼굴 밝기(003 SC-002)·옷 색 구분을 확인해 적는다. 머지 뒤 007 세션(지금 `session_01UR8JdGpm5XV4GfSnneQQcw`)에 "새 캐릭터가 화면에 붙음, AVATAR_DRAWS=1"을 알린다. GLB가 main에 들어온 것(PR #128)은 2026-12-02에 알렸다.

- 결과(2026-12-02, T007~T009): 프로토콜 v4(`look` 8칸, `stance`), `contracts/websocket.md`, 001·004 예시 `"v": 4`·`look`. `holdSmash`가 받아들였는지 돌려준다(모으기 stance용).
  `Character.tsx`: 몸 + 그 사람의 머리를 `mergeGeometries`로 합친 SkinnedMesh 하나(머리 모양마다 지오메트리 공유), 재질은 사람마다 하나(셰이더 프로그램은 three가 공유).
  이동 클립은 지금 파일의 Idle·Walk·Run·Jump(나머지는 US2). Quaternius 8개·CREDITS 행·`fetch-assets.sh`·`assets.sha256`의 캐릭터 줄·`AVATAR_SKINS`·`avatarFor`·`paintSkin` 삭제.
  로컬 E2E: `scene-budget`(모바일, AVATAR_DRAWS 1) 통과, `visual` SC-002 머리 밝기/화면 카페 161/163, 도서관 122/120, 정원 182/189(데스크톱), `us1-move` 통과.
  T010: `visual.spec.ts` `room3d-five`(2D 4명 + 3D 1명, 카페). 시각 확인 스크립트로 데스크톱·휴대폰을 찍어 다섯 모습이 구별됨을 봄. 이동 직후 `move`는 서버 속도 검사에 걸려 4초 기다린 뒤 배치한다.
**Checkpoint**: 방에서 새 캐릭터가 걷고 뛴다. 경기장 기술은 아직 Stance·Jab·Hurt 정도.

---

## Phase 4: User Story 2 — 기술마다 몸이 그 기술을 한다 (P1)

**Goal**: FR-013 표의 모든 동작(약 43개, 지금 7개 → 나머지 약 36개)과 pose.ts 선택을 화면에 연결.

**Independent Test**: 테스트 훅으로 기술마다 동작 이름·단계를 읽고, 기술 7종 활성 자세 기준 화면을 운영자가 판정(SC-006).

- [X] T011 [US2] `generate.py` 동작 추가(style-guide "동작 느낌": 몸통 비틀기 + 반대 손 가드, 첫 프레임이 활성). 이름은 pose.ts `CLIPS`와 같게:
  `pose.ts` `CLIPS` 43개 중 v2에 없는 것: 이동 Crouch·JumpUp·Air·Land·AirJump·Recover / 004 공격 Jab1·Jab2·Jab3(3타가 가장 큼, v2 Jab은 Jab1로)·SmashCharge·Smash·Throw / 방어 Guard·CrouchGuard·Roll·Sidestep /
  맞기 HurtLight·HurtHeavy(v2 Hurt)·AirHurt·Fly·Bounce·Tech·KO·GetUp / 건설 Place / 006 LowKick·AirJab·Push·Rise·LowSweep·Launcher·Sweep·AirSmash·AirLauncher·Spike·Dash·Quake·GuardPush·Burst. v2의 Jump는 JumpUp·Air·Land로 나눈다.
  공격 클립은 active 키 → recover 키 두 구간만(길이는 런타임에 늘림), 키를 넣은 채널만 내보내 `characters.glb` 전체 ≤ 0.55MB(FR-020). `tests/scripts/character-clips.test.ts`: `characters.glb`의 동작 이름 집합 = `CLIPS`. 실패 확인.
  기술마다 활성 자세를 한 장씩 찍어 보고 품질을 맞춘다(관절 꺾임·손 관통 없음).
  - 결과(2026-12-04): 동작 43개(`CLIPS`와 같음), `characters.glb` 0.334MB(예산 0.55MB). 공격은 `attack()`(1프레임 활성 → 짧은 후속 → 경기장 자세), 조정표가 진행을 정하는 것은 `windup()`·`once()`.
    - 내보내기가 클립 안에서 일정한 채널을 지워서, 그 뼈가 three에서 다른 클립의 자세에 남았다(앉기·경기장 자세의 다리가 곧음. main의 v2 파일도 그랬다).
      `keep_anim_armature`로 모든 채널을 남긴 뒤 회전과 골반 이동 외 채널을 JSON에서 지우고 `gltf-transform prune` → meshopt(0.61MB → 0.33MB).
      `tests/scripts/character-clips.test.ts`가 클립 이름 = `CLIPS`, 모든 클립이 21개 뼈를 다 돌리는지 본다(지금 main 파일에서 실패를 확인).
    - 활성 자세를 미리보기로 찍어 봄: 잽 1·2·3·강펀치·던지기·낮은 발차기·밀기·구르기·움찔·날아가기(뒤로 한 바퀴)는 읽힌다. 강펀치 모으기는 당기는 느낌이 약해 T014 기준 화면에서 운영자에게 같이 보인다.
- [X] T012 [US2] `src/client/brawl/store.ts`: `stance` 메시지를 받아 참가자별 자세 시각을 둔다.
  서버는 다시 서기·경기장 초기화·다시 들어오기(`newFighter`)와 넉아웃 중 입력 무시로 `guard_off` 없이 방어를 끈다(PR #132 리뷰): store는 `respawned`·`arena_reset`·경기장을 나갈 때 그 사람의 stance를 지우고,
  `poseOf`는 마지막 넉아웃보다 오래된 stance를 무시한다. `contracts/websocket.md` `stance`에도 적는다. 둘 다 테스트 먼저. 마지막 `swing`·맞음·`landed.end`·넉아웃·다시 서기를 참가자별로 pose 입력으로 모은다. `tests/client/brawl-store.test.ts`에 더함 먼저. 실패 확인.
  - 결과(2026-12-04): `FighterView.acts`(swing·hit·launch·landed·ko·stance, `PoseInput`의 그 부분). launch는 서버 `Launch`의 t·cause·s, `block` 재계산은 원인을 바꾸지 않는다.
    다시 서기는 넉아웃만 남기고(일어나기 동작), `arena_reset`은 stance를 지운다. 경기장 밖 stance와 넉아웃보다 오래된 stance는 `poseOf`가 무시한다. 테스트 먼저(4개 실패 확인).
- [ ] T013 [US2] `Character.tsx`: 매 프레임 `poseOf` → 클립 바꾸기(blendMs, 맞는 동작은 바로), 공격·기술은 `action.time = 단계 진행률 × 구간 길이`로 직접 놓아 조정표 길이를 따른다(믹서 시간에 맡기지 않음). 공중 반복·날아가기 반복.
  내 아바타와 다른 참가자 모두 같은 경로. 개발 빌드 테스트 훅에 참가자별 `{clip, phase}`를 더한다(헌법 IV, `installTestHooks`).
- [ ] T014 [US2] `tests/e2e/us2-character-moves.spec.ts`(브라우저 2개, 3D): 잽 1·2·3타, 강펀치 모으기·놓기, 던지기, 방어, 구르기, 맞기(움찔·날아가기)마다 양쪽 화면 훅에서 같은 `{clip, phase}`. 실패 확인 뒤 통과.
  `visual.spec.ts`에 기술 7종 활성 자세 기준 화면(FR-040 둘째 줄).

**Checkpoint**: 경기장 기술마다 몸이 따라온다. 006 미구현 기술의 클립은 쓰이지 않을 뿐 있다(Edge Case).

---

## Phase 5: User Story 3 — 휴대폰에서도 가볍게 돈다 (P1)

**Goal**: LOD와 먼 거리 갱신 줄이기, 20명 장면 측정을 CI에.

**Independent Test**: `characters-perf.spec.ts`가 그리기·삼각형·갱신 시간·LOD 단계를 확인. 미리보기에서 `?perf`로 실기기 프레임.

- [ ] T015 [US3] `generate.py`: LOD1 부위(같은 파일의 메시 `body-lod1`, `hair-N-lod1`; Decimate로 합계 ≤ 2,500, 칸 번호는 가장 가까운 LOD0 정점에서 옮겨 실루엣·주 색 유지, 눈은 칠한 면으로 단순화). `check.mjs`에 LOD1 조합 검사 추가.
- [ ] T016 [US3] `src/client/room/room3d/lod.ts` + `tests/client/character-lod.test.ts` 먼저: `lodOf(distance, visibleCount, lowSpec) → { level: 0|1, updateHz: 60|15 }`(12m·25m, 12명 넘고 저사양이면 8m, FR-027). 실패 확인.
  `Character.tsx`가 거리마다 LOD 메시를 바꾸고(같은 skeleton), 25m 밖은 믹서를 1/15초마다 갱신. 저사양 판단은 004의 굵은 포인터(`pointer: coarse`).
- [ ] T017 [US3] `tests/e2e/characters-perf.spec.ts`(모바일 프로젝트): 20명 방(브라우저 1개 + 2D 가짜 참가자 19, 테스트 훅 `move`로 배치)에서 `renderer.info` 캐릭터 그리기 ≤ 20, 장면 ≤ 150, 삼각형 합 ≤ budget, CDP CPU 4배에서 10초 동안 캐릭터 갱신 p95 ≤ 4ms,
  훅으로 거리를 바꿔 LOD 단계·갱신 주기. `perf.spec.ts`에 20명 방 첫 로드(Fast 4G 10초, FR-025). 실패 확인 뒤 통과. CI 15분 상한을 넘으면 007 R7처럼 E2E를 나눈다.
- [ ] T018 [US3] 007 `?perf`(`room3d/perf.ts`·Scene `PerfProbe`, 007 T008)에 캐릭터 갱신 ms 한 줄만 더한다(따로 만들지 않음). 
  미리보기 배포를 운영자 휴대폰(또는 저사양 기준기기)으로 열어 20명 장면 평균·1% 낮은 fps를 적는다(SC-005, 실기기가 없으면 그 사실을 적는다).

---

## Phase 6: User Story 4 — 2D 화면에서도 누가 누구인지 보인다 (P2)

**Goal**: 2D 참가자 목록의 얼굴 아이콘·대체 텍스트, 옆 그림 점 색.

**Independent Test**: a11y E2E 통과, 참가자마다 아이콘 대체 텍스트, 같은 참가자의 3D 윗옷 색 = 2D 점 색.

- [ ] T019 [US4] `generate.py --icons`: 머리 모양 5개마다 정면 얼굴 아이콘을 렌더(48×48 PNG, 칸 번호를 R 채널에 그대로, Workbench 평면 셰이딩)해 `public/assets/characters/icons/hair-N.png`. 합계 ≤ 30KB(FR-032), `check.mjs`가 크기를 본다.
- [ ] T020 [US4] `src/client/room/room2d/FaceIcon.tsx` + `tests/client/face-icon.test.ts` 먼저: 아이콘 PNG를 canvas에서 칸 번호 → 그 모습의 팔레트 색으로 칠해 data URL(모습마다 캐시). 대체 텍스트 `t('look.alt', {hair, top})`, 색 이름 i18n 키(`look.color.*`, FR-041).
  2D 참가자 목록에 넣고, `ArenaSide.tsx`의 참가자 점을 윗옷 색으로(FR-031, % 숫자 색은 그대로). 2D는 GLB를 받지 않는다(FR-032: 네트워크 기록으로 E2E 확인). 실패 확인 뒤 통과. a11y E2E 통과.

---

## Phase 7: Polish & Cross-Cutting

- [ ] T021 FR-040 나머지: `visual.spec.ts`에 테마 3개 × 5명 방 첫 화면, 20명 장면을 더해 PR마다 결과물로. 운영자에게 기준 화면을 보여 SC-001·002·006 판정을 받아 여기 적는다.
- [ ] T022 FR-005 다시 만들기 검사: `.github/workflows/characters.yml`(`scripts/characters/**` 바뀐 PR에서만): venv + 고정 버전 설치 → `generate.py --all` → `check.mjs --compare public/assets/characters`(정점·삼각형·뼈·동작 수가 같은지). 머지 뒤 한 번 돌려 결과를 적는다(저장소 CLAUDE.md).
- [ ] T023 `specs/005-own-characters/quickstart.md`(다시 만들기·시각 확인 순서), `scripts/characters/README.md` 갱신, 판례(부위 분리·프로토콜 v4 등 구현 중 바뀐 결정), `npm run check:docs`. `/ponytail:ponytail-review`.

---

## Dependencies & Execution Order

- Phase 1 → Phase 2(T002·T003·T005·T006 병렬, T004는 T003 뒤) → US1(T007 → T008 → T009 → T010) → US2·US3·US4.
- US2는 T011(클립) → T012 → T013 → T014. US3의 T015·T016은 US2와 병렬, T017은 T013 뒤(갱신 시간에 기술 동작 포함). US4는 US1 뒤 언제든.
- 외부: T018은 007 T008(`?perf`, main에 있음)을 쓴다. T010 머지가 007 Phase 7(그림자 bias)의 시작 조건이다.

## PR 나누기 (작게)

| PR | 작업 |
|---|---|
| 1 | T001 (이 문서) |
| 2 | T002·T003 예산 검사·style.json |
| 3 | T004 생성 스크립트 부위·팔레트 분리 + 생성 파일(아직 안 씀) |
| 4 | T005·T006 모습·동작 선택 순수 함수 |
| 5 | T007~T010 프로토콜 v4 + 새 캐릭터 화면 + 옛 캐릭터 삭제 (MVP) |
| 6 | T011~T014 나머지 동작과 연결 |
| 7 | T015~T018 LOD·성능 측정 |
| 8 | T019·T020 2D 얼굴 아이콘 |
| 9 | T021~T023 기준 화면·다시 만들기 검사·문서 |

## Implementation Strategy

- MVP는 PR 5(US1): 방에서 새 캐릭터가 이동 동작으로 보이고 옛 캐릭터가 사라진다. 여기서 운영자에게 첫 기준 화면을 보인다.
- 그 뒤 US2(손맛)를 먼저, US3(성능)·US4(2D)는 병렬로.
