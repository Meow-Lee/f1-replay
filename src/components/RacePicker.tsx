import { useState } from 'react';
import type { RaceListItem } from '../../shared/types.ts';
import { CarPhoto } from './CarPhoto.tsx';
import { RADIO, useRadioCounts } from '../radio-files.ts';
import { Credits } from './Credits.tsx';

/** 시즌 대표 사진. 결과를 미리 알리지 않도록 성적과 무관하게 골랐다. */
const COVER: Record<number, string> = { 2023: 'Alpine', 2024: 'Kick Sauber', 2025: 'Racing Bulls', 2026: 'Cadillac' };

const day = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric' });

export function RacePicker({ races, error, onRetry, onPick }: { races: RaceListItem[] | null; error: string | null; onRetry: () => void; onPick: (key: number) => void }) {
  const years = [...new Set(races?.map(r => r.year))].sort((a, b) => b - a);
  const [picked, setPicked] = useState<number | null>(null);
  const year = picked ?? years[0];
  const list = races?.filter(r => r.year === year).sort((a, b) => a.date.localeCompare(b.date)) ?? [];
  const radio = useRadioCounts(list.map(r => r.sessionKey));
  return (
    <main className="picker">
      <h1>어느 레이스를 다시 볼까요?</h1>
      {error && <p role="alert">{error} <button onClick={onRetry}>다시 시도</button></p>}
      {!races && !error && <p className="muted">경기 목록을 불러오는 중입니다.</p>}
      {races && <>
        <div className="seg" role="group" aria-label="시즌">
          {years.map(y => <button key={y} aria-pressed={y === year} onClick={() => setPicked(y)}>{y}</button>)}
        </div>
        {year !== undefined && <CarPhoto year={year} team={COVER[year] ?? null} color="#242424" large />}
        <ol className="races">
          {list.map((r, i) => (
            <li key={r.sessionKey}>
              <button onClick={() => onPick(r.sessionKey)}>
                <span className="round">{i + 1}</span>
                <span className="gp">{r.name}</span>
                <span className="muted">{r.circuit}</span>
                <span className="muted date">{day.format(new Date(r.date))}</span>
                <span className="tags">{radio.has(r.sessionKey) && <span className="hasradio">팀 라디오 {radio.get(r.sessionKey)}</span>}{r.ready && <span className="saved">저장됨</span>}</span>
              </button>
            </li>
          ))}
        </ol>
        <p className="muted">처음 여는 경기는 기록을 내려받은 뒤 시작합니다. 보통 1분이 안 걸립니다.{RADIO && ' ‘팀 라디오’ 옆의 숫자는 골라 둔 콜의 수입니다.'}</p>
      </>}
      <Credits />
    </main>
  );
}
