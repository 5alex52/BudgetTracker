import { forwardRef, type ComponentPropsWithoutRef } from 'react'
import type { HTMLMotionProps } from 'framer-motion'
import { cva, type VariantProps } from 'class-variance-authority'
import { Loader2 } from 'lucide-react'
import { cn } from '@/__shared__/utils/cn'
import { glassClass } from '@/components/glass/GlassSurface'
import { Pressable } from '@/components/motion'

const buttonVariants = cva(
  [
    'inline-flex select-none items-center justify-center gap-2 whitespace-nowrap',
    'font-medium transition-[background-color,box-shadow,color] duration-fast ease-out',
    // press feedback (scale .97) comes from <Pressable>; it disappears under reduced motion
    'disabled:pointer-events-none disabled:opacity-45',
  ],
  {
    variants: {
      variant: {
        // btn-primary-gloss: inner top highlight + faint top-down gradient (globals.css)
        primary: 'btn-primary-gloss bg-accent-fill text-accent-fg hover:bg-accent-fill-hover',
        glass: `${glassClass({ level: 'sm' })} text-fg-primary hover:brightness-[1.04]`,
        subtle: 'bg-surface-2 text-fg-primary hover:bg-surface-3',
        ghost: 'text-fg-secondary hover:bg-surface-2 hover:text-fg-primary',
        danger: 'bg-negative-soft text-negative hover:brightness-[0.97]',
        link: 'text-accent underline-offset-4 hover:underline px-0',
      },
      size: {
        sm: 'h-[var(--control-h-sm)] px-3 text-label rounded-md',
        md: 'h-[var(--control-h-md)] px-4 text-body rounded-md',
        lg: 'h-[var(--control-h-lg)] px-5 text-body rounded-md',
        // icon buttons keep their size but get a 44×44 touch area on coarse pointers
        icon: 'touch-target h-[var(--control-h-md)] w-[var(--control-h-md)] rounded-md',
        'icon-sm': 'touch-target h-[var(--control-h-sm)] w-[var(--control-h-sm)] rounded-sm',
      },
      pill: { true: 'rounded-pill', false: '' },
      block: { true: 'w-full', false: '' },
    },
    defaultVariants: { variant: 'primary', size: 'md', pill: false, block: false },
  },
)

/**
 * The public prop surface: the DOM props of the rendered <button> (inferred, as
 * before) plus the variants. Motion's own callbacks (onDrag, onAnimationStart)
 * stay out of it, so no consumer sees a changed signature.
 */
export interface ButtonProps
  extends ComponentPropsWithoutRef<'button'>,
    VariantProps<typeof buttonVariants> {
  /** Shows a spinner and blocks repeated presses */
  loading?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant, size, pill, block, loading = false, disabled, children, ...rest },
  ref,
) {
  return (
    <Pressable
      ref={ref}
      type={rest.type ?? 'button'}
      className={cn(buttonVariants({ variant, size, pill, block }), className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      /* Only DOM props flow through: this component accepts none of motion's own
         callbacks (onDrag, onAnimationStart), so the cast cannot hide one. */
      {...(rest as HTMLMotionProps<'button'>)}
    >
      {loading && (
        <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
      )}
      {children}
    </Pressable>
  )
})

export { buttonVariants }
