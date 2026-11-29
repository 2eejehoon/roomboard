# Quickstart: 스킬 구성과 콤보

004 [quickstart.md](../004-knockback-brawl/quickstart.md)의 준비(경기장 입장)는 그대로다. PR 미리보기에서 PC 1대 + 휴대폰 1대(또는 2D 화면)로 본다.

## 1. 기술 고르기 (US1)

- PC 3D: 약 J · 강 K · 잡기 L · 필살 O, 위 Q · 아래(앉기) C를 누른 채 버튼. 옆걸음 Z·X. 휴대폰: 기술 버튼을 누른 채 위·아래로 밀기.
- 상대 앞에서 J(잽, ▲ 하늘색), C + J(낮은 발차기, ▼ 초록), Q + K(띄우기, 상대가 위로 뜸). 휴대폰도 같은 기술이 나간다.

## 2. 연속기 (US2)

- 0%인 상대에게 J J J 다음 W(앞으로 걷기 방향) + J: 4타가 모두 맞고 상대 위에 "4 HIT". 2D 글 기록에도 적힌다.
- 4타 뒤 바로 J를 다시 눌러도 상대가 먼저 움직일 수 있다(콤보가 끊김).

## 3. 띄우고 쫓기 (US3)

- Q + K를 맞힌 뒤 0.5초 안에 Space: 뜬 상대 쪽으로 뛰고 공중에서 J·K가 이어진다. 공중에서 C + K(내려찍기)로 블록에 꽂으면 한 번 튕겨 오른다.

## 4. 상·중·하단 (US4)

- 상대가 C(앉기)하면 J가 빗나가고, I(방어)하면 C + J(하단)가 맞는다. 상대가 Z·X로 옆걸음하면 직선 공격이 빗나간다.

## 5. 캔슬과 게이지 (US5·US6)

- 잽을 맞힌 순간 K: 바로 강공격이 나간다. 게이지 1칸 이상이면 이어 O(돌진 치기), 3칸이면 Q + O(땅울림). 막은 순간 O로 밀쳐내기.
- 콤보를 맞는 쪽이 O(버스트, 기력 50): 경직이 끝나고 둘레 사람이 밀려난다.

## 6. 부하 측정 (SC-005, research R1)

```bash
npx wrangler dev -c tests/bench/brawl-load/wrangler.jsonc --port 8787 --ip 127.0.0.1 &
node tests/bench/brawl-load/clients.mjs 20 20 3                       # 004 기준선(모임)
COMBO=1 node tests/bench/brawl-load/clients.mjs 20 20 4               # 006 모임
SPREAD=1 GAP=4 COMBO=1 node tests/bench/brawl-load/clients.mjs 20 20 4 # 006 흩어짐(아무도 맞지 않음)
```

구현 뒤 실제 서버는 `real.mjs`(006 입력 섞기, tasks)로 로컬과 PR 미리보기에서 잰다.
