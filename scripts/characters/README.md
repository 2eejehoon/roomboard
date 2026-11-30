# 캐릭터 생성 스크립트 (005)

헤드리스 Blender로 캐릭터 GLB를 만든다(헌법 에셋 규칙: 생성 스크립트로 다시 만들 수 있어야 한다).

```bash
python3 -m venv .venv-bpy && .venv-bpy/bin/pip install bpy==5.2.5 scikit-image==0.25.2
.venv-bpy/bin/python scripts/characters/generate.py out.glb <색 변형 0~3>
npx -y @gltf-transform/cli@4.5.1 meshopt out.glb out.m.glb
```

지금은 대표 캐릭터 시안 단계다(specs/005-own-characters/research.md R1). 확정되면 부위·팔레트 분리와 예산 검사를 더한다.
