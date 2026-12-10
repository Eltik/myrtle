/**
 * The box around a PNG's visible pixels, so a card can crop a logotype to its
 * ink: the story logotypes are 516x260 canvases with the lettering centred in
 * a wide transparent margin, which drawn as-is never lines up with the text
 * column beside it. satori cannot crop, so the template draws the image inside
 * an `overflow: hidden` box sized to these bounds.
 *
 * Only 8-bit RGBA, non-interlaced, which is every logotype the game ships;
 * anything else answers `null` and the caller draws the image whole.
 *
 * Inflates with the web `DecompressionStream`, not `node:zlib`: the OG registry
 * that calls this reaches the client graph, and a dynamic import does not keep
 * a module out of the client build (rollup still bundles the chunk, and a named
 * import from `node:zlib` fails there against `__vite-browser-external`).
 */

export interface IPngBounds {
    /** The canvas. */
    width: number;
    height: number;
    /** The visible box inside it. */
    x: number;
    y: number;
    w: number;
    h: number;
}

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function paeth(a: number, b: number, c: number): number {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** The zlib stream the IDAT chunks carry, concatenated and inflated. Rejects on a truncated or corrupt stream. */
async function inflate(chunks: Uint8Array[]): Promise<Uint8Array> {
    const ds = new DecompressionStream("deflate");
    const writer = ds.writable.getWriter();
    // Written while the readable drains, so backpressure cannot stall the writes.
    const written = (async () => {
        // Never SharedArrayBuffer-backed: the bytes come from a decoded data URI.
        for (const chunk of chunks) await writer.write(chunk as Uint8Array<ArrayBuffer>);
        await writer.close();
    })();
    written.catch(() => {});
    const reader = ds.readable.getReader();
    const parts: Uint8Array[] = [];
    let total = 0;
    for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        parts.push(value);
        total += value.length;
    }
    await written;
    const out = new Uint8Array(total);
    let at = 0;
    for (const part of parts) {
        out.set(part, at);
        at += part.length;
    }
    return out;
}

/** `alpha` above `threshold` counts as ink; the default ignores the faint glow some logotypes carry. */
export async function pngAlphaBounds(png: Uint8Array, threshold = 24): Promise<IPngBounds | null> {
    if (png.length < 33 || SIGNATURE.some((b, i) => png[i] !== b)) return null;
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
    let width = 0;
    let height = 0;
    const idat: Uint8Array[] = [];
    for (let at = 8; at + 8 <= png.length; ) {
        const len = view.getUint32(at);
        const type = String.fromCharCode(png[at + 4] ?? 0, png[at + 5] ?? 0, png[at + 6] ?? 0, png[at + 7] ?? 0);
        const body = png.subarray(at + 8, at + 8 + len);
        if (type === "IHDR") {
            width = view.getUint32(at + 8);
            height = view.getUint32(at + 12);
            if (body[8] !== 8 || body[9] !== 6 || body[12] !== 0) return null;
        } else if (type === "IDAT") idat.push(body);
        else if (type === "IEND") break;
        at += 12 + len;
    }
    if (width === 0 || height === 0 || idat.length === 0) return null;

    let raw: Uint8Array;
    try {
        raw = await inflate(idat);
    } catch {
        return null;
    }
    const stride = width * 4;
    if (raw.length < (stride + 1) * height) return null;

    let prev = new Uint8Array(stride);
    let line = new Uint8Array(stride);
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < height; y++) {
        const off = y * (stride + 1);
        const filter = raw[off];
        for (let i = 0; i < stride; i++) {
            const x = raw[off + 1 + i] ?? 0;
            const a = i >= 4 ? (line[i - 4] ?? 0) : 0;
            const b = prev[i] ?? 0;
            const c = i >= 4 ? (prev[i - 4] ?? 0) : 0;
            line[i] = (filter === 1 ? x + a : filter === 2 ? x + b : filter === 3 ? x + ((a + b) >> 1) : filter === 4 ? x + paeth(a, b, c) : x) & 0xff;
        }
        for (let px = 0; px < width; px++) {
            if ((line[px * 4 + 3] ?? 0) > threshold) {
                if (px < minX) minX = px;
                if (px > maxX) maxX = px;
                if (y < minY) minY = y;
                maxY = y;
            }
        }
        [prev, line] = [line, prev];
    }
    if (maxX < 0) return null;
    return { width, height, x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}
