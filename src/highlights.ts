import ids from './highlights.json';

/** F1 공식 하이라이트. 공식 영상은 다른 사이트 안에서 재생이 막혀 있어 유튜브로 연다. */
export function highlightLink(race: { sessionKey: number; year: number; name: string }): { url: string; official: boolean } {
  const id = (ids as Record<string, string>)[race.sessionKey];
  return id ? { url: `https://www.youtube.com/watch?v=${id}`, official: true }
    : { url: `https://www.youtube.com/results?${new URLSearchParams({ search_query: `FORMULA 1 Race Highlights ${race.year} ${race.name}` })}`, official: false };
}
