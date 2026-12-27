import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { BlocksIcon, LogInIcon, PaletteIcon, ShieldIcon, TriangleAlertIcon, UserRoundIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "#/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { useErrorMessage } from "#/components/ui/error-message";
import { toastManager } from "#/components/ui/toast";
import { useAuth } from "#/hooks/use-auth";
import { useInvalidateProfile, useResyncRoster } from "#/hooks/use-resync-roster";
import { disconnectGameAccountFn, type IUpdateUserSettingsInput, updateUserSettingsFn } from "#/lib/api/auth";
import { deleteAccountFn } from "#/lib/auth/server";
import { authActions } from "#/lib/auth/store";
import { useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { forgetSession } from "#/lib/root-context";
import type { IUserProfile } from "#/types/user";
import type { messages as sharedMessages } from "../../lib/i18n/shared.messages";
import { AccountPanel } from "./AccountPanel";
import { AppearancePanel } from "./AppearancePanel";
import { AppsPanel } from "./AppsPanel";
import { DangerPanel } from "./DangerPanel";
import { PrivacyPanel } from "./PrivacyPanel";
import type { messages } from "./SettingsPage.messages";
import { type SettingsSectionId, SettingsShell } from "./SettingsShell";

/**
 * Section order and icons. The labels are message keys rather than text, so
 * this table can stay a module constant; `SettingsPage` resolves them.
 */
const NAV = [
    // First and the default.
    { id: "account" as const, labelKey: "nav.account" as const, Icon: UserRoundIcon },
    { id: "appearance" as const, labelKey: "nav.appearance" as const, Icon: PaletteIcon },
    { id: "privacy" as const, labelKey: "nav.privacy" as const, Icon: ShieldIcon },
    { id: "apps" as const, labelKey: "nav.apps" as const, Icon: BlocksIcon },
    { id: "danger" as const, labelKey: "nav.danger" as const, Icon: TriangleAlertIcon },
];

function initialSettings(user: IUserProfile | null): IUpdateUserSettingsInput {
    return {
        public_profile: user?.public_profile ?? true,
        store_gacha: user?.store_gacha ?? true,
        share_stats: user?.share_stats ?? true,
        // Opt-in: only a profile read that says `true` is on.
        public_gacha: user?.public_gacha === true,
    };
}

export function SettingsPage({ user }: { user: IUserProfile | null }) {
    const navigate = useNavigate();
    const { logout } = useAuth();
    const t: TypedT<typeof messages & typeof sharedMessages> = useT("settings");
    const describeError = useErrorMessage();

    // Appearance is a client-side preference (theme, accent, dynamic art) and
    // is available to everyone; the account sections require signing in.
    const nav = useMemo(() => (user ? NAV : NAV.filter((n) => n.id === "appearance")).map(({ id, labelKey, Icon }) => ({ id, label: t(labelKey), Icon })), [t, user]);

    const [active, setActive] = useState<SettingsSectionId>(user ? "account" : "appearance");
    const [settings, setSettings] = useState<IUpdateUserSettingsInput>(() => initialSettings(user));
    const [signingOut, setSigningOut] = useState(false);

    useEffect(() => {
        setSettings(initialSettings(user));
    }, [user]);

    const invalidateProfile = useInvalidateProfile();
    const toastSuccess = (id: string, title: string, description: string) => toastManager.add({ id: `${id}-${Date.now()}`, title, description, type: "success" });
    const toastError = (id: string, title: string, err: unknown) => toastManager.add({ id: `${id}-err-${Date.now()}`, title, description: describeError(err), type: "error" });

    const settingsMutation = useMutation({
        mutationFn: (next: IUpdateUserSettingsInput) => updateUserSettingsFn({ data: next }),
        onSuccess: () => {
            void invalidateProfile();
            toastSuccess("settings-saved", t("toast.saved.title"), t("toast.saved.body"));
        },
        onError: (err: unknown) => {
            setSettings(initialSettings(user));
            toastError("settings", t("toast.saveFailed.title"), err);
        },
    });

    const resyncMutation = useResyncRoster({
        onSuccess: () => toastSuccess("resync", t("toast.resynced.title"), t("toast.resynced.body")),
        onError: (err) => toastError("resync", t("toast.resyncFailed.title"), err),
    });

    const disconnectMutation = useMutation({
        mutationFn: () => disconnectGameAccountFn(),
        onSuccess: ({ removed }) => {
            forgetSession();
            if (removed) toastSuccess("disconnect", t("toast.disconnected.title"), t("toast.disconnected.body"));
            else toastSuccess("disconnect", t("toast.nothingToDisconnect.title"), t("toast.nothingToDisconnect.body"));
        },
        onError: (err: unknown) => toastError("disconnect", t("toast.disconnectFailed.title"), err),
    });

    const deleteMutation = useMutation({
        mutationFn: () => deleteAccountFn(),
        onSuccess: async () => {
            // The server fn already dropped the cookies; this clears the
            // client's copy of the session and its cached private queries.
            try {
                await logout();
            } finally {
                await navigate({ to: "/" });
                toastSuccess("account-deleted", t("toast.deleted.title"), t("toast.deleted.body"));
            }
        },
    });

    const handleSettingsChange = (next: IUpdateUserSettingsInput) => {
        setSettings(next);
        settingsMutation.mutate(next);
    };

    const handleSignOut = async () => {
        setSigningOut(true);
        try {
            await logout();
            await navigate({ to: "/" });
        } catch (err) {
            setSigningOut(false);
            toastError("signout", t("toast.signOutFailed.title"), err);
        }
    };

    return (
        <SettingsShell nav={nav} active={active} onChange={setActive}>
            {user && active === "account" && <AccountPanel user={user} onResync={() => resyncMutation.mutate()} syncing={resyncMutation.isPending} onSignOut={handleSignOut} signingOut={signingOut} onDisconnect={() => disconnectMutation.mutate()} disconnecting={disconnectMutation.isPending} />}
            {/* Signed out, the nav shows Appearance alone under a subtitle that promises
                account settings, so the way to the rest has to be on the page. */}
            {!user ? (
                <Card className="mb-4">
                    <CardHeader>
                        <CardTitle>{t("signedOut.title")}</CardTitle>
                        <CardDescription>{t("signedOut.desc")}</CardDescription>
                    </CardHeader>
                    <CardContent className="pt-0">
                        <Button onClick={() => authActions.openLoginDialog()}>
                            <LogInIcon aria-hidden="true" />
                            {t("common.shared.signIn")}
                        </Button>
                    </CardContent>
                </Card>
            ) : null}
            {active === "appearance" && <AppearancePanel />}
            {user && active === "privacy" && <PrivacyPanel settings={settings} onChange={handleSettingsChange} saving={settingsMutation.isPending} />}
            {user && active === "apps" && <AppsPanel userId={user.id} />}
            {user && active === "danger" && <DangerPanel onDelete={() => deleteMutation.mutate()} deleting={deleteMutation.isPending} errorMessage={deleteMutation.error ? describeError(deleteMutation.error) : null} onDialogClose={() => deleteMutation.reset()} />}
        </SettingsShell>
    );
}
