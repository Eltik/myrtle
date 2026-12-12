import { describe, expect, it } from "vitest";
import fixture from "./effectMesh.programs.fixture.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

const { meshProgram, rotMat, timeTerm } = await import("./effectMesh");

type V2 = number[];
type V4 = number[];
type Mat = Record<string, unknown>;
type Row = { program: string; mat: Mat; verts: { uv: V2; col: V4 }[]; w: number; tex: Record<string, V4>; out: V4; look: Record<string, V2>; discard: boolean };

const f = Math.fround;
const n = (m: Mat, k: string): number => m[k] as number;
const a = (m: Mat, k: string): number[] => m[k] as number[];
const add = (x: V2, y: V2): V2 => [f(x[0] + y[0]), f(x[1] + y[1])];
const st = (uv: V2, s: number[]): V2 => [f(f(uv[0] * s[0]) + s[2]), f(f(uv[1] * s[1]) + s[3])];
const dot = (c: V2, x: number, y: number): number => f(f(c[0] * x) + f(c[1] * y));
const turn = (p: V2, r: number[], on: boolean): V2 => {
    const c: V2 = [f(p[0] + -0.5), f(p[1] + -0.5)];
    return on ? [f(dot(c, r[0], r[2]) + 0.5), f(dot(c, r[1], r[3]) + 0.5)] : p;
};
const roundEven = (x: number): number => {
    const fl = Math.floor(x);
    const d = x - fl;
    return d > 0.5 ? fl + 1 : d < 0.5 ? fl : fl % 2 === 0 ? fl : fl + 1;
};
const clamp = (x: number): number => Math.min(Math.max(x, 0), 1);
const edge = (d: number, amount: number, border: number): number => {
    const sw = f(-roundEven(f(amount + 0.5)) + 1);
    return clamp(f(f(f(border * sw) + f(d + -amount)) / border));
};
const texel = (t: V4, ch: number): V4 => (ch === 0 ? [...t] : Array(4).fill(ch === 1 ? t[0] : ch === 2 ? t[1] : ch === 3 ? t[2] : t[3]));
const channel = (t: V4, ch: number): number => (ch === 0 ? t[0] : ch === 1 ? t[1] : ch === 2 ? t[2] : t[3]);
const mul = (x: V4, y: V4): V4 => x.map((v, i) => f(v * y[i]));
const fract = (x: number): number => f(x - Math.floor(x));
const lerp = (x: number[], y: number[], w: number): number[] => x.map((v, i) => f(v + f(w * f(y[i] - v))));

/** The time terms and rotations the rig hands each program, through the module's own helpers. */
function constants(prog: string, m: Mat) {
    const clock = n(m, "clock");
    const fr = prog === "ram" || prog === "ramUi" || prog === "disturb";
    const sp = (a(m, "speed") ?? [0, 0, 0, 0, 0, 0]).map((s) => timeTerm(clock, s, fr));
    const tw = (a(m, "tweenRaw") ?? [0, 0, 0, 0]).map((s) => timeTerm(clock, s, prog === "anchor"));
    const rot = (a(m, "uvRot") ?? [0, 0, 0, 0]).map(rotMat);
    return { main: [sp[0], sp[1]], diss: [sp[2], sp[3]], dist: [sp[4], sp[5]], tw, rot };
}

/** The vertex stage of each program, as VERT_MAIN's text writes it. */
function vertex(prog: string, m: Mat, uv: V2, col: V4): Record<string, number[]> {
    const k = constants(prog, m);
    const on = m.uvRotOn === true;
    switch (prog) {
        case "plain":
        case "dissolve":
        case "dissolveDouble":
        case "dissolveTween":
            return { main: st(uv, a(m, "mainST")), diss: st(uv, a(m, "dissST") ?? [1, 1, 0, 0]), diss2: st(uv, a(m, "diss2ST") ?? [1, 1, 0, 0]), col: mul(col, a(m, "color")) };
        case "dissolveCd":
            return { main: add(k.main, st(uv, a(m, "mainST"))), diss: add(k.diss, st(uv, a(m, "dissST"))), col: [f(col[0] * a(m, "color")[0]), f(col[1] * a(m, "color")[1]), f(col[2] * a(m, "color")[2]), col[3]] };
        case "ram":
        case "ramUi":
        case "disturb":
            return {
                diss: add(k.diss, turn(st(uv, a(m, "dissST")), k.rot[1], on)),
                main: add(k.main, turn(st(uv, a(m, "mainST")), k.rot[0], on)),
                col: [...col],
                dist: add(k.dist, turn(st(uv, a(m, "distST")), k.rot[3], on)),
                aux: turn(st(uv, a(m, "auxST")), k.rot[2], on),
            };
        case "anchor":
            return { uv: [...uv], dist: st(uv, a(m, "distST")), aux: st(uv, a(m, "auxST")), dist2: st(uv, a(m, "dist2ST")), col: [...col] };
        default:
            return { uv: [...uv], col: [...col] };
    }
}

/** The fragment stage, as FRAG_MAIN's text writes it, with each lookup's coordinate on the top-down image and the discard. */
function fragment(prog: string, m: Mat, v: Record<string, number[]>, tex: Record<string, V4>) {
    const look: Record<string, V2> = {};
    const sample = (slot: string, uv: V2): V4 => {
        look[slot] = [uv[0], f(1 - uv[1])];
        return tex[slot];
    };
    const k = constants(prog, m);
    const vc = v.col;
    const v2 = vc.map((x) => f(x + x));
    const I = a(m, "intensity");
    let out: V4 = [];
    let discard = false;
    if (prog === "plain") {
        const c = mul(texel(sample("main", v.main), n(m, "mainCh")), v2);
        out = [c[0], c[1], c[2], clamp(c[3])];
    } else if (prog === "dissolve" || prog === "dissolveDouble") {
        let mask = edge(sample("diss", v.diss)[0], n(m, "amount"), n(m, "border"));
        if (prog === "dissolveDouble") mask = f(edge(sample("diss2", v.diss2)[0], n(m, "amount2"), n(m, "border2")) * mask);
        const c = mul(v2, sample("main", v.main));
        out = [c[0], c[1], c[2], clamp(f(mask * c[3]))];
    } else if (prog === "dissolveTween") {
        const u = [fract(f(v.diss[0] + k.tw[2])), fract(f(v.diss[1] + k.tw[3])), fract(f(v.main[0] + k.tw[0])), fract(f(v.main[1] + k.tw[1]))];
        const mask = edge(sample("diss", [u[0], u[1]])[0], n(m, "amount"), n(m, "border"));
        const c = mul(sample("main", [u[2], u[3]]), v2);
        out = [c[0], c[1], c[2], clamp(f(mask * c[3]))];
    } else if (prog === "dissolveCd") {
        let mask = edge(channel(sample("diss", v.diss), n(m, "dissCh")), n(m, "amount"), n(m, "border"));
        const t = texel(sample("main", v.main), n(m, "mainCh"));
        let al = f(t[3] * a(m, "color")[3]);
        const c = [0, 1, 2].map((i) => f(t[i] * vc[i]));
        al = f(al * vc[3]);
        al = f(f(al * n(m, "opacity")) + f(al * n(m, "opacity")));
        mask = f(f(mask * al) + -al);
        out = [...c.map((x) => f(x + x)), clamp(f(f(n(m, "useDiss") * mask) + al))];
    } else if (prog === "ram" || prog === "disturb") {
        const ram = prog === "ram";
        const ramp = ram ? texel(sample("aux", v.aux), n(m, "auxCh")) : [];
        const o = [f(0 + I[0]), f(0 + I[1])].map((x) => f(x * channel(sample("dist", v.dist), n(m, "distCh"))));
        const w = ram ? [] : sample("aux", v.aux);
        const mUV: V2 = ram ? [f(f(o[0] * n(m, "infMain")) + v.main[0]), f(f(o[1] * n(m, "infMain")) + v.main[1])] : [f(f(o[0] * w[0]) + v.main[0]), f(f(o[1] * w[1]) + v.main[1])];
        const oo = ram ? o : [f(w[0] * o[0]), f(w[1] * o[1])];
        const dUV: V2 = [f(f(n(m, "infDiss") * oo[0]) + v.diss[0]), f(f(n(m, "infDiss") * oo[1]) + v.diss[1])];
        const d = sample("diss", dUV);
        let c = mul(texel(sample("main", mUV), n(m, "mainCh")), a(m, "color"));
        c = mul(c, vc);
        if (ram) c = mul(ramp, c);
        const aw = f(f(c[3] * n(m, "opacity")) + f(c[3] * n(m, "opacity")));
        out = [f(c[0] * 2), f(c[1] * 2), f(c[2] * 2), clamp(f(edge(channel(d, n(m, "dissCh")), f(0 + n(m, "amount")), n(m, "border")) * aw))];
    } else if (prog === "ramUi") {
        const th = f(0 + n(m, "amount"));
        const d = sample("dist", v.dist)[0];
        const i0 = [f(0 + I[0]), f(0 + I[1])];
        const o = i0.map((x) => f(x * d));
        const main = mul(sample("main", [f(f(d * i0[0]) + v.main[0]), f(f(d * i0[1]) + v.main[1])]), a(m, "color"));
        const mask = edge(sample("diss", [f(f(n(m, "infDiss") * o[0]) + v.diss[0]), f(f(n(m, "infDiss") * o[1]) + v.diss[1])])[0], th, n(m, "border"));
        let c = mul(sample("aux", v.aux), main);
        c = mul(c, vc);
        const al = clamp(f(mask * f(c[3] * n(m, "opacity"))));
        discard = f(al + f(-0.00100000005)) < 0;
        out = [f(c[0] + c[0]), f(c[1] + c[1]), f(c[2] + c[2]), al];
    } else if (prog === "anchor") {
        const d = sample("dist", [f(k.tw[2] + v.dist[0]), f(k.tw[3] + v.dist[1])])[0];
        const an = a(m, "anchor");
        const an2 = a(m, "anchor2");
        let o1 = [f(d + -an[0]), f(d + -an[1])];
        let o2 = [0, 0];
        if (m.dist2On === true) {
            const d2 = sample("dist2", v.dist2)[0];
            o2 = [f(d2 + -an2[0]), f(d2 + -an2[1])];
        }
        if (m.weighted === true) {
            const w = sample("aux", v.aux);
            o1 = [f(w[0] * o1[0]), f(w[1] * o1[1])];
            o2 = [f(w[0] * o2[0]), f(w[1] * o2[1])];
        }
        const I2 = a(m, "intensity2");
        let p: V2 = [f(f(o1[0] * I[0]) + v.uv[0]), f(f(o1[1] * I[1]) + v.uv[1])];
        p = add(p, [f(o2[0] * I2[0]), f(o2[1] * I2[1])]);
        const mm = st(p, a(m, "mainST"));
        const col = a(m, "color");
        let c = mul(sample("main", [f(k.tw[0] + mm[0]), f(k.tw[1] + mm[1])]), col);
        c = mul(c, vc);
        c = c.map((x) => f(x + x));
        const kk = f(f(n(m, "colorACtrl") * f(col[3] + -1)) + 1);
        c = c.map((x) => f(x * kk));
        if (m.dissOn === true) c[3] = clamp(f(c[3] * edge(sample("diss", st(p, a(m, "dissST")))[0], n(m, "amount"), n(m, "border"))));
        out = c;
    } else if (prog === "origin") {
        const d = sample("dist", st(v.uv, a(m, "distST")))[0];
        const o: V2 = [f(f(d * I[0]) + v.uv[0]), f(f(d * I[1]) + v.uv[1])];
        const col = a(m, "color");
        let c = mul(sample("main", st(o, a(m, "mainST"))), col);
        c = mul(c, vc);
        c = c.map((x) => f(x * col[3]));
        out = c.map((x) => f(x + x));
    }
    return { out, look, discard };
}

function evaluate(row: Row) {
    const [va, vb] = row.verts.map((x) => vertex(row.program, row.mat, x.uv, x.col));
    const v = Object.fromEntries(Object.keys(va).map((k) => [k, lerp(va[k], vb[k], row.w)]));
    return fragment(row.program, row.mat, v, row.tex);
}

/** The order the reader drew before: the tint and the doubling after interpolation, the texcoord tiled in the fragment. */
function lateTint(row: Row): number {
    const [x, y] = row.verts;
    const col = lerp(x.col, y.col, row.w);
    const t = row.tex.main;
    const c = a(row.mat, "color");
    return clamp(f(f(f(2 * col[3]) * c[3]) * t[3]));
}

const rows = fixture.rows as unknown as Row[];

describe("the mesh programs, evaluated as their shader text reads", () => {
    it("every row of the ten programs equals the GLES3 lines evaluated in single precision: colour, each lookup's coordinate and the discard", () => {
        const programs = new Set<string>();
        for (const [i, row] of rows.entries()) {
            programs.add(row.program);
            const got = evaluate(row);
            expect(got.out, `${i} ${row.program} colour`).toEqual(row.out);
            expect(got.look, `${i} ${row.program} lookups`).toEqual(row.look);
            expect(got.discard, `${i} ${row.program} discard`).toBe(row.discard);
        }
        expect([...programs].sort()).toEqual(["anchor", "dissolve", "dissolveCd", "dissolveDouble", "dissolveTween", "disturb", "origin", "plain", "ram", "ramUi"]);
    });

    it("the tint taken after interpolation, as the reader drew it before, misses rows the per-vertex tint gets", () => {
        const tinted = rows.filter((r) => r.program === "plain" && r.mat.mainCh === 0 && r.verts.some((v) => v.col.some((c) => c !== 1)));
        const missed = tinted.filter((r) => lateTint(r) !== evaluate(r).out[3]);
        expect(tinted.length).toBeGreaterThan(10);
        expect(missed.length).toBeGreaterThan(0);
    });

    it("the rig's time term is the clock rounded once, the program's single product, and its fract where the program takes one", () => {
        expect(timeTerm(1000.37, 0.3, false)).toBe(f(f(1000.37) * f(0.3)));
        expect(timeTerm(1000.37, 0.3, true)).toBe(f(f(f(1000.37) * f(0.3)) - Math.floor(f(f(1000.37) * f(0.3)))));
        expect(timeTerm(2.5, -0.15, true)).toBeCloseTo(0.625, 6);
        expect(timeTerm(0, 0.7, true)).toBe(0);
        expect(timeTerm(1.3, 3, false)).toBe(f(f(1.3) * 3));
        expect(timeTerm(1.3, 3, false)).not.toBe(f(1.3 * 3));
        expect(timeTerm(1 / 60, -0.2, true)).toBe(f(1 + f(f(1 / 60) * f(-0.2))));
        expect(timeTerm(1 / 60, -0.2, true)).not.toBe(1 + f(f(1 / 60) * f(-0.2)));
    });

    it("the UV turn is sincosf of the single angle times Deg2Rad, packed (cos, -sin, sin, cos)", () => {
        const r90 = rotMat(90);
        expect(r90).toEqual([f(Math.cos(f(f(90) * f(Math.PI / 180)))), -1, 1, f(Math.cos(f(f(90) * f(Math.PI / 180))))]);
        expect(r90[0]).toBeLessThan(0);
        expect(rotMat(0).map((x) => x + 0)).toEqual([1, 0, 0, 1]);
        expect(rotMat(180).map((x) => Math.round(x) + 0)).toEqual([-1, 0, 0, -1]);
    });
});

describe("the mesh program text", () => {
    const text = (name: Parameters<typeof meshProgram>[0]) => meshProgram(name);

    it("forms every texcoord per vertex in the program's order and tints the vertex colour there", () => {
        for (const name of ["plain", "dissolve", "dissolveDouble", "dissolveTween"] as const) expect(text(name).vert).toContain("vMain = st(uMainST); vDiss = st(uDissST); vDiss2 = st(uDiss2ST); vColor = aColor * uTint;");
        expect(text("dissolveCd").vert).toContain("vMain = uMainOff + st(uMainST); vDiss = uDissOff + st(uDissST); vColor = vec4(aColor.xyz * uTint.xyz, aColor.w);");
        for (const name of ["ram", "ramUi", "disturb"] as const) {
            expect(text(name).vert).toContain("vMain = uMainOff + turn(st(uMainST), uRotMain);");
            expect(text(name).vert).toContain("vAux = turn(st(uAuxST), uRotAux);");
            expect(text(name).vert).toContain("return uRotOn > 0.5 ? q : p;");
        }
        expect(text("anchor").vert).toContain("vDist = st(uDistST); vAux = st(uAuxST); vDist2 = st(uDist2ST); vColor = aColor;");
        expect(text("plain").vert).toContain("return aUV * s.xy + s.zw;");
    });

    it("doubles the interpolated tinted colour in the fragment and multiplies each product in the program's order", () => {
        expect(text("plain").frag).toContain("vec4 c = texel(texMain(vMain), uCh.x) * (vColor + vColor);");
        expect(text("dissolve").frag).toContain("vec4 c = (vColor + vColor) * texMain(vMain);");
        expect(text("dissolveDouble").frag).toContain("float m = m2 * m1;");
        expect(text("dissolveTween").frag).toContain("vec4 u = fract(vec4(vDiss, vMain) + uTween.zwxy);");
        expect(text("dissolveCd").frag).toContain("finish(vec4(c + c, clamp(uOn.y * m + a, 0.0, 1.0)));");
        expect(text("ram").frag).toContain("c = c * vColor;\n    c = ramp * c;\n    float a = dot(c.ww, vec2(uRamK.z));");
        expect(text("ramUi").frag).toContain("if (a + -0.00100000005 < 0.0) discard;");
        expect(text("disturb").frag).toContain("vec2 dUV = vec2(uRamK.y) * (w * o) + vDiss;");
        expect(text("anchor").frag).toContain("vec4 c = texMain(uTween.xy + (p * uMainST.xy + uMainST.zw)) * uColor;");
        expect(text("anchor").frag).toContain("c = c * (uRamK.w * (uColor.w + -1.0) + 1.0);");
        expect(text("anchor").frag).toContain("if (uOn.x > 0.5) c.w = clamp(c.w * edge(tex(uDiss, p * uDissST.xy + uDissST.zw).x, uMask.x, uMask.y), 0.0, 1.0);");
        expect(text("origin").frag).toContain("c = c * uColor.wwww;");
        expect(text("plain").frag).toContain("return texture2D(s, vec2(uv.x, 1.0 - uv.y));");
        expect(text("plain").frag).toContain("if (ch == 0.0) return t;\n    return vec4(ch == 1.0 ? t.x : ch == 2.0 ? t.y : ch == 3.0 ? t.z : t.w);");
        expect(text("plain").frag).toContain("return ch == 0.0 ? t.x : ch == 1.0 ? t.y : ch == 2.0 ? t.z : t.w;");
        expect(text("plain").frag).toContain("float sw = (-roundEven(amount + 0.5)) + 1.0;\n    return clamp((border * sw + (d + (-amount))) / border, 0.0, 1.0);");
        for (const name of ["plain", "dissolve", "ram", "anchor", "origin", "disturb", "dissolveCd"] as const) expect(text(name).frag).not.toContain("discard");
    });
});
