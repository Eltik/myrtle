import { describe, expect, it } from "vitest";
import type { BgEffect } from "#/lib/story/bgeffect";
import SHOWN from "#/lib/story/effectDisplay.fixture.json";
import { type AnimData, type Mat34, restPose, worldMatrices } from "./effectAnim";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];
const { anchorOffset, cueRootTurn } = await import("./effectStage");

type Vec3 = [number, number, number];
type Trs = { pos: number[]; rot: number[]; scale: number[] };
type Cue = Partial<Record<"x" | "y" | "xfrom" | "yfrom" | "xto" | "yto" | "rox" | "roy" | "roz", number>>;

describe("a display's effect root as the client's holder leaves it", () => {
    const f = Math.fround;
    const shown: BgEffect = { name: "$eb_x", url: "/x", stem: "x", layer: 1, x: 0, y: 0, seq: 1, fadeIn: 0 };
    const dataOf = (nodes: (Trs & { parent: number | null })[]): AnimData => ({
        textures: [],
        textureWrap: [],
        meshes: [],
        clips: [],
        animators: [],
        nodes: nodes.map((n, i) => ({ name: `n${i}`, parent: n.parent, pos: [...n.pos] as Vec3, rot: [...n.rot] as [number, number, number, number], scale: [...n.scale] as Vec3, active: true })),
    });
    const pick = (...v: (number | undefined)[]): number | null => v.find((x) => x !== undefined) ?? null;
    const anchorOf = (c: Cue) => ({ from: [pick(c.xfrom, c.x), pick(c.yfrom, c.y)] as [number | null, number | null], to: [pick(c.xto, c.xfrom, c.x), pick(c.yto, c.yfrom, c.y)] as [number | null, number | null], sec: 0 });
    const differ = (got: Mat34, want: number[], x: number, y: number) => got.filter((v, k) => !Object.is(k === 3 ? f(v + x) : k === 7 ? f(v + y) : v, want[k])).length;

    it("keeps a missing axis at the prefab root's own place, takes the last of x, xfrom and xto, and stores the turn of (rox, roy, roz)", () => {
        let [words, bad, kept, turned, ownTurn] = [0, 0, 0, 0, 0];
        for (const r of SHOWN.roots) {
            const cue = r.cue as Cue;
            const anchor = anchorOf(cue);
            const turn = cueRootTurn({ ...shown, anchor, ...(cue.rox !== undefined || cue.roy !== undefined || cue.roz !== undefined ? { turn: [cue.rox ?? 0, cue.roy ?? 0, cue.roz ?? 0] as Vec3 } : {}) });
            const data = dataOf([
                { ...r.own, parent: null },
                { ...r.child, parent: 0 },
            ]);
            const [x, y] = anchorOffset(anchor, [r.own.pos[0], r.own.pos[1]], 0);
            const got = worldMatrices(data, restPose(data), turn);
            bad += differ(got[0], r.rootRows, x, y) + differ(got[1], r.childRows, x, y);
            words += 24;
            if (anchor.to[0] === null || anchor.to[1] === null) kept += 1;
            if (turn?.some((t) => t !== 0)) turned += 1;
            if (r.own.rot.some((v, k) => Math.abs(v) !== (k === 3 ? 1 : 0))) ownTurn += 1;
            expect(r.placed.pos).toEqual([f(anchor.to[0] ?? r.own.pos[0]), f(anchor.to[1] ?? r.own.pos[1]), 0]);
            expect(r.placed.scale).toEqual(r.own.scale);
        }
        expect(bad).toBe(0);
        expect([SHOWN.roots.length, words, kept, turned, ownTurn]).toEqual([296, 7104, 148, 74, 32]);
    });

    it("stores the identity on a root with a rotation of its own when the line names no turn", () => {
        const rows = SHOWN.roots.filter((r) => r.own.rot.some((v, k) => Math.abs(v) !== (k === 3 ? 1 : 0)) && (r.cue as Cue).rox === undefined);
        expect(rows.length).toBeGreaterThan(20);
        for (const r of rows) expect(r.placed.rot.map(Math.abs)).toEqual([0, 0, 0, 1]);
        expect(cueRootTurn({ ...shown, anchor: { from: [null, null], to: [null, null], sec: 0 } })).toEqual([0, 0, 0]);
    });

    it("lands on `to` at once when the line gives no duration", () => {
        expect(anchorOffset({ from: [5, null], to: [50, -20], sec: 0 }, [0, 7], 0)).toEqual([50, -27]);
        expect(anchorOffset({ from: [5, null], to: [50, null], sec: 2 }, [0, 0], 0)).toEqual([5, 0]);
    });
});
