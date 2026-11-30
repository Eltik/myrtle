import { GachaCalculatorPage } from "frontend";

// The /gacha/odds and /gacha/simulator pages. They read the Pulls Planner's saved
// settings from localStorage and the banner forecast through a server function that
// rejects in the design bundle, so the budget falls back to none.
export const Odds = () => <GachaCalculatorPage kind="odds" />;

export const Simulator = () => <GachaCalculatorPage kind="simulator" />;
