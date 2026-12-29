import type { Driver, Race } from '../../shared/types.ts';
import { profileAt } from '../engine/profile.ts';

const COUNTRY: Record<string, string> = {
  American: '미국', Argentine: '아르헨티나', Australian: '호주', Brazilian: '브라질', British: '영국', Canadian: '캐나다', Chinese: '중국', Danish: '덴마크', Dutch: '네덜란드',
  Finnish: '핀란드', French: '프랑스', German: '독일', Italian: '이탈리아', Japanese: '일본', Mexican: '멕시코', Monegasque: '모나코', 'New Zealander': '뉴질랜드', Spanish: '스페인', Thai: '태국',
};

export function Profile({ race, driver }: { race: Race; driver: Driver }) {
  const p = profileAt(race, driver.code);
  if (!p) return <p className="profile muted">경력 기록이 없습니다.</p>;
  const brief = !p.starts ? 'F1 데뷔전' : [
    p.titles.length && `챔피언 ${p.titles.length}회`, p.wins && `우승 ${p.wins}회`, p.podiums ? `포디움 ${p.podiums}회` : `출전 ${p.starts}회 · 포디움 없음`,
  ].filter(Boolean).join(' · ');
  const rows: [string, string][] = [
    ['국적', `${COUNTRY[p.nationality] ?? p.nationality} · ${p.age}세`],
    ['월드 챔피언', p.titles.length ? p.titles.join(', ') : '없음'],
    ['우승', p.wins ? `${p.wins}회 (첫 우승 ${p.firstWin?.name})` : '없음'],
    ['포디움', p.podiums ? `${p.podiums}회` : '없음'],
    ['예선 1위', p.topQualifying ? `${p.topQualifying}회` : '없음'],
    ['출전', p.debut ? `${p.starts}회 (데뷔 ${p.debut.name})` : '이 경기가 데뷔전'],
  ];
  return (
    <details className="profile">
      <summary><b>{brief}</b> <span className="muted">프로필</span></summary>
      <dl>{rows.map(([k, v]) => <div key={k}><dt className="muted">{k}</dt><dd>{v}</dd></div>)}</dl>
      <p className="muted">이 경기 직전까지의 그랑프리 기록입니다.{p.staleSince && ` ${p.staleSince} 이후 경기는 빠져 있을 수 있습니다.`}</p>
    </details>
  );
}
