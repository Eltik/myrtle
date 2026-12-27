import { Link } from "@tanstack/react-router";
import { Heart, Settings } from "lucide-react";
import { useMemo, useRef } from "react";
import { WhatsNewButton } from "#/components/changelog/WhatsNewButton";
import { MaintenancePill } from "#/components/maintenance/MaintenanceCountdown";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Separator } from "#/components/ui/separator";
import { useAuth } from "#/hooks/use-auth";
import { useIsMac } from "#/hooks/use-is-mac";
import { useCommand } from "#/lib/command-context";
import { useT } from "#/lib/i18n";
import { modKey } from "#/lib/registry/tools";
import { Kbd } from "../ui/kbd";
import styles from "./impl/Header.module.css";
import LanguageToggle from "./impl/LanguageToggle";
import { MainNav } from "./impl/MainNav";
import { MobileNav } from "./impl/MobileNav";
import { buildNavItems, type NavT } from "./impl/nav-items";
import ThemeToggle from "./impl/ThemeToggle";
import UserMenu from "./impl/UserMenu";
import { useNavOverflow } from "./impl/use-nav-overflow";

export default function Header() {
    const { user, loading, logout } = useAuth();
    const { open: openCmd } = useCommand();
    const isMac = useIsMac();
    // The tool registry is a plain module, so its entries carry message keys;
    // this is the component that resolves them.
    const t: NavT = useT("nav");

    const navItems = useMemo(() => buildNavItems(t, user), [t, user]);

    const rowRef = useRef<HTMLDivElement>(null);
    const brandRef = useRef<HTMLAnchorElement>(null);
    const navRef = useRef<HTMLElement>(null);
    const controlsRef = useRef<HTMLDivElement>(null);
    // Longer locales (Polish, German) overrun the row well above `lg`; the
    // nav then collapses into the hamburger instead of crushing the brand.
    const navCollapsed = useNavOverflow({ row: rowRef, brand: brandRef, nav: navRef, controls: controlsRef });

    return (
        <>
            {/* The first tab stop on every page: without it a keyboard visitor walks
                about twelve header controls before reaching the page. The target is the
                shell's `<main id="main-content">` in `__root.tsx`. */}
            <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-60 focus:rounded-lg focus:border focus:border-border focus:bg-background focus:px-3 focus:py-2 focus:font-medium focus:text-foreground focus:text-sm focus:shadow-lg">
                {t("header.skipToContent")}
            </a>
            {/* Opaque in both themes: a backdrop blur over the art pages smeared coloured blobs into the bar. */}
            <header className="sticky top-0 z-50 h-(--site-header-height) w-full border-border border-b bg-background">
                <div className="flex h-full items-center gap-2 px-3 sm:gap-3.5 sm:px-4">
                    <div ref={rowRef} className="flex min-w-0 flex-1 items-center gap-2 sm:gap-4">
                        <MobileNav items={navItems} forceVisible={navCollapsed} />
                        {/* Named here because below `sm` the link holds only the bust, whose
                        alt is empty, and screen readers announced a nameless link. */}
                        <Link
                            ref={brandRef}
                            to="/"
                            aria-label={t("header.homeLink")}
                            className="pointer-coarse:after:-translate-1/2 relative flex shrink-0 items-center gap-2 whitespace-nowrap text-foreground no-underline pointer-coarse:after:absolute pointer-coarse:after:top-1/2 pointer-coarse:after:left-1/2 pointer-coarse:after:size-11"
                        >
                            <img src="/logo/bust_128.png" alt="" width={28} height={28} className="h-7 w-7 shrink-0 object-contain" />
                            {/* The wordmark goes below `sm`: five tap targets plus the text
                            "Login" overran a 390px bar by ~40px and pushed Login off-screen.
                            The wordmark is ~82px and the only thing that costs no function
                            (the bust stays, and the drawer header has the full wordmark). */}
                            <span className="hidden font-semibold text-[15px] tracking-tight sm:inline">myrtle.moe</span>
                            <Badge variant="outline" size="sm" className="hidden font-mono sm:inline-flex">
                                v3
                            </Badge>
                        </Link>

                        <MainNav ref={navRef} items={navItems} onOpenCommand={openCmd} collapsed={navCollapsed} />

                        <div ref={controlsRef} className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
                            {/* The wide box waits for 2xl: at xl its 220px pushed the eight-entry nav back into the hamburger. */}
                            <button type="button" className={`${styles.headerSearch} hidden! 2xl:inline-flex!`} onClick={openCmd} aria-label={t("common.shared.searchOperators")}>
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <circle cx="11" cy="11" r="8" />
                                    <path d="m21 21-4.35-4.35" />
                                </svg>
                                <span>{t("common.shared.searchOperatorsEllipsis")}</span>
                                <span className="kbd-inline ml-auto flex gap-1">
                                    <Kbd>{modKey(isMac)}</Kbd>
                                    <Kbd>K</Kbd>
                                </span>
                            </button>
                            <Button variant="ghost" size="icon" className="2xl:hidden" onClick={openCmd} aria-label={t("header.players.search.label")}>
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <circle cx="11" cy="11" r="8" />
                                    <path d="m21 21-4.35-4.35" />
                                </svg>
                            </Button>

                            <MaintenancePill />

                            <Separator orientation="vertical" className="mx-1 hidden h-5 sm:block" />

                            {/* Below `sm` language and theme live in the hamburger drawer: a phone
                            bar of search, maintenance pill, two toggles, the bell and the avatar
                            read as clutter and overran 320px. The bell stays for its unread dot. */}
                            <div className="hidden sm:contents">
                                <LanguageToggle />
                                <ThemeToggle />
                            </div>
                            <WhatsNewButton />
                            {/* Signed-out visitors have no avatar menu, so the two
                            outbound links stay in the bar for them. Signed-in
                            visitors find both inside UserMenu instead. */}
                            {user === null ? (
                                <>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        className="hidden sm:inline-flex"
                                        render={
                                            <Link to="/donate" aria-label={t("header.support")}>
                                                <Heart className="h-4 w-4" aria-hidden="true" />
                                                <span className="sr-only">{t("header.support")}</span>
                                            </Link>
                                        }
                                    />
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        className="hidden sm:inline-flex"
                                        render={
                                            <Link to="/settings" aria-label={t("common.shared.settings")}>
                                                <Settings className="h-4 w-4" />
                                                <span className="sr-only">{t("common.shared.settings")}</span>
                                            </Link>
                                        }
                                    />
                                </>
                            ) : null}

                            <UserMenu loading={loading} user={user} logout={logout} />
                        </div>
                    </div>
                </div>
            </header>
        </>
    );
}
