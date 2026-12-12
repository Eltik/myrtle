import { type BgCut, type BgEffect, type BgStatus, isBgIssue, issuesOn, landingsOf, layerStatus } from "./bgeffect";

function layerCuts(issues: readonly BgEffect[]): BgCut[] {
    const byId = new Map<number, BgCut>();
    for (const e of issues) for (const c of e.cuts ?? []) byId.set(c.id, c);
    return [...byId.values()];
}

export function bgPicture(effects: Record<string, BgEffect>, now: number): Map<number, BgStatus> {
    const out = new Map<number, BgStatus>();
    const layers = new Set(
        Object.entries(effects)
            .filter(([k, e]) => isBgIssue(k, e))
            .map(([, e]) => e.layer),
    );
    for (const layer of layers) {
        const issues = issuesOn(effects, layer).map(([, e]) => e);
        for (const [seq, st] of layerStatus(landingsOf(issues), layerCuts(issues), now)) out.set(seq, st);
    }
    return out;
}
