import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

/**
 * The typography scale is ours: text-label, text-caption, text-title and friends
 * are font sizes, not colours. tailwind-merge treats every "text-*" as one group,
 * so a size class placed after a colour class silently dropped the colour: the
 * primary buttons lost text-accent-fg and their label fell back to the inherited
 * dark text colour in the light theme. Naming the tokens as font sizes keeps the
 * two groups independent.
 */
const merge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [
        {
          text: [
            'display',
            'title',
            'headline',
            'body',
            'label',
            'caption',
            'metric',
            'metric-sm',
            'metric-xl',
            'overline',
          ],
        },
      ],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return merge(clsx(inputs))
}
