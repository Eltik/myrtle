import { afterEach, describe, expect, it } from "vitest";

HTMLCanvasElement.prototype.getContext = ((kind: string) =>
    kind.startsWith("webgl") ? { getShaderPrecisionFormat: () => ({ precision: 23 }), getExtension: () => null, isContextLost: () => false, FRAGMENT_SHADER: 1, HIGH_FLOAT: 2 } : { fillStyle: "", fillRect: () => {} }) as unknown as HTMLCanvasElement["getContext"];
const PIXI = await import("pixi.js");
const { sceneShaderSources } = await import("./sceneRenderer");
const { RAMP_FRAG } = await import("./sceneMirror");

type Stage = "vertex" | "fragment";

/** Each uniform's type and effective precision: its own qualifier, else the stage's default for its kind (GLSL ES 1.00/3.00 section 4.5.3). */
function uniforms(src: string, stage: Stage): Map<string, { type: string; precision: string }> {
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    const defaults: Record<string, string> = stage === "vertex" ? { float: "highp", int: "highp", sampler: "lowp" } : { int: "mediump", sampler: "lowp" };
    for (const m of code.matchAll(/precision\s+(lowp|mediump|highp)\s+(float|int)\s*;/g)) defaults[m[2]] = m[1];
    const out = new Map<string, { type: string; precision: string }>();
    for (const m of code.matchAll(/uniform\s+(?:(lowp|mediump|highp)\s+)?(\w+)\s+(\w+)\s*(?:\[[^\]]*\])?\s*;/g)) {
        const [, qualifier, type, name] = m;
        const kind = /sampler/.test(type) ? "sampler" : /^(int|uint|bool|[iub]vec\d)$/.test(type) ? "int" : "float";
        out.set(name, { type, precision: qualifier ?? defaults[kind] ?? "none" });
    }
    return out;
}

/** Uniforms both stages declare whose type or precision differ (a link error), and fragment floats with no precision at all (a compile error). */
function mismatches(vertex: string, fragment: string): string[] {
    const v = uniforms(vertex, "vertex");
    const f = uniforms(fragment, "fragment");
    const out: string[] = [];
    for (const [name, a] of f) {
        if (a.precision === "none") out.push(`${name}: no precision in the fragment stage`);
        const b = v.get(name);
        if (b && (b.type !== a.type || b.precision !== a.precision)) out.push(`${name}: vertex ${b.precision} ${b.type}, fragment ${a.precision} ${a.type}`);
    }
    return out;
}

const fragmentDefault = PIXI.Program.defaultFragmentPrecision;
afterEach(() => {
    PIXI.Program.defaultFragmentPrecision = fragmentDefault;
});

describe("every program the scene compiles links: a uniform in both stages has one type and one precision", () => {
    for (const [platform, precision] of [
        ["desktop (fragment default mediump)", PIXI.PRECISION.MEDIUM],
        ["Apple devices (fragment default highp)", PIXI.PRECISION.HIGH],
    ] as const)
        it(`on ${platform}`, () => {
            PIXI.Program.defaultFragmentPrecision = precision;
            for (const k of Object.keys(PIXI.utils.ProgramCache)) delete PIXI.utils.ProgramCache[k];
            const sources = sceneShaderSources();
            expect(sources.map((s) => s.name).slice(0, 6)).toEqual(["black ramp", "shadow blur x", "shadow blur y", "camera colour matrix", "camera colour pass", "camera colour copy"]);
            expect(sources.filter((s) => /^(particles|sprites|effect mesh|key visual)/.test(s.name))).toHaveLength(sources.length - 19);
            for (const s of sources) expect(mismatches(s.vertex, s.fragment), s.name).toEqual([]);
            const ramp = sources[0];
            expect([uniforms(ramp.vertex, "vertex").get("inputSize"), uniforms(ramp.fragment, "fragment").get("inputSize")]).toEqual([
                { type: "vec4", precision: "highp" },
                { type: "vec4", precision: "highp" },
            ]);
        });

    it("would have failed on the ramp as merged: inputSize and outputFrame fell to the fragment's mediump against the vertex stage's highp", () => {
        PIXI.Program.defaultFragmentPrecision = PIXI.PRECISION.MEDIUM;
        for (const k of Object.keys(PIXI.utils.ProgramCache)) delete PIXI.utils.ProgramCache[k];
        const unqualified = new PIXI.Filter(undefined, RAMP_FRAG.replace(/uniform highp /g, "uniform ").replace(/highp (vec2|float) /g, "$1 ")).program;
        expect(mismatches(unqualified.vertexSrc, unqualified.fragmentSrc)).toEqual(["inputSize: vertex highp vec4, fragment mediump vec4", "outputFrame: vertex highp vec4, fragment mediump vec4"]);
    });

    it("the parser reads qualifiers, precision statements and each stage's defaults", () => {
        const u = uniforms("precision mediump float;\nuniform vec2 a; uniform highp mat3 b; uniform int c; uniform sampler2D d; // uniform vec4 e;\n", "fragment");
        expect(Object.fromEntries(u)).toEqual({ a: { type: "vec2", precision: "mediump" }, b: { type: "mat3", precision: "highp" }, c: { type: "int", precision: "mediump" }, d: { type: "sampler2D", precision: "lowp" } });
        expect(uniforms("uniform vec4 a;", "vertex").get("a")?.precision).toBe("highp");
        expect(mismatches("uniform vec4 a;", "uniform vec4 a;")).toEqual(["a: no precision in the fragment stage", "a: vertex highp vec4, fragment none vec4"]);
    });
});
