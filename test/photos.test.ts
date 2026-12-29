import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import photos from '../src/photos.json';

/** OpenF1이 쓰는 팀 이름 */
const BASE = ['Alpine', 'Aston Martin', 'Ferrari', 'Haas F1 Team', 'McLaren', 'Mercedes', 'Red Bull Racing', 'Williams'];
const TEAMS: Record<number, string[]> = { 2023: [...BASE, 'Alfa Romeo', 'AlphaTauri'], 2024: [...BASE, 'Kick Sauber', 'RB'], 2025: [...BASE, 'Kick Sauber', 'Racing Bulls'], 2026: [...BASE, 'Audi', 'Cadillac', 'Racing Bulls'] };

describe('차량 사진', () => {
  it.each(Object.keys(TEAMS).map(Number))('%i 시즌 모든 팀에 한 장씩 있다', y => {
    expect(photos.filter(p => p.year === y).map(p => p.team).sort()).toEqual([...TEAMS[y]].sort());
  });
  it('파일이 있고, 촬영자와 자유 이용 라이선스가 적혀 있다', () => {
    for (const p of photos) {
      const f = join(import.meta.dirname, '../public/photos', p.file);
      expect(existsSync(f) && statSync(f).size > 20_000, p.file).toBe(true);
      expect(p.author).toBeTruthy();
      expect(p.license).toMatch(/^(CC0|CC BY(-SA)? \d|Public domain)/i);
      expect(p.source).toMatch(/^https:\/\/commons\.wikimedia\.org\//);
    }
  });
});
