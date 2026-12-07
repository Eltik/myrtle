import { describe, expect, it } from "vitest";
import { type OperatorFilterInput, operatorFilterPredicate } from "./matchFilters";
import type { IOperatorView } from "./types";

const NONE: OperatorFilterInput = {
    searchQuery: "",
    classes: [],
    subclasses: [],
    rarities: [],
    genders: [],
    nations: [],
    factions: [],
    races: [],
    birthPlaces: [],
    artists: [],
    voiceActors: [],
    modules: [],
    hasNotes: "any",
    includeHiddenFactions: false,
};

function op(id: string, fields: Partial<IOperatorView>): IOperatorView {
    return {
        id,
        name: id,
        appellation: "",
        rarity: 6,
        profession: "WARRIOR",
        subProfessionId: "lord",
        nationId: "",
        groupId: null,
        teamId: null,
        gender: "Female",
        race: "Feline",
        placeOfBirth: "",
        artists: [],
        voiceActors: [],
        modules: [],
        hasNotes: false,
        ownership: null,
        ...fields,
    } as IOperatorView;
}

// Shaped like the CN-only "upcoming" list: one Cautus among operators that are not.
const upcoming = [op("cautus_one", { race: "Cautus", groupId: "rhodes", gender: "Male", placeOfBirth: "Victoria", artists: ["A"], voiceActors: ["V"], hasNotes: true }), op("feline_one", { race: "Feline", teamId: "rainbow" }), op("unknown_race", { race: "" })];

const ids = (input: Partial<OperatorFilterInput>) => upcoming.filter(operatorFilterPredicate({ ...NONE, ...input })).map((o) => o.id);

describe("operatorFilterPredicate", () => {
    it("passes everything with no filter set", () => {
        expect(ids({})).toEqual(["cautus_one", "feline_one", "unknown_race"]);
    });

    // Each of these was ignored on the CN-only list before the shared predicate.
    it.each([
        ["races", { races: ["Cautus"] }],
        ["factions", { factions: ["rhodes"] }],
        ["genders", { genders: ["Male"] }],
        ["birthPlaces", { birthPlaces: ["Victoria"] }],
        ["artists", { artists: ["A"] }],
        ["voiceActors", { voiceActors: ["V"] }],
        ["hasNotes", { hasNotes: "yes" as const }],
    ])("applies the %s filter", (_, input) => {
        expect(ids(input)).toEqual(["cautus_one"]);
    });

    it("matches a faction by team id as well as group id", () => {
        expect(ids({ factions: ["rainbow"] })).toEqual(["feline_one"]);
    });

    it("matches an operator holding a module of ANY selected type, never by its ORIGINAL module", () => {
        const mod = (typeName2: string | null) => ({ uniEquipId: `m_${typeName2}`, typeName1: typeName2 ? "MAR" : "ORIGINAL", typeName2, type: typeName2 ? "ADVANCED" : "INITIAL", rankCount: 3 }) as IOperatorView["modules"][number];
        const ops = [op("x_only", { modules: [mod(null), mod("X")] }), op("x_and_y", { modules: [mod(null), mod("X"), mod("Y")] }), op("delta", { modules: [mod(null), mod("D")] }), op("none", { modules: [mod(null)] })];
        const pick = (modules: string[]) => ops.filter(operatorFilterPredicate({ ...NONE, modules })).map((o) => o.id);
        expect(pick(["Y"])).toEqual(["x_and_y"]);
        expect(pick(["X"])).toEqual(["x_only", "x_and_y"]);
        expect(pick(["Y", "D"])).toEqual(["x_and_y", "delta"]);
        expect(pick(["B"])).toEqual([]);
    });

    describe("hidden factions", () => {
        // Shaped like the real EN tree: Nearl is Kazimierz on her card, Viviana shows Leithanien and hides Kazimierz,
        // W shows Babel and hides Rhodes Island (a nation-level id), Mostima hides a group and its nation.
        const ops = [
            op("nearl", { nationId: "kazimierz", hiddenFactionIds: [] }),
            op("viviana", { nationId: "leithanien", hiddenFactionIds: ["kazimierz"] }),
            op("w", { nationId: "", groupId: "babel", hiddenFactionIds: ["rhodes"] }),
            op("mostima", { nationId: "laterano", groupId: "penguin", hiddenFactionIds: ["penguin", "lungmen"] }),
            op("cached", { nationId: "", groupId: "karlan" }),
            op("degenbrecher", { nationId: "", groupId: "karlan", hiddenFactionIds: ["kazimierz"] }),
            op("exusiai", { nationId: "lungmen", groupId: "penguin", hiddenFactionIds: ["laterano"] }),
        ];
        const pick = (input: Partial<OperatorFilterInput>) => ops.filter(operatorFilterPredicate({ ...NONE, ...input })).map((o) => o.id);

        it("leaves the card-only match alone when off", () => {
            expect(pick({ nations: ["kazimierz"] })).toEqual(["nearl"]);
            expect(pick({ nations: ["rhodes"] })).toEqual([]);
        });

        it("adds operators whose hidden faction is the selected nation when on", () => {
            expect(pick({ nations: ["kazimierz"], includeHiddenFactions: true })).toEqual(["nearl", "viviana", "degenbrecher"]);
            expect(pick({ nations: ["rhodes"], includeHiddenFactions: true })).toEqual(["w"]);
            // Exusiai's card reads Lungmen and Penguin Logistics; Laterano is hers only through the hidden faction.
            expect(pick({ nations: ["laterano"] })).toEqual(["mostima"]);
            expect(pick({ nations: ["laterano"], includeHiddenFactions: true })).toEqual(["mostima", "exusiai"]);
        });

        it("matches a hidden id through the faction filter too", () => {
            expect(pick({ factions: ["penguin"], includeHiddenFactions: true })).toEqual(["mostima", "exusiai"]);
            expect(pick({ factions: ["karlan"], includeHiddenFactions: true })).toEqual(["cached", "degenbrecher"]);
        });

        it("still ANDs nation with faction", () => {
            expect(pick({ nations: ["kazimierz"], factions: ["karlan"], includeHiddenFactions: true })).toEqual(["degenbrecher"]);
        });

        it("does nothing without a nation or faction filter, and survives an entry with no hidden ids", () => {
            expect(pick({ includeHiddenFactions: true })).toEqual(ops.map((o) => o.id));
            expect(pick({ nations: ["lungmen"], includeHiddenFactions: true })).toEqual(["mostima", "exusiai"]);
        });
    });

    it("still applies search, class, rarity and nation", () => {
        expect(ids({ searchQuery: "feline" })).toEqual(["feline_one"]);
        expect(ids({ classes: ["SNIPER"] })).toEqual([]);
        expect(ids({ rarities: ["TIER_5"] })).toEqual([]);
        expect(ids({ nations: ["kazimierz"] })).toEqual([]);
    });
});
