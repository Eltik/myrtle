import { describe, expect, it, vi } from "vitest";
import MESH_FIXTURE from "./particles.storyMesh.fixture.json";
import FIXTURE from "./particles.storyOrder.fixture.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

const WORK = await import("./particles");

type Row = { family: string; tex: number[]; vertex: number[]; vertex2?: number[]; weight?: number; color: number[]; rgb: number[]; alpha: number; opacity?: number; mask?: number; ramTex?: number[]; aCtrl?: number; folded?: number[]; hdr?: number[]; real?: boolean };
type Sys = Record<string, unknown>;
// biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
type AnyE = Record<string, any>;

const f = Math.fround;
const u8 = (b: number) => f(b / 255);
const unit = (v: number) => Math.min(1, Math.max(0, v));
const rows = FIXTURE.rows as unknown as Row[];
type MeshRow = { tex: number[]; vertex: number[]; vertex2: number[]; particle: number[]; weight: number; hdr: number[]; rgb: number[]; alpha: number };
const meshRows = MESH_FIXTURE.rows as unknown as MeshRow[];
const of = (family: string) => rows.filter((r) => r.family === family);

/** The story HDR sprite and plain story trail: `tex * (v * hdr)`, alpha `tex.a * (v.a * hdr.a)`. */
function hdrMirror(r: Row): [number[], number] {
    const t = r.tex.map(u8);
    const v = r.vertex.map(u8);
    const h = (r.hdr ?? []).map(f);
    return [[0, 1, 2].map((i) => unit(f(t[i] * f(v[i] * h[i])))), unit(f(t[3] * f(v[3] * h[3])))];
}

/** The plain story trail: `c x T` per vertex, `c0 + w (c1 - c0)` across the segment, then `(v + v) x tex`; `hdr` holds the exported 2T. */
function trailMirror(r: Row): [number[], number] {
    const t = r.tex.map(u8);
    const tint = (r.hdr ?? []).map((c) => f(c * 0.5));
    const w = f(r.weight ?? 0);
    const v = [0, 1, 2, 3].map((i) => {
        const a = f(u8((r.vertex as number[])[i]) * tint[i]);
        const b = f(u8((r.vertex2 as number[])[i]) * tint[i]);
        return f(a + f(w * f(b - a)));
    });
    const col = v.map((x, i) => f(t[i] * f(x + x)));
    return [col.slice(0, 3).map(unit), unit(col[3])];
}

/** The same trail with the material colour applied after the interpolation: `tex * (v * 2T)`. */
function lateTintTrail(r: Row): [number[], number] {
    const t = r.tex.map(u8);
    const h = (r.hdr ?? []).map(f);
    const w = f(r.weight ?? 0);
    const v = [0, 1, 2, 3].map((i) => {
        const a = u8((r.vertex as number[])[i]);
        const b = u8((r.vertex2 as number[])[i]);
        return f(a + f(w * f(b - a)));
    });
    return [[0, 1, 2].map((i) => unit(f(t[i] * f(v[i] * h[i])))), unit(f(t[3] * f(v[3] * h[3])))];
}

/** The story mesh pair: `aColor x (2T x 0.5)` per vertex, `c0 + w (c1 - c0)` across the edge, `v = vColor x (uTint, uAlpha)`, then `(v + v) x tex`. */
function meshMirror(r: MeshRow): [number[], number] {
    const t = r.tex.map(u8);
    const w = f(r.weight);
    const p = r.particle.map(u8);
    const v = [0, 1, 2, 3].map((i) => {
        const tint = f(f(r.hdr[i]) * 0.5);
        const a = f(u8(r.vertex[i]) * tint);
        const b = f(u8(r.vertex2[i]) * tint);
        return f(f(a + f(w * f(b - a))) * p[i]);
    });
    const col = v.map((x, i) => f(t[i] * f(x + x)));
    return [col.slice(0, 3).map(unit), unit(col[3])];
}

/** The story mesh as drawn before: the vertex colour interpolated, then `tex (v uTint 2T)`. */
function lateTintMesh(r: MeshRow): [number[], number] {
    const t = r.tex.map(u8);
    const w = f(r.weight);
    const p = r.particle.map(u8);
    const col = [0, 1, 2, 3].map((i) => {
        const a = u8(r.vertex[i]);
        const b = u8(r.vertex2[i]);
        const v = f(a + f(w * f(b - a)));
        return f(t[i] * f(f(v * p[i]) * f(r.hdr[i])));
    });
    return [col.slice(0, 3).map(unit), unit(col[3])];
}

/** The ordered Ram fragment, branch by `uColorOrder`, with the vertex program's `vTinted`. */
function ramMirror(order: number, r: Row, mc: number[]): [number[], number] {
    const t = r.tex.map(u8);
    const v = r.vertex.map(u8);
    const m = f(r.mask ?? 1);
    const op = f(r.opacity ?? 1);
    const ram = (r.ramTex ?? [255, 255, 255, 255]).map(u8);
    const tinted = order === 2 ? [0, 1, 2].map((i) => f(v[i] * mc[i])).concat(v[3]) : v.map((x, i) => f(x * mc[i]));
    let col = t.map((x, i) => f(f(x * mc[i]) * v[i]));
    if (order === 1) col = tinted.map((x, i) => f(f(x + x) * t[i]));
    if (order === 2)
        col = [0, 1, 2]
            .map((i) => f(t[i] * tinted[i]))
            .map((c) => f(c + c))
            .concat(f(f(t[3] * mc[3]) * tinted[3]));
    if (order === 3) {
        const k = f(f(f(r.aCtrl ?? 0) * f(mc[3] + -1)) + 1);
        col = col.map((c) => f(f(c + c) * k));
    }
    if (order === 4) col = col.map((c) => f(c * mc[3])).map((c) => f(c + c));
    col = col.map((c, i) => f(c * ram[i]));
    const aw = order === 0 ? f(f(col[3] * op) + f(col[3] * op)) : order === 2 ? f(f(col[3] * op) + f(col[3] * op)) : col[3];
    const a = order === 2 ? unit(f(f(f(m * aw) + -aw) + aw)) : unit(f(m * aw));
    return [col.slice(0, 3).map((c) => unit(order === 0 ? f(c * 2) : c)), a];
}

/** The products the story shaders formed before: `(tex v) hdr` and `((tex mc) v) 2` with `(m 2a) op`. */
function oldMirror(r: Row): [number[], number] {
    const t = r.tex.map(u8);
    const v = r.vertex.map(u8);
    if (r.family === "hdr") {
        const h = (r.hdr ?? []).map(f);
        return [[0, 1, 2].map((i) => unit(f(f(t[i] * v[i]) * h[i]))), unit(f(f(t[3] * v[3]) * h[3]))];
    }
    const mc = r.color.map(f);
    const ram = (r.ramTex ?? [255, 255, 255, 255]).map(u8);
    const col = t.map((x, i) => f(f(x * mc[i]) * v[i])).map((c, i) => f(f(c + c) * ram[i]));
    return [col.slice(0, 3).map(unit), unit(f(f(f(r.mask ?? 1) * col[3]) * f(r.opacity ?? 1)))];
}

const ORDER: Record<string, number> = { ramDisturb: 0, disturbCd: 0, dissolveCd: 2, dissolve: 1, anchor: 3, origin: 4 };
const program = (r: Row): [number[], number] => [r.rgb.map(unit), r.alpha];

describe("story shader products in each client program's order", () => {
    it("the HDR sprite head and the plain trail store the AlphaBlend / Additive program's floats on every row, the fengsha row writing 31 where the old order wrote 32", () => {
        const hdr = of("hdr");
        expect(hdr.length).toBe(242);
        for (const r of hdr) expect(hdrMirror(r), JSON.stringify(r)).toEqual(program(r));
        const fengsha = hdr.find((r) => r.real && r.vertex.join() === "167,147,94,125");
        expect(fengsha?.tex).toEqual([199, 199, 199, 85]);
        expect(Math.round((fengsha as Row).alpha * 255)).toBe(31);
        expect(Math.round(hdrMirror(fengsha as Row)[1] * 255)).toBe(31);
        expect(Math.round(oldMirror(fengsha as Row)[1] * 255)).toBe(32);
        expect(hdr.filter((r) => JSON.stringify(oldMirror(r)) !== JSON.stringify(program(r))).length).toBeGreaterThan(0);
    });

    it("the plain trail tints each vertex before the colour is interpolated: the program's floats on every row, which the late tint misses on some", () => {
        const trail = of("trail");
        expect(trail.length).toBe(450);
        for (const r of trail) expect(trailMirror(r), JSON.stringify(r)).toEqual(program(r));
        for (const tint of [1.1470588, 1.0039216]) {
            const own = trail.filter((r) => f(r.hdr?.[0] as number) === f(tint));
            expect(own.filter((r) => JSON.stringify(lateTintTrail(r)) !== JSON.stringify(program(r))).length, String(tint)).toBeGreaterThan(0);
        }
    });

    it("the story mesh tints each vertex before the colour is interpolated: the program's floats on every row, which the late tint misses on some for every real tint", () => {
        expect(meshRows.length).toBe(600);
        for (const r of meshRows) expect(meshMirror(r), JSON.stringify(r)).toEqual([r.rgb.map(unit), r.alpha]);
        const tints = [...new Set(meshRows.map((r) => r.hdr.join()))];
        expect(tints.length).toBe(5);
        for (const tint of tints) {
            const own = meshRows.filter((r) => r.hdr.join() === tint);
            expect(own.filter((r) => JSON.stringify(lateTintMesh(r)) !== JSON.stringify([r.rgb.map(unit), r.alpha])).length, tint).toBeGreaterThan(0);
        }
    });

    for (const [family, order] of Object.entries(ORDER)) {
        it(`${family}: the ordered Ram fragment (order ${order}) stores its program's floats on every row, where the old order missed some`, () => {
            const fam = of(family);
            expect(fam.length).toBeGreaterThanOrEqual(120);
            for (const r of fam) {
                const mc = order >= 3 ? WORK.ramUnfoldColor(family === "anchor" ? "anchor" : "origin", r.folded ?? [], r.aCtrl ?? 0) : r.color.map(f);
                if (order >= 3) expect(mc, JSON.stringify(r)).toEqual(r.color.map(f));
                expect(ramMirror(order, r, mc), JSON.stringify(r)).toEqual(program(r));
            }
            expect(fam.filter((r) => JSON.stringify(oldMirror(r)) !== JSON.stringify(program(r))).length).toBeGreaterThan(0);
        });
    }

    it("maps each exported Ram kind onto its program's order and leaves an unfolded colour alone", () => {
        expect(["disturb", "plainDisturb", "vertexDisturb", "dissolve", "uvTween", "dissolveCd", "anchor", "origin"].map(WORK.ramColorOrder)).toEqual([0, 0, 0, 1, 1, 2, 3, 4]);
        expect(WORK.ramUnfoldColor("dissolve", [0.25, 0.5, 2, 0.75])).toEqual([0.25, 0.5, 2, 0.75]);
        expect(WORK.ramUnfoldColor("anchor", [0.25, 0.5, 2, 0.75], 0)).toEqual([0.25, 0.5, 2, 0.75]);
    });
});

describe("story shader text", () => {
    it("pins each reordered expression as compiled", () => {
        const { straight, fragment } = WORK.storyHdrSources();
        for (const src of [straight, fragment]) expect(src).toContain("float a = clamp(color.a * (vColor.a * vHdr.a), 0.0, 1.0) * vFade;");
        expect(straight).toContain("gl_FragColor = vec4(clamp(unp * (vColor.rgb * vHdr.rgb), 0.0, 1.0), a);");
        expect(fragment).toContain("gl_FragColor = vec4(clamp(unp * (vColor.rgb * vHdr.rgb), 0.0, 1.0) * a, a);");
        const S = WORK.STORY_SHADERS;
        expect(S.trail).toContain("vec4 v2 = vColor + vColor;");
        expect(S.trail).toContain("float a = uVertexDissolve > 0.5 ? clamp(tex.a * m * uHdr.a, 0.0, 1.0) : clamp(tex.a * v2.a, 0.0, 1.0);");
        expect(S.trail).toContain("vec3 c = uVertexDissolve > 0.5 ? tex.rgb * (vColor.rgb * uHdr.rgb) : tex.rgb * v2.rgb;");
        expect(S.trail).toContain("gl_FragColor = vec4(clamp(c, 0.0, 1.0) * (uPassOut > 0.5 ? 1.0 : a), a);");
        expect(S.trailVert).toContain("vColor = aColor * uVertexTint;");
        expect(S.meshVert).toContain("vColor = aColor * (uHdr * 0.5);");
        expect(S.meshVert).toContain("vec2 mu = aUV * uMainST.xy + uMainST.zw;\n    vUV = vec2(mu.x, 1.0 - mu.y);");
        for (const src of [S.mesh, S.meshStraight]) {
            expect(src).toContain("vec4 v = vColor * vec4(uTint, uAlpha);\n    vec4 v2 = v + v;");
            expect(src).toContain("float a = clamp(tex.a * v2.a, 0.0, 1.0);");
            expect(src).not.toContain("uHdr");
        }
        expect(S.mesh).toContain("gl_FragColor = vec4(clamp(unp * v2.rgb, 0.0, 1.0) * (uPassOut > 0.5 ? 1.0 : a), a);");
        expect(S.meshStraight).toContain("vec3 unp = tex.rgb;");
        expect(S.ramVert).toContain("vTinted = uVertexTint > 1.5 ? vec4(aColor.rgb * uMainColor.rgb, aColor.a) : aColor * uMainColor;");
        for (const src of [S.ram, S.ramDisturb]) {
            for (const line of [
                "vec4 col = tex0 * uMainColor;\n    col = col * vColor;",
                "if (uColorOrder > 0.5 && uColorOrder < 1.5) { vec4 vt = vTinted + vTinted; col = vt * tex0; }",
                "if (uColorOrder > 1.5 && uColorOrder < 2.5) { vec3 c3 = tex0.rgb * vTinted.rgb; col = vec4(c3 + c3, tex0.a * uMainColor.a * vTinted.a); }",
                "if (uColorOrder > 2.5 && uColorOrder < 3.5) { col = col + col; col = col * (uMainColorACtrl * (uMainColor.a + -1.0) + 1.0); }",
                "if (uColorOrder > 3.5) { col = col * uMainColor.a; col = col + col; }",
                "float aw = uColorOrder < 0.5 ? dot(col.ww, vec2(uOpacity)) : (uColorOrder > 1.5 && uColorOrder < 2.5 ? dot(vec2(col.a), vec2(uOpacity, uOpacity)) : col.a);",
                "float a = uColorOrder > 1.5 && uColorOrder < 2.5 ? clamp(dAlpha * aw + (-aw) + aw, 0.0, 1.0) : clamp(dAlpha * aw, 0.0, 1.0);",
                "vec3 rgb = uClampRgb > 0.5 ? clamp(uColorOrder < 0.5 ? col.rgb * vec3(2.0, 2.0, 2.0) : col.rgb, 0.0, 1.0) :",
            ])
                expect(src).toContain(line);
            expect(src).not.toContain("col += col;");
        }
        expect(S.ramDisturb).toContain("* uDisturbGain * weight * vec2(1.0, -1.0);");
    });
});

const head = (extra: Sys): Sys => ({
    blend: "normal",
    tex: 0,
    renderMode: "billboard",
    duration: 2,
    looping: true,
    maxParticles: 4,
    lifetime: { mode: "const", v: 5 },
    startSize: { mode: "const", v: 10 },
    startSpeed: { mode: "const", v: 0 },
    startColor: { mode: "color", r: 0.8, g: 0.4, b: 0.2, a: 0.6 },
    emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] },
    pos: [0, 0],
    rot: 0,
    ...extra,
});
const ramBlock = (kind: string, mainColor: number[], more: Sys = {}): Sys => ({
    kind,
    mainTex: 0,
    mainST: [1, 1, 0, 0],
    ramTex: null,
    ramST: [1, 1, 0, 0],
    disturbTex: null,
    disturbST: [1, 1, 0, 0],
    weightTex: null,
    weightST: [1, 1, 0, 0],
    dissolveTex: null,
    dissolveST: [1, 1, 0, 0],
    mainColor,
    mainColorCurve: null,
    opacity: 1,
    borderWidth: 1,
    amount: 0,
    intensityU: 0,
    intensityV: 0,
    disturbInfluenceDissolveUV: 0,
    disturbInfluenceMainUV: 1,
    mainSpeed: [0, 0],
    uvRot: [0, 0, 0, 0],
    dissolveSpeed: [0, 0],
    disturbSpeed: [0, 0],
    vertexDisturbTex: null,
    vertexDisturbWeightTex: null,
    vertexDisturbIntensity: [0, 0, 0],
    vertexDisturbSpeed: [0, 0],
    ...more,
});

async function born(sys: Sys): Promise<AnyE> {
    const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems: [sys] };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: AnyE[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
    try {
        const loaded = await WORK.loadParticles("/x[particles].json", "/x[particles]/");
        loaded?.update(1 / 30);
        return w.__psRegs[0]?.emitters[0] ?? {};
    } finally {
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
    }
}

describe("which systems take the ordered programs", () => {
    it("a story Ram head gets its kind's order, the vertex tint and the unfolded anchor colour; the same head outside a story keeps the old program and no new uniform", async () => {
        const folded = [0.25 * 0.75, 0.5 * 0.75, 1 * 0.75, 0.5 * 0.75];
        for (const [kind, order, tint] of [
            ["disturb", 0, 0],
            ["plainDisturb", 0, 0],
            ["dissolve", 1, 1],
            ["uvTween", 1, 1],
            ["dissolveCd", 2, 2],
            ["anchor", 3, 0],
            ["origin", 4, 0],
        ] as const) {
            const color = kind === "anchor" ? folded : kind === "origin" ? [0.125, 0.25, 0.5, 0.25] : [0.5, 0.25, 1, 0.75];
            const e = await born(head({ storyExact: true, ram: ramBlock(kind, color, kind === "anchor" ? { mainColorACtrl: 0.5 } : {}) }));
            const u = e.mesh.shader.uniforms;
            expect([u.uColorOrder, u.uVertexTint], kind).toEqual([order, tint]);
            expect(e.mesh.shader.program.vertexSrc as string).toContain("varying vec4 vTinted;");
            if (kind === "anchor") expect([...u.uMainColor]).toEqual([0.25, 0.5, 1, 0.5]);
            if (kind === "origin") expect([...u.uMainColor]).toEqual([0.25, 0.5, 1, 0.5]);
            const op = await born(head({ ram: ramBlock(kind, color) }));
            expect(op.mesh.shader.uniforms.uColorOrder, kind).toBeUndefined();
            expect(op.mesh.shader.program.fragmentSrc as string).toContain("col += col;");
        }
    });

    it("a story head whose tint is under 1 takes the HDR sprite, keeping the material colour a float; untinted and operator heads do not", async () => {
        const tinted = await born(head({ storyExact: true, tint: [0.4117647409439087, 0.4117647409439087, 0.4117647409439087, 0.182] }));
        expect(tinted.storyHdr).not.toBeNull();
        expect((await born(head({ storyExact: true, tint: [1, 1, 1, 1] }))).storyHdr).toBeNull();
        expect((await born(head({ storyExact: true }))).storyHdr).toBeNull();
        expect((await born(head({ tint: [0.5, 0.5, 0.5, 0.5] }))).storyHdr).toBeNull();
    });
});

describe("which program a mesh head takes", () => {
    const mesh = { pos: [0, 0, 0, 1, 0, 0, 0, 1, 0], uv: [0, 0, 1, 0, 0, 1], idx: [0, 1, 2] };
    const meshHead = (extra: Sys): Sys => head({ renderMode: "mesh", blend: "additive", mesh, ...extra });
    const tint = [1.029411792755127, 1.029411792755127, 1.029411792755127, 2];

    it("a story mesh head tints each vertex in its own vertex program and reads its raw tiling there on the mesh's own v, storing 1 - (v sy + oy); an operator mesh keeps the shared pair", async () => {
        const story = (await born(meshHead({ storyExact: true, tint, mainST: [1, 0.5, 0.25, 1.5] }))).pool[0].sprite.shader;
        expect(story.program.vertexSrc).toContain(WORK.STORY_SHADERS.meshVert.trim());
        expect([...(await born(meshHead({ storyExact: true }))).geometry.getBuffer("aUV").data].slice(0, 6)).toEqual([0, 0, 1, 0, 0, 1]);
        expect([...(await born(meshHead({}))).geometry.getBuffer("aUV").data].slice(0, 6)).toEqual([0, 1, 1, 1, 0, 0]);
        expect([...story.uniforms.uMainST]).toEqual([1, 0.5, 0.25, 1.5]);
        const level = (await born(meshHead({ storyExact: true, mainST: [1, 1, 0, 1.15] }))).pool[0].sprite.shader;
        expect([...level.uniforms.uMainST]).toEqual([1, 1, 0, Math.fround(1.15)]);
        expect([...story.uniforms.uHdr]).toEqual(tint.map(Math.fround));
        const untiled = (await born(meshHead({ storyExact: true }))).pool[0].sprite.shader;
        expect([...untiled.uniforms.uMainST]).toEqual([1, 1, 0, 0]);
        expect([...untiled.uniforms.uHdr]).toEqual([1, 1, 1, 1]);
        const op = (await born(meshHead({ tint, mainST: [1, 0.5, 0.25, 1.5] }))).pool[0].sprite.shader;
        expect(op.program.vertexSrc).not.toContain("uMainST");
        expect(op.program.vertexSrc).not.toContain("uHdr");
        expect(op.program.fragmentSrc).toContain("uBoost");
        expect(op.uniforms.uMainST).toBeUndefined();
    });

    it("a story vertex-dissolve mesh keeps the flipped v and takes the vertex-dissolve program, while a plain story mesh keeps its own v and takes the story mesh program", async () => {
        const aUV = (e: AnyE): number[] => [...e.geometry.getBuffer("aUV").data].slice(0, 6);
        const dissolving = await born(meshHead({ storyExact: true, vertexDissolve: { tex: 0, st: [1, 1, 0, 0], border: 1 } }));
        const vad = dissolving.pool[0].sprite.shader;
        expect(aUV(dissolving)).toEqual([0, 1, 1, 1, 0, 0]);
        expect(vad.program.fragmentSrc).toContain(WORK.STORY_VAD_CELL.frag.trim());
        expect(vad.program.vertexSrc).not.toContain(WORK.STORY_SHADERS.meshVert.trim());
        expect(vad.uniforms.uDissolveTex).toBeDefined();
        const plain = await born(meshHead({ storyExact: true }));
        const shader = plain.pool[0].sprite.shader;
        expect(aUV(plain)).toEqual([0, 0, 1, 0, 0, 1]);
        expect(shader.program.vertexSrc).toContain(WORK.STORY_SHADERS.meshVert.trim());
        expect(shader.program.fragmentSrc).not.toContain(WORK.STORY_SHADERS.vad.trim());
        expect(shader.uniforms.uDissolveTex).toBeUndefined();
    });
});

describe("which program a trail takes", () => {
    const trailOf = (kind: string, extra: Sys, ram: Sys | null = ramBlock(kind, [0.5, 0.25, 1, 0.75])): Sys => head({ ...extra, trail: { mode: "perParticle", blend: "normal", ratio: 1, lifetime: 1, minVertexDistance: 1, dieWithParticles: true, worldSpace: false, tex: null, ...(ram ? { ram } : {}) } });
    const trailShader = async (sys: Sys): Promise<AnyE> => (await born(sys)).trailRam.shader;

    it("a story Ram trail gets the ordered pair, an operator Ram trail keeps the exact pair and has no ordering uniform", async () => {
        for (const kind of ["disturb", "dissolve", "dissolveCd", "anchor", "origin"]) {
            const story = await trailShader(trailOf(kind, { storyExact: true }));
            expect(story.program.vertexSrc, kind).toContain(WORK.STORY_SHADERS.ramVert.trim());
            expect(story.program.fragmentSrc, kind).toContain((kind === "disturb" ? WORK.STORY_SHADERS.ramDisturb : WORK.STORY_SHADERS.ram).trim());
            expect(story.uniforms.uColorOrder, kind).toBeDefined();
            const op = await trailShader(trailOf(kind, {}));
            expect(op.uniforms.uColorOrder, kind).toBeUndefined();
            expect(op.uniforms.uVertexTint, kind).toBeUndefined();
            expect(op.program.vertexSrc, kind).toContain("vCustom");
            expect(op.program.vertexSrc, kind).not.toContain("vTinted");
            expect(op.program.vertexSrc, kind).not.toContain(WORK.STORY_SHADERS.ramVert.trim());
            expect(op.program.fragmentSrc, kind).toContain("col += col;");
            expect(op.program.fragmentSrc, kind).toContain("uniform vec2 uMainVLim;");
            expect(op.program.fragmentSrc, kind).not.toContain("uColorOrder");
            expect(op.program.fragmentSrc, kind).not.toContain(WORK.STORY_SHADERS.ram.trim());
            expect(op.program.fragmentSrc, kind).not.toContain(WORK.STORY_SHADERS.ramDisturb.trim());
        }
    });

    it("a plain story trail halves the exported 2T into a per-vertex tint, and a vertex-dissolve trail tints nothing per vertex", async () => {
        const tint = [1.1470588, 1.0039216, 0.8, 0.6].map(Math.fround);
        const base = trailOf("", { storyExact: true }, null);
        const withTrail = (extra: Sys): Sys => ({ ...base, trail: { ...(base.trail as Sys), ...extra } });
        const plain = await trailShader(withTrail({ tint }));
        expect(plain.program.vertexSrc).toContain(WORK.STORY_SHADERS.trailVert.trim());
        expect([...plain.uniforms.uVertexTint]).toEqual(tint.map((c) => c * 0.5));
        expect([...plain.uniforms.uHdr]).toEqual(tint);
        const dissolved = await trailShader(withTrail({ tint: [2, 2, 2, 0.6], vertexDissolve: { tex: null, st: [1, 1, 0, 0], border: 1 } }));
        expect([...dissolved.uniforms.uVertexTint]).toEqual([1, 1, 1, 1]);
    });
});
