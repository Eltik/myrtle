import * as React from "react";
import { PageHeader } from "#/components/ui/page-header";
import { useAuth } from "#/hooks/use-auth";
import { useTheme } from "#/hooks/use-theme";
import { isSuperAdmin } from "#/lib/api/admin";
import { useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import type { messages as birthdaysMessages } from "../birthdays/Birthdays.messages";
import { EventsBannersPage } from "./EventsBannersPage";
import { AutoTranslateProvider } from "./impl/autoTranslate";
import { CalendarTab } from "./impl/components/CalendarTab";
import { OverridesManager } from "./impl/components/overrides/OverridesListSheet";
import { PlannerTab } from "./impl/components/PlannerTab";
import { PullsPlannerTab } from "./impl/components/PullsPlannerTab";
import { SkinPopupProvider } from "./impl/components/SkinPopup";
import type { messages } from "./ReleasePage.messages";

export type ReleaseView = "skins" | "pulls" | "events" | "calendar";

interface IReleasePageProps {
    view: ReleaseView;
}

export function ReleasePage({ view }: IReleasePageProps): React.ReactElement {
    const t: TypedT<typeof messages & typeof birthdaysMessages> = useT("tools");
    const today = React.useMemo(() => new Date(), []);
    const { latinNames } = useTheme();
    const { user } = useAuth();
    const actions = view === "events" && isSuperAdmin(user?.role) ? <OverridesManager /> : undefined;

    const title = view === "skins" ? t("release.page.skins") : view === "pulls" ? t("release.page.pulls") : view === "events" ? t("release.page.events") : t("birthdays.tab.calendar");

    return (
        <div className="page-shell [--page-max:1200px]" translate="no">
            <PageHeader breadcrumbLabel="breadcrumb" breadcrumb={[t("release.breadcrumb.future"), title]} title={title} actions={actions} />

            <AutoTranslateProvider value={latinNames}>
                <SkinPopupProvider>
                    <div className="mt-5">
                        {view === "skins" && <PlannerTab today={today} />}
                        {view === "pulls" && <PullsPlannerTab today={today} />}
                        {view === "events" && <EventsBannersPage today={today} />}
                        {view === "calendar" && <CalendarTab today={today} />}
                    </div>
                </SkinPopupProvider>
            </AutoTranslateProvider>
        </div>
    );
}
