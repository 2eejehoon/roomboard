# Implementation Plan: 자체 제작 맵

**Branch**: `claude/007-self-made-map-plan` | **Date**: 2026-11-30 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/007-self-made-map/spec.md`

## Summary

맵의 보이는 모습을 저장소 코드로 직접 만든다. 블록·섬·하늘은 런타임 코드 지오메트리와 절차적 아틀라스(시드 고정)라 내려받는 파일이 없고,
방 인테리어·가구는 헤드리스 Blender(`bpy`) 스크립트로 GLB를 만든다(research R2). 블록은 종류마다 고정 용량 인스턴스 메시 하나에
내구 단계를 인스턴스 속성으로 두고, 바뀐 칸만 올린다(R3). 장면은 내가 있는 곳(방 또는 경기장)을 그리고, 방에서는 판이 진행 중일 때만 경기장도 그린다(탈락자 관전). 해의 그림자는 내가 있는 곳에 맞춘다(R4).
조명은 키·필·림·점광 1 이하, 실시간 빛은 흰빛에 가깝게(R5·R6). 예산은 숫자 한 곳과 PR 검사 `scene-budget.spec`이 지킨다(R7).
캐릭터 스타일(005)에 덜 묶이는 것부터 한다: 예산 검사 + 그림자·보이기 → `?perf` → 블록 → 섬·하늘 → 조명. 블록·섬·조명은 005 가이드 전에 스펙 기준으로 만들고 가이드가 나오면 맞춘다(FR-002). 인테리어·가구와 그림자 bias는 005 뒤.

## Technical Context

**Language/Version**: TypeScript 6.0, Node 22. 인테리어 생성 스크립트는 Python + `bpy`(버전은 005 plan이 main에 머지되면 그 고정 버전, 초안은 3.13 + 5.2.5)

**Primary Dependencies**: 001·004 그대로(React 19, R3F·drei·Rapier·ecctrl, three 0.187). 새 런타임 의존성 없음. GLB 가공은 `@gltf-transform/cli@4.5.1`(001 `fetch-assets.sh`)

**Storage**: 없음(FR-019). 방 데이터·프로토콜 변경 없음, `contracts/` 없음

**Testing**: Vitest(블록 차이·단계·아틀라스 칸·지오메트리 삼각형 수, 조명 계산 SC-006, 예산 표 일치), Playwright(`scene-budget.spec` PR 검사, visual.spec 기준 화면, perf.spec 4G),
bench `tests/bench/perf-scene`(20명·프레임 회귀)

**Target Platform**: 모바일·데스크톱 브라우저(WebGL 2, 없으면 2D). 기준 기기 2021 보급형 안드로이드(spec Assumptions)

**Project Type**: web (Vite SPA + Cloudflare Worker)

**Performance Goals**: spec "성능 예산" 표 전체. 블록 하나 ≤ 30삼각형, 블록 드로우 = 종류 수, 아틀라스 ≤ 512²(R3)

**Constraints**: 헌법 에셋 규칙(자체 제작 = 저장소 스크립트, `CREDITS.md`), 001 SC-001(4G 10초), 판정·테마 필드·방 데이터 불변, i18n, 2D 대체 화면

**Scale/Scope**: 테마 3, 가구 id 12, 블록 종류 2(006이 늘림), 블록 최대 2,000(예산 줄), 채널 20명

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 원칙 | 판정 | 근거 |
|------|------|------|
| I. 클라우드 전용 | 통과 | 런타임 지오메트리는 빌드에 들어가고, `bpy` 휠은 클라우드 세션·CI에서 `pip install`. 명령은 quickstart와 `scripts/map/README.md` |
| II. 개인정보 미수집 | 통과 | 새 데이터 없음. `?perf` 표시는 화면에만 보이고 저장·전송하지 않는다 |
| III. 테스트 우선 | 통과 | 예산 검사를 먼저 넣고 main에서 실패하는 줄(그림자 > 본 패스, 경기장 블록 그림자 없음)을 확인한 뒤 고친다. 블록 차이·단계는 단위 테스트 먼저 |
| IV. 렌더링과 방 상태 분리 | 통과 | 판정·경기장 칸·테마 필드는 그대로 core. 모습 계산(`stageOf`, `blockDelta`, 아틀라스 칸)은 화면 쪽 순수 함수. 2,000칸 채우기·흰빛 전환은 개발 빌드 전용 훅 |
| V. 2D 대체 화면 | 통과 | 2D는 바뀌지 않고 블록 색은 계속 `LOOKS`에서 읽는다(FR-009) |
| VI. 재발 방지는 구조로 | 통과 | 예산 숫자 한 곳 + PR 검사 + spec 표 일치 테스트. 블록 모습은 `LOOKS` 한 곳 |
| VII. 에이전트 안전 경계 | 해당 없음 | CI에 E2E 하나를 더할 뿐. 작업을 나누면 PR 본문에 검사 구조를 적는다(판례 operator-delegation) |
| 제품 제약(에셋) | 통과 | 런타임 에셋도 생성 코드 경로를 `CREDITS.md`에 적는다(R2). 인테리어는 `scripts/map/`. Quaternius 가구 행은 새 모델로 바꿀 때 지운다 |

Phase 1 뒤 다시 봄: 위반 없음.

## Project Structure

### Documentation (this feature)

```text
specs/007-self-made-map/
├── spec.md
├── research.md      # R1 기준선, R2 도구, R3 블록, R4 보이기·그림자, R5 조명, R6 SC-006, R7 예산 검사, R8 ?perf, R9 텍스처
├── plan.md
├── data-model.md    # LOOKS 확장, 테마 look, SHADOW, 예산 표
├── quickstart.md
└── tasks.md
```

### Source Code (repository root)

```text
src/core/themes.ts                  # look: key·fill·rim·point?, arena(하늘·배경 분위기). 판정 필드 불변
src/client/brawl/looks.ts           # LOOKS.blocks[kind]: color(2D), stages, atlas 칸. LOOKS.island
src/client/room/room3d/Scene.tsx    # 방·경기장 그룹 visible, PerfOverlay
src/client/room/room3d/lights.ts    # SHADOW(맵 크기·bias·normalBias·여백), 그림자 카메라 맞추기
src/client/room/room3d/Lights.tsx   # 키·필·림(카메라 반대쪽)·점광
src/client/room/room3d/Arena.tsx    # 고정 용량 블록 메시, 바뀐 칸만, 충돌체 칸 키
src/client/room/room3d/map/         # 블록 지오메트리, 아틀라스, 섬, 하늘(시드 고정 코드 지오메트리)
src/client/room/room3d/PerfOverlay.tsx  # ?perf (FR-016)
src/client/test-hooks.ts            # fillBlocks(n), setBlock, whiteLights(on) (개발 빌드 전용)
src/client/i18n/ko.ts               # perf 표시 문구
scripts/map/                        # bpy 인테리어·가구 생성(005 스타일 확정 뒤)
public/assets/CREDITS.md            # 자체 제작 행
tests/bench/perf-scene/probe.ts     # 측정 함수(+ 버퍼 업로드 바이트)
tests/bench/perf-scene/budget.ts    # 예산 숫자 한 곳
tests/e2e/scene-budget.spec.ts      # PR 검사(GPU 무관 줄)
tests/client/map-*.test.ts          # 블록 차이·단계·지오메트리·아틀라스
tests/core/themes.test.ts           # SC-006 계산 검사
tests/scripts/scene-budget-table.test.ts  # budget.ts ↔ spec 표
```

**Structure Decision**: 001·004 구조 그대로. 맵 모습 코드는 `room3d/map/`에 모으고, 판정은 건드리지 않는다.

## Complexity Tracking

없음.
