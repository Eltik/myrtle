/** `[animtext]` stamps: `AnimatedTextStampView.InitView` splits `<p=1>`/`<p=2>` and plays the template clip, then the style clip;
 * a stamp is never destroyed by its clip, only by `[animtext(clear=true)]` or a reset. Numbers are from `avg/animatetext/group_location_stamp.ab` (EN). */
import type { StoryCommand } from "#/types/generated/StoryCommand";
import { num } from "./args";
import { parseStoryText, plainStoryText, substitute, type TextNode } from "./text";

export interface AnimTextStamp {
    template: string;
    x: number;
    y: number;
    main: string;
    sub: string;
    showMain: boolean;
    showSub: boolean;
    seq: number;
    age?: number;
}

/** Which of the two lines each style clip leaves active. An unknown style plays nothing and the prefab shows both. */
const STYLE_LINES: Record<string, { main: boolean; sub: boolean }> = {
    avg_both: { main: true, sub: true },
    avg_only_heavy: { main: true, sub: false },
    avg_only_medium: { main: false, sub: true },
};

function paragraphs(nodes: TextNode[]): Record<number, string> {
    const out: Record<number, string> = {};
    for (const n of nodes) if (n.kind === "paragraph") out[n.index] = (out[n.index] ?? "") + plainStoryText(n.children).trim();
    return out;
}

export function stampFrom(args: StoryCommand["args"], text: string, nickname: string, seq: number): AnimTextStamp | null {
    const runs = paragraphs(parseStoryText(substitute(text, nickname)));
    const main = runs[1] ?? "";
    const sub = runs[2] ?? "";
    if (main === "" && sub === "") return null;
    const [px, py] = (args.pos ?? "").split(",");
    const lines = STYLE_LINES[(args.style ?? "").trim().toLowerCase()] ?? { main: true, sub: true };
    return { template: (args.name ?? "").trim(), x: num(px, 0), y: num(py, 0), main, sub, showMain: lines.main && main !== "", showSub: lines.sub && sub !== "", seq };
}

export type Key = readonly [number, number, number, number];

/** `AnimationCurve.Evaluate`: cubic Hermite between keys, clamped outside them. */
export function sampleCurve(keys: readonly Key[], t: number): number {
    if (keys.length === 0) return 0;
    if (t <= keys[0][0]) return keys[0][1];
    const last = keys[keys.length - 1];
    if (t >= last[0]) return last[1];
    let i = 0;
    while (keys[i + 1][0] < t) i += 1;
    const [t0, v0, , out0] = keys[i];
    const [t1, v1, in1] = keys[i + 1];
    if (!Number.isFinite(out0) || !Number.isFinite(in1)) return v0;
    const dt = t1 - t0;
    const s = (t - t0) / dt;
    const s2 = s * s;
    const s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * v0 + (s3 - 2 * s2 + s) * dt * out0 + (-2 * s3 + 3 * s2) * v1 + (s3 - s2) * dt * in1;
}

export function sampleBaked(samples: ReadonlyArray<readonly [number, number]>, t: number): number {
    if (t <= samples[0][0]) return samples[0][1];
    const last = samples[samples.length - 1];
    if (t >= last[0]) return last[1];
    let i = 0;
    while (samples[i + 1][0] < t) i += 1;
    const [t0, v0] = samples[i];
    const [t1, v1] = samples[i + 1];
    return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
}

const BRICK = (a: number, b: number, c: number, d: number, sign: number): Key[] => [
    [0, 0, 0, 0],
    [0.33333, a, b, b],
    [0.66667, c, d, d],
    [0.91667, sign * 5.5, 0, 0],
];

export const STAMP_CLIP = {
    rootAlpha: [
        [0, 0, 0, 0],
        [0.33333, 1, 0, 0],
        [4, 1, 0, 0],
        [5, 0, 0, 0],
    ] as Key[],
    outerSize: [
        [0, 25, 254.219, 254.219],
        [0.33333, 109.7397, 63.6497, 63.6497],
        [0.83333, 123, 6.4862, 6.4862],
        [5, 140.0087, 4.0821, 4.0821],
    ] as Key[],
    outerAlpha: [
        [2.5, 1, 0, 0],
        [4.5, 0, 0, 0],
    ] as Key[],
    iconAlpha: [
        [2.5, 1, 0, 0],
        [4.5, 1, 0, 0],
        [5, 0, 0, 0],
    ] as Key[],
    innerSize: [
        [0, 16, 102.2937, 102.2937],
        [0.33333, 50.0979, 13.93, 13.93],
        [0.83333, 53, 1.2249, 1.2249],
        [5, 55.8141, 0.6754, 0.6754],
    ] as Key[],
    backScale: [
        [0, 0.3517, 1.6825, 1.6825],
        [0.33333, 0.9125, 0.42, 0.42],
        [0.83333, 1, 0, 0],
    ] as Key[],
    campsAlpha: [
        [0, 0, 0, 0],
        [0.95, 0, 0, 0],
        [1.11667, 1, 0, 0],
    ] as Key[],
    campsRotZ: [
        [1, 25.96],
        [1.01667, 23.402],
        [1.03333, 20.589],
        [1.05, 17.648],
        [1.06667, 14.707],
        [1.08333, 11.894],
        [1.1, 9.337],
        [1.11667, 7.162],
        [1.13333, 5.499],
        [1.15, 4.474],
        [1.16667, 3.843],
        [1.18333, 3.273],
        [1.2, 2.762],
        [1.21667, 2.306],
        [1.23333, 1.902],
        [1.25, 1.547],
        [1.26667, 1.238],
        [1.28333, 0.972],
        [1.3, 0.746],
        [1.31667, 0.556],
        [1.33333, 0.401],
        [1.35, 0.276],
        [1.36667, 0.179],
        [1.38333, 0.106],
        [1.4, 0.055],
        [1.41667, 0.023],
        [1.43333, 0.005],
        [1.45, 0],
    ] as Array<[number, number]>,
    startAlpha: [
        [0, 0, 0, 0],
        [0.08333, 1, 0, 0],
        [0.81667, 1, 0, 0],
        [0.96667, 0, 0, 0],
    ] as Key[],
    startScale: [
        [0, 0, 3.5833, 3.5833],
        [0.25, 0.8958, 0.8333, 0.8333],
        [0.5, 1, 0, 0],
    ] as Key[],
    startRotZ: [
        [0.58333, 0],
        [0.6, -0.036],
        [0.61667, -0.144],
        [0.63333, -0.322],
        [0.65, -0.569],
        [0.66667, -0.884],
        [0.68333, -1.264],
        [0.7, -1.71],
        [0.71667, -2.219],
        [0.73333, -2.79],
        [0.75, -3.422],
        [0.76667, -4.113],
        [0.78333, -4.862],
        [0.8, -6.007],
        [0.81667, -7.826],
        [0.83333, -10.232],
        [0.85, -13.137],
        [0.86667, -16.453],
        [0.88333, -20.091],
        [0.9, -23.963],
        [0.91667, -27.983],
        [0.93333, -32.061],
        [0.95, -36.11],
        [0.96667, -40.041],
        [0.98333, -43.767],
        [1, -47.2],
    ] as Array<[number, number]>,
    bricks: [
        { x: BRICK(-0.4094, -2.4565, -5.0913, -2.8023, -1), y: BRICK(0.3138, 1.8825, 5.0635, 2.9932, 1) },
        { x: BRICK(0.2735, 1.6408, 4.9661, 3.6608, 1), y: BRICK(0.2735, 1.6408, 4.9661, 3.6608, 1) },
        { x: BRICK(0.5211, 3.1264, 5.1651, 2.2965, 1), y: BRICK(-0.3796, -2.2775, -4.9301, -3.9076, -1) },
        { x: BRICK(-0.3973, -2.3836, -5.0833, -2.8574, -1), y: BRICK(-0.3973, -2.3836, -5.0833, -2.8574, -1) },
    ],
    textX: [
        [0, -121.03, 71.1588, 71.1588],
        [0.33333, -97.3104, 18.6743, 18.6743],
        [0.83333, -93.4199, 2.5623, 2.5623],
        [5, -85.3532, 1.936, 1.936],
    ] as Key[],
} as const;

export const STAMP_CLIP_END = 5;

/** The time a reduced-motion reader is shown: every entrance settled (the last one, `icon_camps`, ends at 1.45 s), before any exit starts at 2.5 s. */
export const STAMP_SETTLED = 2;

export const STAMP_LAYOUT = {
    root: { w: 488.29, h: 194.6 },
    /** `back_shadow`: pivot (0, 0.5), so `x` is its LEFT edge. */
    shadow: { x: -244.14, w: 520, h: 209.06 },
    iconX: -143.42,
    icon: 100,
    back: 74,
    camps: { w: 14, h: 42 },
    brick: 11,
    /** `group_text`: pivot (0, 0.5), 87 tall, a vertical layout (MiddleLeft, spacing 4.8) over the two lines. */
    text: { h: 87, spacing: 4.8 },
    main: { h: 33.28, size: 30 },
    sub: { h: 28.68, size: 26 },
    /** `back_gradient`: stretched over `group_text` with sizeDelta (260, 0) at x -70, so it runs 200 px left of the text and 60 px past its end, alpha 0.15. */
    gradient: { left: 200, right: 60, alpha: 0.15 },
    innerAlpha: 0.6,
    backAlpha: 0.6,
} as const;

export const STAMP_SPRITES = {
    shadow: { file: "back_shadow" },
    outer: { file: "frame_outer", border: [12, 12, 12, 12] },
    inner: { file: "frame_inner", border: [5, 5, 5, 5] },
    back: { file: "icon_back" },
    camps: { file: "icon_comps" },
    brick: { file: "icon_start" },
    gradient: { file: "back_gradient", border: [1, 1, 109, 1] },
} as const;

export function stampSpriteUrl(template: string, file: string): string {
    return `/textures/avg/animatetext/${template}/${file}.png`;
}
