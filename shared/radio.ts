import type { CarPart } from './types.ts';

/** 팀 라디오 한 건. src/radio/<session_key>.json에 담긴다. */
export interface RadioCall {
  /** 녹음이 끝난 무렵의 실제 시각 (ISO) */
  at: string;
  driver: number;
  /** 콜의 종류. 예: 피트·타이어 */
  topic: string;
  /** 한국어로 옮긴 내용. 받아쓰기를 믿기 어려우면 null */
  ko: string | null;
  en: string | null;
  url: string;
  /** 콜이 차량 이상을 말하면 그 부위 */
  part?: CarPart;
}

const HOUR = 3600_000;
export const RADIO_URL = /^https:\/\/livetiming\.formula1\.com\/static\/[^\s?#]+_(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})\.mp3$/;

/**
 * 녹음 시각. OpenF1의 date는 여러 건이 한꺼번에 찍힌 경우가 있어 파일 이름의 시각을 쓴다.
 * 파일 이름의 시간대는 한 경기 안에서도 섞여 있으므로, date 직전 90초 안에 들어오는 시간 단위 차이를 찾는다. 없으면 null.
 */
export function radioTime(date: string, url: string): number | null {
  const m = RADIO_URL.exec(url), published = Date.parse(date);
  if (!m || Number.isNaN(published)) return null;
  const local = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  const offset = Math.round((local - published) / HOUR);
  if (Math.abs(offset) > 14) return null;
  const at = local - offset * HOUR, lag = published - at;
  return lag >= -10_000 && lag <= 90_000 ? at : null;
}
