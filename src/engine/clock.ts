export const RATES = [1, 2, 5, 10, 20, 30, 60];

/** 재생 시계. 화면과 무관하게 현재 시각만 관리한다. */
export class Clock {
  t: number;
  rate = 1;
  playing = false;
  readonly duration: number;
  private listeners = new Set<() => void>();

  constructor(duration: number, start = 0) { this.duration = duration; this.t = start; }

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private emit() { for (const fn of this.listeners) fn(); }

  /** 실제로 흐른 초만큼 진행한다. 탭이 멈췄다 돌아와도 크게 건너뛰지 않는다. */
  tick(elapsed: number) {
    if (!this.playing) return;
    this.t = Math.min(this.duration, this.t + Math.min(Math.max(elapsed, 0), 0.25) * this.rate);
    if (this.t >= this.duration) this.playing = false;
    this.emit();
  }
  seek(t: number) { this.t = Math.min(this.duration, Math.max(0, Number.isFinite(t) ? t : 0)); this.emit(); }
  toggle() {
    if (!this.playing && this.t >= this.duration) this.t = 0;
    this.playing = !this.playing;
    this.emit();
  }
  setRate(rate: number) { this.rate = rate; this.emit(); }
  stepRate(dir: 1 | -1) {
    const i = RATES.indexOf(this.rate);
    this.setRate(RATES[Math.min(RATES.length - 1, Math.max(0, i + dir))]);
  }
}
