import { describe, expect, it } from "vitest";
import { crewOf, type ITile, vacanciesOf } from "./board";

function tile(seats: number, operators: ITile["operators"]): ITile {
    return { slotId: "slot_1", kind: "flexible", facility: "MANUFACTURE", name: "Factory", level: 3, maxPhase: 3, built: true, operators, seats, col: 0, row: 0, w: 1, h: 1 };
}

const op = (id: string, change?: "added" | "removed") => ({ id, name: id, skills: [], change });

describe("crewOf", () => {
    it("leaves out the operators a shift swaps out", () => {
        const factory = tile(3, [op("purestream"), op("gravel", "added"), op("cardigan", "added"), op("almond", "removed"), op("liskarm", "removed")]);
        expect(crewOf(factory).map((o) => o.id)).toEqual(["purestream", "gravel", "cardigan"]);
        expect(vacanciesOf(factory)).toBe(0);
    });

    it("counts an open seat once the leavers are gone", () => {
        const factory = tile(3, [op("purestream"), op("gravel", "added"), op("liskarm", "removed")]);
        expect(vacanciesOf(factory)).toBe(1);
    });

    it("is the whole tile off a shift tab", () => {
        const factory = tile(3, [op("a"), op("b")]);
        expect(crewOf(factory)).toHaveLength(2);
        expect(vacanciesOf(factory)).toBe(1);
    });
});
