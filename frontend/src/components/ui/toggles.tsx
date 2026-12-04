import {
  forwardRef,
  useId,
  type ComponentPropsWithoutRef,
  type ComponentType,
  type ElementRef,
  type ReactNode,
} from 'react'
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'framer-motion'
import * as SwitchPrimitive from '@radix-ui/react-switch'
import * as CheckboxPrimitive from '@radix-ui/react-checkbox'
import * as SliderPrimitive from '@radix-ui/react-slider'
import * as ToggleGroupPrimitive from '@radix-ui/react-toggle-group'
import { Check, Minus } from 'lucide-react'
import { cn } from '@/__shared__/utils/cn'
import { glassClass } from '@/components/glass/GlassSurface'
import { spring } from '@/__shared__/motion'

/* ------------------------------- Switch ---------------------------------- */

export interface SwitchProps extends ComponentPropsWithoutRef<typeof SwitchPrimitive.Root> {
  /** Label on the right; clicking the text toggles (label → button) */
  label?: ReactNode
}

/**
 * Switch. The thumb slides 12 px (8 px control − 2 × 2 px inset + 4 px thumb)
 * with a short press spring; colours stay CSS. Under reduced motion the thumb
 * jumps: motion renders the target at once, the spring is not attached.
 */
export const Switch = forwardRef<ElementRef<typeof SwitchPrimitive.Root>, SwitchProps>(function Switch(
  { className, label, id, ...rest },
  ref,
) {
  const generatedId = useId()
  const switchId = id ?? generatedId
  const reduced = useReducedMotion()

  const control = (
    <SwitchPrimitive.Root
      ref={ref}
      id={switchId}
      className={cn(
        'touch-target relative inline-flex h-5 w-8 shrink-0 items-center rounded-pill border border-transparent',
        'bg-surface-3 transition-colors duration-fast ease-out',
        'data-[state=checked]:bg-accent',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface-1)]',
        'disabled:cursor-not-allowed disabled:opacity-45',
        className,
      )}
      {...rest}
    >
      <SwitchPrimitive.Thumb asChild>
        <motion.span
          aria-hidden="true"
          className="pointer-events-none block size-4 rounded-pill bg-white shadow-sm"
          animate={{ x: rest.checked ? 12 : 0 }}
          initial={false}
          transition={reduced ? { duration: 0 } : spring.press}
        />
      </SwitchPrimitive.Thumb>
    </SwitchPrimitive.Root>
  )

  if (!label) return control

  return (
    <div className={cn('flex items-start gap-2', className)}>
      {control}
      <label htmlFor={switchId} className="cursor-pointer text-label leading-5 text-fg-secondary">
        {label}
      </label>
    </div>
  )
})

/* ------------------------------ Checkbox --------------------------------- */

export interface CheckboxProps extends ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root> {
  /** Label on the right; clicking the text toggles (label → button) */
  label?: ReactNode
}

export const Checkbox = forwardRef<ElementRef<typeof CheckboxPrimitive.Root>, CheckboxProps>(
  function Checkbox({ className, label, id, ...rest }, ref) {
    const generatedId = useId()
    const checkboxId = id ?? generatedId

    const control = (
      <CheckboxPrimitive.Root
        ref={ref}
        id={checkboxId}
        className={cn(
          'touch-target grid size-[18px] shrink-0 place-items-center rounded-xs border border-stroke-strong bg-surface-2',
          /* Press answers the pointer the way every other control in the app
             does (the Button spring lands at 0.97; an 18 px box needs a touch
             more travel to read). Transform is in the transition list, so the
             scale eases back out instead of snapping. */
          'transition-[background-color,border-color,color,transform] duration-fast ease-out hover:border-accent active:scale-95',
          'data-[state=checked]:border-accent data-[state=checked]:bg-accent data-[state=checked]:text-accent-fg',
          'data-[state=indeterminate]:border-accent data-[state=indeterminate]:bg-accent data-[state=indeterminate]:text-accent-fg',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface-1)]',
          'disabled:cursor-not-allowed disabled:opacity-45',
          className,
        )}
        {...rest}
      >
        <CheckboxPrimitive.Indicator className="grid place-items-center">
          {rest.checked === 'indeterminate' ? (
            <Minus className="size-3" aria-hidden="true" />
          ) : (
            <Check className="size-3" aria-hidden="true" strokeWidth={3} />
          )}
        </CheckboxPrimitive.Indicator>
      </CheckboxPrimitive.Root>
    )

    if (!label) return control

    return (
      <div className={cn('flex items-start gap-2', className)}>
        {control}
        <label htmlFor={checkboxId} className="cursor-pointer text-label leading-[18px] text-fg-secondary">
          {label}
        </label>
      </div>
    )
  },
)

/* -------------------------------- Slider --------------------------------- */

export interface SliderProps
  extends Omit<ComponentPropsWithoutRef<typeof SliderPrimitive.Root>, 'value' | 'onValueChange'> {
  value: number[]
  onValueChange?: (value: number[]) => void
  /** Show values above the slider thumbs */
  showValues?: boolean
}

export const Slider = forwardRef<ElementRef<typeof SliderPrimitive.Root>, SliderProps>(
  function Slider({ className, value, onValueChange, showValues = false, ...rest }, ref) {
    return (
      <SliderPrimitive.Root
        ref={ref}
        value={value}
        onValueChange={onValueChange}
        className={cn('relative flex w-full touch-none select-none items-center py-2', className)}
        {...rest}
      >
        <SliderPrimitive.Track className="relative h-1 w-full grow overflow-hidden rounded-pill bg-surface-3">
          <SliderPrimitive.Range className="absolute h-full bg-accent" />
        </SliderPrimitive.Track>
        {value.map((_, index) => (
          <SliderPrimitive.Thumb
            key={index}
            aria-label={rest['aria-label'] ?? `Value ${index + 1}`}
            className={cn(
              'group relative block size-5 rounded-pill border-2 border-accent bg-white shadow-sm',
              // hover lift stays CSS: Tailwind applies hover only for (hover: hover) and (pointer: fine)
              'transition-transform duration-fast ease-out hover:scale-105 active:scale-95',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)] focus-visible:ring-offset-2',
              'motion-reduce:transition-none motion-reduce:hover:scale-100',
            )}
          >
            {showValues && (
              <span className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 rounded-xs bg-fg-primary px-1.5 py-0.5 text-caption text-bg-base opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                {value[index]}
              </span>
            )}
          </SliderPrimitive.Thumb>
        ))}
      </SliderPrimitive.Root>
    )
  },
)

/* --------------------------- Segmented control --------------------------- */

export interface SegmentedControlItem {
  value: string
  /** Text label; serves as the accessible name even in icon-only mode */
  label: string
  /** Optional icon to the left of the label (in iconOnly — instead of it) */
  icon?: ComponentType<{ className?: string }>
  disabled?: boolean
}

export interface SegmentedControlProps {
  items: SegmentedControlItem[]
  value?: string
  onValueChange?: (value: string) => void
  'aria-label'?: string
  className?: string
  /**
   * Show icons only. The text label stays available via the segment's
   * aria-label — so the control fits a narrow row and isn't clipped
   * down to nameless pictograms.
   */
  iconOnly?: boolean
}

/**
 * Segmented control on glass.
 *
 * One pill is shared between segments (`layoutId`) and springs to the new
 * one; the segment no longer paints its own background, so switching tabs
 * reads as one object moving instead of two states swapping.
 *
 * The pill is a child of an `AnimatePresence` inside the active item. That is
 * the configuration motion documents for this exact case ("Shared layout
 * animations — AnimatePresence"): every instance is attached when it measures
 * and detached when it unmounts, and the next one takes over from it. A pill
 * that is simply not rendered has no unmount of its own, the node stays in the
 * shared stack with a stale box, and the next mount then projects from it —
 * the "pill flies in from nowhere on page load" bug.
 *
 * The pill carries no `layout`: projecting the border radius is enough for
 * this shape, and it keeps the pill from fighting the label's own layout.
 * Reduced motion uses a zero-duration transition, so the pill is already in
 * place on the first frame.
 *
 * Radix owns `data-state`, the group's role and the per-item aria-label; the
 * pill is decorative (aria-hidden).
 */
export function SegmentedControl({ items, className, iconOnly = false, ...rest }: SegmentedControlProps) {
  const reduced = useReducedMotion()
  /**
   * A pill id per instance. Several segmented controls can be on one page
   * (analytics, dialogs, settings), and motion resolves a layoutId globally:
   * with one shared id every instance projects onto the one pill of the first
   * active segment, so all of them collapse into a single box. Scoping the id
   * to the control keeps each pill moving only among its own segments (the
   * LayoutGroup below does the same for the projection scope).
   */
  const pillId = `segmented-pill-${useId()}`
  return (
    <LayoutGroup id={`segmented-${pillId}`}>
      <ToggleGroupPrimitive.Root
        type="single"
        className={cn(
          glassClass({ level: 'sm' }),
          'relative inline-flex items-center gap-1 rounded-pill p-1',
          className,
        )}
        {...rest}
      >
        {items.map((item) => {
          const Icon = item.icon
          const active = rest.value === item.value
          return (
            <ToggleGroupPrimitive.Item
              key={item.value}
              value={item.value}
              disabled={item.disabled}
              // In iconOnly the text is hidden, so the accessible name is set explicitly.
              aria-label={iconOnly ? item.label : undefined}
              title={iconOnly ? item.label : undefined}
              className={cn(
                'relative z-10 inline-flex items-center justify-center gap-1.5 rounded-pill text-label font-medium text-fg-secondary',
                iconOnly ? 'touch-target size-8 p-0' : 'px-3 py-1',
                'transition-colors duration-fast ease-out',
                'hover:text-fg-primary',
                'active:scale-[.98]',
                'data-[state=on]:text-fg-primary',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]',
                'disabled:cursor-not-allowed disabled:opacity-45',
                'motion-reduce:active:scale-100',
              )}
            >
              <AnimatePresence initial={false}>
                {active && (
                  <motion.span
                    aria-hidden="true"
                    layoutId={pillId}
                    className="absolute inset-0 -z-10 rounded-pill bg-surface-1 shadow-sm"
                    transition={reduced ? { duration: 0 } : spring.layout}
                  />
                )}
              </AnimatePresence>
              {Icon && <Icon className="size-4 shrink-0" />}
              {!iconOnly && <span>{item.label}</span>}
            </ToggleGroupPrimitive.Item>
          )
        })}
      </ToggleGroupPrimitive.Root>
    </LayoutGroup>
  )
}
