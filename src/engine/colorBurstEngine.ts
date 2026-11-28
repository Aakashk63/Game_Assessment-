export interface ColorPuzzle {
  gridSize: number;
  baseColor: string;
  targetColor: string;
  targetIndex: number;
  timeLimitSeconds: number;
}

export function getGridSizeForLevel(level: number): number {
  if (level > 45) return 8;
  if (level > 30) return 7;
  if (level > 20) return 6;
  if (level > 12) return 5;
  if (level > 6) return 4;
  if (level > 2) return 3;
  return 2;
}

export function getColorTimeLimit(level: number): number {
  return Math.max(3, 15 - level * 0.2);
}

export function generateColorPuzzle(level: number): ColorPuzzle {
  const gridSize = getGridSizeForLevel(level);
  const hue = Math.floor(Math.random() * 360);
  const sat = Math.floor(Math.random() * 60) + 20;
  const light = Math.floor(Math.random() * 50) + 25;
  const delta = Math.max(2, 20 - Math.floor(level / 2.5));
  const targetLight = light > 50 ? light - delta : light + delta;

  return {
    gridSize,
    baseColor: `hsl(${hue}, ${sat}%, ${light}%)`,
    targetColor: `hsl(${hue}, ${sat}%, ${targetLight}%)`,
    targetIndex: Math.floor(Math.random() * (gridSize * gridSize)),
    timeLimitSeconds: getColorTimeLimit(level),
  };
}

export const COLOR_BURST_POINTS_PER_HIT = 10;

