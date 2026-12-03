import { describe, expect, it, vi } from "vitest";

import { recordLocaleOnce } from "./record-locale";

function memoryStore(): Pick<Storage, "getItem" | "setItem"> {
    const values = new Map<string, string>();
    return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => void values.set(key, value) };
}

describe("recordLocaleOnce", () => {
    it("sends once per account and language, and again when either changes", async () => {
        const store = memoryStore();
        const send = vi.fn().mockResolvedValue(undefined);
        await recordLocaleOnce("u1", "fr", send, store);
        await recordLocaleOnce("u1", "fr", send, store);
        expect(send.mock.calls).toEqual([["fr"]]);
        await recordLocaleOnce("u1", "ja", send, store);
        await recordLocaleOnce("u2", "ja", send, store);
        expect(send.mock.calls).toEqual([["fr"], ["ja"], ["ja"]]);
    });

    it("retries after a failed send instead of remembering it", async () => {
        const store = memoryStore();
        const send = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
        await recordLocaleOnce("u1", "fr", send, store);
        await recordLocaleOnce("u1", "fr", send, store);
        await recordLocaleOnce("u1", "fr", send, store);
        expect(send).toHaveBeenCalledTimes(2);
    });

    it("still sends when storage is unavailable or throws", async () => {
        const send = vi.fn().mockResolvedValue(undefined);
        await recordLocaleOnce("u1", "fr", send, undefined);
        expect(send).toHaveBeenCalledTimes(1);
        const blocked = {
            getItem: () => {
                throw new Error("blocked");
            },
            setItem: () => {
                throw new Error("blocked");
            },
        };
        await expect(recordLocaleOnce("u1", "fr", send, blocked)).resolves.toBeUndefined();
        expect(send).toHaveBeenCalledTimes(2);
    });
});
