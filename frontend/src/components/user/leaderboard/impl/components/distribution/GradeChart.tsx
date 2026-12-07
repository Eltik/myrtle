import type React from "react";
import { useId } from "react";
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cn } from "#/lib/utils";

export interface IGradePoint {
    level: number;
    users: number;
    isCaller: boolean;
}

const AXIS_TICK = { fontSize: 10, fill: "var(--muted-foreground)" };
const DENSE_FROM = 12; // past this many difficulties a phone shows every other number
const Y_AXIS_WIDTH = 40; // the difficulty buttons below indent by this to sit under their points

interface IGradeChartProps {
    /** Ascending by difficulty. */
    points: IGradePoint[];
    selected: number;
    onSelect: (level: number) => void;
    summary: string;
    axisX: string;
    axisY: string;
    pickLabel: string;
    youLabel: string;
    pointName: (point: IGradePoint) => string;
    /** Axis label of a point; its level when omitted. */
    tick?: (point: IGradePoint) => React.ReactNode;
    compact?: boolean;
}

export function GradeChart({ points, selected, onSelect, summary, axisX, axisY, pickLabel, youLabel, pointName, tick, compact }: IGradeChartProps) {
    const gradient = useId();
    const mine = points.find((p) => p.isCaller);
    const dense = points.length > DENSE_FROM;
    return (
        <div className="flex flex-col gap-1">
            <span className="font-sans text-[11px] text-muted-foreground">{axisY}</span>
            <div className={cn("w-full cursor-pointer", compact ? "h-40 sm:h-44" : "h-52 sm:h-64")} role="img" aria-label={summary}>
                <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                        data={points}
                        accessibilityLayer={false}
                        margin={{ top: 16, right: 0, bottom: 0, left: 0 }}
                        onClick={(state) => {
                            const level = Number(state?.activeLabel);
                            if (state?.activeLabel != null && Number.isFinite(level)) onSelect(level);
                        }}
                    >
                        <defs>
                            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.45} />
                                <stop offset="100%" stopColor="var(--chart-2)" stopOpacity={0.06} />
                            </linearGradient>
                        </defs>
                        <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="level" scale="band" hide />
                        <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={Y_AXIS_WIDTH} allowDecimals={false} />
                        <Tooltip
                            cursor={{ stroke: "var(--muted-foreground)", strokeOpacity: 0.5 }}
                            content={({ active, payload }) => {
                                const point = active ? (payload?.[0]?.payload as IGradePoint | undefined) : undefined;
                                return point ? <div className="rounded-md border border-border bg-popover px-2 py-1 text-[12px] text-foreground shadow-sm">{pointName(point)}</div> : null;
                            }}
                        />
                        <ReferenceLine x={selected} stroke="var(--foreground)" strokeOpacity={0.55} strokeWidth={1} />
                        {mine ? <ReferenceLine x={mine.level} stroke="var(--primary)" strokeWidth={2} strokeDasharray="4 3" label={{ value: youLabel, position: "top", fill: "var(--primary)", fontSize: 10, fontWeight: 600 }} /> : null}
                        <Area
                            type="monotone"
                            dataKey="users"
                            stroke="var(--primary)"
                            strokeWidth={2.5}
                            fill={`url(#${gradient})`}
                            isAnimationActive={false}
                            activeDot={{ r: 5, fill: "var(--primary)", stroke: "var(--card)", strokeWidth: 2 }}
                            dot={({ cx, cy, payload }: { cx?: number; cy?: number; payload?: IGradePoint }) => {
                                const on = payload?.level === selected;
                                return <circle key={payload?.level} cx={cx} cy={cy} r={on ? 5 : 2.5} fill={on ? "var(--primary)" : "var(--card)"} stroke={on ? "var(--card)" : "var(--primary)"} strokeWidth={on ? 2 : 1.5} />;
                            }}
                        />
                    </AreaChart>
                </ResponsiveContainer>
            </div>
            <fieldset aria-label={pickLabel} className="m-0 grid min-w-0 border-0 border-border border-t p-0" style={{ marginLeft: Y_AXIS_WIDTH, gridTemplateColumns: `repeat(${points.length}, minmax(0, 1fr))` }}>
                {points.map((point) => {
                    const on = point.level === selected;
                    return (
                        <button
                            key={point.level}
                            type="button"
                            aria-pressed={on}
                            aria-label={pointName(point)}
                            onClick={() => onSelect(point.level)}
                            className={cn(
                                "relative flex min-h-8 pointer-coarse:min-h-11 min-w-0 cursor-pointer items-center justify-center rounded-b-md border-0 bg-transparent px-0.5 pt-2 pb-1 text-center font-sans text-[10.5px] text-muted-foreground tabular-nums leading-tight hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring sm:text-[11px]",
                                on && "bg-primary/12 font-semibold text-foreground",
                                point.isCaller && "text-primary",
                            )}
                        >
                            <span aria-hidden className={cn("absolute top-0 left-1/2 h-1.5 w-px -translate-x-1/2 bg-border", on && "w-0.5 bg-primary")} />
                            <span className={cn("min-w-0 break-words", dense && !on && !point.isCaller && point.level % 2 === 1 && "max-sm:hidden")}>{tick ? tick(point) : point.level}</span>
                        </button>
                    );
                })}
            </fieldset>
            <span className="text-center font-sans text-[11px] text-muted-foreground" style={{ marginLeft: Y_AXIS_WIDTH }}>
                {axisX}
            </span>
        </div>
    );
}
