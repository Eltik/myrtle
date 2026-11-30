import { ReleasePage } from "frontend";

// The four Future Content routes (/future/skins, /future/pulls, /future/events,
// /future/calendar) share this shell: breadcrumb, heading and the page body. The
// body's data loads through server functions that reject in the design bundle, so
// each renders its real load-failure branch.
export const SkinsPlanner = () => <ReleasePage view="skins" />;

export const EventsAndBanners = () => <ReleasePage view="events" />;
