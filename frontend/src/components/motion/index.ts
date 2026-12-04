/**
 * Motion primitives — the only place components get their animation from.
 *
 * Stage / StageItem   cascade (≤ 40 ms stagger, at most 8 animated items)
 * MotionBoundary      starts a fresh cascade budget for one page (Stage per section)
 * FadeIn / PageEnter  one-off fade (optionally with a rise), page content enter
 * AnimatedNumber      a number that glides to its new value (tabular figures)
 * Pressable / useTapMotion  press scale 0.97, no hover transform of its own
 * LoadingDots / Shimmer     loading states (Shimmer is the CSS skeleton)
 * useStep             a finger-followed sheet step with spring settle
 * ScrollHost          scroll container that layout/shared animations can project through
 *
 * Every primitive reads prefers-reduced-motion through useVariantState /
 * useReducedMotion and renders settled under it; <MotionConfig
 * reducedMotion="user"> in app/AppRoot.tsx is the global safety net.
 */
export { Stage, StageItem, MotionBoundary, useStageRoot } from './Stage'
export type { StageProps, StageItemProps, MotionBoundaryProps } from './Stage'
export { FadeIn, PageEnter } from './FadeIn'
export type { FadeInProps } from './FadeIn'
export { AnimatedNumber } from './AnimatedNumber'
export type { AnimatedNumberProps } from './AnimatedNumber'
export { Pressable, useTapMotion, pressTransition } from './Pressable'
export type { PressableProps } from './Pressable'
export { LoadingDots, Shimmer } from './Loading'
export type { LoadingDotsProps, ShimmerProps } from './Loading'
export { useStep } from './useStep'
export type { UseStepOptions } from './useStep'
export { ScrollHost } from './ScrollHost'
export type { ScrollHostProps } from './ScrollHost'
