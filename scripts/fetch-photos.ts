/** 시즌·팀별 레이싱카 사진을 위키미디어 공용에서 받는다: node scripts/fetch-photos.ts */
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const UA = { 'user-agent': 'f1-replay-photos/1.0 (non-commercial personal project)' };
const FREE = /^(CC0|CC BY(-SA)? \d|Public domain)/i;
const WIDTH = 1280;

/** [OpenF1 팀 이름, 차량 이름, 위키백과 문서 제목, 대신 쓸 공용 파일 이름] */
type Car = [team: string, car: string, title: string, file?: string];
const CARS: Record<number, Car[]> = {
  2023: [
    ['Red Bull Racing', 'Red Bull RB19', 'Red Bull Racing RB19'], ['Mercedes', 'Mercedes W14', 'Mercedes W14'], ['Ferrari', 'Ferrari SF-23', 'Ferrari SF-23'],
    ['McLaren', 'McLaren MCL60', 'McLaren MCL60'], ['Aston Martin', 'Aston Martin AMR23', 'Aston Martin AMR23'], ['Alpine', 'Alpine A523', 'Alpine A523'],
    ['Williams', 'Williams FW45', 'Williams FW45'], ['AlphaTauri', 'AlphaTauri AT04', 'AlphaTauri AT04'], ['Alfa Romeo', 'Alfa Romeo C43', 'Alfa Romeo C43'], ['Haas F1 Team', 'Haas VF-23', 'Haas VF-23'],
  ],
  2024: [
    ['Red Bull Racing', 'Red Bull RB20', 'Red Bull Racing RB20'], ['Mercedes', 'Mercedes W15', 'Mercedes W15'], ['Ferrari', 'Ferrari SF-24', 'Ferrari SF-24'],
    ['McLaren', 'McLaren MCL38', 'McLaren MCL38'], ['Aston Martin', 'Aston Martin AMR24', 'Aston Martin AMR24'], ['Alpine', 'Alpine A524', 'Alpine A524'],
    ['Williams', 'Williams FW46', 'Williams FW46'], ['RB', 'RB VCARB 01', 'RB VCARB 01'], ['Kick Sauber', 'Kick Sauber C44', 'Kick Sauber C44'], ['Haas F1 Team', 'Haas VF-24', 'Haas VF-24'],
  ],
  2025: [
    ['Red Bull Racing', 'Red Bull RB21', 'Red Bull Racing RB21'], ['Mercedes', 'Mercedes W16', 'Mercedes W16'], ['Ferrari', 'Ferrari SF-25', 'Ferrari SF-25'],
    ['McLaren', 'McLaren MCL39', 'McLaren MCL39'], ['Aston Martin', 'Aston Martin AMR25', 'Aston Martin AMR25'], ['Alpine', 'Alpine A525', 'Alpine A525'],
    ['Williams', 'Williams FW47', 'Williams FW47'], ['Racing Bulls', 'Racing Bulls VCARB 02', 'Racing Bulls VCARB 02'], ['Kick Sauber', 'Kick Sauber C45', 'Kick Sauber C45'], ['Haas F1 Team', 'Haas VF-25', 'Haas VF-25'],
  ],
  2026: [
    ['Red Bull Racing', 'Red Bull RB22', 'Red Bull Racing RB22'], ['Mercedes', 'Mercedes W17', 'Mercedes W17'], ['Ferrari', 'Ferrari SF-26', 'Ferrari SF-26'],
    ['McLaren', 'McLaren MCL40', 'McLaren MCL40'], ['Aston Martin', 'Aston Martin AMR26', 'Aston Martin AMR26'], ['Alpine', 'Alpine A526', 'Alpine A526'],
    ['Williams', 'Williams FW48', 'Williams FW48'], ['Racing Bulls', 'Racing Bulls VCARB 03', 'Racing Bulls VCARB 03'], ['Audi', 'Audi R26', 'Audi R26'],
    ['Haas F1 Team', 'Haas VF-26', 'Haas VF-26'], ['Cadillac', 'Cadillac MAC-26', 'Cadillac MAC-26'],
  ],
};

async function request(url: string): Promise<Response> {
  for (let i = 0; ; i++) {
    const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30_000) });
    if (res.ok) return res;
    if (i >= 4 || (res.status !== 429 && res.status < 500)) throw new Error(`${res.status} ${url}`);
    await new Promise(r => setTimeout(r, (Number(res.headers.get('retry-after')) || 3 * (i + 1)) * 1000));
  }
}
const api = async (host: string, params: Record<string, string>) =>
  (await (await request(`https://${host}/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', ...params })}`)).json()).query;
const text = (html: string) => html.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;|\s+/g, ' ').trim();
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');

const cars = Object.entries(CARS).flatMap(([year, list]) => list.map(([team, car, title, file]) => ({ year: Number(year), team, car, title, file })));
const byTitle = new Map<string, string>();
for (let i = 0; i < cars.length; i += 40) {
  const q = await api('en.wikipedia.org', { titles: cars.slice(i, i + 40).map(c => c.title).join('|'), redirects: '1', prop: 'pageimages', piprop: 'name', pilimit: '50' });
  const image = new Map<string, string>(q.pages.map((p: any) => [p.title, p.pageimage]));
  const alias = new Map<string, string>([...(q.normalized ?? []), ...(q.redirects ?? [])].map((r: any) => [r.from, r.to]));
  for (const c of cars.slice(i, i + 40)) { let t = c.title; while (alias.has(t)) t = alias.get(t)!; const f = image.get(t); if (f) byTitle.set(c.title, f); }
}

await mkdir(join(ROOT, 'public/photos'), { recursive: true });
const files = cars.map(c => c.file ?? byTitle.get(c.title));
const info = new Map<string, any>();
const wanted = [...new Set(files.filter(f => f !== undefined))];
for (let i = 0; i < wanted.length; i += 25) {
  const q = await api('commons.wikimedia.org', { titles: wanted.slice(i, i + 25).map(f => `File:${f}`).join('|'), prop: 'imageinfo', iiprop: 'extmetadata|url', iiurlwidth: String(WIDTH), iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl' });
  for (const p of q.pages) if (p.imageinfo) info.set(p.title.slice(5).replaceAll(' ', '_'), p.imageinfo[0]);
}

const out: object[] = [];
for (const [i, c] of cars.entries()) {
  const file = files[i], d = file && info.get(file.replaceAll(' ', '_')), license = d?.extmetadata.LicenseShortName?.value ?? '';
  if (!d) { console.log(`✗ ${c.year} ${c.car}: 사진을 찾지 못함`); continue; }
  if (!FREE.test(license) || !d.extmetadata.Artist) { console.log(`✗ ${c.year} ${c.car}: 쓸 수 없는 라이선스 "${license}"`); continue; }
  const name = `${c.year}-${slug(c.car)}.jpg`, path = join(ROOT, 'public/photos', name);
  if (process.argv.includes('--force') || !await stat(path).catch(() => null)) {
    await writeFile(path, new Uint8Array(await (await request(d.thumburl)).arrayBuffer()));
    await new Promise(r => setTimeout(r, 300));
  }
  out.push({ year: c.year, team: c.team, car: c.car, file: name, author: text(d.extmetadata.Artist.value), license, licenseUrl: d.extmetadata.LicenseUrl?.value ?? null, source: d.descriptionurl });
}
await writeFile(join(ROOT, 'src/photos.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`${out.length}/${cars.length}장`);
