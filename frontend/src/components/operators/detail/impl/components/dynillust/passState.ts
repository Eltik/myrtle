import * as PIXI from "pixi.js";

/** A material's serialized draw pass in Unity's enum integers: the blend factors and operations of the colour and alpha channels, and the colour write mask (R 8, G 4, B 2, A 1). */
export interface IPassState {
    srcRGB: number;
    dstRGB: number;
    srcA: number;
    dstA: number;
    opRGB: number;
    opA: number;
    colorMask: number;
    zTest?: number;
    zWrite?: number;
    cull?: number;
}

const FACTORS = ["ZERO", "ONE", "DST_COLOR", "SRC_COLOR", "ONE_MINUS_DST_COLOR", "SRC_ALPHA", "ONE_MINUS_SRC_COLOR", "DST_ALPHA", "ONE_MINUS_DST_ALPHA", "SRC_ALPHA_SATURATE", "ONE_MINUS_SRC_ALPHA"] as const;
type GLNames = Partial<Record<(typeof FACTORS)[number] | (typeof OPS)[number], number>>;

const OPS = ["FUNC_ADD", "FUNC_SUBTRACT", "FUNC_REVERSE_SUBTRACT", "MIN", "MAX"] as const;

const factor = (gl: GLNames, v: number): number | null => (Number.isInteger(v) && v >= 0 && v < FACTORS.length ? (gl[FACTORS[v]] ?? null) : null);
const operation = (gl: GLNames, v: number): number | null => (Number.isInteger(v) && v >= 0 && v < OPS.length ? (gl[OPS[v]] ?? null) : null);

/** PixiJS's blend table row `[srcRGB, dstRGB, srcA, dstA, opRGB, opA]` for a pass, or null when a member is not one the context draws with. */
export function passBlendRow(gl: GLNames, pass: IPassState): number[] | null {
    const row = [factor(gl, pass.srcRGB), factor(gl, pass.dstRGB), factor(gl, pass.srcA), factor(gl, pass.dstA), operation(gl, pass.opRGB), operation(gl, pass.opA)];
    return row.every((v): v is number => v !== null) ? row : null;
}

/** 1 when the pass's factors and operations are all Unity enum values this context draws with: the programs then write the client's straight colour and alpha, which the exported factors act on. */
export const passOut = (pass: IPassState | null | undefined): 0 | 1 => (pass && [pass.srcRGB, pass.dstRGB, pass.srcA, pass.dstA].every((v) => Number.isInteger(v) && v >= 0 && v < FACTORS.length) && [pass.opRGB, pass.opA].every((v) => Number.isInteger(v) && v >= 0 && v < OPS.length) ? 1 : 0);

export const passMask = (mask: number): [boolean, boolean, boolean, boolean] => [(mask & 8) !== 0, (mask & 4) !== 0, (mask & 2) !== 0, (mask & 1) !== 0];

const CLASS_MODES = {
    additive: [PIXI.BLEND_MODES.ADD, PIXI.BLEND_MODES.ADD_NPM],
    normal: [PIXI.BLEND_MODES.NORMAL, PIXI.BLEND_MODES.NORMAL_NPM],
} as const;

interface PassRenderer {
    gl: WebGL2RenderingContext;
    batch: { flush(): void };
    state: { blendModes: number[][]; blendMode: number };
}

/** Story systems only: the container draws every blend of the system's class with exactly the pass's factors, operations and colour mask, so the scene target's alpha is the client's. */
export function applyPassState(container: PIXI.Container, pass: IPassState | null | undefined, blend: "additive" | "normal"): void {
    if (!pass) return;
    const own = container.render;
    container.render = function (this: PIXI.Container, renderer: PIXI.Renderer): void {
        const r = renderer as unknown as PassRenderer;
        const row = passBlendRow(r.gl, pass);
        const mask = passMask(pass.colorMask);
        if (!row && mask.every(Boolean)) {
            own.call(this, renderer);
            return;
        }
        const modes = r.state.blendModes;
        const slots = CLASS_MODES[blend];
        const saved = slots.map((i) => modes[i]);
        r.batch.flush();
        if (row) {
            for (const i of slots) modes[i] = row;
            r.state.blendMode = -1;
        }
        r.gl.colorMask(...mask);
        try {
            own.call(this, renderer);
            r.batch.flush();
        } finally {
            r.gl.colorMask(true, true, true, true);
            if (row) {
                slots.forEach((i, k) => {
                    modes[i] = saved[k];
                });
                r.state.blendMode = -1;
            }
        }
    };
}
