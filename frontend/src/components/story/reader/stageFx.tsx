/**
 * THE THINGS EVERY LAYER ON THE STAGE DOES: blur for focus, fade for a
 * transition, and stay mounted long enough to cross-fade.
 *
 * They are apart from `Stage.tsx` because the scene layers and the character
 * sprites each use them and neither owns them. Each carries the read that
 * justifies it: what the client's shader chain actually is.
 */
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { easeCurve, easeOf } from "#/lib/story/ease";
import { DOTWEEN_DEFAULT_EASE_NAME, type FocusParam } from "#/lib/story/scene";
import { FOCUS_EPS, type SceneFilters } from "./sceneGraph";

/**
 * `focusout` amount to the group's focus. The amount is not an input of any blur: `_SetAmountFunc` is
 * `BaseItem.SetAlpha`, which gives each item a ghost graphic whose alpha is the amount, and the camera's
 * focus chain (the 480-fitted MobileBlur passes, the grey or inverse at full strength, the ghost blend)
 * shows the blurred copy where those ghosts wrote alpha. A channel counts above `MathUtil.GT(amount, 0)`.
 */
export function focusFilters(amount: number | undefined, param?: FocusParam): SceneFilters | undefined {
    if (amount === undefined || !(amount > FOCUS_EPS)) return undefined;
    const colour = param?.effect === "grayscale" ? 1 : param?.effect === "colorinverse" ? 2 : 0;
    return { focus: { amount, colour, blur: param?.blur !== false } };
}

export const GRAY_WEIGHTS: readonly [number, number, number] = [Math.fround(0.299), Math.fround(0.587), Math.fround(0.114)];

/** `Torappu/PostEffect/Grayscale` on sRGB bytes: `c' = (1 - inverse) c + inverse (1 - c)`, then `c' + amount (dot(c', w) - c')`; its alpha is read by nothing after it. */
export function cameraColorMatrix(amount: number, inverse: number): number[] {
    const a = Math.fround(amount);
    const i = Math.fround(inverse);
    const s = 1 - 2 * i;
    const offset = i * (1 - a + a * (GRAY_WEIGHTS[0] + GRAY_WEIGHTS[1] + GRAY_WEIGHTS[2]));
    const rows = [0, 1, 2].flatMap((r) => [...GRAY_WEIGHTS.map((w, j) => (a * w + (j === r ? 1 - a : 0)) * s), 0, offset]);
    return [...rows, 0, 0, 0, 1, 0];
}

export const cameraColorValues = (amount: number, inverse: number): string =>
    cameraColorMatrix(amount, inverse)
        .map((v) => String(Number(v.toPrecision(9))))
        .join(" ");

export const cameraColorOn = (amount: number | undefined, inverse: number | undefined): boolean => (amount ?? 0) !== 0 || (inverse ?? 0) !== 0;

export function CameraColor({ id, amount, inverse, matrixRef }: { id: string; amount: number; inverse: number; matrixRef: React.Ref<SVGFEColorMatrixElement> }): React.ReactElement {
    return (
        <svg aria-hidden="true" width="0" height="0" className="absolute" data-story-camera-color data-story-gray={amount} data-story-inverse={inverse}>
            <filter id={id} colorInterpolationFilters="sRGB">
                <feColorMatrix ref={matrixRef} type="matrix" values={cameraColorValues(amount, inverse)} />
            </filter>
        </svg>
    );
}

export function joinFilters(...parts: Array<string | undefined>): string | undefined {
    const on = parts.filter((p): p is string => Boolean(p));
    return on.length > 0 ? on.join(" ") : undefined;
}

/**
 * Keeps the node that just left mounted for `sec`, which is what lets a swap
 * CROSSFADE: `_SwapImages` moves the current image to the back layer and the
 * incoming one fades in over it, rather than the old one being replaced.
 */
export function useOutgoing<T>(current: T | undefined, id: string | undefined, sec: number): { item: T; id: string } | null {
    const [out, setOut] = useState<{ item: T; id: string } | null>(null);
    const held = useRef<{ item: T; id: string } | null>(current !== undefined && id !== undefined ? { item: current, id } : null);
    const secRef = useRef(sec);
    secRef.current = sec;
    useEffect(() => {
        const prev = held.current;
        if (!prev || prev.id === id) return;
        setOut(prev);
        const timer = window.setTimeout(() => setOut((o) => (o === prev ? null : o)), Math.max(0, secRef.current) * 1000 + 80);
        return () => window.clearTimeout(timer);
    }, [id]);
    useEffect(() => {
        held.current = current !== undefined && id !== undefined ? { item: current, id } : null;
    }, [current, id]);
    return out;
}

export function useHeldSec(sec: number, mode: string): number {
    const [held, setHeld] = useState({ mode, sec });
    if (held.mode !== mode) {
        setHeld({ mode, sec });
        return sec;
    }
    return held.sec;
}

export const DOTWEEN_DEFAULT_EASE = easeOf(DOTWEEN_DEFAULT_EASE_NAME);
export const dotweenDefaultCurve: (u: number) => number = easeCurve(DOTWEEN_DEFAULT_EASE_NAME) ?? ((u) => u);

/** A fade of `sec` seconds, ease Linear, which is the serialized `_fadeEase` on every slot and image view. */
export function fade(direction: "in" | "out", sec: number): React.CSSProperties {
    return { animationName: direction === "in" ? "story-fade-in" : "story-fade-out", animationDuration: `${sec}s`, animationTimingFunction: "linear", animationFillMode: "both" };
}

/** An engine sequence number scoped to its replay epoch: seqs restart from 0 on every replay (`reset()`), so a memo keyed on the seq alone would treat a replayed command as one it already handled. */
export function epochKey(epoch: number, seq: number | undefined): string | undefined {
    return seq === undefined ? undefined : `${epoch}:${seq}`;
}
