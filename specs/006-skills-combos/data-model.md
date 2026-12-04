# Data Model: 스킬 구성과 콤보

004 [data-model.md](../004-knockback-brawl/data-model.md)에 더하는 것만 적는다. 새 D1 테이블·컬럼·DO 저장소 키는 없다(FR-028). 새 상태는
**코드 상수**(조정표 항목, 기술 표, 모습 목록 항목)와 **소켓 attachment의 `fighter`**(게이지·자세·콤보 상태)에만 있다. 개인정보는 없다.

## 조정표 `TUNING`에 더하는 항목 (FR-025)

spec의 이름 ↔ 코드 키. 값은 spec과 research R8의 초기값이다. 004 항목(`skills.jab1~3`, `smash`, `throw`, `hitstop`, `wall` 등)은 그대로 둔다.

| spec 이름 | 키 | 초기값 |
|---|---|---|
| 기술 표(FR-002)·분기 표(FR-006)·필살 표(FR-019) | `skills.<기술 id>.{damage, base, growth, angleDeg, reach, cooldownMs, height, area, combo, tier, cost?}` | 아래 "기술 표" |
| 넓은 공격 각도(FR-014) | `area.wideArcDeg` | 180(좌우 90°) |
| 직선 공격 폭의 절반(FR-014, R4) | `area.lineHalfWidth` | 0.5 m |
| 옆걸음 거리·시간(FR-003) | `sidestep.distance`, `sidestep.ms` | 1 칸, 200 ms |
| 이음 간격(FR-005) | `jabChainMs`(004) | 400 |
| 추격 시간(FR-007), 추격 조준 시간(R6) | `chase.windowMs`, `chase.leadMs` | 500, 300 |
| 띄우기 횟수, 두 번째부터의 각도(FR-007) | `combo.launches`, `combo.relaunchAngleDeg` | 1, 35 |
| 바닥 튕김 횟수(FR-009) | `combo.bounces` | 1 |
| 공중 중력 보정(FR-008) | `combo.gravityPerHit`, `combo.gravityMax` | 0.15, 2 |
| 콤보 경직 상한·감쇠(FR-010) | `combo.stunMaxMs`, `combo.decay` | 600, 0.9 |
| 상한 타수·끊김 무적(FR-011) | `combo.maxHits`, `combo.breakInvulnMs` | 8, 500 |
| 재포위 보호 시간·상한 뒤 시작 N(FR-011) | `combo.protectMs`, `combo.protectStartN` | 1000, 6 |
| 연속기 속도 계수(spec Assumptions, R7) | `combo.chainSpeedScale` | 0.25 |
| 캔슬 시간, 캔슬 타격 정지 더하기(FR-016·FR-024) | `cancel.windowMs`, `cancel.hitstopBonusMs` | 150, 30 |
| 필살·초필살 타격 정지(FR-024) | `hitstop.specialMs`, `hitstop.superMs` | 200, 300 |
| 필살 돌진 거리·시간(FR-019, R6) | `dash.cells`, `dash.ms` | 2, 200 |
| 게이지 칸·최대·점수(FR-017) | `gauge.bar`, `gauge.max`, `gauge.perDealt`, `gauge.perTaken` | 100, 300, 2, 3 |
| 가드 캔슬 시간·밀쳐내기(FR-020) | `guardCancel.extraMs`, `guardCancel.cost`, `guardCancel.strength`, `guardCancel.angleDeg` | 250, 100, 8, 10 |
| 버스트(FR-021) | `burst.stamina`, `burst.radius`, `burst.strength`, `burst.angleDeg`, `burst.invulnMs`, `burst.minHits` | 50, 1.5, 6, 30, 200, 2 |
| 휴대폰 밀기 기준·방향 들고 있기(FR-004, R3·R8) | `touch.pushFraction`, `touch.holdMs` | 0.5, 100 ms |
| 3D 앞·뒤 판정 내적(spec Assumptions, R3) | `skillDir.dot` | 0.5(≥ 0.5 앞, ≤ −0.5 뒤) |

### 기술 표 (`skills`)

`height`: `high | mid | low | grab`. `area`: `line | wide | around`(around = 360°, 땅에 선 사람만, FR-019). `combo`: FR-002 "콤보 기술" 열(`cancelOnly`는 캔슬로 나갈 때만).
`tier`: 캔슬 단계 0 약 · 1 강 · 2 필살 · 3 초필살(FR-016). 닿는 거리·다시 쓰기 시간은 spec에 없는 것을 R8에서 정했다.

| id | 입력 | height | area | 피해 | base | growth | 각도 | reach | cooldownMs | combo | tier | cost |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `jab1`·`jab2`·`jab3` | 약(땅, 004) | high | line | 004 | 004 | 004 | 004 | 1.2 | 350 | true | 0 | |
| `lowKick` | 아래 + 약(땅) | low | line | 4 | 1.5 | 0.2 | 0 | 1.2 | 350 | true | 0 | |
| `airJab` | 약·아래 + 약(공중) | mid | line | 3 | 1 | 0.1 | 0 | 1.2 | 350 | true | 0 | |
| `push` | 앞 + 약(분기) | mid | line | 6 | 5 | 0.7 | 20 | 1.2 | 350 | true | 0 | |
| `rise` | 위 + 약(분기) | mid | line | 5 | 4 | 0.5 | 80 | 1.2 | 350 | true | 0 | |
| `lowSweep` | 아래 + 약(분기) | low | line | 5 | 3 | 0.4 | 10 | 1.2 | 350 | true | 0 | |
| `smash` | 강(땅, 004) | mid | line | 004 | 004 | 004 | 004 | 1.4 | 800 | cancelOnly | 1 | |
| `airSmash` | 강(공중) | mid | line | 10 | 5 | 0.9 | 30 | 1.4 | 800 | true | 1 | |
| `launcher` | 위 + 강(땅) | mid | line | 8 | 5 | 0.6 | 85 | 1.4 | 800 | true | 1 | |
| `airLauncher` | 위 + 강(공중) | mid | line | 8 | 5 | 0.6 | 85 | 1.4 | 800 | true | 1 | |
| `sweep` | 아래 + 강(땅) | low | wide | 9 | 4 | 0.7 | 15 | 1.4 | 800 | cancelOnly | 1 | |
| `spike` | 아래 + 강(공중) | mid | line | 11 | 6 | 1.0 | −70 | 1.4 | 800 | true | 1 | |
| `throw` | 잡기(땅, 004) | grab | line | 004 | 004 | 004 | 004 | 1.0 | 600 | false | 1 | |
| `dash` | 필살(땅·공중) | mid | line | 14 | 7 | 1.1 | 30 | 1.2(돌진 끝에서) | 800 | true | 2 | 100 |
| `quake` | 위 + 필살(땅) | low | around | 20 | 9 | 1.3 | 60 | 2 | 800 | true | 3 | 300 |

- 기술 결정 `moveOf(button, dir, airborne, chain)`(`src/core/brawl/moves.ts`): 위 표의 입력 열. 앞·뒤는 분기 밖에서 방향 없음(FR-002). 공중의 잡기·초필살은 없음(null, 게이지를 쓰지 않음).
  연속기 2·3타 다음(`chain.step` 2·3이고 이음 간격 안)의 앞·위·아래 + 약은 `push`·`rise`·`lowSweep`, 방향 없는 약은 다음 잽 단계(FR-005·FR-006).
- `rise`·`launcher`·`airLauncher`는 "띄우기 기술"이다(FR-007). 창 안에서 `combo.launches`를 다 썼으면 각도만 `relaunchAngleDeg`로 바꾼 일반 타격이다.
- 004 `jab3`는 그대로 마무리 타격(타격 정지 0.15초)이고, `push`·`rise`·`lowSweep`·`dash`·`quake`도 마무리다(FR-006·FR-019). `dash`·`quake`의 타격 정지는 `hitstop.specialMs`·`superMs`.
- `chainSpeedScale`은 **열린 창 안에서 맞은**(`now < combo.until`) 땅 연속기 타격(`jab1`·`jab2`·`jab3`·`lowKick`)의 넉백 속도에만 곱한다. 창을 여는 첫 타와 혼자 맞힌 잽은 004 그대로 밀린다.
  세기 `s`, 경직·타격 정지·벽 뚫림은 그대로다(R7).

## 경기 참가자 상태 Fighter에 더함 (`src/core/brawl/fighter.ts`)

| 필드 | 규칙 |
|---|---|
| gauge | 0~`gauge.max`. 때리면 준 피해 × `perDealt`, 맞으면 받은 피해 × `perTaken`(막은 피해 포함, 밀쳐내기는 피해 0이라 0). 넉아웃·재시작에도 남김(새 fighter에 옮김), 판 시작·끝과 경기장을 떠날 때(fighter 삭제) 0 |
| crouching | 마지막으로 받아들인 `move.a === 'crouch'`(R3). 경직 중에 온 `move`의 `a`는 바꾸지 않는다(spec 엣지 케이스). 착지(`landed`, `pose.a` = `idle`)하면 false |
| readyAt | 다음 기술(어느 계열이든)을 쓸 수 있는 시각 = 타격 시각 + 그 스윙의 타격 정지 + 그 기술의 다시 쓰기 시간(004 `cooldownUntil` 셋을 하나로, 아래). 예외는 연속기의 다음 타(`chain`)와 캔슬(`cancel`) |
| chain | `{ step, at }`: 연속기 단계(1~3, 분기는 끝)와 그 타의 타격 시각. 다음 단계는 `at + cooldownMs` 이후 `jabChainMs` 안(FR-005) |
| cancel | `{ tier, from, until }` 또는 null. 맞힌 타격(막힘·빗나감 아님)마다 `from` = 타격 시각 + 그 스윙의 타격 정지, `until` = `from` + `cancel.windowMs`. 그 안의 같거나 뒤 단계 기술은 다시 쓰기 시간을 무시한다(FR-016) |
| chaseUntil, chaseTarget | 띄우기 기술을 맞힌 시각 + `chase.windowMs`, 맞은 사람 peerId. 그 안의 `air jump`는 땅에서도 추격 점프(R6) |
| guardCancelUntil, guardCancelFrom | 막은 순간 + 타격 정지 + `guardCancel.extraMs`, 막은 타격의 때린 사람(FR-020) |
| combo | 아래 `ComboState` |

- 다시 쓰기 시간은 계열마다가 아니라 **하나**다(004 data-model의 기술별 `cooldownUntil`, PR #84 리뷰를 006이 넓힘). FR-016의 "앞 기술의 남은 다시 쓰기 시간 없이"와 엣지 케이스
  "늦은 캔슬은 그 기술의 다시 쓰기 시간이 끝난 뒤에 나간다"는 앞 기술이 다음 기술을 막을 때만 뜻이 있다. 그래서 헛친 강펀치(0.8초)는 잽도 막는다(헛치면 틈이 생김).
  캔슬이 아끼는 시간은 앞 기술의 다시 쓰기 시간(잽 → 강이면 0.35초)이다.
- attachment는 직렬화 크기 16,384바이트를 넘지 않는다(Cloudflare `serializeAttachment` 상한, research R3). attachment 전체(`peerId`·`connectedAt`·participant, 모든 fighter 필드를 채움)를
  `node:v8` `serialize`로 단위 테스트가 잰다(`tests/core/brawl/attachment.test.ts`, 2026-11-30 기준 863바이트).

## 콤보 상태 ComboState (`src/core/brawl/combo.ts`, 맞는 사람의 `fighter.combo`)

```text
ComboState {
  n: number            // 감쇠 타수 N(FR-010). 0 = 아직 창이 열린 적 없음
  real: number         // 이번 창에서 실제로 맞은 수(FR-021·FR-023)
  until: number        // 이번 창의 경직 끝 = 마지막으로 맞은 타격의 경직 끝(막은 경직은 넣지 않음). now < until 이면 창이 열려 있다
  closedAt: number     // 창이 닫힌(닫힐) 시각: until, 상한이면 until + breakInvulnMs, 버스트·낙법이면 그 시각. 재포위 보호는 여기부터 protectMs
  capped: boolean      // 마지막 창이 상한(maxHits)으로 닫혔는지
  launches, bounces    // 이번 창에서 쓴 띄우기·바닥 튕김 수
  airHits: number      // 이번 창에서 공중에서 맞은 수(중력 배율, FR-008)
  spiked: boolean      // 지금 궤적이 내려찍기에서 시작했는지(착지 → 바닥 튕김, FR-009)
}
```

창은 시각으로만 열리고 닫힌다(사건이 없다, research R2). 판정 `comboHit(c, hit, now, t)`는 맞은 타격 하나를 받아 새 상태와 경직을 낸다.

1. **막음**(FR-013): `c`를 바꾸지 않는다. 경직은 004 그대로(방어로 줄인 세기 × `hitstunMsPerStrength`, 상한 `hitstunMaxMs`, 타격 정지 이상).
2. **창 안**(`now < c.until`): `n += 1`, `real += 1`.
3. **새 창**(`now ≥ c.until`): `real = 1`, launches·bounces·airHits = 0.
   `now − c.closedAt < protectMs`(보호 시간 안, 미만)이면 `n = capped ? protectStartN : n + 1`, 아니면 `n = 1`. 처음(`n = 0`)이면 `n = 1`.
4. `n ≥ maxHits`면 경직 = 타격 정지, `capped = true`, `closedAt = now + 타격 정지 + breakInvulnMs`, 맞은 사람 `invulnUntil = closedAt`.
   아니면 경직 = max(타격 정지, round(기본 × decay^(n−1))), 기본 = 콤보 기술·캔슬로 나간 기술이면 `stunMaxMs`, 단발 타격이면 004 경직(min(`hitstunMaxMs`, s × 계수)).
   `capped = false`, `closedAt = now + 경직`.
5. `until = now + 경직`. `stunUntil = max(stunUntil, until)`.

- 경직이 일찍 끝나는 일(시각 t): 버스트·낙법은 `stunUntil`을 t로 당기고, 창이 열려 있을 때(`t < until`)만 `until = closedAt = t`로 당긴다(상한 뒤 무적 중이면 그대로).
  창이 이미 닫힌 뒤(경직은 끝났고 아직 날아가는 중)의 낙법은 `until`·`closedAt`을 바꾸지 않는다(보호 시간을 늘리지 않음). 가드 캔슬은 막은 경직(`stunUntil`)만 끝낸다(창 없음).
- 넉아웃·재시작은 새 `combo`(n = 0)다. 넉아웃하면 창과 "N HIT"가 끝난다(spec 엣지 케이스).
- 밀쳐내기(가드 캔슬 FR-020·버스트 FR-021)를 맞은 사람: 피해 0%, 창을 열거나 잇지 않고 N에 세지 않으며(막은 타격처럼 `c`를 바꾸지 않음) 게이지도 차지 않는다. 경직은 004 공식(세기 8 → 300ms 상한)이다.
- 캔슬로 나간 기술은 단발 기술(강펀치·쓸어 차기)이어도 콤보 경직을 주고 타격 정지에 `cancel.hitstopBonusMs`를 더한다(FR-010·FR-024).
- 같은 ms에 여러 타격: 서버에 도착한 순서대로 하나씩 적용한다(두 번째는 창 안). 넓은 공격에 맞은 여러 사람은 각자 상태를 쓴다.

## 넉백 Launch에 더함

```text
Launch { t, p, v, s, cause: 'hit' | 'wall' | 'air' | 'recover' | 'block' | 'bounce' | 'chase' | 'dash', g?: number }
```

- `g`: 중력 배율(FR-008), 없으면 1. 창 안에서 공중에서 맞은 타격의 궤적은 `g` = min(`gravityMax`, 1 + `gravityPerHit` × airHits)(airHits는 이번 타 포함)이고 소수 2자리로 반올림한다.
  `simulate`는 `gravity × (g ?? 1)`을 쓴다. 벽·블록·바닥 튕김으로 이어진 궤적은 `g`를 이어받고, 자기 공중 점프·복귀기·추격·돌진 궤적은 1이다.
- `bounce`: 내려찍기 궤적이 블록 윗면에 내려앉음(`land`) → 낙법이 아니고 `bounces < combo.bounces`면 새 궤적 `v = [vx, −vy × wall.bounce, vz]`, `s × wall.bounce`.
  착지 속도는 궤적의 마지막 간격 속도(`vels`의 끝)다. 낙법(내려앉기 전 `techWindowMs` 안의 방어 누름)이면 `landed {end: tech}`.
- `chase`: 추격 점프(R6). 때린 사람의 궤적이다. `dash`: 공중 필살 뒤 돌진 끝 지점에서 속도 0으로 다시 떨어지는 궤적(`t` = 지금 + `dash.ms`).

## 모습 목록 `LOOKS`에 더함 (`src/client/brawl/looks.ts`, FR-015·FR-030a)

```text
LOOKS.height { high: { color, glyph }, mid: { color, glyph }, low: { color, glyph }, durationMs }  // 판정 표시. 색은 damageText 색(흰·노랑·빨강)과 겹치지 않음
LOOKS.comboHit { lingerMs, color }                                                            // 창이 닫힌 뒤 "N HIT"가 남는 시간, 글자색
LOOKS.gauge { fill, empty, bars: 3 }                                                          // 머리 위·화면 가장자리 게이지
```

- 초기값: 상단 하늘색 `#4fc3f7`·▲, 중단 보라 `#b388ff`·◆, 하단 초록 `#69f0ae`·▼, 0.5초. 모양이 달라 색을 못 봐도 구분한다. 2D 글 기록은 판정 이름(i18n)을 적는다.
- `comboHit` 초기값: `lingerMs` 800, 글자색 주황 `#ff9f43`(머리 위 % 위, % 칩과 같은 어두운 바탕). 2D는 맞은 줄에 "N HIT"를 붙인다.
