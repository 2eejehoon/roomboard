# 캐릭터 생성 스크립트 (005)

헤드리스 Blender로 캐릭터 GLB를 만든다(헌법 에셋 규칙: 생성 스크립트로 다시 만들 수 있어야 한다).

```bash
python3 -m venv .venv-bpy && .venv-bpy/bin/pip install bpy==5.2.5 scikit-image==0.25.2
.venv-bpy/bin/python scripts/characters/generate.py out.glb <색 변형 0~3>
npx -y @gltf-transform/cli@4.5.1 meshopt out.glb out.m.glb
```

스타일은 확정됐다(specs/005-own-characters/style-guide.md, 판례 2026-11-30-character-style). 지금 스크립트는 대표 캐릭터 한 벌(색 변형 4개, 동작 7개)을 만든다.
부위·팔레트 분리와 나머지 동작은 005 tasks에서 더한다. `TEST_POSE=1`이면 관절 시험 자세 동작을 더 넣는다.

예산(spec FR-020~024)은 `budget.json` 한 곳에 있고, `node scripts/characters/check.mjs [dir]`이 생성 결과를 잰다(기본 `public/assets/characters`).
스타일 가이드의 수치는 `style.json`(생성 스크립트와 화면이 같이 읽는다)에 있고 `tests/scripts/character-style.test.ts`가 가이드와 같은지 본다.
