import { tyresAround } from '../shared/pits.ts';
import type { Driver, Period, PitReason } from '../shared/types.ts';

/** 평소 정차보다 이만큼(초) 길면 타이어 교체 말고 다른 일이 있었다고 본다. */
const LONG = 4;
/** 충돌 뒤 이 시간 안에 들어오면 충돌과 관련이 있을 수 있다. */
const CONTACT = 420;
const WET = new Set(['INTERMEDIATE', 'WET']);
const median = (v: number[]) => (v.length ? [...v].sort((a, b) => a - b)[v.length >> 1] : null);
const NAME: Record<string, string> = { 'TRACK LIMITS': '트랙 이탈', 'CAUSING A COLLISION': '충돌 유발', 'SPEEDING IN THE PIT LANE': '피트레인 과속', 'UNSAFE RELEASE': '위험한 피트 출발', 'STARTING PROCEDURE INFRINGEMENT': '출발 절차 위반' };

/** 심판 기록, 정차 시간, 타이어로 피트스톱의 이유를 가린다. 근거가 없으면 지어내지 않는다. */
export function addPitReasons(drivers: Driver[], control: { t: number; row: Record<string, any> }[], periods: Period[]): void {
  const messages = control.map(c => ({ t: c.t, text: String(c.row.message ?? '') }));
  const during = (kind: Period['kind'], from: number, to: number) => periods.some(p => p.kind === kind && p.from < to && p.to > from);
  const green = drivers.flatMap(d => d.pits.filter(p => p.stopped && p.stop !== null && !during('red', p.enter - 60, p.exit)).map(p => p.stop!));
  const usual = green.length >= 5 ? median(green) : null;

  for (const d of drivers) {
    const mine = messages.filter(m => new RegExp(`\\b${d.number} \\(`).test(m.text));
    // 페널티 이행은 몇 분 뒤에 알려지기도 하므로, 알림 바로 앞의 피트스톱에 붙인다.
    const served = new Map<number, { seconds: number; why: string }>();
    for (const m of mine) {
      const s = /PENALTY SERVED - (?:(\d+) SECOND)?/.exec(m.text);
      if (!s) continue;
      const seconds = Number(s[1] ?? 0), before = d.pits.map((p, i) => ({ p, i })).filter(x => x.p.enter < m.t && x.p.enter > m.t - 900 && (x.p.stopped || !seconds));
      // 페널티를 채웠다면 그만큼은 서 있었어야 한다.
      const i = (before.findLast(x => x.p.stop !== null && x.p.stop >= seconds + 1) ?? before.findLast(x => x.p.stop === null) ?? before.at(-1))?.i ?? -1;
      if (i >= 0) served.set(i, { seconds, why: / - ([A-Z ]+?)(?: \(\d|$)/.exec(m.text.split(/PENALTY FOR CAR/)[1] ?? '')?.[1] ?? '' });
    }
    d.pits.forEach((p, i) => {
      const reasons: PitReason[] = [], { before, after } = tyresAround(d, p), penalty = served.get(i);
      const red = during('red', p.enter - 60, p.exit);
      if (penalty) reasons.push({ kind: 'penalty', note: `${penalty.seconds ? `${penalty.seconds}초 페널티` : '페널티'} 이행${NAME[penalty.why] ? ` (${NAME[penalty.why]})` : ''}` });
      if (red) reasons.push({ kind: 'red', note: '적기로 경기가 멈춘 동안 교체' });
      else if (p.stopped && during('sc', p.enter, p.exit)) reasons.push({ kind: 'sc', note: '세이프티카 구간이라 시간 손실이 적음' });
      else if (p.stopped && during('vsc', p.enter, p.exit)) reasons.push({ kind: 'sc', note: '가상 세이프티카 구간이라 시간 손실이 적음' });
      if (before?.compound && after?.compound && WET.has(before.compound) !== WET.has(after.compound)) reasons.push({ kind: 'weather', note: WET.has(after.compound) ? '노면이 젖어 빗길용으로 교체' : '노면이 말라 마른 노면용으로 교체' });
      const flag = mine.find(m => /BLACK AND ORANGE/.test(m.text) && m.t > p.enter - CONTACT && m.t <= p.exit);
      if (flag) reasons.push({ kind: 'damage', note: '차량 이상으로 수리 지시(흑주황기)를 받음' });
      const hit = mine.find(m => /COLLISION|CONTACT/.test(m.text) && /INVOLVING/.test(m.text) && !/PIT LANE/.test(m.text) && m.t > p.enter - CONTACT && m.t < p.enter + 120);
      if (hit && !red) {
        const others = [...hit.text.matchAll(/\d+ \(([A-Z]{3})\)/g)].map(m => m[1]).filter(c => c !== d.code);
        reasons.push({ kind: 'contact', note: `피트 전 ${others.length ? `${others.join(', ')}와 ` : ''}충돌 기록${/TURN (\d+)/.test(hit.text) ? ` (${/TURN (\d+)/.exec(hit.text)![1]}번 코너)` : ''}` });
      }
      const extra = p.stop !== null && usual !== null && !red ? p.stop - (penalty?.seconds ?? 0) - usual : 0;
      if (p.stopped && extra >= LONG) reasons.push({ kind: 'long', note: `평소보다 ${extra.toFixed(1)}초 긴 정차`, extra: Math.round(extra * 10) / 10 });
      p.reasons = reasons;
    });
  }
}
