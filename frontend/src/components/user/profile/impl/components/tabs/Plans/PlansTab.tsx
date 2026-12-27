import { useQuery } from "@tanstack/react-query";
import { type IPlanProgressLabels, PlanProgressRows } from "#/components/tools/planner/PlanProgressRows";
import { planProgress } from "#/components/tools/planner/planProgress";
import { MAX_SKILL_LEVEL, masteryOf } from "#/components/tools/planner/planTargets";
import { LoadFailed } from "#/components/ui/load-failed";
import { OperatorAvatar } from "#/components/ui/operator-avatar";
import { Skeleton } from "#/components/ui/skeleton";
import { useOperatorName } from "#/hooks/use-operator-name";
import { type IOperatorPlanResponse, publicPlansQueryOptions } from "#/lib/api/planner";
import type { IRosterEntry } from "#/lib/api/user";
import { useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { rarityToNumber, subProfessionLabel } from "#/lib/utils";
import type { messages as sharedMessages } from "../../../../../../../lib/i18n/shared.messages";
import type { messages as helpersCardMessages } from "../Roster/helpers.card.messages";
import type { messages } from "./PlansTab.messages";

interface IPlanCardProps {
    p: IOperatorPlanResponse;
    roster: IRosterEntry[];
    /**
     * `card` (default): its own bordered card, as the Plans tab draws it.
     * `embedded`: the body only, for a host card that draws the surface (a showcase block), with the
     * progress in columns so it reads at a wide lane's width.
     */
    variant?: "card" | "embedded";
}

export function PlanCard({ p, roster, variant = "card" }: IPlanCardProps) {
    const operatorName = useOperatorName();
    const t: TypedT<typeof messages & typeof helpersCardMessages & typeof sharedMessages> = useT("user");
    const op = p.operator;
    if (!op) return null;

    const rosterEntry = roster.find((re) => re.operator_id === p.operator_id);
    const labels: IPlanProgressLabels = {
        level: t("profile.plans.level"),
        skills: t("common.shared.skills"),
        modules: t("common.shared.modules"),
        eliteAlt: (elite) => t("profile.roster.card.eliteAlt", { elite }),
        levelValue: (level) => t("profile.plans.skillLevel", { level }),
        skillFallback: (n) => t("profile.plans.skillFallback", { n }),
        skillTarget: (value) => (value <= MAX_SKILL_LEVEL ? String(value) : `M${masteryOf(value)}`),
        moduleStage: (stage) => (stage === 0 ? "X" : String(stage)),
    };

    return (
        <div className={variant === "card" ? "relative flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 transition-all hover:shadow-md" : "flex flex-col gap-4"}>
            <div className="flex items-start gap-3">
                <span aria-hidden="true" className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-muted/70">
                    <OperatorAvatar charId={op.id} name={op.name} className="block h-full w-full object-cover" server={op.server} />
                </span>
                <div className="min-w-0 flex-1">
                    <h3 className="truncate font-bold text-foreground text-sm leading-tight">{operatorName(op)}</h3>
                    <p className="mt-0.5 truncate text-muted-foreground text-xs leading-normal">
                        {rarityToNumber(op.rarity)}★ {subProfessionLabel(op)}
                    </p>
                </div>
            </div>

            <PlanProgressRows progress={planProgress(op, p, rosterEntry)} server={op.server} labels={labels} className="border-border/40 border-t pt-3" layout={variant === "card" ? "stack" : "columns"} />
        </div>
    );
}

function PlanGrid({ plans, roster }: { plans: IOperatorPlanResponse[]; roster: IRosterEntry[] }) {
    return (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-4">
            {plans.map((p) => (
                <PlanCard key={p.id} p={p} roster={roster} />
            ))}
        </div>
    );
}

interface IPlanSection {
    /** Null for the trailing section of plans in no group. */
    group: string | null;
    plans: IOperatorPlanResponse[];
}

/** Section order. Name only for now; a pinned-first rule goes here as the leading comparison. */
function compareGroupNames(a: string, b: string): number {
    return a.localeCompare(b);
}

/** One section per group, a plan repeated under each of its groups, the groupless last. Empty when no plan has a group. */
function planSections(plans: IOperatorPlanResponse[]): IPlanSection[] {
    const byGroup = new Map<string, IOperatorPlanResponse[]>();
    const ungrouped: IOperatorPlanResponse[] = [];
    for (const p of plans) {
        if (p.groups.length === 0) ungrouped.push(p);
        for (const g of p.groups) {
            const list = byGroup.get(g);
            if (list) list.push(p);
            else byGroup.set(g, [p]);
        }
    }
    if (byGroup.size === 0) return [];
    const sections: IPlanSection[] = [...byGroup.keys()].sort(compareGroupNames).map((group) => ({ group, plans: byGroup.get(group) ?? [] }));
    if (ungrouped.length > 0) sections.push({ group: null, plans: ungrouped });
    return sections;
}

interface IPlansTabProps {
    uid: string;
    roster: IRosterEntry[];
}

export function PlansTab({ uid, roster }: IPlansTabProps) {
    const t: TypedT<typeof messages & typeof sharedMessages> = useT("user");
    const { data: plans = [], isLoading, isError, refetch } = useQuery(publicPlansQueryOptions(uid));
    const sections = planSections(plans);

    if (isLoading) {
        return (
            <output className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-4">
                <span className="sr-only">{t("profile.plans.loading")}</span>
                {["sk-p-1", "sk-p-2", "sk-p-3"].map((key) => (
                    <Skeleton key={key} className="h-24 rounded-2xl" />
                ))}
            </output>
        );
    }

    if (isError && plans.length === 0) return <LoadFailed message={t("profile.plans.error")} onRetry={() => void refetch()} />;

    if (plans.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-card px-8 py-16 text-center">
                <span className="kicker">{t("common.shared.plans")}</span>
                <h3 className="font-semibold text-lg tracking-tight">{t("profile.plans.empty.title")}</h3>
                <p className="max-w-sm text-muted-foreground text-sm">{t("profile.plans.empty.desc")}</p>
            </div>
        );
    }

    return (
        <section aria-label={t("profile.plans.aria")} className="flex flex-col gap-6">
            {sections.length === 0 ? (
                <PlanGrid plans={plans} roster={roster} />
            ) : (
                sections.map((section) => {
                    const title = section.group ?? t("common.shared.ungroupedPlans");
                    return (
                        <section key={section.group ?? "\u0000ungrouped"} aria-label={title} className="flex flex-col gap-3">
                            <h2 className="kicker flex items-baseline gap-2">
                                <span>{title}</span>
                                <span className="tabular-nums">{section.plans.length}</span>
                            </h2>
                            <PlanGrid plans={section.plans} roster={roster} />
                        </section>
                    );
                })
            )}
        </section>
    );
}
