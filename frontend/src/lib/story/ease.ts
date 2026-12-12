/** DOTween's `Ease` enum as curves and CSS: a script names a curve by ordinal or name; curves are `EaseManager.Evaluate` (overshoot 1.70158, period 0). */

type EaseCurve = (t: number) => number;

/** `DG.Tweening.Ease` in declaration order: the index IS the number a script writes. */
export const EASE_ORDER = [
    "unset",
    "linear",
    "insine",
    "outsine",
    "inoutsine",
    "inquad",
    "outquad",
    "inoutquad",
    "incubic",
    "outcubic",
    "inoutcubic",
    "inquart",
    "outquart",
    "inoutquart",
    "inquint",
    "outquint",
    "inoutquint",
    "inexpo",
    "outexpo",
    "inoutexpo",
    "incirc",
    "outcirc",
    "inoutcirc",
    "inelastic",
    "outelastic",
    "inoutelastic",
    "inback",
    "outback",
    "inoutback",
    "inbounce",
    "outbounce",
    "inoutbounce",
    "flash",
    "inflash",
    "outflash",
    "inoutflash",
] as const;

type EaseName = (typeof EASE_ORDER)[number];

const OVERSHOOT = 1.70158;
const TWO_PI = Math.PI * 2;

const inOut =
    (f: EaseCurve): EaseCurve =>
    (t) =>
        t < 0.5 ? f(2 * t) / 2 : 1 - f(2 - 2 * t) / 2;
const out =
    (f: EaseCurve): EaseCurve =>
    (t) =>
        1 - f(1 - t);

const bounceOut: EaseCurve = (t) => {
    if (t < 1 / 2.75) return 7.5625 * t * t;
    if (t < 2 / 2.75) return 7.5625 * (t - 1.5 / 2.75) ** 2 + 0.75;
    if (t < 2.5 / 2.75) return 7.5625 * (t - 2.25 / 2.75) ** 2 + 0.9375;
    return 7.5625 * (t - 2.625 / 2.75) ** 2 + 0.984375;
};

function elastic(kind: "in" | "out" | "inout"): EaseCurve {
    const a = OVERSHOOT;
    return (t) => {
        if (t <= 0) return 0;
        if (t >= 1) return 1;
        if (kind === "in") {
            const p = 0.3;
            const s = (p / TWO_PI) * Math.asin(1 / a);
            return -(a * 2 ** (10 * (t - 1)) * Math.sin((t - 1 - s) * (TWO_PI / p)));
        }
        if (kind === "out") {
            const p = 0.3;
            const s = (p / TWO_PI) * Math.asin(1 / a);
            return a * 2 ** (-10 * t) * Math.sin((t - s) * (TWO_PI / p)) + 1;
        }
        const p = 0.45;
        const s = (p / TWO_PI) * Math.asin(1 / a);
        const u = t * 2 - 1;
        if (u < 0) return -0.5 * (a * 2 ** (10 * u) * Math.sin((u - s) * (TWO_PI / p)));
        return a * 2 ** (-10 * u) * Math.sin((u - s) * (TWO_PI / p)) * 0.5 + 1;
    };
}

const quad: EaseCurve = (t) => t * t;
const backIn: EaseCurve = (t) => t * t * ((OVERSHOOT + 1) * t - OVERSHOOT);
const S2 = OVERSHOOT * 1.525;

const CURVES: Record<EaseName, EaseCurve> = {
    // `EaseManager.Evaluate`'s default arm, which is where Unset lands, is OutQuad.
    unset: out(quad),
    linear: (t) => t,
    insine: (t) => 1 - Math.cos((t * Math.PI) / 2),
    outsine: (t) => Math.sin((t * Math.PI) / 2),
    inoutsine: (t) => -0.5 * (Math.cos(Math.PI * t) - 1),
    inquad: quad,
    outquad: out(quad),
    inoutquad: inOut(quad),
    incubic: (t) => t ** 3,
    outcubic: out((t) => t ** 3),
    inoutcubic: inOut((t) => t ** 3),
    inquart: (t) => t ** 4,
    outquart: out((t) => t ** 4),
    inoutquart: inOut((t) => t ** 4),
    inquint: (t) => t ** 5,
    outquint: out((t) => t ** 5),
    inoutquint: inOut((t) => t ** 5),
    inexpo: (t) => (t <= 0 ? 0 : 2 ** (10 * (t - 1))),
    outexpo: (t) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t)),
    inoutexpo: (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? 2 ** (10 * (2 * t - 1)) / 2 : (2 - 2 ** (-10 * (2 * t - 1))) / 2),
    incirc: (t) => 1 - Math.sqrt(1 - t * t),
    outcirc: (t) => Math.sqrt(1 - (t - 1) ** 2),
    inoutcirc: inOut((t) => 1 - Math.sqrt(1 - t * t)),
    inelastic: elastic("in"),
    outelastic: elastic("out"),
    inoutelastic: elastic("inout"),
    inback: backIn,
    outback: out(backIn),
    inoutback: (t) => (t < 0.5 ? ((2 * t) ** 2 * ((S2 + 1) * 2 * t - S2)) / 2 : ((2 * t - 2) ** 2 * ((S2 + 1) * (2 * t - 2) + S2) + 2) / 2),
    inbounce: out(bounceOut),
    outbounce: bounceOut,
    inoutbounce: (t) => (t < 0.5 ? (1 - bounceOut(1 - 2 * t)) / 2 : bounceOut(2 * t - 1) / 2 + 0.5),
    // `SetEase` turns the overshoot into one flash at period 0: the plain quadratics.
    flash: (t) => t,
    inflash: quad,
    outflash: out(quad),
    inoutflash: inOut(quad),
};

function nameOf(value: string | undefined): EaseName | undefined {
    const raw = (value ?? "").trim();
    if (raw === "") return undefined;
    if (/^\d+$/.test(raw)) return EASE_ORDER[Number(raw)];
    const lower = raw.toLowerCase();
    return (EASE_ORDER as readonly string[]).includes(lower) ? (lower as EaseName) : undefined;
}

export function easeCurve(value: string | undefined): EaseCurve | undefined {
    const name = nameOf(value);
    return name === undefined ? undefined : CURVES[name];
}

const SAMPLES = 48;

/** A curve as CSS: a sampled `linear()`, which carries the overshoot no `cubic-bezier` can. */
export function cssOf(curve: EaseCurve): string {
    const stops: string[] = [];
    for (let i = 0; i <= SAMPLES; i++) stops.push(String(Number(curve(i / SAMPLES).toFixed(4))));
    return `linear(${stops.join(", ")})`;
}

const CSS_CACHE = new Map<EaseName, string>();

function cssFor(name: EaseName): string {
    if (name === "linear" || name === "flash") return "linear";
    let css = CSS_CACHE.get(name);
    if (css === undefined) {
        css = cssOf(CURVES[name]);
        CSS_CACHE.set(name, css);
    }
    return css;
}

export const EASE_LINEAR = "linear";
export const EASE_OUT_QUAD = cssFor("outquad");
export const EASE_OUT_CUBIC = cssFor("outcubic");

/** A tween's `ease` as CSS; `GetEnum<Ease>` falls back to Linear for an absent or unknown name. */
export function easeOf(value: string | undefined, fallback: string = EASE_LINEAR): string {
    const name = nameOf(value);
    return name === undefined ? fallback : cssFor(name);
}
