/**
 * Keys this app puts into react-router's `location.state`.
 *
 * Shared-element transitions are opt-in: a page has to know that it was opened
 * *from* a particular element, otherwise every page that happens to render a
 * matching `layoutId` would start projecting out of nowhere. The key lives here
 * so the pushing page (Dashboard) and the receiving page (AccountDetail) cannot
 * drift apart over a string literal.
 */
export const ROUTER_STATE_HERO = 'hero' as const

/** The state shape Dashboard sends when it opens an account. */
export interface HeroRouterState {
  [ROUTER_STATE_HERO]?: string | null
}
