# WebSocket 메시지 명세 v4 (자체 제작 캐릭터 추가분)

006 [websocket.md](../../006-skills-combos/contracts/websocket.md)의 v3에 더하는 것만 적는다. 공통 규칙은 그대로다. 스키마의 진실의 원천은
`src/core/protocol.ts`이고, 이 문서의 JSON 예시도 `tests/core/protocol.test.ts`가 스키마로 검사한다.

- `PROTOCOL_VERSION`은 4가 된다. v3 화면은 `unsupported_version`(4002)을 받고 새로고침한다. 001·004 문서의 `join`·`welcome` 예시는 `"v": 4`로 고친다.
- 개인정보 아님(헌법 II): `look`은 기기 키에서 서버가 계산한 모습 번호이고, `stance`는 경기장 입력 상태다. 저장하지 않는다.

## 서버 → 클라이언트

### `welcome`·`peer_joined`의 참가자 (바뀜)

```json
{ "t": "peer_joined", "peer": { "peerId": "p_1aQ9", "nickname": "용감한 고양이", "look": [1, 0, 3, 2, 4, 0, 1, 2], "p": [0, 0, 2], "r": 0, "a": "idle" } }
```

- `avatarId`(외부 캐릭터 파일 이름)가 `look`이 된다(research R4): 피부·머리 모양·머리 색·윗옷 모양·윗옷 색·아래옷 색·장식 세트·눈 색 번호 8개(data-model "모습").
  `src/core/look.ts`의 `lookFor(deviceKey)`가 정하므로 클라이언트가 고를 수 없고 다시 들어와도 같다. `welcome.you`도 같다.

### `stance` (새 메시지)

```json
{ "t": "stance", "peerId": "p_1aQ9", "s": "guard", "at": 1764583200000 }
```

- 다른 화면이 몸 동작을 그리도록(FR-016) 서버가 같은 채널 참가자 모두에게 보낸다. `s`: `guard`(방어 켬) | `guard_off`(방어 끔) | `roll`(구르기 받아들임) | `charge`(강펀치 모으기 시작).
- 입력 한 번에 한 번이고 바뀔 때만 보낸다(같은 `guard` 반복, 거절된 구르기·모으기는 보내지 않음). 사람마다 초당 10개(`STANCE_RATE`, 이동과 같은 값)를 넘으면 입력은 적용하되 `stance`는 보내지 않는다. `at`은 서버 시각.
