const STORAGE_KEY = "i18n:recorded-locale:v1";

type MarkerStore = Pick<Storage, "getItem" | "setItem">;

/** Marked only after the send succeeds, so a failed send retries on the next load. Never rejects. */
export async function recordLocaleOnce(userId: string, locale: string, send: (locale: string) => Promise<unknown>, store: MarkerStore | undefined = browserStore()): Promise<void> {
    const marker = `${userId}:${locale}`;
    if (read(store) === marker) return;
    try {
        await send(locale);
        store?.setItem(STORAGE_KEY, marker);
    } catch {
        // A lost record costs one count in an admin column.
    }
}

function read(store: MarkerStore | undefined): string | null {
    try {
        return store?.getItem(STORAGE_KEY) ?? null;
    } catch {
        return null;
    }
}

function browserStore(): MarkerStore | undefined {
    try {
        return typeof window === "undefined" ? undefined : window.localStorage;
    } catch {
        return undefined;
    }
}
