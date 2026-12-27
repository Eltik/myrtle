import { describe, expect, it } from "vitest";

import { fullMessageKey } from "./messages";

describe("fullMessageKey", () => {
    it("prefixes a local key", () => {
        expect(fullMessageKey("tools", "planner.title")).toBe("tools.planner.title");
    });

    it("leaves a key carrying its own prefix alone", () => {
        expect(fullMessageKey("tools", "tools.planner.title")).toBe("tools.planner.title");
    });

    it("leaves shared keys alone under another namespace", () => {
        expect(fullMessageKey("tools", "common.shared.cancel")).toBe("common.shared.cancel");
    });

    it("uses the common prefix under the common namespace", () => {
        expect(fullMessageKey("common", "shared.cancel")).toBe("common.shared.cancel");
        expect(fullMessageKey("common", "common.shared.cancel")).toBe("common.shared.cancel");
    });

    it("leaves root keys unprefixed", () => {
        expect(fullMessageKey(undefined, "shared.cancel")).toBe("shared.cancel");
    });

    it("does not treat similar prefixes as shared", () => {
        expect(fullMessageKey("tools", "commons.shared.cancel")).toBe("tools.commons.shared.cancel");
        expect(fullMessageKey("tools", "commonplace.cancel")).toBe("tools.commonplace.cancel");
    });
});
