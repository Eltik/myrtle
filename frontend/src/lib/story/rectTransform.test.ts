import { describe, expect, it } from "vitest";
import { storedRotation } from "./legacyAnimation";
import { anchoredAt, type Box, localXY, near, RECT_PROPS, type RectProp, type RectRest, RectTransforms, rectOf } from "./rectTransform";
import fixture from "./rectTransform.fixture.json";

const bits = (v: number) => new Uint32Array(new Float32Array([v]).buffer)[0];
/** A JSON import loses the sign of a zero, so the fixtures write a negative one as "-0". */
function signed<T>(v: T): T {
    if (v === "-0") return -0 as T;
    if (Array.isArray(v)) return v.map(signed) as T;
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, signed(x)])) as T;
    return v;
}
const steps = (v: number, n: number) => {
    const word = new Int32Array(new Float32Array([v]).buffer);
    word[0] += v < 0 ? -n : n;
    return new Float32Array(word.buffer)[0];
};
const rest = (extra: Partial<RectRest> = {}): RectRest => ({ parent: null, anchorMin: [0.5, 0.5], anchorMax: [0.5, 0.5], anchoredPosition: [0, 0], sizeDelta: [100, 50], pivot: [0.5, 0.5], z: 0, ...extra });
const VIEW: Box = [-640, -360, 1280, 720];
const stateOf = (r: RectTransforms, i: number) => [...RECT_PROPS.flatMap((p) => r.fields(i)[p]), ...r.local(i), ...r.rect(i)].map(bits);

describe("the client's vector compare", () => {
    it("takes two singles within ten representable steps as equal, on either side of zero", () => {
        for (const v of [1, -1, 546.48089599609375, -3.0e-5, 1e30]) {
            expect(near(v, steps(v, 10)), `${v} +10`).toBe(true);
            expect(near(v, steps(v, -10)), `${v} -10`).toBe(true);
            expect(near(v, steps(v, 11)), `${v} +11`).toBe(false);
            expect(near(v, steps(v, -11)), `${v} -11`).toBe(false);
        }
    });

    it("never takes values of opposite sign as equal, except the two zeros", () => {
        expect(near(0, -0)).toBe(true);
        expect(near(1e-45, -1e-45)).toBe(false);
        expect(near(0, 1e-45 * 10)).toBe(true);
        expect(near(-0, -1e-45 * 10)).toBe(true);
        expect(near(-0, 1e-45)).toBe(false);
        expect(near(Number.NaN, Number.NaN)).toBe(true);
    });
});

describe("the rect arithmetic in single precision", () => {
    const f = rest({ anchorMin: [0.1, 0.3], anchorMax: [0.7, 0.9], anchoredPosition: [12.3, -4.5], sizeDelta: [33.3, 7.7], pivot: [0.3, 0.6] });
    const fr = Math.fround;

    it("places the pivot at the lower anchor plus the anchored position, plus the pivot's share of the anchors' span, in that order", () => {
        const lo = fr(-640 + fr(1280 * fr(0.1)));
        const hi = fr(-640 + fr(1280 * fr(0.7)));
        expect(localXY(VIEW, f)[0]).toBe(fr(fr(lo + fr(12.3)) + fr(fr(hi - lo) * fr(0.3))));
        expect(localXY(VIEW, f)[0]).not.toBe(-640 + 1280 * 0.1 + 12.3 + 1280 * 0.6 * 0.3);
    });

    it("sizes the rect by the size delta plus the anchors' span and puts its corner at minus the pivot's share, zero keeping its sign", () => {
        const lo = fr(-360 + fr(720 * fr(0.3)));
        const hi = fr(-360 + fr(720 * fr(0.9)));
        const h = fr(fr(7.7) + fr(hi - lo));
        expect(rectOf(VIEW, f)[3]).toBe(h);
        expect(rectOf(VIEW, f)[1]).toBe(-fr(h * fr(0.6)));
        expect(Object.is(rectOf(VIEW, rest({ pivot: [0, 0] }))[0], -0)).toBe(true);
    });

    it("rounds the anchors' span before it takes the pivot's share of it", () => {
        const wide: Box = [0.001, 0.002, 1000.7, 500.3];
        const g = rest({ anchorMin: [0, 0], anchorMax: [1, 1], anchoredPosition: [0.25, 0.5], pivot: [0.21, 0.7] });
        const lo = fr(0.001);
        const hi = fr(fr(0.001) + fr(1000.7));
        expect(fr(hi - lo)).not.toBe(hi - lo);
        expect(localXY(wide.map(fr) as unknown as Box, g)[0]).toBe(fr(fr(lo + 0.25) + fr(fr(hi - lo) * fr(0.21))));
        expect(localXY(wide.map(fr) as unknown as Box, g)[0]).not.toBe(fr(fr(lo + 0.25) + fr((hi - lo) * fr(0.21))));
    });

    it("reads an anchored position back from a local position against the pivot's point in the anchors' span", () => {
        const lo = fr(-640 + fr(1280 * fr(0.1)));
        const hi = fr(-640 + fr(1280 * fr(0.7)));
        expect(anchoredAt(VIEW, f, [100, 0])[0]).toBe(fr(100 - fr(lo + fr(fr(hi - lo) * fr(0.3)))));
    });
});

describe("RectTransforms against the client's setters", () => {
    type Op = [number, string, number, number | number[], [number, number[]][]];
    const trees = signed(fixture.trees) as unknown as { nodes: RectRest[]; parent: number[]; ops: Op[] }[];

    it("holds what the client holds after every write of every sequence: the five vectors, the local position and the rect of every node", () => {
        let writes = 0;
        const kinds = new Set<string>();
        for (const [t, tree] of trees.entries()) {
            const r = new RectTransforms(tree.nodes, tree.parent as unknown as Box);
            const want: number[][] = [];
            for (const [n, [node, prop, axis, v, changed]] of tree.ops.entries()) {
                if (prop === "flush") r.flush();
                else if (prop === "rot") r.turn(node, "rot", storedRotation(v as number[], false));
                else if (prop === "scale") r.turn(node, "scale", (v as number[]).map(Math.fround));
                else if (prop === "localPosition") r.setZ(node, v as number);
                else if (prop !== "generic") r.set(node, prop as RectProp, axis as 0 | 1, v as number);
                for (const [i, state] of changed) want[i] = state.map(bits);
                tree.nodes.forEach((_, i) => {
                    expect(stateOf(r, i), `tree ${t} write ${n} (${prop}) node ${i}`).toEqual(want[i]);
                });
                kinds.add(prop);
                writes += 1;
            }
        }
        expect(writes).toBe(540);
        expect([...kinds].sort()).toEqual(["anchorMax", "anchorMin", "anchoredPosition", "flush", "generic", "localPosition", "pivot", "rot", "scale", "sizeDelta"]);
    });

    it("the fixture has the client leave writes out, read anchored positions back, and change nothing on a generic local position write", () => {
        let left = 0;
        let back = 0;
        let generic = 0;
        for (const tree of trees) {
            const stored = tree.nodes.map((n) => [...n.anchoredPosition]);
            for (const [node, prop, axis, v, changed] of tree.ops.slice(1)) {
                if (prop === "generic") {
                    expect(changed).toEqual([]);
                    generic += 1;
                }
                for (const [i, s] of changed) {
                    if (prop !== "anchoredPosition" || i !== node) back += Number(bits(s[4]) !== bits(stored[i][0]) || bits(s[5]) !== bits(stored[i][1]));
                    stored[i] = [s[4], s[5]];
                }
                if (prop === "anchoredPosition" && bits(stored[node][axis]) !== bits(v as number)) left += 1;
            }
        }
        expect(left).toBeGreaterThan(40);
        expect(back).toBeGreaterThan(10);
        expect(generic).toBeGreaterThan(20);
    });

    it("leaves out a write within ten steps of the stored vector and takes the next one that is further", () => {
        const r = new RectTransforms([rest({ anchoredPosition: [100, 20] })], VIEW);
        r.set(0, "anchoredPosition", 0, steps(100, 10));
        expect(r.fields(0).anchoredPosition).toEqual([100, 20]);
        expect(r.local(0)[0]).toBe(100);
        r.set(0, "anchoredPosition", 0, steps(100, 11));
        expect(r.fields(0).anchoredPosition[0]).toBe(steps(100, 11));
        expect(r.local(0)[0]).toBe(steps(100, 11));
        r.set(0, "sizeDelta", 1, steps(50, -3));
        expect(r.fields(0).sizeDelta).toEqual([100, 50]);
        r.set(0, "pivot", 0, 0.25);
        expect(r.rect(0)).toEqual([-25, -25, 100, 50]);
    });

    it("rounds the rect the roots sit in to singles, and compares a first rotation or scale with the one at rest", () => {
        const odd: Box = [0.3, 0.7, 333.3, 77.7];
        const r = new RectTransforms([rest({ anchorMin: [0.3, 0.3], anchorMax: [0.9, 0.9] })], odd);
        expect(r.rect(0)).toEqual(rectOf(odd.map(Math.fround) as unknown as Box, r.fields(0)));
        expect(r.rect(0)).not.toEqual(rectOf(odd, r.fields(0)));
        const far = rest({ parent: 0, anchorMin: [0.37, 0.5], anchorMax: [0.37, 0.5], anchoredPosition: [1e-3, 0] });
        const turned = [0, 0.6, 0, 0.8].map(Math.fround);
        const stays = (root: Partial<RectRest>, kind: "rot" | "scale", v: number[]) => {
            const t = new RectTransforms([rest({ sizeDelta: [1000.7, 50], ...root }), far], VIEW);
            t.turn(0, kind, v);
            t.set(1, "sizeDelta", 0, 7);
            return bits(t.fields(1).anchoredPosition[0]) === bits(1e-3);
        };
        expect(stays({ rot: [0, 0.6, 0, 0.8] }, "rot", turned)).toBe(true);
        expect(stays({}, "rot", turned)).toBe(false);
        expect(stays({ scale: [2, 2, 1] }, "scale", [2, 2, 1])).toBe(true);
        expect(stays({}, "scale", [2, 2, 1])).toBe(false);
    });

    it("stores a z as written, however near, and leaves x and y to the anchored position", () => {
        const r = new RectTransforms([rest({ anchoredPosition: [3, 4], z: 1 })], VIEW);
        r.setZ(0, steps(1, 1));
        expect(r.local(0)).toEqual([3, 4, steps(1, 1)]);
    });

    it("moves a child with its parent's rect and not with its parent's position", () => {
        const r = new RectTransforms([rest(), rest({ parent: 0, anchorMin: [0, 0], anchorMax: [1, 1], sizeDelta: [0, 0] })], VIEW);
        r.set(0, "anchoredPosition", 0, 40);
        expect(r.local(1)).toEqual([0, 0, 0]);
        r.set(0, "sizeDelta", 0, 300);
        expect(r.rect(1)).toEqual([-150, -25, 300, 50]);
        r.set(0, "pivot", 0, 0);
        expect(r.local(1)[0]).toBe(150);
    });

    it("reads a marked node's anchored position back from its local position at the next write under it, and at the frame's pass", () => {
        const far = rest({ parent: 0, anchorMin: [0.37, 0.5], anchorMax: [0.37, 0.5], anchoredPosition: [1e-3, 0] });
        const nodes = [rest({ sizeDelta: [1000.7, 50] }), far];
        const back = (r: RectTransforms) => anchoredAt(r.rect(0), r.fields(1), r.local(1))[0];
        const a = new RectTransforms(nodes, VIEW);
        expect(bits(back(a))).not.toBe(bits(1e-3));
        a.setZ(1, 5);
        expect(bits(a.fields(1).anchoredPosition[0])).toBe(bits(1e-3));
        a.flush();
        expect(a.fields(1).anchoredPosition[0]).toBe(back(a));
        expect(bits(a.fields(1).anchoredPosition[0])).not.toBe(bits(1e-3));
        const b = new RectTransforms(nodes, VIEW);
        b.turn(0, "scale", [2, 2, 2]);
        expect(bits(b.fields(1).anchoredPosition[0])).toBe(bits(1e-3));
        b.set(1, "sizeDelta", 0, 7);
        expect(b.fields(1).anchoredPosition[0]).toBe(a.fields(1).anchoredPosition[0]);
        const c = new RectTransforms(nodes, VIEW);
        c.turn(0, "scale", [1, 1, 1]);
        c.turn(0, "rot", [0, 0, 0, 1]);
        c.set(1, "sizeDelta", 0, 7);
        expect(bits(c.fields(1).anchoredPosition[0])).toBe(bits(1e-3));
    });
});
