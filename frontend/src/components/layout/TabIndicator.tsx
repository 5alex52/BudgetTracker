import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { spring } from '@/__shared__/motion'

/**
 * TabIndicator — the marker of the current section in the navigation.
 *
 * One `layoutId` is shared by the tab bar (mobile) and the rail (desktop).
 * Both navigations are mounted at the same time — the tab bar is `md:hidden`,
 * the rail `hidden md:flex` — so the marker is projected between two live
 * elements: crossing the md breakpoint slides it from the bottom bar to the
 * rail instead of popping in twice. Switching sections slides it along its own
 * navigation, because only the two items of that navigation hold a mounted
 * marker at that moment.
 *
 * The marker lives inside <AnimatePresence> per item, the configuration motion
 * documents for shared layout ("Shared layout animations — AnimatePresence"):
 * every instance is attached when it measures and detached when it unmounts,
 * and the next one takes over from it. A marker that is simply not rendered
 * has no unmount of its own, the node stays in the shared stack with a stale
 * box, and the next mount projects from that box — the "marker flies in from
 * nowhere" artefact.
 *
 * The marker is decoration: the link itself keeps `aria-current="page"`
 * (NavLink sets it) and stays the only thing assistive tech reports. The marker
 * is aria-hidden and never takes a pointer event, so it cannot swallow a tap
 * meant for the link.
 *
 * Reduced motion: a zero-duration transition — the marker is already in place
 * on the first frame, nothing travels.
 */
export interface TabIndicatorProps {
  /** Whether this navigation is currently showing the marker for its active item */
  active: boolean
  /** Marker shape: a pill filling the tab, or a mark at the edge of a rail item */
  className?: string
}

/** Global on purpose: the id is what lets the marker cross between the two navigations. */
const TAB_INDICATOR_ID = 'nav-indicator'

export function TabIndicator({ active, className }: TabIndicatorProps) {
  const reduced = useReducedMotion()

  return (
    <AnimatePresence initial={false}>
      {active && (
        <motion.span
          aria-hidden="true"
          layoutId={TAB_INDICATOR_ID}
          className={className}
          style={{ pointerEvents: 'none' }}
          transition={reduced ? { duration: 0 } : spring.layout}
        />
      )}
    </AnimatePresence>
  )
}
