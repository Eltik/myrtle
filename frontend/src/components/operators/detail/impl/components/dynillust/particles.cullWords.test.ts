import { describe, expect, it } from "vitest";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

const WORK = await import("./particles");

const f = Math.fround;

function seeded(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** An independent single-precision form of the same sums, each product and sum its own rounding. */
function reference(box: number[][], l2w: number[], pos: number[], k = [1, 1, 1]): number[][] {
    const c = [0, 1, 2].map((i) => f(f(box[0][i] + box[1][i]) * 0.5));
    const e = [0, 1, 2].map((i) => f(f(box[1][i] - box[0][i]) * 0.5));
    const at = (i: number, j: number) => f(l2w[3 * j + i]);
    const centre = [0, 1, 2].map((i) => {
        const a = f(at(i, 0) * c[0]);
        const b = f(at(i, 1) * c[1]);
        const d = f(at(i, 2) * c[2]);
        return f(f(f(a + b) + d) + f(pos[i]));
    });
    const extent = [0, 1, 2].map((i) => {
        const a = f(f(Math.abs(f(at(i, 0) * k[0]))) * e[0]);
        const b = f(f(Math.abs(f(at(i, 1) * k[1]))) * e[1]);
        const d = f(f(Math.abs(f(at(i, 2) * k[2]))) * e[2]);
        return f(f(a + b) + d);
    });
    return [centre, extent];
}

const WORDS = { l2w: [0.0123, 0, 0, 0, 0.0117, 0, 0, 0, 0.01].map(f), pos: [-6.1, 0.4, 90].map(f), scale: [0.0123, 0.0117, 0.01].map(f) };

describe("the culling box through the engine's transform words", () => {
    it("is the words' column-major product plus the words' place, every product and sum rounded to binary32", () => {
        const box = [
            [-12.5, -3.25, -1],
            [20.75, 8.5, 2],
        ];
        expect(WORK.cullWorldBoxWords(box, WORDS, [0, 0, 0], null)).toEqual(reference(box, WORDS.l2w, WORDS.pos));
        const turned = { l2w: [0.0031, 0.0099, 0.0003, -0.0094, 0.0042, 0.0011, 0.0002, -0.0008, 0.0101].map(f), pos: [1.5, -2.25, 90.5].map(f) };
        expect(WORK.cullWorldBoxWords(box, turned, [0, 0, 0], null)).toEqual(reference(box, turned.l2w, turned.pos));
    });

    it("every word of the result is a binary32 value, and a words-only box needs no container chain", () => {
        const [c, e] = WORK.cullWorldBoxWords(
            [
                [-1.1, -2.2, -3.3],
                [4.4, 5.5, 6.6],
            ],
            WORDS,
            [0, 0, 0],
            null,
        );
        for (const v of [...c, ...e]) expect(f(v)).toBe(v);
    });

    it("takes the place from the container's chain, in single precision, when the exported words carry none", () => {
        const m = { a: 1.0000001, b: 0, c: 0, d: 0.9999999, tx: 321.123456789, ty: -77.7654321 };
        const exported = { l2w: WORDS.l2w, scale: WORDS.scale };
        const [c] = WORK.cullWorldBoxWords(
            [
                [0, 0, 0],
                [0, 0, 0],
            ],
            exported,
            [10.5, -3.25, 4],
            m,
        );
        const s = f(0.01);
        const place = [f(f(f(f(s * m.a) * 10.5) + f(f(-s * m.c) * -3.25)) + f(s * m.tx)), f(f(f(f(-s * m.b) * 10.5) + f(f(s * m.d) * -3.25)) + f(-s * m.ty)), f(f(s * 4) + 90)];
        expect(c).toEqual(place);
    });

    it("aligns each column by the largest scale over its own, the words' scale when the system carries none", () => {
        const box = [
            [-1, -1, -1],
            [1, 1, 1],
        ];
        const k = WORDS.scale.map((v) => f(Math.max(...WORDS.scale.map(Math.abs)) / v));
        expect(WORK.cullWorldBoxWords(box, WORDS, [0, 0, 0], null, true)).toEqual(reference(box, WORDS.l2w, WORDS.pos, k));
        const own = [0.5, 1, 2];
        const kOwn = own.map((v) => f(2 / v));
        expect(WORK.cullWorldBoxWords(box, WORDS, [0, 0, 0], null, true, own)).toEqual(reference(box, WORDS.l2w, WORDS.pos, kOwn));
    });

    it("lists a box the double matrix chain culls: within an ulp of a plane the two disagree and the words' sums decide", () => {
        const next = seeded(20260811);
        let apart = 0;
        for (let n = 0; n < 6000; n++) {
            const a = f(0.005 + next() * 0.02);
            const l2w = [a, 0, 0, 0, a, 0, 0, 0, f(0.01)];
            const half = f(0.5 + next() * 40);
            const shift = f(-6.4 - a * half + (next() - 0.5) * 2e-6);
            const box = [
                [f(shift / a - half), -1, -1],
                [f(shift / a + half), 1, 1],
            ];
            const words = { l2w, pos: [0, 0, 90] };
            const [c, e] = WORK.cullWorldBoxWords(box, words, [0, 0, 0], null);
            expect([c, e]).toEqual(reference(box, l2w, [0, 0, 90]));
            const lin = [100 * a, 0, 0, 0, 100 * a, 0, 0, 0, 1];
            const [oc, oe] = WORK.cullWorldBox(box, lin, [0, 0, 0], { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 });
            if (WORK.cullListed(c, e) !== WORK.cullListed(oc, oe)) apart++;
        }
        expect(apart).toBeGreaterThan(0);
    });
});
