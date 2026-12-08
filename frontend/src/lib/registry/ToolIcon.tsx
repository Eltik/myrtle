import type React from "react";
import type { ToolIconName } from "#/lib/registry/tools";

export function ToolIcon({ name, className }: { name: ToolIconName; className?: string }): React.ReactElement | null {
    const p = {
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 2,
        strokeLinecap: "round" as const,
        strokeLinejoin: "round" as const,
    };
    switch (name) {
        case "music":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <path d="M9 18V5l12-2v13" />
                    <circle cx="6" cy="18" r="3" />
                    <circle cx="18" cy="16" r="3" />
                </svg>
            );
        case "calc":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <rect x="4" y="3" width="16" height="18" rx="2" />
                    <path d="M8 7h8M8 12h2M14 12h2M8 17h2M14 17h2" />
                </svg>
            );
        case "list-todo":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <path d="M13 5h8" />
                    <path d="M13 12h8" />
                    <path d="M13 19h8" />
                    <path d="m3 17 2 2 4-4" />
                    <rect x="3" y="4" width="6" height="6" rx="1" />
                </svg>
            );
        case "chart":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <path d="M3 3v18h18" />
                    <path d="m19 9-5 5-4-4-3 3" />
                </svg>
            );
        case "heart":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.29 1.51 4.04 3 5.5l7 7Z" />
                    <path d="M3.5 12h4l2-3 3 5 2-3h4" />
                </svg>
            );
        case "star":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
                </svg>
            );
        case "dice":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <rect x="3" y="3" width="18" height="18" rx="2" />
                    <path d="M8 8h.01M16 8h.01M8 16h.01M16 16h.01M12 12h.01" />
                </svg>
            );
        case "cake":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <path d="M20 21v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8" />
                    <path d="M4 16s.5-1 2-1 2.5 2 4 2 2.5-2 4-2 2.5 2 4 2 2-1 2-1" />
                    <path d="M2 21h20" />
                    <path d="M7 8v2M12 8v2M17 8v2" />
                    <path d="M7 4h.01M12 4h.01M17 4h.01" />
                </svg>
            );
        case "pack":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                    <path d="M3.3 7 12 12l8.7-5" />
                    <path d="M12 22V12" />
                </svg>
            );
        case "tiers":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <rect x="3" y="4" width="18" height="4" rx="1" />
                    <rect x="3" y="10" width="18" height="4" rx="1" />
                    <rect x="3" y="16" width="18" height="4" rx="1" />
                    <path d="M8 6h0M8 12h0M8 18h0" />
                </svg>
            );
        case "search":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <circle cx="11" cy="11" r="7" />
                    <path d="m20 20-3.5-3.5" />
                </svg>
            );
        case "trophy":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <path d="M6 4h12v3a6 6 0 1 1-12 0V4z" />
                    <path d="M6 6H4a2 2 0 0 0 2 4M18 6h2a2 2 0 0 1-2 4" />
                    <path d="M9 17h6M10 17v3h4v-3M8 20h8" />
                </svg>
            );
        case "users":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
            );
        case "history":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <path d="M3 12a9 9 0 1 0 3-6.7" />
                    <path d="M3 4v5h5" />
                    <path d="M12 7v5l3 2" />
                </svg>
            );
        case "user":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                    <circle cx="12" cy="7" r="4" />
                </svg>
            );
        case "shield":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <path d="M12 3 4 6v6c0 4.5 3.4 8.5 8 9 4.6-.5 8-4.5 8-9V6l-8-3z" />
                </svg>
            );
        case "crosshair":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <circle cx="12" cy="12" r="8" />
                    <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
                </svg>
            );
        case "map":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z" />
                    <path d="M9 4v14M15 6v14" />
                </svg>
            );
        case "newspaper":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <path d="M15 18h-5M18 14h-8" />
                    <path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-4 0v-9a2 2 0 0 1 2-2h2" />
                    <rect x="10" y="6" width="8" height="4" rx="1" />
                </svg>
            );
        case "calendar-clock":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <path d="M21 7.5V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3.5" />
                    <path d="M16 2v4M8 2v4M3 10h5M17.5 17.5 16 16.3V14" />
                    <circle cx="16" cy="16" r="6" />
                </svg>
            );
        case "book":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                    <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                </svg>
            );
        case "grid":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <rect x="3" y="3" width="7" height="7" rx="1" />
                    <rect x="14" y="3" width="7" height="7" rx="1" />
                    <rect x="3" y="14" width="7" height="7" rx="1" />
                    <rect x="14" y="14" width="7" height="7" rx="1" />
                </svg>
            );
        case "squad":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <rect x="3" y="4" width="5" height="7" rx="1" />
                    <rect x="9.5" y="4" width="5" height="7" rx="1" />
                    <rect x="16" y="4" width="5" height="7" rx="1" />
                    <rect x="3" y="13" width="5" height="7" rx="1" />
                    <rect x="9.5" y="13" width="5" height="7" rx="1" />
                    <path d="M18.5 14.5v4M16.5 16.5h4" />
                </svg>
            );
        case "shirt":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z" />
                </svg>
            );
        case "ticket":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />
                    <path d="M13 5v2M13 11v2M13 17v2" />
                </svg>
            );
        case "flag":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
                    <path d="M4 22v-7" />
                </svg>
            );
        case "percent":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <path d="M19 5 5 19" />
                    <circle cx="6.5" cy="6.5" r="2.5" />
                    <circle cx="17.5" cy="17.5" r="2.5" />
                </svg>
            );
        case "dices":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <rect x="2" y="10" width="12" height="12" rx="2" />
                    <path d="m17.92 14 3.5-3.5a2.24 2.24 0 0 0 0-3l-5-4.92a2.24 2.24 0 0 0-3 0L10 6" />
                    <path d="M6 18h.01M10 14h.01M15 6h.01M18 9h.01" />
                </svg>
            );
        case "quiz":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <rect x="3" y="3" width="7" height="7" rx="1.5" />
                    <rect x="14" y="3" width="7" height="7" rx="1.5" />
                    <rect x="3" y="14" width="7" height="7" rx="1.5" />
                    <path d="M15.5 15.5a2 2 0 1 1 2.6 1.9c-.4.2-.6.5-.6.9v.2M17.5 21h.01" />
                </svg>
            );
        case "silhouette":
            return (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...p}>
                    <rect x="3" y="3" width="18" height="18" rx="3" />
                    <circle cx="12" cy="10" r="3" fill="currentColor" />
                    <path d="M6.5 21a5.5 5.5 0 0 1 11 0" fill="currentColor" />
                </svg>
            );
        default:
            return null;
    }
}
