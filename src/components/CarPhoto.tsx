import photos from '../photos.json';

/** 그 시즌 그 팀의 차. 사진 속 차가 고른 드라이버의 것은 아닐 수 있어 차량 이름만 적는다. */
export function CarPhoto({ year, team, color, large }: { year: number; team: string | null; color: string; large?: boolean }) {
  const p = photos.find(x => x.year === year && x.team === team);
  return (
    <figure className={large ? 'car large' : 'car'}>
      <div className="frame" style={{ background: color }}>{p && <img key={p.file} src={`photos/${p.file}`} alt={`${year} 시즌 ${p.car} 옆모습`} />}</div>
      <figcaption>
        <span>{p ? p.car : team ?? `${year} 시즌`}</span>
        {p && <span className="muted">사진: <a href={p.source} target="_blank" rel="noreferrer">{p.author}</a> · {p.licenseUrl ? <a href={p.licenseUrl} target="_blank" rel="noreferrer">{p.license}</a> : p.license}</span>}
      </figcaption>
    </figure>
  );
}
