export const MAX_FRAME_STEP = 0.1;

/** Seconds a looping visual has run on the stage clock: a frame steps at most `MAX_FRAME_STEP` as the effect stage does, so a hidden tab stops it; held (reduced motion) stays at 0; a new epoch (a landing or a fresh run) restarts it. */
export class StageSeconds {
    private last: number | null = null;
    private epoch: unknown;
    private value = 0;

    at(nowMs: number, epoch?: unknown, held = false): number {
        if (epoch !== undefined && epoch !== this.epoch) {
            this.epoch = epoch;
            this.value = 0;
            this.last = null;
        }
        if (!held && this.last !== null) this.value += Math.min(Math.max(0, nowMs - this.last) / 1000, MAX_FRAME_STEP);
        this.last = nowMs;
        return held ? 0 : this.value;
    }

    resume(nowMs: number): void {
        this.last = nowMs;
    }
}
