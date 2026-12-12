import { describe, expect, it } from "vitest";
import { chainRows, chainTurn, engineInverse, engineWords, flipTurn, type LocalTrs, quatRows, scriptTurn, unitQuat } from "./transformLaw";
import engineFixture from "./transformLaw.engine.fixture.json";
import fixture from "./transformLaw.fixture.json";

/** A JSON import loses the sign of a zero, so the fixture writes a negative one as "-0". */
function signed<T>(v: T): T {
    if (v === "-0") return -0 as T;
    if (Array.isArray(v)) return v.map(signed) as T;
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, signed(x)])) as T;
    return v;
}

interface Turn {
    rox: number;
    roy: number;
    roz: number;
    flip: number;
    turn: number[];
    root: number[];
}
interface World {
    name: string;
    nodes: number[][];
    turn: number[] | null;
    mats: number[][];
}
const FX = signed(fixture) as unknown as { turns: Turn[]; chains: { kind: string; name: string; turn: number; chain: number[][]; q: number[] }[]; worlds: World[] };

const differing = (got: readonly number[], want: readonly number[]) => got.filter((v, i) => !Object.is(v, want[i])).length + Math.abs(got.length - want.length);
const links = (chain: number[][]) => chain.map((c) => ({ rot: c.slice(0, 4), scale: c.slice(4, 7) }));

describe("a script's turn as the client stores it", () => {
    it("adds the flip's half turn in single precision, about y for 1 and about x for 2", () => {
        let floats = 0;
        for (const t of FX.turns) {
            expect(differing(flipTurn(t.rox, t.roy, t.roz, t.flip), t.turn), `${t.rox} ${t.roy} ${t.roz} flip ${t.flip}`).toBe(0);
            floats += 3;
        }
        expect(floats).toBe(360);
        expect(FX.turns.filter((t) => t.flip === 1).length).toBeGreaterThan(0);
        expect(FX.turns.filter((t) => t.flip === 2).length).toBeGreaterThan(0);
        expect(flipTurn(0.1, 0.1, 0.1, 1)).toEqual([Math.fround(0.1), Math.fround(Math.fround(0.1) + 180), Math.fround(0.1)]);
        expect(flipTurn(5, 6, 7, 3)).toEqual([5, 6, 7]);
    });

    it("gives the root rotation the engine stored for every turn the scripts use, word for word", () => {
        let words = 0;
        for (const t of FX.turns) {
            expect(differing(scriptTurn(t.turn), t.root), `${t.turn}`).toBe(0);
            words += 4;
        }
        expect(words).toBe(480);
    });

    it("keeps the sign of a zero the engine's zero terms leave", () => {
        const half = FX.turns.find((t) => t.turn[0] === 0 && t.turn[1] === 180 && t.turn[2] === 0);
        expect(half).toBeDefined();
        expect(scriptTurn([0, 180, 0]).map((v) => Object.is(v, -0))).toEqual((half as Turn).root.map((v) => Object.is(v, -0)));
        expect(scriptTurn([0, 0, 0])).toEqual([0, 0, 0, 1]);
    });

    it("stores a rotation divided by its length, and the identity under the engine's floor", () => {
        expect(unitQuat([0, 0, 0, 0])).toEqual([0, 0, 0, 1]);
        expect(unitQuat([1e-16, 0, 0, 0])).toEqual([0, 0, 0, 1]);
        const f = Math.fround;
        const d = f(f(f(f(0.3) * f(0.3)) + f(f(0.4) * f(0.4))) + f(f(f(0.5) * f(0.5)) + f(f(0.6) * f(0.6))));
        expect(unitQuat([0.3, 0.4, 0.5, 0.6])).toEqual([0.3, 0.4, 0.5, 0.6].map((v) => f(f(v) / f(Math.sqrt(d)))));
    });
});

describe("a particle system's world turn under a script's turn", () => {
    it("is the engine's on every folded and framed quad and joint trail a script turns, word for word", () => {
        let words = 0;
        const kinds = new Set<string>();
        for (const c of FX.chains) {
            expect(differing(chainTurn(links(c.chain), FX.turns[c.turn].root), c.q), c.name).toBe(0);
            words += 4;
            kinds.add(c.kind);
        }
        expect(words).toBe(632);
        expect([...kinds].sort()).toEqual(["fold", "framed", "trail"]);
    });

    it("takes the root's rotation from the script and nothing else of the root's own", () => {
        const c = FX.chains.find((x) => x.chain.length > 2 && FX.turns[x.turn].root.some((v, i) => v !== [0, 0, 0, 1][i]));
        expect(c).toBeDefined();
        if (!c) return;
        const spun = c.chain.map((row, i) => (i === c.chain.length - 1 ? [0.5, 0.5, 0.5, 0.5, ...row.slice(4)] : row));
        expect(chainTurn(links(spun), FX.turns[c.turn].root)).toEqual(chainTurn(links(c.chain), FX.turns[c.turn].root));
        expect(chainTurn(links(spun))).not.toEqual(chainTurn(links(c.chain)));
    });

    it("mirrors a child's turn by the signs of its parent's scale", () => {
        const own = [0.1, 0.2, 0.3, Math.sqrt(1 - 0.14)];
        const parent = (scale: number[]) =>
            chainTurn([
                { rot: own, scale: [1, 1, 1] },
                { rot: [0, 0, 0, 1], scale },
            ]);
        const [x, y, z, w] = parent([1, 1, 1]);
        expect(parent([-1, 1, 1])).toEqual([x, -y, -z, w]);
        expect(parent([1, -1, 1])).toEqual([-x, y, -z, w]);
        expect(parent([1, 1, -1])).toEqual([-x, -y, z, w]);
        expect(parent([-1, -1, 1])).toEqual([-x, -y, z, w]);
        expect(parent([-0, 1, 1])).toEqual(parent([-1, 1, 1]));
    });
});

describe("a node's world matrix", () => {
    const trs = (n: number[]): LocalTrs => ({ pos: n.slice(0, 3), rot: n.slice(3, 7), scale: n.slice(7, 10) });
    const chainOf = (w: World, i: number): LocalTrs[] => {
        const out: LocalTrs[] = [];
        for (let k = i; k >= 0; k = w.nodes[k][10]) out.push(trs(w.nodes[k]));
        return out;
    };

    it("is the engine's on rest, animated and turned hierarchies, word for word", () => {
        let words = 0;
        let turned = 0;
        for (const w of FX.worlds) {
            const root = w.turn ? scriptTurn(w.turn) : null;
            if (root) turned += 1;
            w.mats.forEach((want, i) => {
                expect(differing(chainRows(chainOf(w, i), root), want), `${w.name} node ${i}`).toBe(0);
                words += 12;
            });
        }
        expect(words).toBe(5412);
        expect(turned).toBe(12);
    });

    it("multiplies from the node upwards: the same chain taken from the root down rounds otherwise somewhere", () => {
        const f = Math.fround;
        let apart = 0;
        for (const w of FX.worlds) {
            if (w.turn) continue;
            const down: number[][] = [];
            w.nodes.forEach((n, i) => {
                const local = chainRows([trs(n)]);
                const p = n[10] >= 0 ? down[n[10]] : null;
                down.push(p ? local.map((_, k) => (k % 4 === 3 ? f(p[k] + f(f(p[k - 3] * local[3]) + f(f(p[k - 2] * local[7]) + f(p[k - 1] * local[11])))) : f(f(p[k - (k % 4)] * local[k % 4]) + f(f(p[k - (k % 4) + 1] * local[4 + (k % 4)]) + f(p[k - (k % 4) + 2] * local[8 + (k % 4)]))))) : [...local]);
                apart += differing(down[i], w.mats[i]);
            });
        }
        expect(apart).toBeGreaterThan(0);
    });

    it("rounds what it is handed to single precision before any product", () => {
        const f = Math.fround;
        const q = [0.1, 0.2, 0.3, Math.sqrt(0.86)];
        const t = { pos: [1.1, 2.2, 3.3], rot: q, scale: [1.3, 0.7, 2.1] };
        const r = { pos: t.pos.map(f), rot: q.map(f), scale: t.scale.map(f) };
        expect(quatRows(q)).toEqual(quatRows(q.map(f)));
        expect(chainRows([t, t])).toEqual(chainRows([r, r]));
        expect(chainTurn([t, t], q)).toEqual(chainTurn([r, r], q.map(f)));
        expect(quatRows(q)[1]).not.toBe(2 * q[0] * q[1] - 2 * q[3] * q[2]);
        let seed = 12345;
        const next = () => {
            seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
            return seed / 4294967296 - 0.5;
        };
        for (let k = 0; k < 200; k++) {
            const v = [next(), next(), next(), next()];
            expect(quatRows(v), `${v}`).toEqual(quatRows(v.map(f)));
        }
    });

    it("keeps the Euler product's zero terms on the turns about one axis", () => {
        const zeros = (q: number[]) => q.map((v) => (Object.is(v, -0) ? "-0" : v === 0 ? "0" : "x")).join(" ");
        for (const t of FX.turns) expect(zeros(scriptTurn(t.turn)), `${t.turn}`).toBe(zeros(t.root));
    });

    it("builds a rotation's rows without a negative zero off the diagonal", () => {
        const rows = quatRows([-0, -0, -0, 1]);
        expect(rows).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
        expect(rows.some((v) => Object.is(v, -0))).toBe(false);
    });
});

/** Words as 8 hex digits each: a node is place, rotation x y z w and scale; a row its nodes root first, its scaling mode, the 27 words the routine wrote (l2w, pos, w2l, wpos, scale) and 1 for a real chain. */
const EX = engineFixture as unknown as { canvas: string; nodes: string[]; rows: [number[], number, string, number][] };
const WORD = new DataView(new ArrayBuffer(4));
const words = (hex: string): number[] => Array.from({ length: hex.length / 8 }, (_, k) => Number.parseInt(hex.slice(8 * k, 8 * k + 8), 16));
const float = (w: number): number => {
    WORD.setUint32(0, w >>> 0);
    return WORD.getFloat32(0);
};
const word = (v: number): number => {
    WORD.setFloat32(0, v);
    return WORD.getUint32(0);
};
const trs = (i: number): LocalTrs => {
    const n = words(EX.nodes[i]).map(float);
    return { pos: n.slice(0, 3), rot: n.slice(3, 7), scale: n.slice(7, 10) };
};
const chainOf = (ids: readonly number[]): LocalTrs[] => ids.map(trs).reverse();
const QUARTER = [0, 0, Math.fround(Math.SQRT1_2), Math.fround(Math.SQRT1_2)];

describe("the particle system's transform routine", () => {
    it("writes the engine's words on every real chain and on random ones, in the system's scaling mode", () => {
        const counts = { real: 0, synthetic: 0, words: 0, flat: 0, hierarchy: 0 };
        for (const [ids, mode, hex, real] of EX.rows) {
            const got = engineWords(chainOf(ids), null, mode);
            const want = words(hex);
            expect([...got.l2w, ...got.pos, ...got.w2l, ...got.wpos, ...got.scale].map(word), `${ids} mode ${mode}`).toEqual(want);
            counts.words += want.length;
            counts[real ? "real" : "synthetic"]++;
            if (want.slice(12, 21).every((w) => w === 0)) counts.flat++;
            if (mode === 0) counts.hierarchy++;
        }
        expect(counts).toMatchObject({ real: 1501, synthetic: 80, words: 1581 * 27 });
        expect(counts.hierarchy).toBeGreaterThan(100);
        expect(counts.flat).toBeGreaterThan(0);
        expect(words(EX.canvas).map(float)).toEqual([0, 0, 90, 0, 0, 0, 1, Math.fround(0.01), Math.fround(0.01), Math.fround(0.01)]);
    });

    it("takes a root rotation in place of the prefab root's own", () => {
        const r = EX.rows.find(([ids, mode, , real]) => real === 1 && mode === 1 && ids.length > 3) as [number[], number, string, number];
        const chain = chainOf(r[0]);
        const root = chain.length - 1;
        const swapped = chain.map((t, i) => (i === root ? { ...t, rot: QUARTER } : t));
        const turned = engineWords(chain, QUARTER, 1);
        expect(turned).toEqual(engineWords(swapped, null, 1));
        expect(turned.l2w).not.toEqual(engineWords(chain, null, 1).l2w);
    });

    it("inverts by the columns' cross products and leaves a flat matrix all zero", () => {
        const [inv, t] = engineInverse([2, 0, 0, 0, 4, 0, 0, 0, 0.5], [1, 2, 3]);
        expect(inv.map(word)).toEqual([0.5, -0, 0, -0, 0.25, -0, 0, -0, 2].map(word));
        expect(t).toEqual([-0.5, -0.5, -6]);
        expect(engineInverse([1, 0, 0, 0, 1, 0, 0, 0, 1e-13], [1, 1, 1])).toEqual([
            [0, 0, 0, 0, 0, 0, 0, 0, 0],
            [0, 0, 0],
        ]);
    });
});
