# Quickstart: 자체 제작 맵 확인

001 [quickstart.md](../001-realtime-room-board/quickstart.md)로 개발 서버를 띄운 상태에서 한다. 설계는 [plan.md](plan.md), 숫자는 [data-model.md](data-model.md).

## 1. 단위 테스트

```bash
npx vitest run tests/client/map tests/core/themes.test.ts tests/scripts/scene-budget-table.test.ts
```

- 블록 차이(`blockDelta`)가 바뀐 칸만 돌려주고, `stageOf`가 내구마다 단계를 고르며, 블록 지오메트리가 30삼각형 이하다.
- 테마마다 SC-006 계산 검사(흰빛 대비 색차 10 이내, 날린 채널 없음, 바닥 대비 1.5:1)가 통과한다.
- `budget.ts`의 숫자가 spec 표와 같다.

## 2. 예산 PR 검사 (FR-015)

```bash
npx playwright test tests/e2e/scene-budget.spec.ts --project mobile --trace off
```

개발 서버에서 돈다(2,000칸 채우기가 개발 빌드 훅이라). 실패 문구는 `<시점> <항목> <값> > <상한>`이다.

## 3. 측정(bench, research R1)

```bash
npx playwright test -c tests/bench/perf-scene --project mobile --trace off
```

R1 기준선 표와 같은 열로 나온다. 20명 줄은 `real.mjs`(`SPREAD=1 BUILD=1`)를 띄운다. 프레임은 회귀 비교에만 쓴다.

## 4. 기준 기기

미리보기 주소에 `?perf`를 붙여 방(혼자)과 경기장(20명)에서 1분씩 p95를 본다(예산 33ms). 결과는 tasks.md 해당 항목에 적는다.

## 5. 인테리어 생성(005 스타일 확정 뒤)

```bash
pip install bpy==<005 plan의 고정 버전> && python scripts/map/build.py   # public/assets/models/*.glb 다시 만듦
```
