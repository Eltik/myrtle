import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dialog } from "#/components/ui/dialog";
import { messages as dialogMessages } from "#/components/ui/dialog.messages";
import { toastManager } from "#/components/ui/toast";
import { I18nProvider } from "#/lib/i18n/context";
import { messages as cardMessages } from "./helpers.card.messages";
import { messages } from "./OperatorDialog.messages";
import type { IOwnedEntry } from "./types";

vi.mock("../../../DynamicArtOverlay", () => ({ DynamicArtOverlay: () => null }));

// jsdom has no Web Animations; the dialog popup asks for them.
if (!Element.prototype.getAnimations) Element.prototype.getAnimations = () => [];

const { OperatorDialog } = await import("./OperatorDialog");

const catalog = Object.fromEntries([...Object.entries({ ...messages, ...cardMessages }).map(([k, v]) => [`user.${k}`, v.text]), ...Object.entries(dialogMessages).map(([k, v]) => [`common.${k}`, v.text])]);
const SHARE = messages["profile.roster.dialog.share"].text;
const CLOSE = dialogMessages["dialog.close"].text;

const ENTRY = {
    isOwned: true,
    operator_id: "char_1034_jesca2",
    name: "Jessica the Liberated",
    rarity: 6,
    elite: 2,
    level: 90,
    potential: 0,
    favor_point: 0,
    skill_level: 7,
    default_skill: 0,
    masteries: [],
    modules: [],
    current_equip: null,
    skin_id: "char_1034_jesca2#2",
    obtained_at: 0,
    voice_lan: "JP",
    static: null,
} as unknown as IOwnedEntry;

function mount(operatorPath?: (operatorId: string) => string) {
    return render(
        <I18nProvider locale="en" available={[]} messages={catalog}>
            <Dialog open>
                <OperatorDialog entry={ENTRY} operatorPath={operatorPath} />
            </Dialog>
        </I18nProvider>,
    );
}

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe("OperatorDialog share button", () => {
    it("copies the link of the operator the dialog shows", async () => {
        vi.spyOn(toastManager, "add").mockReturnValue("");
        const writeText = vi.fn(async (_text: string) => {});
        Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
        mount((operatorId) => `/user/70000001/roster/${operatorId}`);

        fireEvent.click(await screen.findByRole("button", { name: SHARE }));

        await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/user/70000001/roster/char_1034_jesca2`));
    });

    it("leaves the opening focus on Close", async () => {
        mount(() => "/user/70000001/roster/1034");
        const close = await screen.findByRole("button", { name: CLOSE });
        await waitFor(() => expect(document.activeElement).toBe(close));
    });

    it("is left out when the dialog is given no link", async () => {
        mount();
        await screen.findByRole("button", { name: CLOSE });
        expect(screen.queryByRole("button", { name: SHARE })).toBeNull();
    });
});
