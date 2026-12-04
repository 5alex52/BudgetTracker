/**
 * Motion — the shared animation layer.
 *
 * `tokens` is the only JS home of durations, easings, springs and cascade
 * limits (mirror of styles/theme.css §5). `use-motion-safe` reads the
 * prefers-reduced-motion preference. Primitives live in components/motion.
 */
export * from './tokens'
export * from './use-motion-safe'
