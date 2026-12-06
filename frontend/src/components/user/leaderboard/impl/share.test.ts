import { describe, expect, it } from "vitest";
import { shareParts } from "./share";

const en = (part: number, whole: number) => shareParts(part / whole, "en");

describe("shareParts", () => {
    it("never prints 100% for less than all", () => {
        expect(en(11826, 11846)).toEqual({ kind: "exact", text: "99.8%" });
        expect(en(11845, 11846)).toEqual({ kind: "over", text: "99.9%" });
        expect(en(11800, 11846)).toEqual({ kind: "exact", text: "99.6%" });
    });

    it("never prints 0% for more than none", () => {
        expect(en(1, 11846)).toEqual({ kind: "under", text: "0.1%" });
    });

    it("prints 0% and 100% only for exactly none and exactly all", () => {
        expect(en(0, 11846)).toEqual({ kind: "exact", text: "0%" });
        expect(en(11846, 11846)).toEqual({ kind: "exact", text: "100%" });
    });

    it("keeps the usual precision in between", () => {
        expect(en(5097, 11846).text).toBe("43%");
        expect(en(320, 6749).text).toBe("4.7%");
        expect(en(12, 11846).text).toBe("0.10%");
    });

    it("follows the locale", () => {
        expect(shareParts(11826 / 11846, "fr")).toEqual({ kind: "exact", text: "99,8\u00a0%" });
        expect(shareParts(11845 / 11846, "fr")).toEqual({ kind: "over", text: "99,9\u00a0%" });
        expect(shareParts(5097 / 11846, "fr").text).toBe("43\u00a0%");
    });
});
