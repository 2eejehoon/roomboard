# WebSocket 메시지 명세 v3 (스킬 구성과 콤보 추가분)

004 [websocket.md](../../004-knockback-brawl/contracts/websocket.md)의 v2에 더하는 것만 적는다. 공통 규칙은 그대로다. 스키마의 진실의 원천은
`src/core/protocol.ts`이고, 이 문서의 JSON 예시도 `tests/core/protocol.test.ts`가 스키마로 검사한다.

- `PROTOCOL_VERSION`은 3이 된다(research R3: 궤적 입력에 `g`가 더해짐). v2 화면은 `unsupported_version`(4002)을 받고 새로고침한다.
  001·004 문서의 `join`·`welcome` 예시는 `"v": 3`으로 고친다.
- 새 메시지 종류는 없다. 앉기는 `move.a`, 게이지·판정·"N HIT"·돌진 위치는 `swing`, 바닥 튕김·추격·돌진 낙하는 `launch`에 싣는다(research R1).

## 클라이언트 → 서버

### `move` (바뀜)

```json
{ "t": "move", "p": [31.5, 1, 2.25], "r": 1.57, "a": "crouch", "d": [0, 0] }
```

- `a`에 `crouch`가 더해진다(FR-003). 서버는 경직 중이 아닐 때 받은 `a`로 앉음을 정한다. 앉은 동안 걷지 않으므로 `p`는 그대로다.

### `skill` (바뀜)

```json
{ "t": "skill", "k": "smash", "d": "up", "nonce": "s8" }
```

- `k`: `jab`(약) | `smash`(강) | `throw`(잡기) | `special`(필살). `d`(선택, 없으면 `none`): `none` | `fwd` | `back` | `up` | `down`, 누른 순간의 방향(FR-001).
- 서버가 기술을 정한다(data-model "기술 표", `moveOf`). 위·아래 + 강, 캔슬로 나가는 강은 `hold` 없이 바로 보낸다(모으지 않음).
- 경직 중의 `special`은 버스트(FR-021), 막은 타격의 가드 캔슬 시간 안이면 가드 캔슬 밀쳐내기(FR-020)다. 허용되지 않으면 004처럼 무시한다(`swing`이 오지 않음).

### `air` (바뀜)

- `jump`는 추격 시간(FR-007) 안이면 땅에 서 있어도 받아 추격 점프가 된다(research R6).

## 서버 → 클라이언트

### `welcome` (바뀜)

- `arena.fighters[]`에 `gauge`(0~300 정수)가 더해진다.

### `swing` (바뀜)

```json
{ "t": "swing", "peerId": "p_1aQ9", "k": "jab", "move": "jab2", "step": 2, "nonce": "s9", "at": 1763400000470, "hitstopMs": 36, "readyAt": 1763400000856,
  "gauge": 12, "hits": [{ "peerId": "p_7bX2", "damage": 6, "guarded": false, "hitstopMs": 36, "height": "high", "stunMs": 540, "real": 2, "gauge": 18,
    "launch": { "t": 1763400000506, "p": [31.6, 1, 2.25], "v": [0.24, 0, 0], "s": 1.6, "cause": "hit" } }] }
```

```json
{ "t": "swing", "peerId": "p_7bX2", "k": "special", "move": "burst", "at": 1763400000900, "hitstopMs": 0, "readyAt": 1763400000900, "gauge": 18,
  "hits": [{ "peerId": "p_1aQ9", "damage": 6, "guarded": false, "hitstopMs": 0, "height": "mid", "stunMs": 240, "real": 0, "gauge": 6,
    "launch": { "t": 1763400000900, "p": [30.5, 1, 2.25], "v": [-3.118, 1.8, 0], "s": 6, "cause": "hit" } }] }
```

```json
{ "t": "swing", "peerId": "p_1aQ9", "k": "special", "move": "dash", "at": 1763400001500, "hitstopMs": 0, "readyAt": 1763400002300, "gauge": 0,
  "to": [33.1, 1, 2.25], "hits": [] }
```

- `move`: 서버가 정한 기술 id(data-model "기술 표") 또는 `burst`(버스트)·`guardPush`(가드 캔슬 밀쳐내기). `k`는 누른 버튼이다.
- `gauge`(위쪽): 때린 사람의 게이지(쓴 뒤·찬 뒤). `hits[].gauge`: 맞은 사람의 게이지. 판 시작·끝에서는 화면이 모두 0으로 한다(FR-018).
- `hits[].height`: `high` | `mid` | `low` | `grab`(FR-015). 빗나간 사람(앉아서 상단·잡기를 피함, 직선 밖)은 `hits`에 없다. 막은 사람은 `guarded: true`.
- `hits[].stunMs`: 경직(타격 시각부터, FR-010). 화면은 `at + stunMs`까지 다음 타격이 없으면 콤보 창이 닫힌 것으로 보고 "N HIT"를 `LOOKS.comboHit.lingerMs` 뒤 지운다.
- `hits[].real`: 이번 창에서 실제로 맞은 수(FR-023). 2 이상이면 "real HIT"를 보인다. 막음·밀쳐내기는 0(창을 바꾸지 않음).
- `to`(선택): 돌진 뒤 때린 사람의 위치(research R6). 내 것이면 화면은 그 자리로 옮긴다.
- `readyAt`: 때린 사람이 다음 기술(어느 계열이든)을 쓸 수 있는 시각 = `at` + `hitstopMs` + 그 기술의 다시 쓰기 시간(data-model "readyAt"). 예외: 연속기의 다음 타는 `at` + 다시 쓰기 시간부터
  이음 간격 안(FR-005), 캔슬은 맞힌 타격의 타격 정지 끝부터 `cancel.windowMs` 안(FR-016). 버스트·밀쳐내기는 `readyAt`을 바꾸지 않는다.

### `launch` (바뀜)

```json
{ "t": "launch", "peerId": "p_7bX2", "at": 1763400001200,
  "launch": { "t": 1763400001200, "p": [33, 1, 2.25], "v": [0.4, 3.2, 0], "s": 4.1, "cause": "bounce", "g": 1.3 } }
```

- `launch.g`(선택, 없으면 1): 중력 배율(FR-008, 소수 2자리). 모든 화면이 `gravity × g`로 궤적을 계산한다. `swing.hits[].launch`에도 같다.
- `cause`에 `bounce`(내려찍기 바닥 튕김, FR-009), `chase`(추격 점프, FR-007), `dash`(공중 돌진 끝에서 떨어짐)가 더해진다.
  바닥 튕김에서 낙법이면 `launch` 대신 `landed {end: "tech"}`가 온다.
