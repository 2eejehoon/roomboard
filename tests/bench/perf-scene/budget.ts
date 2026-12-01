// 007 spec "성능 예산": the numbers the scene checks read, one place. `row` is the spec table's row; tests/scripts/
// scene-budget-table.test.ts checks every number here is written in it.
export const BUDGET = {
  room: { row: '방 시점(혼자) 드로우콜', mainDraws: 40, shadowDraws: 40 },
  roomTris: { row: '방 시점(혼자) 삼각형', mainTris: 60_000, shadowTris: 60_000 },
  arena: { row: '경기장 시점(혼자, 기본 경기장) 드로우콜', islandDraws: 15, roomDraws: 0 },
  arenaTris: { row: '경기장 시점 삼각형', defaultBlockTris: 30_000, filledBlockTris: 60_000, filledBlocks: 2000, islandTris: 15_000 },
  shadow: { row: '그림자 패스', touchMap: 1024, pointerMap: 2048 },
  everyone: { row: '전체(20명 경기장)', mainDraws: 100, mainTris: 150_000 },
  blockChange: { row: '20명 블록 변경', uploadKB: 1 },
  textures: { row: '텍스처', maxAtlas: 1024, uncompressedAtlas: 512, gpuMB: 24 },
} as const;
