/** Reference `myrtle_types::Server` */
export type Server =
    "en" | "jp" | "kr" | "cn" | "bili" | "tw";

export const SERVERS: readonly Server[] = [
    "en",
    "jp",
    "kr",
    "cn",
    "bili",
    "tw",
];

/** Reference `Server::parse` */
export function parseServer(
    value: string | null | undefined,
): Server | null {
    const normalized = value?.trim().toLowerCase();
    if (normalized === "bilibili") return "bili";
    return (
        SERVERS.find((server) => server === normalized) ??
        null
    );
}
