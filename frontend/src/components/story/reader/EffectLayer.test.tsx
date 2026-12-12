import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BgEffect } from "#/lib/story/bgeffect";
import { EffectLayer } from "./EffectLayer";

vi.mock("./effectStage", () => {
    throw new Error("chunk failed to load");
});

const RAIN: BgEffect = { name: "$eb_rain", url: "/spine/avg/effects/background/avg_rain_02/avg_rain_02[particles].json", stem: "avg_rain_02", layer: 1, x: 0, y: 0, seq: 1, fadeIn: 0 };

describe("EffectLayer", () => {
    afterEach(cleanup);

    it("survives a renderer chunk that fails to load", async () => {
        const unhandled: unknown[] = [];
        const onUnhandled = (e: unknown) => unhandled.push(e);
        process.on("unhandledRejection", onUnhandled);
        try {
            const { container } = render(<EffectLayer effects={{ rain: RAIN }} enabled />);
            await new Promise((r) => setTimeout(r, 50));
            expect(container.querySelector("[data-story-fx]")).not.toBeNull();
            expect(container.querySelector("canvas")).toBeNull();
            expect(unhandled).toEqual([]);
        } finally {
            process.off("unhandledRejection", onUnhandled);
        }
    });
});
