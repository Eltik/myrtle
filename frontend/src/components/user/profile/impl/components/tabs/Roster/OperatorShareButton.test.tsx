import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toastManager } from "#/components/ui/toast";
import { I18nProvider } from "#/lib/i18n/context";
import { messages } from "./OperatorDialog.messages";
import { OperatorShareButton } from "./OperatorShareButton";

const catalog = Object.fromEntries(Object.entries(messages).map(([k, v]) => [`user.${k}`, v.text]));

function mount(writeText: (text: string) => Promise<void>, path = vi.fn(() => "/user/70000001/roster/1034")) {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    render(
        <I18nProvider locale="en" available={[]} messages={catalog}>
            <OperatorShareButton name="Jessica the Liberated" path={path} />
        </I18nProvider>,
    );
    return { button: screen.getByRole("button", { name: messages["profile.roster.dialog.share"].text }), path };
}

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe("OperatorShareButton", () => {
    it("copies the absolute link and says what it opens", async () => {
        const add = vi.spyOn(toastManager, "add").mockReturnValue("");
        const writeText = vi.fn(async (_text: string) => {});
        const { button, path } = mount(writeText);

        expect(path).not.toHaveBeenCalled();
        fireEvent.click(button);

        await waitFor(() => expect(add).toHaveBeenCalledTimes(1));
        expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/user/70000001/roster/1034`);
        expect(add.mock.calls[0]?.[0]).toMatchObject({ type: "success", title: "Link copied", description: "It opens this roster on Jessica the Liberated." });
    });

    it("reports a refused clipboard as an error", async () => {
        const add = vi.spyOn(toastManager, "add").mockReturnValue("");
        const { button } = mount(vi.fn(async () => Promise.reject(new Error("denied"))));

        fireEvent.click(button);

        await waitFor(() => expect(add).toHaveBeenCalledTimes(1));
        expect(add.mock.calls[0]?.[0]).toMatchObject({ type: "error", title: "Couldn't copy the link" });
    });
});
