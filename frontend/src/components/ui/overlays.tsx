import type { ComponentPropsWithoutRef, ElementRef, ReactNode } from 'react'
import { forwardRef } from 'react'
import { motion, type MotionProps } from 'framer-motion'
import * as SelectPrimitive from '@radix-ui/react-select'
import * as PopoverPrimitive from '@radix-ui/react-popover'
import * as TooltipPrimitive from '@radix-ui/react-tooltip'
import * as DropdownPrimitive from '@radix-ui/react-dropdown-menu'
import { Check, ChevronDown, ChevronRight } from 'lucide-react'
import { cn } from '@/__shared__/utils/cn'
import { glassClass } from '@/components/glass/GlassSurface'
import { usePanelMotion } from '@/components/motion/panel'

/**
 * Glass overlays. Rule: no glass inside glass,
 * so menu items use surface-2/3 rather than backdrop-filter.
 *
 * Enter/exit of every panel goes through usePanelMotion(): a fade plus a 4%
 * scale out of the transform origin Radix computes — the
 * `origin-[var(--radix-*-content-transform-origin)]` class stays on the
 * element, so Radix keeps its variable and its collision maths. Escape hatch:
 * a caller that passes its own `initial`/`animate`/`exit` (or `asChild`) keeps
 * full control; then the house animation is not applied.
 *
 * Never animated here: backdrop-filter and box-shadow, both repaint the glass.
 */

const glassContent = cn(
  glassClass({ level: 'sm' }),
  'z-[var(--z-popover)] max-w-[calc(100vw-1.5rem)] overflow-hidden p-1 text-fg-primary',
)

const itemBase =
  'relative flex cursor-default select-none items-center gap-2 rounded-xs px-2 py-1.5 text-label outline-none ' +
  'transition-[background-color,transform] duration-fast ease-out ' +
  'data-[highlighted]:bg-surface-2 data-[highlighted]:text-fg-primary ' +
  // same press feedback as buttons; on touch "highlighted" stays latched after the tap
  'data-[highlighted]:active:scale-[.98] ' +
  'data-[disabled]:pointer-events-none data-[disabled]:opacity-45'

/* ------------------------------ Panel motion ------------------------------ */

/** The motion keys a panel builder reads — nothing else from the panel's props. */
type PanelMotionInput = Pick<MotionProps, 'initial' | 'animate' | 'exit' | 'transition' | 'variants'>

function Panel({
  panel,
  house,
  children,
}: {
  /** The full prop bag Radix gives the content: read-only here. */
  panel: { asChild?: boolean } & PanelMotionInput
  house: MotionProps
  children: ReactNode
}) {
  if (panel.asChild) return <>{children}</>
  // A caller that brings its own motion props keeps them; otherwise the house enter/exit applies.
  const own =
    panel.initial || panel.animate || panel.exit
      ? { initial: panel.initial, animate: panel.animate, exit: panel.exit, transition: panel.transition, variants: panel.variants }
      : house
  return <motion.div {...own}>{children}</motion.div>
}

/* -------------------------------- Select --------------------------------- */

export const Select = SelectPrimitive.Root
export const SelectGroup = SelectPrimitive.Group
export const SelectValue = SelectPrimitive.Value

export const SelectTrigger = forwardRef<
  ElementRef<typeof SelectPrimitive.Trigger>,
  ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger>
>(function SelectTrigger({ className, children, ...rest }, ref) {
  return (
    <SelectPrimitive.Trigger
      ref={ref}
      className={cn(
        'flex h-[var(--control-h-md)] w-full items-center justify-between gap-2 rounded-sm',
        'border border-stroke-control bg-surface-2 px-3 text-body text-fg-primary',
        'transition-colors duration-fast ease-out hover:bg-surface-3/60',
        'data-[placeholder]:text-fg-tertiary',
        'focus-visible:outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]',
        'disabled:cursor-not-allowed disabled:opacity-45',
        className,
      )}
      {...rest}
    >
      {children}
      <SelectPrimitive.Icon asChild>
        <ChevronDown className="size-4 shrink-0 text-fg-tertiary" aria-hidden="true" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  )
})

export const SelectContent = forwardRef<
  ElementRef<typeof SelectPrimitive.Content>,
  ComponentPropsWithoutRef<typeof SelectPrimitive.Content>
>(function SelectContent({ className, children, position = 'popper', ...rest }, ref) {
  const house = usePanelMotion()
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        ref={ref}
        position={position}
        sideOffset={6}
        asChild={rest.asChild}
        className={cn(
          glassContent,
          // grows out of the trigger, not out of its own center
          'origin-[var(--radix-select-content-transform-origin)]',
          'min-w-[var(--radix-select-trigger-width)]',
          className,
        )}
        {...rest}
      >
        <Panel panel={rest} house={house}>
          <SelectPrimitive.Viewport className="max-h-72 overflow-y-auto">{children}</SelectPrimitive.Viewport>
        </Panel>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  )
})

export const SelectItem = forwardRef<
  ElementRef<typeof SelectPrimitive.Item>,
  ComponentPropsWithoutRef<typeof SelectPrimitive.Item>
>(function SelectItem({ className, children, ...rest }, ref) {
  return (
    <SelectPrimitive.Item ref={ref} className={cn(itemBase, 'pr-7', className)} {...rest}>
      <SelectPrimitive.ItemIndicator className="absolute right-2">
        <Check className="size-3.5" aria-hidden="true" />
      </SelectPrimitive.ItemIndicator>
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
    </SelectPrimitive.Item>
  )
})

export const SelectLabel = forwardRef<
  ElementRef<typeof SelectPrimitive.Label>,
  ComponentPropsWithoutRef<typeof SelectPrimitive.Label>
>(function SelectLabel({ className, ...rest }, ref) {
  return (
    <SelectPrimitive.Label
      ref={ref}
      className={cn('px-2 py-1.5 text-overline uppercase text-fg-tertiary', className)}
      {...rest}
    />
  )
})

/** Ready-made "compact" select for the filter panel: icon + value + chevron. */
export interface FilterSelectOption {
  value: string
  label: string
  /** Nested level: subcategories are shown with an indent and a color dot */
  indent?: boolean
  dotColor?: string
}

export interface FilterSelectProps {
  icon?: ReactNode
  value: string
  options: FilterSelectOption[]
  /** Grouped list: the group header is the parent category */
  groups?: Array<{ label: string; options: FilterSelectOption[] }>
  /** Not called while the select is disabled (``disabled``) */
  onValueChange?: (value: string) => void
  ariaLabel: string
  className?: string
  /** Disabled select: the value is visible but can't be changed */
  disabled?: boolean
  /**
   * What to show in the closed trigger. By default Radix inserts the selected
   * option's text; if the option label is longer than the code, set a custom value
   * (e.g. the currency code only) so it isn't clipped in the narrow trigger.
   */
  renderValue?: ReactNode
}

export function FilterSelect({
  icon,
  value,
  options,
  groups,
  onValueChange,
  ariaLabel,
  className,
  renderValue,
  disabled = false,
}: FilterSelectProps) {
  const renderOption = (option: FilterSelectOption) => (
    <SelectItem key={option.value} value={option.value}>
      <span className={cn('flex items-center gap-1.5', option.indent && 'pl-3')}>
        {option.dotColor && (
          <span className="size-1.5 rounded-pill" style={{ backgroundColor: option.dotColor }} aria-hidden="true" />
        )}
        {option.label}
      </span>
    </SelectItem>
  )

  return (
    <Select value={value} onValueChange={onValueChange} disabled={disabled}>
      <SelectTrigger
        aria-label={ariaLabel}
        className={cn('h-[34px] text-label', disabled && 'cursor-not-allowed opacity-60', className)}
      >
        <span className="flex min-w-0 items-center gap-2">
          {icon && <span className="text-fg-tertiary">{icon}</span>}
          <SelectValue>{renderValue}</SelectValue>
        </span>
      </SelectTrigger>
      <SelectContent>
        {groups
          ? groups.map((group) => (
              <SelectGroup key={group.label}>
                <SelectLabel>{group.label}</SelectLabel>
                {group.options.map(renderOption)}
              </SelectGroup>
            ))
          : options.map(renderOption)}
      </SelectContent>
    </Select>
  )
}

/* ------------------------------- Popover --------------------------------- */

export const Popover = PopoverPrimitive.Root
export const PopoverTrigger = PopoverPrimitive.Trigger
export const PopoverAnchor = PopoverPrimitive.Anchor

export const PopoverContent = forwardRef<
  ElementRef<typeof PopoverPrimitive.Content>,
  ComponentPropsWithoutRef<typeof PopoverPrimitive.Content>
>(function PopoverContent({ className, align = 'center', sideOffset = 8, ...rest }, ref) {
  const house = usePanelMotion()
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        ref={ref}
        align={align}
        sideOffset={sideOffset}
        collisionPadding={12}
        asChild={rest.asChild}
        className={cn(glassContent, 'origin-[var(--radix-popover-content-transform-origin)] w-72 p-3', className)}
        {...rest}
      >
        <Panel panel={rest} house={house}>
          {rest.children}
        </Panel>
      </PopoverPrimitive.Content>
    </PopoverPrimitive.Portal>
  )
})

/* ------------------------------- Tooltip --------------------------------- */

export const TooltipProvider = TooltipPrimitive.Provider
export const Tooltip = TooltipPrimitive.Root
export const TooltipTrigger = TooltipPrimitive.Trigger

export const TooltipContent = forwardRef<
  ElementRef<typeof TooltipPrimitive.Content>,
  ComponentPropsWithoutRef<typeof TooltipPrimitive.Content>
>(function TooltipContent({ className, sideOffset = 6, ...rest }, ref) {
  const house = usePanelMotion()
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        ref={ref}
        sideOffset={sideOffset}
        asChild={rest.asChild}
        className={cn(
          glassClass({ level: 'sm' }),
          'z-[var(--z-popover)] max-w-64 rounded-xs px-2 py-1 text-caption text-fg-primary',
          'origin-[var(--radix-tooltip-content-transform-origin)]',
          className,
        )}
        {...rest}
      >
        <Panel panel={rest} house={house}>
          {rest.children}
        </Panel>
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  )
})

/* ----------------------------- DropdownMenu ------------------------------ */

export const DropdownMenu = DropdownPrimitive.Root
export const DropdownMenuTrigger = DropdownPrimitive.Trigger
export const DropdownMenuGroup = DropdownPrimitive.Group

export const DropdownMenuContent = forwardRef<
  ElementRef<typeof DropdownPrimitive.Content>,
  ComponentPropsWithoutRef<typeof DropdownPrimitive.Content>
>(function DropdownMenuContent({ className, align = 'end', sideOffset = 8, ...rest }, ref) {
  const house = usePanelMotion()
  return (
    <DropdownPrimitive.Portal>
      <DropdownPrimitive.Content
        ref={ref}
        align={align}
        sideOffset={sideOffset}
        collisionPadding={12}
        asChild={rest.asChild}
        className={cn(
          glassContent,
          'origin-[var(--radix-dropdown-menu-content-transform-origin)] min-w-52',
          className,
        )}
        {...rest}
      >
        <Panel panel={rest} house={house}>
          {rest.children}
        </Panel>
      </DropdownPrimitive.Content>
    </DropdownPrimitive.Portal>
  )
})

export const DropdownMenuItem = forwardRef<
  ElementRef<typeof DropdownPrimitive.Item>,
  ComponentPropsWithoutRef<typeof DropdownPrimitive.Item>
>(function DropdownMenuItem({ className, ...rest }, ref) {
  return <DropdownPrimitive.Item ref={ref} className={cn(itemBase, className)} {...rest} />
})

export const DropdownMenuCheckboxItem = DropdownPrimitive.CheckboxItem
export const DropdownMenuRadioItem = DropdownPrimitive.RadioItem

export const DropdownMenuSeparator = forwardRef<
  ElementRef<typeof DropdownPrimitive.Separator>,
  ComponentPropsWithoutRef<typeof DropdownPrimitive.Separator>
>(function DropdownMenuSeparator({ className, ...rest }, ref) {
  return (
    <DropdownPrimitive.Separator ref={ref} className={cn('my-1 h-px bg-stroke-subtle', className)} {...rest} />
  )
})

export const DropdownMenuLabel = forwardRef<
  ElementRef<typeof DropdownPrimitive.Label>,
  ComponentPropsWithoutRef<typeof DropdownPrimitive.Label>
>(function DropdownMenuLabel({ className, ...rest }, ref) {
  return (
    <DropdownPrimitive.Label
      ref={ref}
      className={cn('px-2 py-1.5 text-overline uppercase text-fg-tertiary', className)}
      {...rest}
    />
  )
})

export function DropdownChevron() {
  return <ChevronRight className="ml-auto size-3.5 text-fg-tertiary" aria-hidden="true" />
}
