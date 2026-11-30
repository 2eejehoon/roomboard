# 006 Phase 2 판정: attachment 상한은 16KB, 공중은 지금 위치로, 표 C1은 300 간격

- 날짜: 2026-11-30
- 대상: specs/006-skills-combos/research.md R3·R6, data-model.md(attachment 크기), tasks.md T008·T010(표 C1)·T013·T014, 004 data-model `readyAt`·`chain`
- 출처: 006 Phase 2 PR(`/speckit-implement` T005~T014)
- 대체한 판례: 없음(2026-11-29-skills-combos-plan의 "attachment 2KB"는 판례 본문이 아니라 research R3에 있던 값이다)

## 결정

- attachment 상한: Cloudflare 문서(https://developers.cloudflare.com/durable-objects/best-practices/websockets/)는 "Maximum serialized size is 16,384 bytes"다.
  research R3의 2,048바이트는 잘못이었다. 가장 큰 attachment를 `node:v8` `serialize`로 재면 863바이트다(`tests/core/brawl/attachment.test.ts`).
  워커 테스트 풀에 `nodejs_compat`이 없어 이 검사는 core 테스트에 둔다.
- "공중"은 서버 격자로 지금 위치의 발 아래 블록이 없을 때다. 궤적이 있어도 윗면을 미끄러지는 사람은 땅이다(R6 고침).
- 표 C1 "350 간격"을 "300 간격"으로 고쳤다. 350이면 7타 경직 319가 먼저 끝나 8타가 창 밖이 되어, 같은 행의 real 1~8과 "앞 타의 경직 안"과 어긋난다. data-model 규칙은 그대로다.
- FR-005의 연속기 시간(앞 타의 타격 시각 + 0.35초부터 0.4초 안)을 Phase 4(T018) 대신 Phase 2(T014)에서 넣었다. T013(350 간격 4타)이 이것 없이는 2타부터 거부된다.
- Phase 2의 서버는 `special`을 아직 무시하고(필살·버스트·가드 캔슬은 Phase 7·8), 게이지는 쌓기만 한다.

## 이유

- attachment: 잘못된 상한으로 테스트를 걸면 근거 없는 제약이 된다. 문서의 값으로 검사하고 측정값을 남긴다.
- 공중: 궤적 유무로 정하면 잽에 밀려 미끄러지는 사람이 공중 중력 보정(FR-008)을 받고, 때린 사람이 미끄러지는 중이면 잽이 공중 잽이 된다.
- C1: 표의 다른 칸과 data-model이 모두 300 간격 쪽과 맞는다. 표 문구만 틀렸다.

## 검토한 대안

- 2KB를 자체 예산으로 유지: 근거가 문서 오독이었다. 863바이트라 여유가 커서 따로 예산을 둘 이유가 없다. 기각.
- 워커 테스트에서 실제 `serializeAttachment`로 재기: 상한을 넘을 때만 실패해 크기가 보이지 않는다. 기각.
- C1을 350 그대로 두고 8타 기대를 N 8·real 1로: "앞 타의 경직 안"이라는 시나리오 이름과 어긋난다. 기각.
