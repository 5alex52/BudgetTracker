import {
  forwardRef,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ElementRef,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { motion, useMotionValueEvent, useReducedMotion } from 'framer-motion'
import { X } from 'lucide-react'
import { cn } from '@/__shared__/utils/cn'
import { useI18n } from '@/i18n'
import { glassClass } from '@/components/glass/GlassSurface'
import { useStep } from '@/components/motion'
import { useSheetPanelMotion } from '@/components/motion/panel'
import { DRAG_CLOSE_DISTANCE, DRAG_CLOSE_VELOCITY, overlayTransition } from '@/__shared__/motion'
import { Button } from './button'

/* --------------------------------- Dialog -------------------------------- */

export const Dialog = DialogPrimitive.Root
export const DialogTrigger = DialogPrimitive.Trigger
export const DialogClose = DialogPrimitive.Close

/**
 * Where a dialog lives on screen. On mobile a long form is a bottom sheet
 * (pinned to the bottom, thumb-reachable, its own scroll area); from `md`
 * it is the centered panel — a centered card on a 390px screen would scroll
 * inside a floating box.
 */
export type DialogLayout = 'sheet-mobile' | 'dialog'

/**
 * The veil: opacity only. It covers the whole viewport, so it never gets a
 * transform. Under reduced motion motion keeps the fade and the token table
 * shortens it (overlayTransition reads the same durations as the CSS).
 */
const overlayClass = [
  'fixed inset-0 z-[var(--z-overlay)] bg-[rgba(6,10,9,.42)]',
  'backdrop-blur-[2px]',
].join(' ')

export const DialogOverlay = forwardRef<
  ElementRef<typeof DialogPrimitive.Overlay>,
  ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(function DialogOverlay({ className, ...rest }, ref) {
  return (
    <DialogPrimitive.Overlay
      ref={ref}
      asChild
      className={cn(overlayClass, className)}
      {...rest}
    >
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1, transition: overlayTransition.enter }}
        exit={{ opacity: 0, transition: overlayTransition.exit }}
      />
    </DialogPrimitive.Overlay>
  )
})

export interface DialogContentProps extends ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  /** Open state, forwarded from <Dialog open>; the sheet needs it to reset its offset */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  title: string
  description?: string
  /** Hide the close button (e.g. in a two-column form with its own actions) */
  hideClose?: boolean
  footer?: ReactNode
  /**
   * `sheet-mobile` (default): bottom sheet below `md`, centered dialog from `md`.
   * `dialog`: always centered.
   */
  layout?: DialogLayout
  /**
   * Bottom sheet on mobile: the grab handle becomes a drag-to-dismiss gesture
   * (the same one the More menu uses). A form that is mostly read keeps it off —
   * dragging inside a scrollable body must scroll, not dismiss.
   */
  draggable?: boolean
}

/**
 * Glass dialog panel. Outer radius = --glass-radius-lg,
 * inner blocks follow the "outer − padding" rule.
 *
 * Enter/exit: the panel fades in and rises 16 px (and starts 2% smaller on
 * desktop) instead of the old CSS slide + zoom. Under reduced motion only the
 * opacity changes. The element Radix mounts is unchanged — focus trap,
 * Escape, scroll lock and `data-state` still belong to Radix; motion only
 * drives the child frame. The centring stays CSS: motion never owns
 * translate(-50%).
 */
export const DialogContent = forwardRef<ElementRef<typeof DialogPrimitive.Content>, DialogContentProps>(
  function DialogContent(
    {
      className,
      children,
      title,
      description,
      hideClose = false,
      footer,
      layout = 'sheet-mobile',
      draggable = false,
      open: dialogOpen,
      onOpenChange,
      ...rest
    },
    ref,
  ) {
    const { t } = useI18n()
    const asSheet = layout === 'sheet-mobile'
    const reduced = useReducedMotion()
    const panel = useSheetPanelMotion('bottom', Boolean(reduced))

    /* Drag-to-dismiss: the piece below `md` is a bottom sheet, so it answers the
       down-swipe the way the More menu does. The gesture is attached to the grab
       handle only — the form body keeps its own scrolling. Above `md` the same
       markup is the centred dialog and the handle is hidden, so the handler is
       dead there; useStep already ignores it under reduced motion. */
    const step = useStep({ stepHeight: DRAG_CLOSE_DISTANCE })
    const drag = useRef<{ startY: number; lastY: number; lastAt: number } | null>(null)
    const [dragging, setDragging] = useState(false)
    const canDrag = asSheet && draggable

    useLayoutEffect(() => {
      drag.current = null
      setDragging(false)
      step.settleIn(0)
    }, [dialogOpen, step])

    const applyDrag = useCallback(
      (event: ReactPointerEvent<HTMLDivElement>) => {
        const state = drag.current
        if (!state) return
        state.lastY = event.clientY
        state.lastAt = event.timeStamp
        step.follow(event.clientY - state.startY)
      },
      [step],
    )

    const onHandlePointerDown = useCallback(
      (event: ReactPointerEvent<HTMLDivElement>) => {
        if (!canDrag) return
        drag.current = { startY: event.clientY, lastY: event.clientY, lastAt: event.timeStamp }
        setDragging(true)
        event.currentTarget.setPointerCapture(event.pointerId)
      },
      [canDrag],
    )

    const onHandlePointerUp = useCallback(
      (event: ReactPointerEvent<HTMLDivElement>) => {
        const state = drag.current
        if (!state) return
        event.currentTarget.releasePointerCapture?.(event.pointerId)
        applyDrag(event)
        const distance = Math.max(0, event.clientY - state.startY)
        const elapsed = Math.max(1, event.timeStamp - state.lastAt)
        const velocity = Math.max(0, (event.clientY - state.lastY) / elapsed)
        drag.current = null
        setDragging(false)
        if (distance > DRAG_CLOSE_DISTANCE || velocity > DRAG_CLOSE_VELOCITY) {
          step.open((close) => {
            close()
            onOpenChange?.(false)
          })
        } else {
          step.stepBack()
        }
      },
      [applyDrag, onOpenChange, step],
    )

    /* The hook owns the offset; the frame writes it as a translate once per
       frame, so an idle sheet carries no transform and stays unpromoted. */
    const dragFrame = useRef<HTMLDivElement | null>(null)
    useMotionValueEvent(step.y, 'change', (value) => {
      if (!dragFrame.current) return
      dragFrame.current.style.transform = value === 0 ? '' : `translateY(${value}px)`
    })

    return (
      <DialogPrimitive.Portal>
        <DialogOverlay />
        <DialogPrimitive.Content
          ref={ref}
          data-layout={layout}
          className={cn(
            glassClass({ level: 'lg' }),
            'z-[var(--z-dialog)] text-fg-primary',
            asSheet
              ? [
                  // mobile: bottom sheet with its own scroll area and a grab area
                  'fixed inset-x-0 bottom-0 flex max-h-[92dvh] flex-col rounded-b-none pt-2',
                  'pb-[max(1rem,env(safe-area-inset-bottom))]',
                  // desktop: the centered panel again
                  'md:inset-x-auto md:bottom-auto md:left-1/2 md:top-1/2 md:w-[min(92vw,var(--dialog-w,560px))]',
                  'md:max-h-[calc(100dvh-2rem)] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-b-[var(--glass-radius-lg)] md:pb-6 md:pt-6',
                ]
              : [
                  'fixed left-1/2 top-1/2 w-[min(92vw,var(--dialog-w,560px))]',
                  'max-h-[calc(100dvh-2rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto overflow-x-hidden overscroll-contain',
                ],
            'p-4 sm:p-6',
            className,
          )}
          {...rest}
        >
          {/* The sheet caps its own height, so this frame is the bounded column the
              body scrolls inside: without flex-1/min-h-0 it grows past max-h, the
              panel gets clipped and the scroll area never overflows. */}
          <motion.div
            ref={dragFrame}
            initial={panel.initial}
            animate={panel.animate}
            exit={panel.exit}
            data-sheet-dragging={dragging ? 'true' : undefined}
            className={asSheet ? 'flex min-h-0 flex-1 flex-col' : undefined}
          >
            {asSheet && (
              <>
                {/* The grab area: the only place the sheet follows the finger.
                    The body below it scrolls normally. */}
                <div
                  aria-hidden="true"
                  data-sheet-handle={canDrag ? 'draggable' : 'static'}
                  onPointerDown={onHandlePointerDown}
                  onPointerMove={applyDrag}
                  onPointerUp={onHandlePointerUp}
                  onPointerCancel={onHandlePointerUp}
                  className={cn(
                    'mx-auto mb-3 flex shrink-0 justify-center py-1.5 md:hidden',
                    canDrag && 'touch-none cursor-grab active:cursor-grabbing',
                  )}
                >
                  <span className="h-1 w-9 rounded-pill bg-stroke-strong" />
                </div>
                {/* Scrolls on the sheet and inside the desktop panel alike; the
                    footer below stays out of the scroller so "Add"/"Save" is
                    always reachable. */}
                <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-2 [scrollbar-gutter:stable] md:px-0 md:[scrollbar-gutter:auto]">
                  <DialogBody title={title} description={description}>
                    {children}
                  </DialogBody>
                </div>
              </>
            )}
            {!asSheet && (
              <DialogBody title={title} description={description}>
                {children}
              </DialogBody>
            )}
            {footer && <div className="mt-4 flex shrink-0 items-center justify-end gap-2 md:mt-6">{footer}</div>}
            {!hideClose && (
              <DialogPrimitive.Close asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className={cn('touch-target absolute right-4', asSheet ? 'top-5 md:top-4' : 'top-4')}
                  aria-label={t('common.close')}
                >
                  <X className="size-4" aria-hidden="true" />
                </Button>
              </DialogPrimitive.Close>
            )}
          </motion.div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    )
  },
)

/** Title + description + content. The title keeps clear of the close button. */
function DialogBody({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children: ReactNode
}) {
  return (
    <div className="md:contents">
      <div className="md:contents">
        <DialogPrimitive.Title className="pr-10 text-title font-semibold tracking-snug">
          {title}
        </DialogPrimitive.Title>
        {description ? (
          <DialogPrimitive.Description className="mt-1 text-label text-fg-secondary">
            {description}
          </DialogPrimitive.Description>
        ) : (
          <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
        )}
        <div className="mt-5">{children}</div>
      </div>
    </div>
  )
}
/* ---------------------------------- Sheet -------------------------------- */

export const Sheet = DialogPrimitive.Root
export const SheetTrigger = DialogPrimitive.Trigger
export const SheetClose = DialogPrimitive.Close

export interface SheetContentProps
  extends ComponentPropsWithoutRef<typeof DialogPrimitive.Content>,
    Pick<ComponentPropsWithoutRef<typeof DialogPrimitive.Root>, 'open' | 'onOpenChange'> {
  title: string
  side?: 'left' | 'right' | 'bottom'
  /**
   * Bottom sheet: a grab handle and drag-to-dismiss (downward swipe with either
   * enough distance or enough speed closes it). Menus opt in; filter panels keep
   * plain touch scrolling.
   */
  draggable?: boolean
}

/**
 * Sheet — a glass panel sliding in from an edge. On mobile used for
 * filters (side=left) and the More menu (side=bottom).
 *
 * The finger and the spring live in useStep(): the handle reports the pointer
 * delta, the hook owns the motion value, the threshold (110 px / 0.11 px·ms⁻¹,
 * unchanged) and the settle. Nothing re-renders while the finger moves — the
 * value is written to the element's transform in a motion frame. The panel's
 * own position stays CSS (fixed edges); the mount tween comes from
 * useSheetPanelMotion and runs on the frame inside it.
 */
export const SheetContent = forwardRef<ElementRef<typeof DialogPrimitive.Content>, SheetContentProps>(
  function SheetContent(
    { className, children, title, side = 'left', draggable = false, ...rest },
    ref,
  ) {
    const { t } = useI18n()
    const reduced = useReducedMotion()
    const isBottom = side === 'bottom'
    const canDrag = isBottom && draggable

    const step = useStep({ stepHeight: DRAG_CLOSE_DISTANCE })
    const drag = useRef<{ startY: number; lastY: number; lastAt: number } | null>(null)
    const [dragging, setDragging] = useState(false)
    const { onPointerDown: userPointerDown, onOpenChange, ...contentProps } = rest

    // Reset the offset every time the sheet opens
    useLayoutEffect(() => {
      drag.current = null
      setDragging(false)
      step.settleIn(0)
    }, [rest.open, step])

    /** Follow the finger: only motion values are written here. */
    const apply = useCallback(
      (event: ReactPointerEvent<HTMLDivElement>) => {
        const state = drag.current
        if (!state) return
        state.lastY = event.clientY
        state.lastAt = event.timeStamp
        step.follow(event.clientY - state.startY)
      },
      [step],
    )

    const handlePointerDown = useCallback(
      (event: ReactPointerEvent<HTMLDivElement>) => {
        if (!canDrag) return
        drag.current = { startY: event.clientY, lastY: event.clientY, lastAt: event.timeStamp }
        setDragging(true)
        event.currentTarget.setPointerCapture(event.pointerId)
      },
      [canDrag],
    )

    const handlePointerMove = useCallback(
      (event: ReactPointerEvent<HTMLDivElement>) => {
        if (!drag.current) return
        apply(event)
      },
      [apply],
    )

    /** Settle after release: past the distance, or fast enough downward → close. */
    const handlePointerUp = useCallback(
      (event: ReactPointerEvent<HTMLDivElement>) => {
        const state = drag.current
        if (!state) return
        event.currentTarget.releasePointerCapture?.(event.pointerId)
        apply(event)
        const distance = Math.max(0, event.clientY - state.startY)
        const elapsed = Math.max(1, event.timeStamp - state.lastAt)
        const velocity = Math.max(0, (event.clientY - state.lastY) / elapsed)
        drag.current = null
        setDragging(false)
        if (distance > DRAG_CLOSE_DISTANCE || velocity > DRAG_CLOSE_VELOCITY) {
          step.open((close) => {
            close()
            onOpenChange?.(false)
          })
        } else {
          step.stepBack()
        }
      },
      [apply, onOpenChange, step],
    )

    const sideClass = isBottom
      ? 'inset-x-0 bottom-0 max-h-[82dvh] rounded-b-none border-t pb-[max(1rem,env(safe-area-inset-bottom))] pt-2'
      : side === 'left'
        ? 'left-0 top-0 h-dvh w-[min(86vw,320px)] border-r'
        : 'right-0 top-0 h-dvh w-[min(86vw,360px)] border-l'

    return (
      <DialogPrimitive.Portal>
        <DialogOverlay />
        <DialogPrimitive.Content
          ref={ref}
          onPointerDown={userPointerDown}
          className={cn(
            glassClass(),
            'fixed z-[var(--z-sheet)] overflow-y-auto overscroll-contain p-4 text-fg-primary',
            sideClass,
            className,
          )}
          {...contentProps}
        >
          <SheetFrame
            step={step}
            side={side}
            dragging={dragging}
            reduced={Boolean(reduced)}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          >
            {isBottom && (
              <div
                aria-hidden="true"
                data-sheet-handle={canDrag ? 'draggable' : 'static'}
                className="mb-3 flex touch-none justify-center py-1.5"
              >
                <span className="h-1 w-9 rounded-pill bg-stroke-strong" />
              </div>
            )}
            <div className="mb-4 flex items-center justify-between gap-3">
              <DialogPrimitive.Title className="pr-10 text-headline font-semibold">{title}</DialogPrimitive.Title>
              <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
              <DialogPrimitive.Close asChild>
                <Button variant="ghost" size="icon-sm" className="touch-target" aria-label={t('common.close')}>
                  <X className="size-4" aria-hidden="true" />
                </Button>
              </DialogPrimitive.Close>
            </div>
            {children}
          </SheetFrame>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    )
  },
)

type Step = ReturnType<typeof useStep>

/**
 * The moving frame of a sheet: the mount/settle tween (drawer curve) plus the
 * finger offset the hook writes into its motion value.
 *
 * The value is read once per frame and written as a translate; an idle open
 * sheet has no transform at all, so it does not stay promoted as a layer.
 */
function SheetFrame({
  step,
  side,
  dragging,
  reduced,
  children,
  ...handlers
}: {
  step: Step
  side: 'left' | 'right' | 'bottom'
  dragging: boolean
  reduced: boolean
  children: ReactNode
} & Pick<ComponentPropsWithoutRef<'div'>, 'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel'>) {
  const element = useRef<HTMLDivElement | null>(null)

  useMotionValueEvent(step.y, 'change', (value) => {
    if (!element.current) return
    element.current.style.transform = value === 0 ? '' : `translateY(${value}px)`
  })

  const panel = useSheetPanelMotion(side, reduced)
  return (
    <motion.div
      ref={element}
      {...handlers}
      initial={panel.initial}
      animate={panel.animate}
      exit={panel.exit}
      data-sheet-dragging={dragging ? 'true' : undefined}
    >
      {children}
    </motion.div>
  )
}
