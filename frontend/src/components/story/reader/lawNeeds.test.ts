import { describe, expect, it } from "vitest";
import type { IParticleSystemData } from "#/components/operators/detail/impl/components/dynillust/particles";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

const { CULL_FACE_NEED, lawNeeds, needsUnprovided, PARTICLE_DRAWS_NEED, START_GRADIENTS_NEED, silenceUnprovided, storyNeedCounters, VELOCITY_PLAIN_NEED } = await import("./storyNeeds");

const sys = (over: Record<string, unknown> = {}): IParticleSystemData => ({ name: "s", renderMode: "billboard", stepAge: true, emission: { rate: { mode: "const", v: 10 }, bursts: [] }, startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 }, ...over }) as unknown as IParticleSystemData;
const range = { mode: "range", min: -20, max: 30 };
const stops = [{ t: 0, r: 1, g: 1, b: 1, a: 1 }];
const two = { mode: "gradient", stops, stopsMin: stops };
const emits = (s: IParticleSystemData) => !(s.emission?.rate?.mode === "const" && s.emission.rate.v === 0);

describe("holds the system's own fields raise", () => {
    it("holds a Velocity billboard that would take the plain builder, and none that turns in 3D or is a mesh", () => {
        expect(lawNeeds(sys({ alignVelocity: true }))).toEqual([VELOCITY_PLAIN_NEED]);
        for (const three of [{ startRotation3: { x: null, y: null } }, { rotOverLife3: { x: null, y: null } }, { turn3D: true }]) expect(lawNeeds(sys({ alignVelocity: true, ...three }))).toEqual([]);
        expect(lawNeeds(sys({ alignVelocity: true, renderMode: "mesh" }))).toEqual([]);
        expect(lawNeeds(sys())).toEqual([]);
    });

    it("holds two engine draws the runtime's one draw would tie, and the trail's colour mix parted from the particle's", () => {
        const trail = (over: Record<string, unknown>) => ({ trail: { mode: "perParticle", ...over } });
        expect(lawNeeds(sys({ rotOverLifeDegPerSec: range }))).toEqual([]);
        expect(lawNeeds(sys({ rotOverLifeDegPerSec: range, rotOverLife3: { x: range, y: range } }))).toEqual([]);
        expect(lawNeeds(sys({ rotOverLifeDegPerSec: range, colorOverLife: two }))).toEqual([]);
        expect(lawNeeds(sys(trail({ widthOverTrail: range })))).toEqual([]);
        expect(lawNeeds(sys({ rotOverLifeDegPerSec: 40, ...trail({ widthOverTrail: range }) }))).toEqual([]);
        expect(lawNeeds(sys({ rotOverLifeDegPerSec: range, ...trail({ widthOverTrail: range }) }))).toEqual([PARTICLE_DRAWS_NEED]);
        expect(lawNeeds(sys({ rotOverLife3: { x: null, y: range }, ...trail({ colorOverTrail: two }) }))).toEqual([PARTICLE_DRAWS_NEED]);
        expect(lawNeeds(sys(trail({ widthOverTrail: { mode: "rangeCurve", min: [], max: [] }, joints: { band: { lo: [0, 0, 0, 0] } } })))).toEqual([PARTICLE_DRAWS_NEED]);
        expect(lawNeeds(sys(trail({ colorOverLifetime: two })))).toEqual([]);
        expect(lawNeeds(sys({ colorOverLife: two, ...trail({ colorOverLifetime: two }) }))).toEqual([PARTICLE_DRAWS_NEED]);
        expect(lawNeeds(sys({ colorOverLife: two, ...trail({ joints: { life: { pick: true } } }) }))).toEqual([PARTICLE_DRAWS_NEED]);
        expect(lawNeeds(sys({ colorOverLife: two, ...trail({ joints: { life: { color: [1, 1, 1, 1] } } }) }))).toEqual([PARTICLE_DRAWS_NEED]);
    });

    it("holds any trail under a particle colour between two gradients, whatever the trail's own colours", () => {
        const twoColors = { mode: "twoColors", min: stops[0], max: stops[0] };
        for (const trail of [{ mode: "perParticle" }, { mode: "ribbon" }, { mode: "perParticle", joints: {} }, { mode: "perParticle", inheritParticleColor: true }]) {
            expect(lawNeeds(sys({ colorOverLife: two, trail }))).toEqual([PARTICLE_DRAWS_NEED]);
            expect(lawNeeds(sys({ colorOverLife: twoColors, trail }))).toEqual([PARTICLE_DRAWS_NEED]);
            expect(lawNeeds(sys({ colorOverLife: { mode: "gradient", stops }, trail }))).toEqual([]);
        }
        expect(lawNeeds(sys({ colorOverLife: two, trail: null }))).toEqual([]);
        const held = [sys({ colorOverLife: two, trail: { mode: "perParticle" } })];
        expect(silenceUnprovided(held, new Set())).toBe(1);
        expect(emits(held[0])).toBe(false);
    });

    it("holds a material that culls a face, except Cull Back on a billboard that always faces the camera", () => {
        expect(lawNeeds(sys({ cull: 2 }))).toEqual([]);
        expect(lawNeeds(sys({ cull: 0 }))).toEqual([]);
        expect(lawNeeds(sys({ cull: 1 }))).toEqual([CULL_FACE_NEED]);
        expect(lawNeeds(sys({ cull: 2, renderMode: "mesh" }))).toEqual([CULL_FACE_NEED]);
        expect(lawNeeds(sys({ cull: 1, renderMode: "mesh", alignFrame: [1, 0, 0, 0, 1, 0, 0, 0, 1] }))).toEqual([CULL_FACE_NEED]);
        expect(lawNeeds(sys({ cull: 2, renderMode: "stretch" }))).toEqual([CULL_FACE_NEED]);
        for (const turned of [{ alignFrame: [1, 0, 0, 0, 1, 0, 0, 0, 1] }, { alignLocal: true }, { foldFrame: [1, 0, 0, 0, 1, 0, 0, 0, 1] }, { cue: { localQuad: true } }, { startRotation3: { x: null, y: null } }, { rotOverLife3: { x: null, y: null } }, { turn3D: true }]) {
            expect(lawNeeds(sys({ cull: 2, ...turned }))).toEqual([CULL_FACE_NEED]);
            expect(lawNeeds(sys(turned))).toEqual([]);
        }
        expect(lawNeeds(sys({ cull: 2, alignVelocity: true, turn3D: true }))).toEqual([CULL_FACE_NEED]);
        expect(lawNeeds(sys({ cull: 2, alignVelocity: true }))).toEqual([VELOCITY_PLAIN_NEED, CULL_FACE_NEED]);
        const held = [sys({ cull: 1 }), sys({ cull: 2 })];
        expect(silenceUnprovided(held, new Set())).toBe(1);
        expect(held.map(emits)).toEqual([false, true]);
    });

    it("holds a start colour between two gradients, by stops or by keys", () => {
        expect(lawNeeds(sys({ startColor: two }))).toEqual([START_GRADIENTS_NEED]);
        expect(lawNeeds(sys({ startColor: { mode: "gradient", stops, keysMin: { c: [], a: [] } } }))).toEqual([START_GRADIENTS_NEED]);
        expect(lawNeeds(sys({ startColor: { mode: "gradient", stops, pick: true } }))).toEqual([]);
        expect(lawNeeds(sys({ startColor: { mode: "twoColors", min: stops[0], max: stops[0] } }))).toEqual([]);
    });

    it("silences such a system as it does one with an unlisted need, and counts it under the name", () => {
        const systems = [sys(), sys({ alignVelocity: true }), sys({ startColor: two })];
        expect(needsUnprovided([systems[0]], new Set())).toBe(false);
        expect(needsUnprovided(systems, new Set())).toBe(true);
        expect(needsUnprovided(systems, new Set([VELOCITY_PLAIN_NEED, START_GRADIENTS_NEED]))).toBe(false);
        const before = { ...storyNeedCounters.byNeed };
        expect(silenceUnprovided(systems, new Set())).toBe(2);
        expect(systems.map(emits)).toEqual([true, false, false]);
        expect([VELOCITY_PLAIN_NEED, START_GRADIENTS_NEED].map((n) => (storyNeedCounters.byNeed[n] ?? 0) - (before[n] ?? 0))).toEqual([1, 1]);
    });
});
