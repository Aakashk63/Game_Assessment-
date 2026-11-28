import type { LeaderboardEntry, MemoryTile } from '../types/game.ts';

export const MEMORY_GRID_SIZE = 16;
export const MAX_MEMORY_MISSION = 10;

export function getMemoryMemorizeSeconds(level: number): number {
  return Math.max(3, 10 - level * 0.5);
}

export function getMemorySequenceLength(level: number): number {
  return Math.min(MEMORY_GRID_SIZE, 3 + level);
}

export function createMemoryGrid(level: number): MemoryTile[] {
  const count = getMemorySequenceLength(level);
  const tiles: MemoryTile[] = Array.from({ length: MEMORY_GRID_SIZE }, (_, id) => ({
    id,
    number: null,
    isVisible: false,
    isClicked: false,
  }));

  let placed = 0;
  while (placed < count) {
    const idx = Math.floor(Math.random() * MEMORY_GRID_SIZE);
    if (tiles[idx].number === null) {
      tiles[idx].number = placed + 1;
      tiles[idx].isVisible = true;
      placed += 1;
    }
  }

  return tiles;
}

export function scoreForMemoryLevelClear(level: number): number {
  return level * 25;
}

export function updateTopTenLeaderboard(
  current: LeaderboardEntry[],
  entry: LeaderboardEntry
): LeaderboardEntry[] {
  return [...current, entry].sort((a, b) => b.score - a.score).slice(0, 10);
}
