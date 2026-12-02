# Data Model: 자체 제작 캐릭터

## 모습 (Look)

기기 키에서 서버가 정하는 정수 8개(FR-010·012, research R4). 순서가 프로토콜 `look` 배열 순서다. 개수와 색은 `scripts/characters/style.json`(생성 스크립트와 같은 파일).

| 칸 | 값 범위(초기 수) | 가리키는 것 |
|---|---|---|
| 피부 | 0~5 | `palette.skin` |
| 머리 모양 | 0~4 | `hairStyles`(메시 `hair-N`) |
| 머리 색 | 0~6 | `palette.hair` |
| 윗옷 모양 | 0~2 | `topShapes`(구역 → 칸) |
| 윗옷 색 | 0~7 | `palette.top` |
| 아래옷 색 | 0~4 | `palette.bottom` |
| 장식 세트 | 0~3 | `palette.trim`(신발·밑창·장갑·보조) |
| 눈 색 | 0~3 | `palette.eye` |

계산은 `src/core/look.ts`의 `lookFor`(칸마다 다른 접두어로 `identity.ts`의 해시), 색은 `colorsOf(look)` → 정점 색 칸(`style.json` `slots`)마다 색.

## 부위 (Part)

`public/assets/characters/characters.glb`의 메시 `body`, `hair-0..4`(LOD1은 `…-lod1`). 모두 한 skin(뼈 21)에 붙고 화면이 몸과 그 사람의 머리를 한 메시로 합친다(research R3).
정점 색 R = 칸 번호 × `slotStep` / 255, G = 굽은 AO, B = 무늬 세기.

## 동작 (Clip)

`src/core/brawl/pose.ts`의 `CLIPS`가 이름 목록이고, `characters.glb`의 동작 이름과 같다(T011 테스트). `poseOf(입력, 지금, 조정표)` → `{clip, phase, t, blendMs}`.
`phase`: `windup`·`active`·`recover`(진행률 `t`를 조정표 길이로 정함), `once`(한 번), `loop`(반복). 맞는 동작은 `blendMs` 0(FR-015).

## 조정표 `TUNING`에 더하는 항목 (FR-014)

동작만 바꾸는 값이고 판정에 쓰지 않는다. 기술 길이(타격 정지·다시 쓰기·구르기 무적·모으기)는 004·006 항목을 그대로 읽는다.

| spec 이름 | 키 | 초기값 |
|---|---|---|
| 동작 전환 섞는 시간(FR-015, 맞는 동작은 0) | `pose.blendMs` | 100 |
| 날아가기로 보는 넉백 세기(FR-013 움찔·날아가기) | `pose.flyFrom` | 20(카메라 흔들림의 강한 타격과 같음) |
| 점프 뛰기·착지(FR-013) | `pose.jumpUpMs`, `pose.landMs` | 100, 150 |
| 공중 점프·복귀기 동작 길이(FR-013 "한 번") | `pose.airJumpMs` | 400 |
| 방어 시작(FR-013) | `pose.guardInMs` | 80 |
| 벽·바닥 튕김 순간(FR-013, FR-016) | `pose.bounceMs` | 100 |
| 벽 낙법, 다시 서기, 블록 놓기(FR-013) | `pose.techMs`, `pose.getUpMs`, `pose.placeMs` | 300, 400, 250 |
| 놓기 메시지를 잃은 모으기를 더 보여 주는 시간 | `pose.chargeLostMs` | 1000 |

## 성능 예산 (Budget)

`scripts/characters/budget.json`(FR-020~024). `scripts/characters/check.mjs`가 CI에서 `characters.glb`를 잰다.
