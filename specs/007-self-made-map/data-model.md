# Data Model: 자체 제작 맵

새 저장 데이터·프로토콜·방 데이터 형식은 없다(FR-019). 바뀌는 것은 코드 상수 세 곳과 예산 숫자 한 곳이다. 개인정보 없음.

## 모습 목록 `LOOKS` (`src/client/brawl/looks.ts`, 004 FR-030a)

| 키 | 뜻 | 비고 |
|---|---|---|
| `blocks.<kind>.color` | 종류의 대표 색 | 2D 옆 그림이 읽는다(그대로) |
| `blocks.<kind>.shape` | `'round'`(흙: 부푼 윗면) 또는 `'chamfer'`(돌: 각진 모따기) | 지오메트리 하나당 ≤ 30삼각형(R3) |
| `blocks.<kind>.tile` | 아틀라스 첫 칸 번호 | 단계 i는 `tile + i` |
| `blocks.<kind>.stages` | 내구 단계 모습 수(흙 1, 돌 4) | `stageOf(hp, TUNING.block.hp[kind], stages)` = 0(멀쩡)…stages−1(마지막 금) |
| `island` | 섬 풀·흙·바위 색, 시드 | 충돌체 없음(FR-010). 테두리 너비는 `SHADOW.margin`, 구덩이 바닥은 `koY`(판례 2026-12-02-island-pit) |
| `atlas` | 칸 크기(px), 한 줄 칸 수 | 전체 ≤ 512²(R3) |

새 블록 종류(006)는 `blocks`에 한 줄과 아틀라스 칸을 더한다. 드로우콜은 종류마다 1(패스마다).

## 테마 모습 `look` (`src/core/themes.ts`, 001·003)

판정 필드(`bounds`, `spawn`, `arenaEntrance`, `defaultObjects`, `zones`)는 그대로다.

| 필드 | 뜻 |
|---|---|
| `floor`, `wall`(실내), `sky`, `fog`(실외) | 분위기 색(그대로) |
| `key` `{ color, intensity, direction }` | 해. 그림자를 드리우는 유일한 조명. 색은 흰빛 가까이(FR-012a) |
| `fill` `{ sky, ground, intensity }` | 반구광 |
| `rim` `{ color, intensity }` | 그림자 없는 방향광, 카메라 반대쪽(R5) |
| (점광) | FR-012는 0~1개를 허락하지만 쓰는 테마가 없어 타입에 두지 않는다. 쓰게 되면 `point`를 더한다(판례 2026-12-04-sc006-check) |
| `arena` `{ sky, horizon }` | 경기장 하늘(머리 위)·지평선 색(카페 해 질 녘, 도서관 밤, 정원 낮, FR-011). 내가 경기장에 있을 때만 쓴다 |

옛 `sun`·`ambient`는 `key`·`fill`로 이름을 바꾸고 모든 사용처를 같은 PR에서 고친다.

## 그림자 `SHADOW` (`src/client/room/room3d/lights.ts`, FR-013a)

`mapSize` `{ touch: 1024, pointer: 2048 }`, `bias`, `normalBias`, `margin`(덮는 범위 여백 m). 덮는 범위는 지금 있는 곳(방 경계 또는 경기장 + 섬)으로 계산한다(R4).
bias 값은 005 캐릭터 모델로 다시 맞춘다.

## 예산 `BUDGET` (`tests/bench/perf-scene/budget.ts`, R7)

항목마다 `{ row, ... }`: `row`는 spec "성능 예산" 표의 항목 이름이고, 숫자는 그 행에 쓰여 있다(단위 테스트가 확인).
PR 검사가 읽는 것: 방 시점 드로우·삼각형(패스마다), 경기장 시점 블록 드로우 ≤ 종류 수, 섬·배경 드로우 ≤ 15·삼각형 15k, 블록 기본 30k·2,000개 60k,
그림자 ≤ 본 패스, 텍스처 MB(휴대폰 24), 블록 한 칸 변경 업로드 바이트 상한.
캐릭터 몫(내 아바타 드로우·삼각형)은 005 예산이므로 검사는 아바타만 있는 시점의 값을 따로 재서 뺀다.
