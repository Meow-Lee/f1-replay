/** 저장 형식이 바뀌면 올린다. 버전이 다른 파일은 원본 캐시로 다시 만든다. */
export const FORMAT_VERSION = 9;

/** 모든 시각은 타임라인 시작(t0)부터의 초 단위다. */
export interface Race {
  version: number;
  sessionKey: number;
  year: number;
  name: string;
  circuit: string;
  country: string;
  /** 타임라인 0초의 실제 시각 (ISO) */
  t0: string;
  duration: number;
  raceStart: number;
  /** 체커기 시각. 기록이 없으면 null */
  raceEnd: number | null;
  totalLaps: number;
  /** OpenF1에 피트 기록이 통째로 없는 경기가 있다. */
  hasPits: boolean;
  drivers: Driver[];
  events: RaceEvent[];
  periods: Period[];
  weather: Weather[];
  track: Track;
  positionGaps: PositionGap[];
}

export interface Driver {
  number: number;
  code: string;
  name: string;
  team: string;
  color: string;
  /** 같은 팀의 두 번째 드라이버. 색이 같으므로 모양으로 구분한다. */
  second: boolean;
  laps: Lap[];
  stints: Stint[];
  pits: Pit[];
  positions: [t: number, position: number][];
  gaps: { t: number[]; leader: Gap[]; ahead: Gap[] };
  result: Result | null;
  /** 차가 멈춘 시각. 완주했으면 null */
  retiredAt: number | null;
}

/** 초, "+1 LAP" 같은 문자열, 또는 기록 없음 */
export type Gap = number | string | null;

export interface Lap { n: number; start: number; time: number | null; s1: number | null; s2: number | null; s3: number | null; pitOut: boolean }
export interface Stint { from: number; to: number; compound: string | null; ageAtStart: number | null }
/** stopped가 false면 멈추지 않고 피트레인을 지나가기만 한 것이다 (세이프티카 유도, 드라이브스루). */
export interface Pit { lap: number; enter: number; exit: number; lane: number; stop: number | null; stopped: boolean; reasons: PitReason[] }
export type PitReasonKind = 'penalty' | 'red' | 'sc' | 'weather' | 'damage' | 'contact' | 'long';
/** 타이어 교체 말고 기록으로 확인되는 이유. 비어 있으면 일반 타이어 교체다. extra는 평소보다 길었던 초 */
export interface PitReason { kind: PitReasonKind; note: string; extra?: number }
export interface Result { position: number | null; laps: number | null; points: number | null; status: 'finished' | 'dnf' | 'dns' | 'dsq'; gap: Gap }
export interface Weather { t: number; air: number | null; track: number | null; rain: boolean }

/** 도면에서 짚을 수 있는 부위 */
export type CarPart = 'frontWing' | 'nose' | 'wheelFL' | 'wheelFR' | 'wheelRL' | 'wheelRR' | 'floor' | 'sidepod' | 'engine' | 'halo' | 'rearWing';

export type PeriodKind = 'sc' | 'vsc' | 'red' | 'yellow';
export interface Period { kind: PeriodKind; from: number; to: number }

/** OpenF1에 차량 위치가 없거나(missing), 띄엄띄엄하거나 늦게 기록된(poor) 구간 */
export interface PositionGap { kind: 'missing' | 'poor'; from: number; to: number }

export type EventKind = 'start' | 'sc' | 'vsc' | 'red' | 'overtake' | 'pit' | 'retire' | 'penalty' | 'finish';
export interface RaceEvent { t: number; kind: EventKind; text: string; drivers: number[]; lap: number | null }

export interface Track {
  /** 한 바퀴의 좌표 (0.1m 단위). 첫 점이 결승선이고 닫힌 선이다. */
  outline: [number, number][];
  pitLane: [number, number][];
  corners: { label: string; x: number; y: number; angle: number }[];
  /** 공식 지도 방향으로 돌리는 각도 (도) */
  rotation: number;
  /** 실제 지도와의 대응. 맞는 서킷이 없으면 null */
  geo: Geo | null;
}

export interface Geo {
  circuit: string;
  /** 지도 위 트랙과의 평균 오차 (m) */
  error: number;
  /** 트랙 좌표 → 웹 지도 좌표(0~1) 변환. 캔버스 변환과 같은 순서다. */
  m: [number, number, number, number, number, number];
}

export interface RaceListItem {
  sessionKey: number; year: number; name: string; circuit: string; country: string; date: string;
  /** 바로 재생 가능 */
  ready: boolean;
}

export interface PrepareStatus {
  phase: 'idle' | 'race' | 'telemetry' | 'done' | 'error';
  done: number;
  total: number;
  /** 텔레메트리를 기다리지 않고 재생할 수 있는지 */
  playable: boolean;
  error?: string;
}
