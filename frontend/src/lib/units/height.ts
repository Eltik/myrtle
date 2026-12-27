import type { MeasurementUnits } from "#/lib/theme/store";

const CM_PER_INCH = 2.54;
const PRIME = "′";
const DOUBLE_PRIME = "″";
// Game heights are in the tens to low hundreds of cm; a bare "m" above this is not a height.
const MAX_METRES = 3;

// A number glued to a range mark, a decimal comma or another unit (`160~170cm`, `1,69 m`, `2m10cm`) is left alone: half a conversion is worse than none.
const HEIGHT_TOKEN = /(?<![\d.,~\-–〜～m])(\d+(?:\.\d+)?)(\s*)(cm|厘米|m)(?![A-Za-z\d])/gi;

export function cmToFeetInches(cm: number): { feet: number; inches: number } {
    const total = Math.round(cm / CM_PER_INCH);
    return { feet: Math.floor(total / 12), inches: total % 12 };
}

export function formatImperial(cm: number): string {
    const { feet, inches } = cmToFeetInches(cm);
    return feet === 0 ? `${inches}${DOUBLE_PRIME}` : `${feet}${PRIME}${inches}${DOUBLE_PRIME}`;
}

export function formatHeightCm(cm: number, units: MeasurementUnits, formatNumber: (n: number) => string): string {
    const metric = `${formatNumber(cm)}cm`;
    if (units === "imperial") return formatImperial(cm);
    if (units === "both") return `${metric} (${formatImperial(cm)})`;
    return metric;
}

/** Rewrites every height token in a raw game string; metric returns the input untouched. */
export function convertHeightText(raw: string, units: MeasurementUnits): string {
    if (units === "metric") return raw;
    return raw.replace(HEIGHT_TOKEN, (token, num: string, _space: string, unit: string) => {
        const value = Number(num);
        const metres = unit.toLowerCase() === "m";
        if (metres && value >= MAX_METRES) return token;
        const imperial = formatImperial(metres ? value * 100 : value);
        return units === "imperial" ? imperial : `${token} (${imperial})`;
    });
}
