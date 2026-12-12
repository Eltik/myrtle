import { describe, expect, it } from "vitest";
import census from "./particleExport.census.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];
const { PER_TEXTURE_ARRAYS, SUBSET_DROPPED, SYSTEM_TEXTURE_FIELDS, subsetData } = await import("./effectStage");

type Json = Record<string, unknown>;

const SYS = "systems[].";
const EFFECT_WIDE = new Set(["cameraSize", "cameraSizePx", "characterSort", "coordinateSystem", "skeletonScale", "textureCount", "textureIndexFields", "systems"]);
const REGENERATE = "the census fixtures are generated from the export: bun scripts/particle-export-census.ts <export dir>";

const segments = (p: string) => p.replace(/\[\]/g, "").split(".");
const remapped = SYSTEM_TEXTURE_FIELDS.map((f) => f.join("."));
const fields = SYSTEM_TEXTURE_FIELDS;

const read = (o: unknown, path: readonly string[]): unknown => path.reduce<unknown>((v, k) => (v as Json | undefined)?.[k], o);
function write(o: Json, path: readonly string[], v: unknown): void {
    let at = o;
    for (const k of path.slice(0, -1)) {
        at[k] ??= {};
        at = at[k] as Json;
    }
    at[path[path.length - 1]] = v;
}

describe("the particle export's texture fields against the subset remap", () => {
    it("renumbers exactly the system fields the exporter declares as texture indices", () => {
        expect([...remapped].sort(), REGENERATE).toEqual([...census.textureIndexFields].sort());
    });

    it("every declared texture field is a key path the export writes", () => {
        const written = new Set(census.paths.filter((p) => p.startsWith(SYS)).map((p) => p.slice(SYS.length)));
        expect(
            census.textureIndexFields.filter((f) => !written.has(f)),
            REGENERATE,
        ).toEqual([]);
    });

    it("every header field is a per-texture array, a dropped table or effect-wide", () => {
        const roots = [...new Set(census.paths.map((p) => segments(p)[0]))];
        const known = new Set<string>([...Object.keys(PER_TEXTURE_ARRAYS), ...SUBSET_DROPPED, ...EFFECT_WIDE]);
        expect(
            roots.filter((r) => !known.has(r)),
            REGENERATE,
        ).toEqual([]);
        expect(Object.keys(PER_TEXTURE_ARRAYS).every((k) => roots.includes(k))).toBe(true);
    });

    it("no system field names another system by its index: a sub-emitter link names its child by the child's own id", () => {
        expect(census.paths.filter((p) => p.startsWith(SYS) && /^sys(tems?)?$|Sys$/.test(segments(p).at(-1) ?? ""))).toEqual([]);
        expect(census.paths).toContain("systems[].subLinks[].childId");
        expect(census.paths).toContain("systems[].subId");
    });
});

describe("a subset keeps every texture field on its texture", () => {
    const N = 3;
    const used = N * fields.length;
    const count = used + 4;
    const sentinel = (sys: number, field: number) => count - 1 - (sys * fields.length + field);
    const data = {
        cameraSizePx: 360,
        skeletonScale: 0.01,
        characterSort: 0,
        textureCount: count,
        textures: Array.from({ length: count }, (_, i) => `t${i}.png`),
        textureWrap: Array.from({ length: count }, (_, i) => 1000 + i),
        textureSampler: Array.from({ length: count }, (_, i) => [i, 2000 + i, 3000 + i]),
        systems: Array.from({ length: N }, (_, k) => {
            const s: Json = { name: `s${k}`, subEmitters: [{ sys: (k + 1) % N, type: "birth" }] };
            for (const [j, f] of fields.entries()) write(s, f, sentinel(k, j));
            return s;
        }),
        anim: { nodes: [] },
        effect: { roots: [{ systems: 2 }] },
    };

    for (const idx of [[0], [1], [2], [2, 0], [1, 2], [0, 1, 2], [2, 1, 0]]) {
        it(`systems ${idx.join(",")}`, () => {
            const before = structuredClone(data);
            const out = subsetData(data as never, idx) as unknown as typeof data;
            expect(data).toEqual(before);
            for (const k of SUBSET_DROPPED) expect(k in out).toBe(false);
            expect(out.textureCount).toBe(idx.length * fields.length);
            for (const k of Object.keys(PER_TEXTURE_ARRAYS)) expect((out as unknown as Record<string, unknown[]>)[k].length, k).toBe(out.textureCount);
            out.systems.forEach((s, m) => {
                const from = data.systems[idx[m]];
                for (const f of fields) {
                    const [was, now] = [read(from, f) as number, read(s, f) as number];
                    const name = f.join(".");
                    expect(now, name).not.toBe(was);
                    expect(out.textures[now], name).toBe(data.textures[was]);
                    expect(out.textureWrap[now], name).toBe(data.textureWrap[was]);
                    expect(out.textureSampler[now], name).toEqual(data.textureSampler[was]);
                }
                const link = (from.subEmitters as { sys: number }[])[0].sys;
                expect(s.subEmitters).toEqual(idx.includes(link) ? [{ sys: idx.indexOf(link), type: "birth" }] : []);
            });
        });
    }

    it("leaves a null slot null and drops the textures no kept system samples", () => {
        const one = structuredClone(data.systems[1]);
        for (const [j, f] of fields.entries()) if (j % 2) write(one, f, null);
        const out = subsetData({ ...data, systems: [data.systems[0], one] } as never, [1]) as unknown as typeof data;
        fields.forEach((f, j) => {
            const now = read(out.systems[0], f) as number | null;
            expect(j % 2 ? now : out.textures[now as number], f.join(".")).toBe(j % 2 ? null : data.textures[sentinel(1, j)]);
        });
        expect(out.textureCount).toBe(Math.ceil(fields.length / 2));
    });

    it("fills a per-texture array shorter than the textures with its missing value", () => {
        const short = { textureCount: 3, textures: ["a", "b", "c"], textureWrap: [1], textureSampler: [[0, 1, 1]], systems: [{ tex: 2 }, { tex: 0 }] };
        const out = subsetData(short as never, [0, 1]) as unknown as typeof short;
        expect(out.textures).toEqual(["c", "a"]);
        expect(out.textureWrap).toEqual([0, 1]);
        expect(out.textureSampler).toEqual([null, [0, 1, 1]]);
        expect(PER_TEXTURE_ARRAYS).toEqual({ textures: null, textureWrap: 0, textureSampler: null });
    });

    it("a Point texture moved by the subset keeps its filter, and a Bilinear one does not take Point's", () => {
        const three = {
            textureCount: 3,
            textures: ["a", "b", "p"],
            textureWrap: [0, 0, 1],
            textureSampler: [
                [1, 0, 0],
                [1, 0, 0],
                [0, 1, 1],
            ],
            systems: [{ tex: 0 }, { tex: 2 }, { tex: 1 }],
        };
        expect(subsetData(three as never, [1]).textureSampler).toEqual([[0, 1, 1]]);
        expect(subsetData(three as never, [2, 1]).textureSampler).toEqual([
            [1, 0, 0],
            [0, 1, 1],
        ]);
    });
});
