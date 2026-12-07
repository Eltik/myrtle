import { describe, expect, it } from "vitest";
import { alphaCropBox } from "./crop";

function canvas(width: number, height: number, fill: (x: number, y: number) => number): number[] {
    const out: number[] = [];
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) out.push(fill(x, y));
    return out;
}

describe("alphaCropBox", () => {
    it("boxes a solid body with padding", () => {
        const alpha = canvas(100, 100, (x, y) => (x >= 40 && x < 60 && y >= 30 && y < 80 ? 255 : 0));
        expect(alphaCropBox(alpha, 100, 100, 0, 2)).toEqual({ x: 38, y: 28, width: 24, height: 54 });
    });

    it("drops a far stray particle that a plain bounding box would keep", () => {
        const alpha = canvas(200, 200, (x, y) => {
            if (x >= 80 && x < 120 && y >= 60 && y < 160) return 255;
            return x === 5 && y === 5 ? 255 : 0;
        });
        expect(alphaCropBox(alpha, 200, 200, 0, 0)).toEqual({ x: 5, y: 5, width: 115, height: 155 });
        expect(alphaCropBox(alpha, 200, 200, 0.005, 0)).toEqual({ x: 80, y: 60, width: 40, height: 100 });
    });

    it("never pads past the canvas", () => {
        const alpha = canvas(10, 10, () => 255);
        expect(alphaCropBox(alpha, 10, 10, 0, 4)).toEqual({ x: 0, y: 0, width: 10, height: 10 });
    });

    it("is null for an empty frame", () => {
        expect(
            alphaCropBox(
                canvas(8, 8, () => 0),
                8,
                8,
            ),
        ).toBeNull();
    });
});
