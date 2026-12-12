import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { I18nProvider } from "#/lib/i18n/context";
import { DEFAULT_SETTINGS, GAME_CPS } from "#/lib/story/settings";
import { SettingsDialog } from "./SettingsDialog";
import { perCharMs } from "./TextBox";

afterEach(cleanup);

function renderDialog(cps: number) {
    return render(
        <I18nProvider locale="en" available={[]} messages={{}}>
            <SettingsDialog open onOpenChange={() => undefined} settings={{ ...DEFAULT_SETTINGS, cps }} onChange={() => undefined} />
        </I18nProvider>,
    );
}

describe("text speed", () => {
    it("the default types dialogue at the client's 0.04 s a character; a multiline delay reads against it", () => {
        expect(DEFAULT_SETTINGS.cps).toBe(GAME_CPS);
        expect(perCharMs(DEFAULT_SETTINGS.cps)).toBeCloseTo(40, 9);
        expect(perCharMs(DEFAULT_SETTINGS.cps, 0.08)).toBeCloseTo(80, 9);
        expect(perCharMs(50)).toBeCloseTo(20, 9);
    });

    it("the slider marks the game's own speed, and only that value", () => {
        renderDialog(GAME_CPS);
        expect(document.body.textContent).toContain("25 chars/s (game speed)");
        cleanup();
        renderDialog(40);
        expect(document.body.textContent).toContain("40 chars/s");
        expect(document.body.textContent).not.toContain("(game speed)");
    });
});
