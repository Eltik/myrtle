import { useSelector } from "@tanstack/react-store";
import { type MeasurementUnits, themeStore } from "#/lib/theme/store";
import { useHydrated } from "./use-hydrated";

/**
 * The measurement-units preference, "metric" until hydration so the first client
 * paint matches the server HTML. Subscribes to that one field only.
 */
export function useUnits(): MeasurementUnits {
    const hydrated = useHydrated();
    const units = useSelector(themeStore, (s) => s.units);
    return hydrated ? units : "metric";
}
