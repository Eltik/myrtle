import type { QueryClient } from "@tanstack/react-query";
import { SIGN_OUT_PATH } from "./bff";
import {
    onSessionChange,
    sessionChanged,
} from "./core/query";

export async function signOut(
    queryClient: QueryClient,
    fetchImpl: typeof fetch = fetch,
): Promise<void> {
    const response = await fetchImpl(SIGN_OUT_PATH, {
        method: "POST",
        credentials: "same-origin",
    });
    if (!response.ok)
        throw new Error(
            `sign-out failed with ${response.status}`,
        );
    await sessionChanged(queryClient);
}

export const SESSION_CHANNEL = "myrtle:session";
export const SESSION_ENDED = "ended";

export const sessionEvents = new EventTarget();

interface IChannel {
    postMessage(message: unknown): void;
    onmessage: ((event: MessageEvent) => unknown) | null;
    close(): void;
}

export function syncSessionAcrossTabs(
    queryClient: QueryClient,
    open: (name: string) => IChannel = (name) =>
        new BroadcastChannel(name),
): () => void {
    const channel = open(SESSION_CHANNEL);
    let following = false;

    const stop = onSessionChange(queryClient, () => {
        if (!following) channel.postMessage("changed");
    });
    let pending = false;

    const ended = () => {
        if (pending) return;
        pending = true;
        queueMicrotask(() => {
            pending = false;
            void sessionChanged(queryClient).catch(
                () => {},
            );
        });
    };

    sessionEvents.addEventListener(SESSION_ENDED, ended);
    channel.onmessage = () => {
        following = true;
        const done = sessionChanged(queryClient).catch(
            () => {},
        );
        following = false;
        return done;
    };

    return () => {
        sessionEvents.removeEventListener(
            SESSION_ENDED,
            ended,
        );
        stop();
        channel.close();
    };
}
