import type { Build, Part } from '../src/rules.ts';

export type Short = [id: Part['id'], slot: string, stitches?: number, level?: number, by?: string];
export const build = (body: Build['body'], ...parts: Short[]): Build => ({
  ...{ owner: 'x', name: 'x', body },
  parts: parts.map(([id, slot, stitches = 2, level = 1, by]) => ({ id, slot, stitches, level, by })),
});
