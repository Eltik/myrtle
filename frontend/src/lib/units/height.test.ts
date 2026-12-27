import { describe, expect, it } from "vitest";
import { cmToFeetInches, convertHeightText, formatHeightCm, formatImperial } from "./height";

const num = (n: number) => String(n);

describe("cmToFeetInches", () => {
    it("splits total inches into feet and inches", () => {
        expect(cmToFeetInches(165)).toEqual({ feet: 5, inches: 5 });
        expect(cmToFeetInches(25)).toEqual({ feet: 0, inches: 10 });
    });

    it("carries into the next foot instead of printing 12 inches", () => {
        expect(cmToFeetInches(182.88)).toEqual({ feet: 6, inches: 0 });
        expect(cmToFeetInches(181.5)).toEqual({ feet: 5, inches: 11 });
        expect(cmToFeetInches(181.7)).toEqual({ feet: 6, inches: 0 });
    });
});

describe("formatImperial", () => {
    it("uses prime and double prime", () => {
        expect(formatImperial(165)).toBe("5′5″");
        expect(formatImperial(183)).toBe("6′0″");
    });

    it("prints inches only under a foot", () => {
        expect(formatImperial(25)).toBe("10″");
    });
});

describe("formatHeightCm", () => {
    it("metric is the number then cm, no space", () => {
        expect(formatHeightCm(165, "metric", num)).toBe("165cm");
        expect(formatHeightCm(1234.5, "metric", (n) => n.toLocaleString("en-US"))).toBe("1,234.5cm");
    });

    it("imperial and both", () => {
        expect(formatHeightCm(165, "imperial", num)).toBe("5′5″");
        expect(formatHeightCm(165, "both", num)).toBe("165cm (5′5″)");
    });
});

describe("convertHeightText", () => {
    const multi = "35cm (sitting) 75cm (stretching, including tail, approximate)";

    it("metric returns the input unchanged", () => {
        for (const s of [multi, "163 cm", "1.69m", "Undisclosed", "185cm前後", "", "  170cm "]) {
            expect(convertHeightText(s, "metric")).toBe(s);
        }
    });

    it("rewrites every token of a multi-part string", () => {
        expect(convertHeightText(multi, "imperial")).toBe("1′2″ (sitting) 2′6″ (stretching, including tail, approximate)");
        expect(convertHeightText(multi, "both")).toBe("35cm (1′2″) (sitting) 75cm (2′6″) (stretching, including tail, approximate)");
    });

    it("handles a space before the unit and decimals", () => {
        expect(convertHeightText("163 cm", "imperial")).toBe("5′4″");
        expect(convertHeightText("163 cm", "both")).toBe("163 cm (5′4″)");
        expect(convertHeightText("162.5cm", "imperial")).toBe("5′4″");
    });

    it("converts metres under 3 m and leaves larger values alone", () => {
        expect(convertHeightText("1.69m", "imperial")).toBe("5′7″");
        expect(convertHeightText("1.69m", "both")).toBe("1.69m (5′7″)");
        expect(convertHeightText("12m", "imperial")).toBe("12m");
        expect(convertHeightText("3m", "both")).toBe("3m");
    });

    it("handles the CN and JP strings", () => {
        expect(convertHeightText("163厘米", "imperial")).toBe("5′4″");
        expect(convertHeightText("163厘米", "both")).toBe("163厘米 (5′4″)");
        expect(convertHeightText("185cm前後", "imperial")).toBe("6′1″前後");
    });

    it("leaves a figure it cannot convert whole", () => {
        for (const units of ["imperial", "both"] as const) {
            for (const s of ["160~170cm", "160-170 cm", "1,69 m", "2m10cm"]) expect(convertHeightText(s, units)).toBe(s);
        }
    });

    it("reads the unit in either case", () => {
        expect(convertHeightText("170CM", "imperial")).toBe("5′7″");
        expect(convertHeightText("1.69M", "both")).toBe("1.69M (5′7″)");
    });

    it("passes text with no height through", () => {
        for (const units of ["imperial", "both"] as const) {
            for (const s of ["Undisclosed", "不明", "5 mm", "170 cmx"]) expect(convertHeightText(s, units)).toBe(s);
        }
    });
});
