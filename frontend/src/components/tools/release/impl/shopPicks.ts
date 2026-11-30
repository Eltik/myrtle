import * as React from "react";

const STORAGE_KEY = "release-planner:shop-skips:v1";

type SkipStore = { [shop in string]?: string[] };

function readStore(): SkipStore {
    try {
        const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}");
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as SkipStore) : {};
    } catch {
        return {};
    }
}

export function readShopSkips(shopKey: string): Set<string> {
    const list = readStore()[shopKey];
    return new Set(Array.isArray(list) ? list.filter((id): id is string => typeof id === "string") : []);
}

export function writeShopSkips(shopKey: string, skipped: ReadonlySet<string>): void {
    try {
        const store = readStore();
        if (skipped.size === 0) delete store[shopKey];
        else store[shopKey] = [...skipped].sort();
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch {}
}

/** The shop goods a player unticked, kept in this browser. Everything starts ticked. */
export function useShopSkips(shopKey: string): [ReadonlySet<string>, (ids: readonly string[], skip: boolean) => void] {
    const [skipped, setSkipped] = React.useState<ReadonlySet<string>>(() => new Set());
    React.useEffect(() => setSkipped(readShopSkips(shopKey)), [shopKey]);
    const set = React.useCallback(
        (ids: readonly string[], skip: boolean) => {
            setSkipped((prev) => {
                const next = new Set(prev);
                for (const id of ids) {
                    if (skip) next.add(id);
                    else next.delete(id);
                }
                writeShopSkips(shopKey, next);
                return next;
            });
        },
        [shopKey],
    );
    return [skipped, set];
}
