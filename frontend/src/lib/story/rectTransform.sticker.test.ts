import { describe, expect, it } from "vitest";
import { type Box, localXY, type RectFields, rectOf } from "./rectTransform";
import fixture from "./rectTransform.sticker.fixture.json";

type Chain = (RectFields & { parent: number | null })[];
type Row = [string, number, number, number, number[][]];
const bits = (v: number) => new Uint32Array(new Float32Array([v]).buffer)[0];

/** The chain's local words top down, the group sized by its layout and ui_fx_smoke at the clip's anchor x. */
function places(chain: Chain, w: number, h: number, a: number): number[][] {
    const rects: Box[] = [];
    return chain.map((n, i) => {
        const f: RectFields = i === 1 ? { ...n, sizeDelta: [w, h] } : i === 2 ? { ...n, anchorMin: [a, n.anchorMin[1]], anchorMax: [a, n.anchorMax[1]] } : n;
        const parent = n.parent === null ? (fixture.parent as unknown as Box) : rects[n.parent];
        rects.push(rectOf(parent, f));
        return localXY(parent, f).map(bits);
    });
}

describe("the spell stickers' ui_fx_smoke under its clip's anchor sweep", () => {
    it("is placed as the engine's setters place it, for any layout width of its group, on all 200 rows", () => {
        const rows = fixture.rows as unknown as Row[];
        expect(rows).toHaveLength(200);
        for (const [name, w, h, a, words] of rows) expect(places(fixture.chains[name as keyof typeof fixture.chains] as unknown as Chain, w, h, a), `${name} ${w} ${a}`).toEqual(words);
    });

    it("sits where its UIParticle's Set reads it at the anchor the clip holds before the sweep, whatever the group's width", () => {
        for (const chain of Object.values(fixture.chains) as unknown as Chain[]) {
            const at = (w: number) => places(chain, w, 40, 0)[2];
            expect(at(0)).toEqual(at(873.5));
            expect(at(0)).toEqual([0, bits(chain[2].anchoredPosition[1])]);
            expect(at(500)).not.toEqual(places(chain, 500, 40, 0.5)[2]);
        }
    });
});
