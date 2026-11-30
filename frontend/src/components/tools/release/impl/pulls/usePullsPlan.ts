import { useQuery } from "@tanstack/react-query";
import * as React from "react";
import { useAuth } from "#/hooks/use-auth";
import { releaseBannersQueryOptions } from "#/lib/api/release";
import { type IProjectedDay, projectIncome } from "./income";
import { buildPlan, type IPlan } from "./plan";
import type { ISharedPity } from "./rates";
import { type ISkinCommitment, useSkinCommitment } from "./skins";
import { type IPullsSettings, useStoredPullsSettings } from "./store";

function useReleaseBanners() {
    return useQuery(releaseBannersQueryOptions());
}

export interface IPullsPlan {
    banners: ReturnType<typeof useReleaseBanners>;
    skins: ISkinCommitment;
    days: IProjectedDay[];
    plan: IPlan;
    pity: ISharedPity;
}

export function usePullsPlan(settings: IPullsSettings, today: Date): IPullsPlan {
    const { user } = useAuth();
    const skins = useSkinCommitment(user?.uid ?? null);
    const banners = useReleaseBanners();

    const horizon = React.useMemo(() => {
        const end = new Date(today);
        end.setUTCDate(end.getUTCDate() + settings.horizonDays);
        return end;
    }, [today, settings.horizonDays]);

    const days = React.useMemo(() => projectIncome(settings, today, horizon, skins.originite), [settings, today, horizon, skins.originite]);

    const pity = React.useMemo(() => ({ standard: settings.standardPity, kernel: settings.kernelPity }), [settings.standardPity, settings.kernelPity]);

    const plan = React.useMemo(
        () =>
            buildPlan({
                banners: banners.data?.banners ?? [],
                days,
                model: banners.data?.model ?? null,
                today,
                standardPity: settings.standardPity,
                kernelPity: settings.kernelPity,
                allocations: settings.allocations,
                targets: settings.targets,
                spendOriginite: settings.spendOriginite,
            }),
        [banners.data, days, today, settings.standardPity, settings.kernelPity, settings.allocations, settings.targets, settings.spendOriginite],
    );

    return { banners, skins, days, plan, pity };
}

export interface IPullsBudget {
    ready: boolean;
    budget: number;
    pity: ISharedPity;
}

export function usePullsBudget(today: Date): IPullsBudget {
    const [settings, loaded] = useStoredPullsSettings();
    const { banners, plan, pity } = usePullsPlan(settings, today);
    return { ready: loaded && !banners.isPending, budget: banners.isSuccess ? plan.totals.remaining : 0, pity };
}
