export interface ICropBox {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** The index where the running sum, walked from one end, first passes `limit`. */
function edge(mass: Float64Array, limit: number, fromEnd: boolean): number {
    let sum = 0;
    for (let k = 0; k < mass.length; k++) {
        const i = fromEnd ? mass.length - 1 - k : k;
        sum += mass[i];
        if (sum > limit) return i;
    }
    return fromEnd ? 0 : mass.length - 1;
}

/**
 * The box holding a sprite's body: its alpha mass with `trim` of it cut from each side, per axis.
 * A plain alpha bounding box keeps a stray particle or weapon trail far from the character, and
 * the character shrinks to a speck in its cell; cutting the outer percent of mass drops those
 * and keeps the body. `alpha` is one value per pixel, row-major. Null when nothing is drawn.
 */
export function alphaCropBox(alpha: ArrayLike<number>, width: number, height: number, trim = 0.01, pad = 2): ICropBox | null {
    const cols = new Float64Array(width);
    const rows = new Float64Array(height);
    let total = 0;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const a = alpha[y * width + x];
            if (a === 0) continue;
            cols[x] += a;
            rows[y] += a;
            total += a;
        }
    }
    if (total === 0) return null;
    const limit = total * trim;
    const x0 = Math.max(0, edge(cols, limit, false) - pad);
    const x1 = Math.min(width - 1, edge(cols, limit, true) + pad);
    const y0 = Math.max(0, edge(rows, limit, false) - pad);
    const y1 = Math.min(height - 1, edge(rows, limit, true) + pad);
    return { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}
