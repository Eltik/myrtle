import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { I18nProvider } from "#/lib/i18n/context";
import { Op } from "./Primes";
import { messages } from "./Primes.messages";

const MESSAGES = Object.fromEntries(Object.entries(messages).map(([key, m]) => [`tools.${key}`, m.text]));

function mount(node: React.ReactNode) {
    return render(
        <I18nProvider locale="en" available={[{ code: "en", nativeName: "English" }]} messages={MESSAGES}>
            {node}
        </I18nProvider>,
    );
}

afterEach(cleanup);

describe("Op", () => {
    it("shows a signed zero unsigned and neutral", () => {
        const { container } = mount(<Op value={0} sign="-" className="text-destructive-foreground" />);
        const span = container.firstElementChild as HTMLElement;
        expect(span.textContent).toBe("0");
        expect(span.className).toContain("text-muted-foreground");
        expect(span.className).not.toContain("text-destructive-foreground");
    });

    it("keeps the sign and colour on a non-zero amount", () => {
        const { container } = mount(<Op value={18} sign="-" className="text-destructive-foreground" />);
        const span = container.firstElementChild as HTMLElement;
        expect(span.textContent).toBe("-18");
        expect(span.className).toContain("text-destructive-foreground");
    });

    it("leaves an unsigned zero balance alone", () => {
        const { container } = mount(<Op value={0} className="text-foreground" />);
        const span = container.firstElementChild as HTMLElement;
        expect(span.className).toContain("text-foreground");
        expect(span.className).not.toContain("text-muted-foreground");
    });
});
