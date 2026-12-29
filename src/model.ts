import type { Race } from '../shared/types.ts';
import type { SimParams } from './engine/simulate.ts';
import type { Learned } from './engine/strategy.ts';
import raw from './model.json' with { type: 'json' };

interface Model {
  made: string; races: number; dry: number;
  cov: number[][]; mu: number[]; priors: Record<string, number[]>; circuits: Record<string, number[]>;
  spread: Learned['spread']; hardLife: number;
  folds: SimParams[]; fold: Record<string, number>; full: SimParams;
}
export const MODEL = raw as unknown as Model;

/** 보고 있는 경기의 결과를 미리 배우지 않은 값. 새 경기는 같은 서킷의 값, 그것도 없으면 전체 평균을 쓴다. */
export const learnedFor = (race: Race): Learned => ({ prior: { mu: MODEL.priors[race.sessionKey] ?? MODEL.circuits[race.circuit] ?? MODEL.mu, cov: MODEL.cov }, spread: MODEL.spread, hardLife: MODEL.hardLife });
export const paramsFor = (race: Race): SimParams => MODEL.folds[MODEL.fold[race.sessionKey]] ?? MODEL.full;
