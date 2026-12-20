"use client";

import { type RefObject, useEffect } from "react";

/*
 * One burst of confetti from the centre of `origin`, once, when the
 * component mounts: for rare moments worth celebrating (joining the
 * waitlist), never for something done every day. Pieces live in a
 * throwaway layer on `document.body` (so no card clips them and no
 * transformed ancestor moves them), animate transform and opacity only
 * through the Web Animations API, and are removed when they land or the
 * component unmounts. Nothing happens under `prefers-reduced-motion`.
 */

const PIECES = 64;
/** Downward pull and air drag (px/s², 1/s): pieces flutter down at g/k. */
const GRAVITY = 900;
const DRAG = 3.5;
const FRAMES = 24;

const COLORS = [
  "bg-primary",
  "bg-success",
  "bg-chart-2",
  "bg-chart-4",
  "bg-chart-5",
] as const;
const SHAPES = [
  "h-2.5 w-1.5 rounded-[1px]",
  "h-1.5 w-3 rounded-[1px]",
  "size-2 rounded-full",
] as const;

function between(min: number, max: number) {
  return min + Math.random() * (max - min);
}

/** Where a piece is after `t` seconds, with linear drag (y grows down). */
function position(vx: number, vy: number, t: number) {
  const slow = (1 - Math.exp(-DRAG * t)) / DRAG;
  return {
    x: vx * slow,
    y: (GRAVITY / DRAG) * t + (vy - GRAVITY / DRAG) * slow,
  };
}

function launch(layer: HTMLElement, x: number, y: number) {
  const animations: Animation[] = [];
  for (let i = 0; i < PIECES; i++) {
    const piece = document.createElement("span");
    piece.className = `absolute ${COLORS[i % COLORS.length]} ${SHAPES[i % SHAPES.length]}`;
    piece.style.left = `${x}px`;
    piece.style.top = `${y}px`;
    layer.append(piece);

    // Up and out, in a fan of ±75° around straight up.
    const angle = ((between(-75, 75) - 90) * Math.PI) / 180;
    const speed = between(450, 1050);
    const vx = Math.cos(angle) * speed;
    const vy = Math.sin(angle) * speed;
    const seconds = between(1.6, 2.4);
    const spin = between(-1, 1) * between(360, 720);
    const flips = between(2, 5) * 360;
    const sway = between(6, 16);
    const swayRate = between(5, 9);

    const keyframes: Keyframe[] = [];
    for (let f = 0; f <= FRAMES; f++) {
      const progress = f / FRAMES;
      const t = progress * seconds;
      const at = position(vx, vy, t);
      const drift = Math.sin(t * swayRate) * sway * progress;
      keyframes.push({
        transform: `translate3d(${at.x + drift}px, ${at.y}px, 0) rotate(${spin * progress}deg) rotateX(${flips * progress}deg)`,
        opacity: progress < 0.65 ? 1 : 1 - (progress - 0.65) / 0.35,
      });
    }
    const animation = piece.animate(keyframes, {
      duration: seconds * 1000,
      easing: "linear",
      fill: "forwards",
    });
    animation.finished.then(
      () => piece.remove(),
      () => piece.remove(),
    );
    animations.push(animation);
  }
  return animations;
}

export function useConfettiBurst(
  origin: RefObject<HTMLElement | null>,
  delayMs = 0,
) {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const layer = document.createElement("div");
    layer.className = "pointer-events-none fixed inset-0 z-50 overflow-hidden";
    layer.setAttribute("aria-hidden", "true");
    document.body.append(layer);
    let animations: Animation[] = [];
    const timer = window.setTimeout(() => {
      const box = origin.current?.getBoundingClientRect();
      if (!box) {
        return;
      }
      animations = launch(
        layer,
        box.left + box.width / 2,
        box.top + box.height / 2,
      );
      Promise.allSettled(animations.map((a) => a.finished)).then(() =>
        layer.remove(),
      );
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
      for (const animation of animations) {
        animation.cancel();
      }
      layer.remove();
    };
  }, [origin, delayMs]);
}
