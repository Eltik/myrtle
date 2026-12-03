import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { I18nProvider } from "#/lib/i18n/context";
import LanguageToggle from "./header/impl/LanguageToggle";

// `useLocaleSwitch` reads the current location to rebuild it under the new
// locale's basepath. Standing up a real router for that would test the router;
// the switch logic only needs a location to read.
vi.mock("@tanstack/react-router", () => ({
    useRouterState: <T,>({ select }: { select: (state: unknown) => T }): T => select({ location: { pathname: "/operators", searchStr: "" } }),
}));

// The real hook reads the router's context; the menu only needs the role.
const session = vi.hoisted(() => ({ role: null as string | null, usage: { total: 4, locales: [{ locale: "en", users: 3 }] }, fetch: vi.fn() }));
vi.mock("#/hooks/use-auth", () => ({ useAuth: () => ({ user: session.role === null ? null : { role: session.role } }) }));
vi.mock("#/lib/api/admin/locale-usage", () => ({
    localeUsageQueryOptions: (enabled: boolean) => ({ queryKey: ["admin", "i18n", "usage"], queryFn: () => session.fetch(), enabled }),
}));

const MESSAGES = {
    "common.localeSwitcher.language": "Language",
    "common.localeSwitcher.coverage": "Coverage",
    "common.localeSwitcher.usage": "Usage",
    "common.localeSwitcher.usageCount": "{users} of {total, plural, one {# account} other {# accounts}}",
    "nav.languageToggle.trigger": "Language: {language}",
    "nav.languageToggle.triggerAria": "{label}. Choose a language.",
};

const ONE = [{ code: "en", nativeName: "English" }];
const TWO = [
    { code: "en", nativeName: "English" },
    { code: "ja", nativeName: "日本語", completion: 0.8 },
];

const USAGE_KEY = ["admin", "i18n", "usage"];

function mount(available: Array<{ code: string; nativeName: string; completion?: number }>, children: React.ReactNode, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
    session.fetch.mockImplementation(async () => session.usage);
    return render(
        <QueryClientProvider client={client}>
            <I18nProvider locale="en" available={available} messages={MESSAGES}>
                {children}
            </I18nProvider>
        </QueryClientProvider>,
    );
}

// `globals: false`, so RTL's auto-cleanup is not installed.
afterEach(() => {
    cleanup();
    session.fetch.mockReset();
    session.role = null;
    session.usage = { total: 4, locales: [{ locale: "en", users: 3 }] };
});

describe("LanguageToggle", () => {
    it("renders nothing when only one locale is enabled", () => {
        const { container } = mount(ONE, <LanguageToggle />);
        expect(container.firstChild).toBeNull();
    });

    it("shows the active language's code and names it for a screen reader", () => {
        mount(TWO, <LanguageToggle />);
        const trigger = screen.getByRole("button", { name: "Language: English. Choose a language." });
        expect(trigger.getAttribute("title")).toBe("Language: English");
        expect(trigger.textContent).toBe("en");
    });

    it("lists every enabled locale in the menu", async () => {
        mount(TWO, <LanguageToggle />);
        fireEvent.click(screen.getByRole("button", { name: /Choose a language/ }));
        const ja = await screen.findByText("\u65e5\u672c\u8a9e");
        expect(ja.closest("[lang]")?.getAttribute("lang")).toBe("ja");
    });

    it("shows a visitor and a non-admin account the coverage alone, never asking for or drawing usage", async () => {
        for (const role of [null, "user", "translator", "tier_list_editor"]) {
            session.role = role;
            // Numbers an admin on this browser left in the cache must not reach the next account.
            const client = new QueryClient();
            client.setQueryData(USAGE_KEY, session.usage);
            mount(TWO, <LanguageToggle />, client);
            fireEvent.click(screen.getByRole("button", { name: /Choose a language/ }));
            const ja = await screen.findByText("\u65e5\u672c\u8a9e");
            expect(ja.closest("[lang]")?.textContent).toBe("\u65e5\u672c\u8a9e80%");
            expect(screen.queryByText("Coverage")).toBeNull();
            expect(screen.queryByText("Usage")).toBeNull();
            cleanup();
        }
        expect(session.fetch).not.toHaveBeenCalled();
    });

    it("gives an admin both columns, a share per language and the count behind it", async () => {
        session.role = "tier_list_admin";
        mount(TWO, <LanguageToggle />);
        fireEvent.click(screen.getByRole("button", { name: /Choose a language/ }));
        const headings = await screen.findAllByText("Usage", { selector: "[aria-hidden]" });
        expect(headings).toHaveLength(1);
        expect(screen.getAllByText("Coverage", { selector: "[aria-hidden]" })).toHaveLength(1);
        expect(screen.getByRole("group", { name: "Language" })).toBeTruthy();
        expect(screen.getByTitle("3 of 4 accounts").textContent).toBe("Usage 75%");
        // A language nobody has recorded is a real zero, not a missing cell.
        expect(screen.getByTitle("0 of 4 accounts").textContent).toBe("Usage 0%");
        expect(screen.getByText("\u65e5\u672c\u8a9e").closest("[lang]")?.textContent).toBe("\u65e5\u672c\u8a9eCoverage 80%Usage 0%");
        expect(session.fetch).toHaveBeenCalledTimes(1);
    });

    it("keeps one decimal for a small share and draws a dash before any account is recorded", async () => {
        session.role = "super_admin";
        session.usage = {
            total: 400,
            locales: [
                { locale: "en", users: 395 },
                { locale: "ja", users: 5 },
            ],
        };
        mount(TWO, <LanguageToggle />);
        fireEvent.click(screen.getByRole("button", { name: /Choose a language/ }));
        await screen.findAllByText("Usage");
        expect(screen.getByTitle("5 of 400 accounts").textContent).toBe("Usage 1.3%");
        expect(screen.getByTitle("395 of 400 accounts").textContent).toBe("Usage 98.8%");
        cleanup();

        session.usage = { total: 1, locales: [{ locale: "ja", users: 1 }] };
        mount(TWO, <LanguageToggle />);
        fireEvent.click(screen.getByRole("button", { name: /Choose a language/ }));
        await screen.findAllByText("Usage");
        expect(screen.getByTitle("1 of 1 account").textContent).toBe("Usage 100%");
        cleanup();

        session.usage = { total: 0, locales: [] };
        mount(TWO, <LanguageToggle />);
        fireEvent.click(screen.getByRole("button", { name: /Choose a language/ }));
        await screen.findAllByText("Usage");
        expect(screen.getAllByTitle("0 of 0 accounts").map((cell) => cell.textContent)).toEqual(["Usage \u2013", "Usage \u2013"]);
    });
});
