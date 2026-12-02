# 캐릭터 생성 스크립트 (005)

헤드리스 Blender로 캐릭터 파일 `public/assets/characters/characters.glb`를 만든다(헌법 에셋 규칙: 생성 스크립트로 다시 만들 수 있어야 한다).

```bash
python3 -m venv .venv-bpy && .venv-bpy/bin/pip install bpy==5.2.5 scikit-image==0.25.2
.venv-bpy/bin/python scripts/characters/generate.py public/assets/characters   # 약 5분, 끝에 @gltf-transform/cli@4.5.1 meshopt
node scripts/characters/check.mjs
```

- 한 파일에 메시 `body`(몸·얼굴, 깜빡임 모양 키), `hair-0..4`(머리 모양 5)와 동작이 들어 있다. 모든 메시가 한 skin(뼈 21)을 쓰고 화면이 몸과 머리를 한 메시로 합친다.
  파일을 나누지 않는 이유는 research R3.
- 정점 색 R = 칸 번호(`style.json`의 `slots`, 번호 × `slotStep` / 255), G = 굽은 AO, B = 무늬 세기(볼 터치·머리 광택 띠). 색은 칠하지 않고 화면이 모습마다 uniform으로 준다.
  윗옷 모양은 몸의 구역 칸(`sleeveHi`·`sleeveLo`·`forearm`·`zip`)이 어느 색을 쓸지(`topShapes`)다.
- 스타일 수치는 `style.json`(가이드 `specs/005-own-characters/style-guide.md`와 같은지 `tests/scripts/character-style.test.ts`가 본다), 예산은 `budget.json`.
- `TEST_POSE=1`이면 관절 시험 자세 동작을 더 넣고 `characters-testpose.glb`로 따로 낸다(배포 파일을 덮지 않는다).
