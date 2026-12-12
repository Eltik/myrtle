import { describe, expect, it } from "vitest";
import TURNED from "./particles.trailTurn.fixture.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

const WORK = await import("./particles");

describe("a joint trail under a script's turn, on the engine's numbers", () => {
    const f = Math.fround;
    const bits = (v: number) => new Uint32Array(new Float32Array([v]).buffer)[0];
    const flt = (b: number) => new Float32Array(new Uint32Array([b]).buffer)[0];
    type Head = { stem: string; name: string; turn: number[]; world: boolean; view: number[]; object: number[]; cam: number[]; back: number[] };
    type Curve = { keys: number[][]; scalar: number } | null;
    type Path = Head & { mode: number; shift: number; min: number; curve: Curve; clocks: number[][]; parts: { half: number; width: number; life: number; frames: { pos: number[]; verts: number[][] }[] }[] };
    const PATHS = TURNED.paths as Path[];
    const RIBBONS = TURNED.ribbons as (Head & { sets: number; vertices: number })[];
    const single = <T>(run: () => T): T => {
        WORK.J.single = true;
        try {
            return run();
        } finally {
            WORK.J.single = false;
        }
    };
    // The engine's product of the view and the object's matrix, column by column: V0 m0 + (V1 m1 + V2 m2), the last with V3 added first.
    const viewTimes = (v: number[], m: number[]): number[] =>
        [0, 1, 2, 3].flatMap((j) => [
            ...[0, 1, 2].map((i) => {
                const s = f(f(v[i] * m[4 * j]) + f(f(v[4 + i] * m[4 * j + 1]) + f(v[8 + i] * m[4 * j + 2])));
                return j === 3 ? f(v[12 + i] + s) : s;
            }),
            j === 3 ? 1 : 0,
        ]);
    // The model's stand-in for the width curve: straight between the keys, times the scalar.
    const widthOf = (c: NonNullable<Curve>, t: number): number => {
        const k = c.keys.map(([a, b]) => [f(a), f(b)]);
        for (let i = 0; i + 1 < k.length; i++) if (t <= k[i + 1][0] || i + 2 === k.length) return f(f(c.scalar) * f(k[i][1] + f(f(k[i + 1][1] - k[i][1]) * f(f(t - k[i][0]) / f(k[i + 1][0] - k[i][0])))));
        return 0;
    };

    it("the job's first matrix is the view times the system's matrix under the stored root rotation, its second the view's inverse; a World system's is the view alone", () => {
        for (const r of PATHS) {
            expect(r.world).toBe(false);
            expect(viewTimes(r.view, r.object).map(bits)).toEqual(r.cam.map(bits));
            expect(r.back.slice(12, 15)).toEqual([-r.view[12], -r.view[13], r.view[14]]);
            expect([r.back[0], r.back[5], r.back[10]]).toEqual([1, 1, -1]);
        }
        expect(PATHS.filter((r) => r.turn[0] !== 0 || r.turn[1] !== 0).map((r) => `${r.stem}/${r.name}`)).toEqual(["avg_guafeng_01/fengxian_dm", "avg_daoguang_red/trail", "avg_daoguang_red/trail"]);
        expect(PATHS.filter((r) => r.turn.every((t) => t === 0))).toHaveLength(2);
        for (const r of RIBBONS) {
            expect(r.world).toBe(true);
            expect(r.cam.map(bits)).toEqual(r.view.map(bits));
            expect(r.object).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
        }
        expect(RIBBONS.map((r) => r.turn)).toEqual([
            [0, 180, 0],
            [0, 180, 0],
            [0, 180, 0],
            [0, 180, 0],
        ]);
    });

    it("the update, the line and the job over a turned system's own lanes give the engine's vertices to the bit", () => {
        let [verts, laid, curved] = [0, 0, 0];
        for (const row of PATHS) {
            const c = row.curve;
            if (c) curved += 1;
            for (const part of row.parts) {
                const [hist, zs, last]: number[][] = [[], [], []];
                row.clocks.forEach(([dt, clock], i) => {
                    const { pos, verts: want } = part.frames[i];
                    const n = single(() => {
                        WORK.layJoint(hist, zs, last, pos[0], pos[1], pos[2], clock, row.min, dt, part.life, null, true);
                        return WORK.jointLine(hist, zs, pos, clock, part.life);
                    });
                    laid = Math.max(laid, zs.length);
                    const got: number[][] = [];
                    if (n) {
                        const line = Array.from({ length: n }, (_, k) => WORK.J.line.slice(k * 3, k * 3 + 3));
                        const v = WORK.jointSpan(line, row.cam, row.back, part.half, row.mode, c ? (t) => f(part.half * widthOf(c, t)) : () => part.width, row.shift);
                        for (let k = 0; k < n; k++) {
                            const [a, b] = [
                                [...v.a[k], v.u[k], 1],
                                [...v.b[k], v.u[k], 0],
                            ];
                            got.push(...(k ? [a] : [a, a]), ...(k < n - 1 ? [b] : [b, b]));
                        }
                    }
                    expect(got.map((g) => g.map(bits))).toEqual(want.map((g) => g.map((x) => bits(flt(x)))));
                    verts += got.length;
                });
            }
        }
        expect([PATHS.length, verts, curved]).toEqual([8, 1784, 5]);
        expect(laid).toBeGreaterThan(10);
    });

    it("the view alone on those lanes is another strip: the system's matrix is in the job", () => {
        const row = PATHS[0];
        const part = row.parts[0];
        const [hist, zs, last]: number[][] = [[], [], []];
        let n = 0;
        row.clocks.slice(0, 6).forEach(([dt, clock], i) => {
            const { pos } = part.frames[i];
            n = single(() => {
                WORK.layJoint(hist, zs, last, pos[0], pos[1], pos[2], clock, row.min, dt, part.life, null, true);
                return WORK.jointLine(hist, zs, pos, clock, part.life);
            });
        });
        const line = Array.from({ length: n }, (_, k) => WORK.J.line.slice(k * 3, k * 3 + 3));
        const want = part.frames[5].verts;
        const plain = WORK.jointSpan(line, row.view, row.back, part.half, row.mode, () => part.width, row.shift);
        expect(n).toBeGreaterThan(2);
        expect(plain.a[1].map(bits)).not.toEqual(want[2].slice(0, 3));
    });
});
