import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import * as ToastPrimitive from '@radix-ui/react-toast'
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'framer-motion'
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'
import { cn } from '@/__shared__/utils/cn'
import { useI18n } from '@/i18n'
import { glassClass } from '@/components/glass/GlassSurface'
import { duration, MAX_STAGGER_ITEMS, spring, STAGGER_TOASTS, toastTransition } from '@/__shared__/motion'

type ToastTone = 'info' | 'success' | 'error'

interface ToastItem {
  id: number
  title: string
  description?: string
  tone: ToastTone
  /** Set while the card plays its exit: removed from the stack when it is done */
  closing?: boolean
}

interface ToastApi {
  toast: (input: { title: string; description?: string; tone?: ToastTone }) => void
}

const ToastContext = createContext<ToastApi | null>(null)

const toneIcon: Record<ToastTone, ReactNode> = {
  info: <Info className="size-4 text-accent" aria-hidden="true" />,
  success: <CheckCircle2 className="size-4 text-positive" aria-hidden="true" />,
  error: <AlertTriangle className="size-4 text-negative" aria-hidden="true" />,
}

const MAX_VISIBLE = 3

/**
 * Glass toasts at the bottom right; at most 3 at a time.
 *
 * The stack is laid out by Radix: the Root sits inside the Viewport (a column
 * with a gap), so a two-line description grows the toast without pushing it
 * over its neighbour.
 *
 * Motion lives *inside* each Root: the Root stays the element Radix mounts and
 * removes (aria-live, swipe, duration), and the animated frame around the card
 * is the Root's child. Enter is a fade + 8 px rise; exit fades out — the
 * shorter phase, as in the token table. Under reduced motion both run at the
 * reduced duration with no movement.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const { t } = useI18n()

  const toast = useCallback<ToastApi['toast']>(({ title, description, tone = 'info' }) => {
    setItems((prev) => [...prev.slice(-(MAX_VISIBLE - 1)), { id: Date.now() + Math.random(), title, description, tone }])
  }, [])

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((entry) => entry.id !== id))
  }, [])

  /* Dismissal goes through the exit animation: the card is marked as closing, the
     animated frame inside the Root fades out, and only then is the item removed
     from the stack. Cutting it from state directly made toasts vanish in one frame. */
  const close = useCallback((id: number) => {
    setItems((prev) => prev.map((entry) => (entry.id === id ? { ...entry, closing: true } : entry)))
  }, [])

  const value = useMemo<ToastApi>(() => ({ toast }), [toast])

  return (
    <ToastContext.Provider value={value}>
      {/* Short on purpose: a toast reports something that already happened, and the
          record list is the place to look next. The exit is a short drop-and-fade. */}
      <ToastPrimitive.Provider swipeDirection="right" duration={2600}>
        {children}
        {items.map((item, index) => (
          <ToastCard
            key={item.id}
            item={item}
            /* Slot in the stack: a burst of three toasts then arrives one after
               another instead of three cards landing in the same frame. */
            index={index}
            closeLabel={t('common.close')}
            onClose={() => close(item.id)}
            onDismissed={() => dismiss(item.id)}
          />
        ))}
        <ToastPrimitive.Viewport
          className={cn(
            'fixed inset-x-0 bottom-0 z-[var(--z-toast)] m-0 flex list-none flex-col-reverse items-center gap-2',
            'p-4 outline-none sm:items-end sm:pr-4',
            'pb-[max(1rem,env(safe-area-inset-bottom))]',
          )}
        />
      </ToastPrimitive.Provider>
    </ToastContext.Provider>
  )
}

/** One toast. Cursor glint is written to CSS vars at most once per frame. */
function ToastCard({
  item,
  index,
  closeLabel,
  onClose,
  onDismissed,
}: {
  item: ToastItem
  /** Position in the stack — drives the cascade delay of a burst */
  index: number
  closeLabel: string
  /** Starts the exit: the item stays in the stack until onDismissed */
  onClose: () => void
  onDismissed: () => void
}) {
  const ref = useRef<HTMLLIElement | null>(null)
  const frame = useRef<number | null>(null)
  const point = useRef<{ x: number; y: number } | null>(null)
  // Inside an AnimatePresence this is how the exit is announced; outside it is always true.
  const present = useIsPresent()
  const reduced = useReducedMotion()

  const handlePointerMove = (event: ReactPointerEvent<HTMLLIElement>) => {
    point.current = { x: event.clientX, y: event.clientY }
    if (frame.current !== null) return
    frame.current = requestAnimationFrame(() => {
      frame.current = null
      const el = ref.current
      const current = point.current
      if (!el || !current) return
      const rect = el.getBoundingClientRect()
      el.style.setProperty('--glass-mx', `${current.x - rect.left}px`)
      el.style.setProperty('--glass-my', `${current.y - rect.top}px`)
    })
  }

  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current)
    },
    [],
  )

  /* The removal is deferred by exactly the exit: the frame fades and drops, then
     the row leaves the stack. A timer rather than onExitComplete keeps it on
     schedule even when animations are paused. */
  useEffect(() => {
    if (!item.closing) return
    const timer = setTimeout(onDismissed, 190)
    return () => clearTimeout(timer)
  }, [item.closing, onDismissed])

  return (
    <ToastPrimitive.Root
      ref={ref}
      data-toast="true"
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      onPointerMove={handlePointerMove}
      className={cn(
        glassClass({ level: 'sm', glow: true }),
        'flex w-[min(92vw,360px)] items-start gap-3 p-3',
        // swipe follows the finger, then slides away; opacity/scale come from motion
        'data-[swipe=move]:translate-x-[var(--radix-toast-swipe-move-x)] data-[swipe=move]:transition-none',
        'data-[swipe=cancel]:translate-x-0 data-[swipe=cancel]:transition-transform data-[swipe=cancel]:[transition-duration:var(--dur-fast)]',
      )}
    >
      <AnimatePresence>
        {present && !item.closing && (
          <motion.div
            /* Enter is a spring, not a tween: a toast is thrown in from below
               and settles, which reads as "this just happened". It rises 12 px
               with a slight scale so it clears the stack it lands on. The delay
               steps by 60 ms per slot, capped at the cascade budget, so three
               toasts fired together arrive in order rather than colliding. */
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              reduced
                ? { opacity: 0, transition: toastTransition.exit }
                : { opacity: 0, y: 6, scale: 0.98, transition: toastTransition.exit }
            }
            transition={
              reduced
                ? { duration: duration('overlayIn', true) }
                : { ...spring.soft, delay: Math.min(index, MAX_STAGGER_ITEMS) * STAGGER_TOASTS }
            }
            className="flex w-full items-start gap-3"
          >
            <span className="mt-0.5">{toneIcon[item.tone]}</span>
            <div className="min-w-0 flex-1">
              <ToastPrimitive.Title className="text-label font-medium text-fg-primary">
                {item.title}
              </ToastPrimitive.Title>
              {item.description && (
                <ToastPrimitive.Description className="mt-0.5 text-caption text-fg-secondary">
                  {item.description}
                </ToastPrimitive.Description>
              )}
            </div>
            <ToastPrimitive.Close
              className="touch-target -m-1 rounded-xs p-1 text-fg-tertiary transition-colors duration-fast ease-out hover:text-fg-primary"
              aria-label={closeLabel}
            >
              <X className="size-3.5" aria-hidden="true" />
            </ToastPrimitive.Close>
          </motion.div>
        )}
      </AnimatePresence>
    </ToastPrimitive.Root>
  )
}

export function useToast(): ToastApi {
  const context = useContext(ToastContext)
  if (!context) throw new Error('useToast должен вызываться внутри ToastProvider')
  return context
}
