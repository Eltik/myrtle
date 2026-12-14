import { describe, expect, it } from "vitest";
import type { SilhouetteRunView } from "#/types/generated/SilhouetteRunView";
import { ogHash } from "./hash";
import { buildSilhouetteRunOgData, RUN_TILE_LIMIT, silhouetteRunOgHashParts, tileGrid } from "./silhouette";

function view(rounds: number, over: Partial<SilhouetteRunView["run"]> = {}): SilhouetteRunView {
    return {
        run: { id: "run-1", server: "en", mode: "classic20", art: "beo", pool: "hard", withCn: false, score: 1234, named: 2, rounds, elapsedMs: 3_723_000, createdAt: "2026-12-09T23:59:59Z", ...over },
        user: { id: "u", uid: "990000001", name: "  Nano  ", avatarId: "avatar_def_01" },
        rounds: Array.from({ length: rounds }, (_, i) => ({ id: `char_${i}`, skin: i % 2 ? `char_${i}#2` : null, variant: 1, wrong: 0, hints: 0, named: i < 2, points: i < 2 ? 100 : 0, guesses: [] })),
    };
}

describe("buildSilhouetteRunOgData", () => {
    it("prints the run's own score, count, clock and UTC day, with the player's trimmed name", () => {
        const data = buildSilhouetteRunOgData(view(20));
        expect(data).toMatchObject({ runId: "run-1", playerName: "Nano", server: "en", score: 1234, named: 2, rounds: 20, clock: "01:02:03", day: "2026-12-09", moreRounds: 0 });
        expect(data.tiles).toHaveLength(20);
        expect(data.tiles[0]).toEqual({ id: "char_0", skin: null, named: true, points: 100 });
        expect(data.tiles[1]?.skin).toBe("char_1#2");
    });

    it("marks a with-CN run, and the mark changes the card", () => {
        const plain = buildSilhouetteRunOgData(view(3));
        const withCn = buildSilhouetteRunOgData(view(3, { withCn: true }));
        expect([plain.withCn, withCn.withCn]).toEqual([false, true]);
        expect(ogHash(silhouetteRunOgHashParts(withCn))).not.toBe(ogHash(silhouetteRunOgHashParts(plain)));
    });

    it("labels the options in English", () => {
        const data = buildSilhouetteRunOgData(view(20));
        expect([data.modeLabel, data.artLabel, data.poolLabel]).toEqual(["20 rounds", "All art", "Hard"]);
    });

    it("drops an empty hour from the clock", () => {
        expect(buildSilhouetteRunOgData(view(3, { elapsedMs: 36_000 })).clock).toBe("00:36");
    });

    it(`draws at most ${RUN_TILE_LIMIT} tiles and counts the rest`, () => {
        const data = buildSilhouetteRunOgData(view(100));
        expect(data.tiles).toHaveLength(RUN_TILE_LIMIT);
        expect(data.moreRounds).toBe(100 - RUN_TILE_LIMIT);
    });

    it("reads any server but cn as en, and a blank name as Player", () => {
        const v = view(3, { server: "jp" });
        v.user.name = "   ";
        expect(buildSilhouetteRunOgData(v)).toMatchObject({ server: "en", playerName: "Player" });
        expect(buildSilhouetteRunOgData(view(3, { server: "cn" })).server).toBe("cn");
    });
});

describe("silhouetteRunOgHashParts", () => {
    it("moves with anything the card draws, and ignores the handler-only data URIs", () => {
        const base = buildSilhouetteRunOgData(view(20));
        const h = ogHash(silhouetteRunOgHashParts(base));
        expect(ogHash(silhouetteRunOgHashParts({ ...base, score: 1235 }))).not.toBe(h);
        expect(ogHash(silhouetteRunOgHashParts({ ...base, tiles: base.tiles.map((t, i) => (i === 5 ? { ...t, named: true } : t)) }))).not.toBe(h);
        expect(ogHash(silhouetteRunOgHashParts({ ...base, avatarURL: "data:image/png;base64,AAAA", tiles: base.tiles.map((t) => ({ ...t, avatarURL: "data:x" })) }))).toBe(h);
    });
});

describe("tileGrid", () => {
    it("fits every count into the box without overflow", () => {
        for (const count of [1, 3, 7, 18, 20, 40]) {
            const g = tileGrid(count, 524, 340, 8);
            expect(g.cols * g.rows, `count ${count}`).toBeGreaterThanOrEqual(count);
            expect(g.cols * g.size + (g.cols - 1) * 8).toBeLessThanOrEqual(524);
            expect(g.rows * g.size + (g.rows - 1) * 8).toBeLessThanOrEqual(340);
        }
    });

    it("caps the tile size, so a short run does not draw three posters", () => {
        expect(tileGrid(3, 524, 340, 8).size).toBe(112);
        expect(tileGrid(3, 524, 340, 8, 80).size).toBe(80);
    });

    it("grows tiles as the count drops", () => {
        expect(tileGrid(40, 524, 340, 8).size).toBeLessThan(tileGrid(20, 524, 340, 8).size);
    });
});
