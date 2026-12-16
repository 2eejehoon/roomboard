# 캐릭터 생성 스크립트 (005)

헤드리스 Blender로 캐릭터 파일 `public/assets/characters/characters.glb`를 만든다(헌법 에셋 규칙: 생성 스크립트로 다시 만들 수 있어야 한다).
2026-12-16부터 배포 캐릭터는 둥근 젤리 몸(`jelly.py`, 판례 2026-12-16-jelly-body)이고, `generate.py`를 돌리면 `jelly.py`가 같은 파일을 만든다.

```bash
python3 -m venv .venv-bpy && .venv-bpy/bin/pip install bpy==5.2.5 scikit-image==0.25.2
.venv-bpy/bin/python scripts/characters/generate.py public/assets/characters   # 젤리: 약 5초, 끝에 @gltf-transform/cli@4.5.1 meshopt
node scripts/characters/check.mjs
```

## 젤리 몸 (`jelly.py`, 배포 파일)

- 둥근 떡 모양 몸, 큰 눈과 작은 웃는 입, 몸과 같은 색 팔(끝이 둥근 손)과 짧은 다리(둥근 신발). 머리카락 대신 머리 위 소품 5개가 `hair-0..4`(새싹·비니·모자·헤드폰·리본)이고 소품 색은 머리 색 칸을 쓴다.
- 메시 `body` + `hair-0..4`, 한 skin(뼈 22), 모양 키 `Blink`, 동작 14개(Idle, Walk, Run, Jump, JumpUp, Air, Land, Stance, Jab1, SmashCharge, Smash, HurtLight, HurtHeavy, Fly). 나머지 동작은 `pose.ts`의 `playable`이 대신한다.
- 정점 색 규칙(R 칸 번호, G 그늘, B 볼 터치·광택)과 `style.json`의 칸 목록은 아래 꼬마 몸과 같다. 다시 만들면 같은 바이트가 나온다(bpy 5.2.5·5.3.1에서 확인).
- `JELLY_SHAPE=bean|drop|slim`이면 운영자가 비교한 이전 시안(콩·물방울·작은 몸)을 만든다. 배포 파일은 기본값 `cute`.

## 꼬마 몸 (`CHARACTER_BODY=chibi`, 이전 대표 캐릭터 v2)

`CHARACTER_BODY=chibi .venv-bpy/bin/python scripts/characters/generate.py OUTDIR`(약 5분)는 스타일 가이드 비율의 이전 몸을 `characters-chibi.glb`로 만든다. 배포 파일 이름과 달라 어느 폴더에 내도 젤리를 덮지 않는다.
`CHARACTER_BODY`는 `jelly`(기본값)와 `chibi`만 받고, 그 밖의 값이면 아무것도 만들지 않고 멈춘다.

- 한 파일에 메시 `body`(몸·얼굴, 깜빡임 모양 키), `hair-0..4`(머리 모양 5)와 동작이 들어 있다. 모든 메시가 한 skin(뼈 21)을 쓰고 화면이 몸과 머리를 한 메시로 합친다.
  파일을 나누지 않는 이유는 research R3.
- 정점 색 R = 칸 번호(`style.json`의 `slots`, 번호 × `slotStep` / 255), G = 굽은 AO, B = 무늬 세기(볼 터치·머리 광택 띠). 색은 칠하지 않고 화면이 모습마다 uniform으로 준다.
  윗옷 모양은 몸의 구역 칸(`sleeveHi`·`sleeveLo`·`forearm`·`zip`)이 어느 색을 쓸지(`topShapes`)다.
- 스타일 수치는 `style.json`(가이드 `specs/005-own-characters/style-guide.md`와 같은지 `tests/scripts/character-style.test.ts`가 본다), 예산은 `budget.json`.
- `TEST_POSE=1`이면 꼬마 몸에 관절 시험 자세 동작을 더 넣고 `characters-testpose.glb`로 따로 낸다(배포 파일을 덮지 않는다).
