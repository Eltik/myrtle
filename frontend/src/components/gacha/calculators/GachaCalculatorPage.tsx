import { Link } from "@tanstack/react-router";
import * as React from "react";
import { PullsOdds } from "#/components/tools/release/impl/components/PullsOdds";
import { PullsSimulator } from "#/components/tools/release/impl/components/PullsSimulator";
import { ReleaseLoading } from "#/components/tools/release/impl/components/shared";
import { usePullsBudget } from "#/components/tools/release/impl/pulls/usePullsPlan";
import { PageHeader } from "#/components/ui/page-header";
import { type TypedRichT, useRichT, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import type { messages as pageHeaderMessages } from "../community/impl/PageHeader.messages";
import type { messages } from "./GachaCalculatorPage.messages";

export type GachaCalculator = "odds" | "simulator";

interface IGachaCalculatorPageProps {
    kind: GachaCalculator;
}

export function GachaCalculatorPage({ kind }: IGachaCalculatorPageProps): React.ReactElement {
    const t: TypedT<typeof messages & typeof pageHeaderMessages> = useT("gacha");
    const rt: TypedRichT<typeof messages> = useRichT("gacha");
    const today = React.useMemo(() => new Date(), []);
    const { ready, budget, pity } = usePullsBudget(today);
    const title = kind === "odds" ? t("calculator.odds.title") : t("calculator.simulator.title");

    return (
        <div className="page-shell pb-24 [--page-max:900px]">
            <PageHeader
                breadcrumbLabel="breadcrumb"
                breadcrumb={[t("community.breadcrumb.gacha"), title]}
                title={title}
                description={rt("calculator.source", {
                    planner: (
                        <Link to="/future/pulls" className="text-primary underline-offset-2 hover:underline">
                            {t("calculator.source.planner")}
                        </Link>
                    ),
                })}
            />
            {/* The odds card seeds its pull field from `budget` once, on mount, so neither card renders before the saved plan is read. */}
            <div className="mt-5">{!ready ? <ReleaseLoading /> : kind === "odds" ? <PullsOdds budget={budget} pity={pity} showTitle={false} /> : <PullsSimulator budget={budget} pity={pity} showTitle={false} />}</div>
        </div>
    );
}
