import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { pngAlphaBounds } from "./pngBounds";

const SIGNATURE = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The reader never checks CRCs, so the chunks carry zeroes. */
function chunk(type: string, body: Uint8Array): Uint8Array {
    const out = new Uint8Array(12 + body.length);
    new DataView(out.buffer).setUint32(0, body.length);
    out.set(Buffer.from(type, "latin1"), 4);
    out.set(body, 8);
    return out;
}

function paeth(a: number, b: number, c: number): number {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/**
 * An RGBA PNG whose pixels are `alpha(x, y)` (RGB varies too, so the filters
 * have something to predict), each row filtered with `filters[y % n]`, and
 * the IDAT split in two to prove the reader joins them.
 */
function png(width: number, height: number, alpha: (x: number, y: number) => number, opts: { filters?: number[]; depth?: number; color?: number; interlace?: number } = {}): Uint8Array {
    const filters = opts.filters ?? [0];
    const stride = width * 4;
    const rows: number[] = [];
    let prev = new Array<number>(stride).fill(0);
    for (let y = 0; y < height; y++) {
        const line: number[] = [];
        for (let x = 0; x < width; x++) line.push((x * 37 + y * 11) & 0xff, (x * 5) & 0xff, (y * 90) & 0xff, alpha(x, y));
        const f = filters[y % filters.length] ?? 0;
        rows.push(f);
        for (let i = 0; i < stride; i++) {
            const a = i >= 4 ? (line[i - 4] ?? 0) : 0;
            const b = prev[i] ?? 0;
            const c = i >= 4 ? (prev[i - 4] ?? 0) : 0;
            const pred = f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? paeth(a, b, c) : 0;
            rows.push(((line[i] ?? 0) - pred) & 0xff);
        }
        prev = line;
    }
    const ihdr = new Uint8Array(13);
    const v = new DataView(ihdr.buffer);
    v.setUint32(0, width);
    v.setUint32(4, height);
    ihdr[8] = opts.depth ?? 8;
    ihdr[9] = opts.color ?? 6;
    ihdr[12] = opts.interlace ?? 0;
    const z = deflateSync(Uint8Array.from(rows));
    const half = Math.floor(z.length / 2);
    return Buffer.concat([SIGNATURE, chunk("IHDR", ihdr), chunk("IDAT", z.subarray(0, half)), chunk("IDAT", z.subarray(half)), chunk("IEND", new Uint8Array())]);
}

const box = (x0: number, y0: number, x1: number, y1: number) => (x: number, y: number) => (x >= x0 && x <= x1 && y >= y0 && y <= y1 ? 255 : 0);

describe("pngAlphaBounds", () => {
    it("finds the visible box under every scanline filter", async () => {
        for (const filters of [[0], [1], [2], [3], [4], [0, 1, 2, 3, 4]]) {
            expect(await pngAlphaBounds(png(40, 20, box(7, 3, 30, 15), { filters })), `filters ${filters.join(",")}`).toEqual({ width: 40, height: 20, x: 7, y: 3, w: 24, h: 13 });
        }
    });

    it("ignores a faint glow at or under the threshold", async () => {
        const glow = (x: number, y: number) => (box(10, 5, 20, 10)(x, y) ? 255 : 24);
        expect(await pngAlphaBounds(png(32, 16, glow))).toMatchObject({ x: 10, y: 5, w: 11, h: 6 });
        expect(await pngAlphaBounds(png(32, 16, glow), 10)).toMatchObject({ x: 0, y: 0, w: 32, h: 16 });
    });

    it("answers null for a fully transparent image", async () => {
        expect(await pngAlphaBounds(png(8, 8, () => 0))).toBeNull();
    });

    it("answers null for what it does not decode, so the card draws the image whole", async () => {
        expect(await pngAlphaBounds(png(8, 8, box(1, 1, 2, 2), { depth: 16 }))).toBeNull();
        expect(await pngAlphaBounds(png(8, 8, box(1, 1, 2, 2), { color: 2 }))).toBeNull();
        expect(await pngAlphaBounds(png(8, 8, box(1, 1, 2, 2), { interlace: 1 }))).toBeNull();
        expect(await pngAlphaBounds(Buffer.from("GIF89a not a png at all, padded to length"))).toBeNull();
        expect(await pngAlphaBounds(new Uint8Array())).toBeNull();
    });

    it("answers null for a truncated or corrupt stream instead of throwing", async () => {
        const good = png(16, 16, box(2, 2, 9, 9));
        expect(await pngAlphaBounds(good.subarray(0, 60))).toBeNull();
        const bad = Uint8Array.from(good);
        bad.fill(0xff, 41, 60);
        // The corruption may or may not decode to a box; what matters is that it resolves rather than rejects.
        await expect(pngAlphaBounds(bad)).resolves.toBeDefined();
    });
});
