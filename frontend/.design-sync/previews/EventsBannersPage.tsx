import { EventsBannersPage } from "frontend";

// The /future/events body: one chronological list of events, each with its banners
// as sub-rows, plus rows for banners with no listed event. The list loads through
// server functions that reject in the design bundle, so it renders its load-failure branch.
export const LoadFailed = () => (
    <div className="w-full p-4">
        <EventsBannersPage today={new Date("2026-09-01T12:00:00+09:00")} />
    </div>
);
