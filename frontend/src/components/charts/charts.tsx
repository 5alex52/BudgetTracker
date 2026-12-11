import { arc as d3Arc, area as d3Area, curveMonotoneX, line as d3Line } from 'd3-shape'
import { scaleLinear } from 'd3-scale'
import {
  memo,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { animate, motion, motionValue, useInView, useReducedMotion } from 'framer-motion'
import { cn } from '@/__shared__/utils/cn'
import { useI18n } from '@/i18n'
import {
  EASE_DRAW,
  EASE_OUT,
  MAX_STAGGER_ITEMS,
  RISE,
  STAGGER_CHILDREN,
  drawTransition,
  durations,
  spring,
} from '@/__shared__/motion'

/* =============================================================================
   Charts on a plain svg layer.
   =============================================================================

   d3 computes the geometry (scales, the monotone line, the donut arcs),
   framer-motion moves it, and React owns nothing that ticks. That is the point
   of the rewrite: the recharts layer re-rendered its whole tree on every step
   of the pointer and could not be animated from outside without its geometry
   coming out empty (d="") — here the path data is a plain string computed from
   the numbers, so there is nothing in between to lose it.

   What the pages pass is unchanged: points / series / segments under the same
   names, so not a single call site moved.

   Layout: the box is measured (ResizeObserver) and the svg is drawn at that
   width in real pixels — the axes stay crisp and the hover maths is pixel
   maths, not maths in a scaled viewBox. The tooltip is an absolutely
   positioned glass card.

   Accessibility: every chart is a <figure role="img" aria-label=…>, and the
   svg inside it is role="presentation" on purpose. The picture is one image,
   named once, by the figure; the marks in it (paths, rects, arcs, the axis
   ticks) are shapes of that image, not separate things to tab to or to
   announce. Leaving it without a role would let a screen reader walk hundreds
   of unnamed <rect>s inside the one image — the aria-label is the text, the
   svg is its rendering. So role="presentation" is inherited from the figure
   role, not a missing role; it is written out on each <svg> so the intent is
   visible at the call site.

   Motion, every value from @/__shared__/motion:
     first appearance in the viewport — the line draws itself by dash offset
     over pathLength 1, the area fades in and rises by RISE on the same clock,
     bars grow from the baseline STAGGER_CHILDREN apart (capped at
     MAX_STAGGER_ITEMS), donut arcs sweep with the same stagger;
     a data change — the geometry flows to the new numbers, nothing is drawn
     from zero again;
     hover — the guide line, the active dot (spring, no bounce), the lit column
     on bars, the pushed-out segment on the donut, the tooltip card;
     prefers-reduced-motion — no movement at all: the data is final in the first
     frame and only opacity changes.
   ============================================================================= */

export interface SeriesPoint {
  label: string
  value: number
}

/**
 * Chart point: label is required, the rest are numeric series fields (single
 * mode uses value). null means "no data": the line breaks there instead of
 * dropping to zero.
 */
export type ChartPoint = { label: string } & Record<string, string | number | null>
/**
 * One line of the line chart. colour, dash and area are optional: without them
 * the line takes the palette colour of its position and draws solid, which is
 * what most multi-line charts want. A comparison line (the previous period)
 * sets a colour and a dash; the primary line of a chart with an area fill sets
 * area. The fill always takes the chart's color prop.
 */
export type ChartSeries = {
  key: string
  name: string
  color?: string
  dash?: string
  area?: boolean
  /** Stroke width in px, 2 by default: a secondary comparison line may sit thinner. */
  width?: number
}

/** Income / expense bars by period — as on the dashboard and in analytics. */
export interface CashflowPoint {
  label: string
  income: number
  expense: number
}

/* --------------------------------- geometry -------------------------------- */

/** Plot padding: the value labels need their gutter, the dates hang below. */
const PAD = { top: 6, right: 8, bottom: 20, left: 46 } as const
/** The 3–4 gridlines the value axis draws. */
const TICKS = 4
/** A data change flows over this: --dur-slow × 1.5, as the earlier chart pass had it. */
const MORPH = durations.slow * 1.5
/** First appearance: bars and arcs grow on the shared draw clock, not their
 *  own: one token for every chart stroke and every bar, so a bar and the line
 *  beside it land together. */
const GROW = drawTransition.duration
/** What the hover card needs, so it can flip to the other side of the pointer. */
const TOOLTIP_WIDTH = 168
/**
 * Room the hover card is assumed to take before it has been measured, so the
 * clamp can start at a top that keeps the card inside the frame instead of
 * landing it on the pointer and sliding up a frame later. The real height is
 * measured on mount and depends on the title and the number of rows.
 */
const TOOLTIP_FALLBACK_HEIGHT = 96
/** The least room one X label needs before its neighbours are dropped. */
const LABEL_ROOM = 44
/** A column of the bar charts is never drawn thinner than this, in px. */
const MIN_BAR = 3
/** The hover dot of the line chart: drawn at this radius, scaled in on hover. */
const DOT_R = 3.5

/** One line of the line chart. */
interface LineSeries {
  key: string
  name: string
  color: string
  dash?: string
  width: number
  fill: string
  area: boolean
}

/** The numbers the value axis is built from. */
function collectValues(points: Array<Record<string, unknown>>, keys: string[]): number[] {
  const values: number[] = []
  for (const point of points) {
    for (const key of keys) {
      const value = point[key]
      if (typeof value === 'number' && Number.isFinite(value)) values.push(value)
    }
  }
  return values
}

/** Tick values of the value axis, at a round step so the labels read as money. */
function niceTicks(lo: number, hi: number, count: number): number[] {
  const raw = (hi - lo) / Math.max(count - 1, 1)
  if (!Number.isFinite(raw) || raw <= 0) return [lo, hi]
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const norm = raw / magnitude
  const step = (norm >= 5 ? 5 : norm >= 2 ? 2 : 1) * magnitude
  const ticks: number[] = []
  for (let value = Math.ceil(lo / step) * step; value <= hi + step * 1e-9; value += step) {
    ticks.push(Number(value.toFixed(10)))
  }
  return ticks
}

/**
 * The value domain. Zero stays in it — a balance line keeps its own level
 * instead of being stretched to fill the box — with a little air above the top.
 *
 * A domain that would collapse is opened around its value instead: that is the
 * one case where the data has no range at all (every point equal), and an axis
 * divided by a zero range is what emptied the ticks in the motion pass.
 */
function valueDomain(values: number[]): [number, number] {
  let hi = 0
  let lo = 0
  for (const value of values) {
    if (value > hi) hi = value
    if (value < lo) lo = value
  }
  const span = hi - lo
  if (span <= 0) {
    const pad = hi !== 0 ? Math.abs(hi) * 0.25 : 1
    return [hi - pad, hi + pad]
  }
  return [lo, hi + span * 0.08]
}

/** Pixel positions of the points along the plot. */
function pointXs(count: number, left: number, plotWidth: number): number[] {
  if (count <= 0) return []
  if (count === 1) return [left + plotWidth / 2]
  const step = plotWidth / (count - 1)
  return Array.from({ length: count }, (_, index) => left + index * step)
}

/** A point that has a number to draw: null breaks the path there. */
type Maybe = number | null

const isNumber = (value: Maybe): value is number => value !== null && Number.isFinite(value)

/** The svg path of one line, with a break wherever the data is missing. */
function linePath(xs: number[], ys: Maybe[]): string {
  return (
    d3Line<Maybe>()
      .defined(isNumber)
      .curve(curveMonotoneX)
      .x((_, index) => xs[index] ?? 0)
      .y((value) => value as number)(ys) ?? ''
  )
}

/** The area under the line down to the baseline, for the fade. */
function areaPath(xs: number[], ys: Maybe[], baseline: number): string {
  return (
    d3Area<Maybe>()
      .defined(isNumber)
      .curve(curveMonotoneX)
      .x((_, index) => xs[index] ?? 0)
      .y0(baseline)
      .y1((value) => value as number)(ys) ?? ''
  )
}

/** Numbers as the axis and the tooltip write them: 1,5k / 2M. */
function useCompactNumber() {
  const { number } = useI18n()
  return useMemo(
    () => (value: number) => {
      const abs = Math.abs(value)
      if (abs >= 1_000_000) return number(Math.round(value / 100_000) / 10) + 'M'
      if (abs >= 10_000) return number(Math.round(value / 1000)) + 'k'
      if (abs >= 1000) return number(Math.round(value / 100) / 10) + 'k'
      return number(value)
    },
    [number],
  )
}

/**
 * The measured width of the chart box. The svg is drawn at that width, so the
 * geometry is in real pixels and the labels stay crisp at any zoom.
 */
function useChartWidth() {
  const node = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(0)

  useLayoutEffect(() => {
    const element = node.current
    if (!element) return
    const measure = () => setWidth(element.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return { ref: node, width }
}

/**
 * The draw-in clock of one chart layer.
 *
 *  'idle'     the chart is still below the fold — nothing has been drawn yet;
 *  'drawing'  the first appearance is playing;
 *  'ready'    the layer is on screen: a data change now flows instead of redrawing.
 *
 * Reduced motion skips the clock: the layer is ready from the first frame.
 */
function useEntrance(target: HTMLElement | null, reduced: boolean) {
  const inView = useInView({ current: target }, { once: true, amount: 0.15 })
  const [phase, setPhase] = useState<'idle' | 'drawing' | 'ready'>(reduced ? 'ready' : 'idle')

  useEffect(() => {
    if (reduced) {
      setPhase('ready')
      return
    }
    if (!inView || phase !== 'idle') return
    setPhase('drawing')
    /* The clock is the draw-in plus one fade: past it the layer is settled. */
    const timer = window.setTimeout(
      () => setPhase('ready'),
      (drawTransition.duration + durations.fast + MAX_STAGGER_ITEMS * STAGGER_CHILDREN) * 1000,
    )
    return () => window.clearTimeout(timer)
  }, [inView, phase, reduced])

  return phase
}
/* ---------------------------------- axis ----------------------------------- */

/**
 * The value axis: a dashed gridline per tick across the plot and the label in
 * the gutter. One group, one data attribute, so the whole axis can be found
 * and read from the DOM.
 */
function ValueAxis({
  ticks,
  gutter,
  plotLeft,
  plotRight,
  at,
  format,
}: {
  ticks: number[]
  gutter: number
  plotLeft: number
  plotRight: number
  at: (value: number) => number
  format: (value: number) => string
}) {
  return (
    <g data-axis="y" aria-hidden="true">
      {ticks.map((tick) => (
        <g key={tick}>
          <line
            x1={plotLeft}
            x2={plotRight}
            y1={at(tick)}
            y2={at(tick)}
            stroke="var(--border-subtle)"
            strokeDasharray="3 6"
          />
          <text
            x={gutter}
            y={at(tick)}
            dy="0.32em"
            textAnchor="end"
            fill="var(--text-secondary)"
            fontSize={11}
            className="tabular-nums"
          >
            {format(tick)}
          </text>
        </g>
      ))}
    </g>
  )
}

/**
 * The period axis. Labels thin out by the room each one needs: sixty days on a
 * narrow card keep every fourth date instead of turning into a wall of text.
 */
function PeriodAxis({ labels, xs, y, plotWidth }: { labels: string[]; xs: number[]; y: number; plotWidth: number }) {
  if (!labels.length) return null
  const step = Math.max(1, Math.ceil(LABEL_ROOM / Math.max(plotWidth / labels.length, 1)))
  const last = labels.length - 1

  /* Neighbours that would touch are dropped even when the step allows them:
     two dates sharing an edge ("5 сент.1 окт.") read as one wrong date. A first
     or last label that crowds its neighbour is what goes — the row stays short. */
  const widest = labels.reduce((max, label) => Math.max(max, String(label).length), 0) * 6.2
  const kept = labels.map((_, index) => index === 0 || index === last || index % step === 0)
  for (let index = 0; index < labels.length; index += 1) {
    if (!kept[index]) continue
    for (let after = index + 1; after < labels.length; after += 1) {
      if (!kept[after]) continue
      /* The last label is anchored to its end, so it needs its whole width
         clear of the label before it, not just half of one. */
      const needed = after === last ? widest * 1.5 : widest
      if (xs[after] - xs[index] < needed) kept[after] = false
    }
  }

  return (
    <g data-axis="x" aria-hidden="true">
      {labels.map((label, index) => {
        if (!kept[index]) return null
        return (
          <text
            key={index}
            x={xs[index]}
            y={y}
            dy="1.3em"
            textAnchor={index === 0 ? 'start' : index === last ? 'end' : 'middle'}
            fill="var(--text-tertiary)"
            fontSize={11}
          >
            {label}
          </text>
        )
      })}
    </g>
  )
}

/* --------------------------------- tooltip --------------------------------- */

interface TooltipRow {
  name?: string
  value: string
  color: string
}

/**
 * The hover card. It is placed beside the pointer once per hovered column (not
 * per pixel of travel), and the fade is the only thing that animates it: a card
 * that slides after the cursor is unreadable.
 */
function TooltipCard({
  x,
  y,
  width,
  height,
  viewStart = 0,
  viewSize,
  title,
  rows,
}: {
  /** Where the anchor sits in the card's own coordinate space. */
  x: number
  y: number
  width: number
  height: number
  /**
   * The part of that space the reader can actually see, in the same units.
   * A chart that scrolls sideways lays its card out in row coordinates while
   * only `viewSize` pixels of the row are on screen at `viewStart`, so the
   * card is placed against that window instead of against the row; a chart
   * that does not scroll leaves both at their defaults, which is the whole
   * width starting at zero — the behaviour it always had.
   */
  viewStart?: number
  viewSize?: number
  title: string
  rows: TooltipRow[]
}) {
  const visible = viewSize ?? width
  const visibleRight = viewStart + visible

  /* Beside the pointer first; when that would hang past the window, on the
     other side of it; and if neither fits, pushed in to the nearer edge. */
  const wanted = x + 12 + TOOLTIP_WIDTH > visibleRight ? x - TOOLTIP_WIDTH - 12 : x + 12
  const left = Math.min(Math.max(wanted, viewStart), Math.max(visibleRight - TOOLTIP_WIDTH, viewStart))

  /* The card's height is not a constant: the title wraps nothing but the row
     count still moves it, so it is measured instead of guessed. Clamping with
     a guessed height is what pushed the card 8px past the frame's bottom edge,
     and inside the frame's overflow clip that cut the last row off. The state
     is only written when the measurement actually changes, so the layout
     effect cannot loop. */
  const cardRef = useRef<HTMLDivElement>(null)
  const [cardHeight, setCardHeight] = useState(0)
  useLayoutEffect(() => {
    const measured = cardRef.current?.offsetHeight ?? 0
    if (measured > 0 && measured !== cardHeight) setCardHeight(measured)
  }, [cardHeight, title, rows.length])

  const top = Math.min(Math.max(y, 0), Math.max(height - (cardHeight || TOOLTIP_FALLBACK_HEIGHT), 0))
  return (
    <motion.div
      ref={cardRef}
      className="glass glass--sm pointer-events-none absolute z-10 rounded-sm px-2.5 py-1.5 text-caption text-fg-primary shadow-md"
      style={{ left, top, width: TOOLTIP_WIDTH }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: durations.fast, ease: EASE_OUT }}
    >
      <p className="mb-0.5 truncate font-medium">{title}</p>
      {rows.map((row, index) => (
        <p key={index} className="flex items-center gap-1.5 tabular-nums">
          <span className="size-1.5 shrink-0 rounded-pill" style={{ backgroundColor: row.color }} aria-hidden="true" />
          {row.name && <span className="truncate text-fg-secondary">{row.name}</span>}
          <span className="ml-auto font-medium">{row.value}</span>
        </p>
      ))}
    </motion.div>
  )
}

/** The nearest column to the pointer, or null when the pointer is off the plot. */
function nearestIndex(xs: number[], pointerX: number, left: number, plotWidth: number): number | null {
  if (!xs.length) return null
  if (pointerX < left - 12 || pointerX > left + plotWidth + 12) return null
  let nearest = 0
  let gap = Number.POSITIVE_INFINITY
  for (let index = 0; index < xs.length; index += 1) {
    const distance = Math.abs(xs[index] - pointerX)
    if (distance < gap) {
      gap = distance
      nearest = index
    }
  }
  return nearest
}

/** Pointer x inside the chart box, in the svg's own pixels. */
function pointerX(event: ReactPointerEvent<HTMLElement>): number {
  return event.clientX - event.currentTarget.getBoundingClientRect().left
}
/* -------------------------------- line chart ------------------------------- */

function LineChartImpl({
  points,
  series,
  height = 160,
  color = 'var(--accent)',
  showArea = true,
  dashedKey,
  className,
  ariaLabel,
}: {
  points: ChartPoint[]
  /** Multi-line mode: one line per entry (a point field); without it \`value\` is drawn. */
  series?: ChartSeries[]
  height?: number
  color?: string
  showArea?: boolean
  /** Dashed extra line (a point field): e.g. the flat forecast tail of the balance. */
  dashedKey?: string
  className?: string
  ariaLabel: string
}) {
  const { number } = useI18n()
  const compact = useCompactNumber()
  const gradientId = 'chart-' + useId().replace(/[^a-z0-9-]/gi, '')
  const reduced = Boolean(useReducedMotion())
  const { ref, width } = useChartWidth()
  const [node, setNode] = useState<HTMLDivElement | null>(null)
  const phase = useEntrance(node, reduced)
  const [hover, setHover] = useState<number | null>(null)

  /* Which lines are drawn: the multi-line palette, or the single value line
     with its optional dashed forecast tail. */
  const specs = useMemo<LineSeries[]>(() => {
    if (series?.length) {
      return series.map((item, index) => ({
        key: item.key,
        name: item.name,
        color: item.color ?? 'var(--chart-' + ((index % 8) + 1) + ')',
        /* Only the primary line of a chart carries the fill, and it takes the
           chart's own gradient: a second filled line would hide the first. */
        fill: item.area ? 'url(#' + gradientId + ')' : 'none',
        area: Boolean(item.area),
        dash: item.dash,
        width: item.width ?? 2,
      }))
    }
    const list: LineSeries[] = [
      { key: 'value', name: ariaLabel, color, width: 2, fill: showArea ? 'url(#' + gradientId + ')' : 'none', area: showArea },
    ]
    if (dashedKey) list.push({ key: dashedKey, name: '', color, width: 2, dash: '6 4', fill: 'none', area: false })
    return list
  }, [ariaLabel, color, dashedKey, gradientId, series, showArea])

  const plot = useMemo(() => {
    const plotWidth = Math.max(width - PAD.left - PAD.right, 0)
    const plotHeight = Math.max(height - PAD.top - PAD.bottom, 0)
    const values = collectValues(points, specs.map((spec) => spec.key))
    const [lo, hi] = valueDomain(values)
    const y = scaleLinear().domain([lo, hi]).range([PAD.top + plotHeight, PAD.top])
    const xs = pointXs(points.length, PAD.left, plotWidth)
    const ticks = niceTicks(lo, hi, TICKS)
    /** The floor of the area: zero when it is on the axis, else the axis itself. */
    const floor = y(Math.min(Math.max(0, lo), hi))
    return {
      plotWidth,
      plotHeight,
      y,
      xs,
      ticks: ticks.length >= 2 ? ticks : [lo, hi],
      floor,
      lines: specs.map((spec) => {
        const ys = points.map((point) => {
          const value = point[spec.key]
          return typeof value === 'number' && Number.isFinite(value) ? y(value) : null
        })
        return { ys, d: linePath(xs, ys), area: spec.area ? areaPath(xs, ys, floor) : '' }
      }),
    }
  }, [height, points, specs, width])

  const active = hover === null ? null : points[hover]

  const onMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    setHover(nearestIndex(plot.xs, pointerX(event), PAD.left, plot.plotWidth))
  }

  /* The hover card sits at the highest of the hovered points, never off the
     top edge of the plot. */
  const hoverY =
    hover === null
      ? 0
      : Math.min(...plot.lines.map((line) => line.ys[hover] ?? PAD.top).filter((value) => value !== null))

  return (
    <figure className={cn('m-0 w-full', className)} role="img" aria-label={ariaLabel}>
      <div ref={ref} className="w-full overflow-x-hidden" style={{ height }}>
        <div
          ref={setNode}
          className="relative h-full w-full"
          data-chart="line"
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
        >
          {width > 0 && (
            <svg width={width} height={height} role="presentation" className="block overflow-visible">
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={color} stopOpacity={0.32} />
                  <stop offset="100%" stopColor={color} stopOpacity={0} />
                </linearGradient>
              </defs>

              <ValueAxis
                ticks={plot.ticks}
                gutter={PAD.left - 6}
                plotLeft={PAD.left}
                plotRight={PAD.left + plot.plotWidth}
                at={plot.y}
                format={compact}
              />
              <PeriodAxis
                labels={points.map((point) => String(point.label ?? ''))}
                xs={plot.xs}
                y={PAD.top + plot.plotHeight}
                plotWidth={plot.plotWidth}
              />

              {specs.map((spec, index) => {
                const line = plot.lines[index]
                if (!line?.d) return null
                return (
                  <g key={spec.key}>
                    {line.area && (
                      <motion.path
                        d={line.area}
                        fill={spec.fill}
                        /* The fill arrives with the stroke: a fade and a small
                           rise by RISE, the same clock as the draw. */
                        initial={reduced || phase !== 'drawing' ? false : { opacity: 0, y: RISE }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={
                          phase === 'drawing'
                            ? { duration: drawTransition.duration, ease: EASE_DRAW }
                            : { duration: 0 }
                        }
                      />
                    )}
                    {/* pathLength="1" normalises any path to the same token, so
                        one dash offset draws a line, a segment or a ring. A
                        dashed line must not be normalised: the pattern is given
                        in pixels, and at pathLength=1 a 6/4 dash would stretch
                        over the whole path and read as a solid line. Such a line
                        fades in instead of drawing itself. */}
                    {spec.dash ? (
                      <motion.path
                        d={line.d}
                        data-series-path={spec.key}
                        fill="none"
                        stroke={spec.color}
                        strokeWidth={spec.width}
                        strokeDasharray={spec.dash}
                        strokeLinecap="round"
                        initial={reduced || phase !== 'drawing' ? false : { opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={
                          phase === 'drawing' ? { duration: GROW, ease: EASE_DRAW } : { duration: 0 }
                        }
                      />
                    ) : (
                      <motion.path
                        d={line.d}
                        data-series-path={spec.key}
                        fill="none"
                        stroke={spec.color}
                        strokeWidth={spec.width}
                        strokeLinecap="round"
                        pathLength={1}
                        initial={reduced || phase !== 'drawing' ? false : { strokeDashoffset: 1 }}
                        animate={{ strokeDashoffset: 0 }}
                        transition={
                          phase === 'drawing'
                            ? { duration: drawTransition.duration, ease: EASE_DRAW }
                            : { duration: 0 }
                        }
                      />
                    )}
                  </g>
                )
              })}

              {active && hover !== null && (
                <g>
                  <line
                    x1={plot.xs[hover]}
                    x2={plot.xs[hover]}
                    y1={PAD.top}
                    y2={PAD.top + plot.plotHeight}
                    stroke="var(--border-strong)"
                    strokeDasharray="3 4"
                  />
                  {specs.map((spec, index) => {
                    const cy = plot.lines[index]?.ys[hover]
                    if (cy === null || cy === undefined) return null
                    /* The dot grows to DOT_R through transform + opacity, the two
                       properties the compositor can move on its own.
                       Two reasons it is not a tween of the r attribute:
                       framer-motion drives r as an attribute, so every frame is a
                       layout pass; and a target that equals the attribute the
                       element was mounted with (r is already DOT_R here) is read
                       as "no change" and the spring never starts — the dot then
                       sits at r=0 and is never painted. Transform cannot be
                       dropped that way: the resting scale is 1, the mount scale
                       is 0. */
                    return (
                      <motion.circle
                        key={spec.key}
                        cx={plot.xs[hover]}
                        cy={cy}
                        r={DOT_R}
                        fill={spec.color}
                        stroke="var(--bg-base)"
                        strokeWidth={2}
                        initial={reduced ? false : { scale: 0, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        transition={reduced ? { duration: 0 } : spring.soft}
                      />
                    )
                  })}
                </g>
              )}
            </svg>
          )}

          {active && hover !== null && (
            <TooltipCard
              x={plot.xs[hover]}
              y={hoverY - 12}
              width={width}
              height={height}
              title={String(active.label)}
              rows={specs.flatMap((spec) => {
                const value = points[hover]?.[spec.key]
                const numeric = typeof value === 'number' && Number.isFinite(value)
                /* A single-line chart has no second number to show: the dashed
                   companion (the forecast tail) is an explanation, not its own
                   reading, so a row without a figure is dropped instead of
                   printing an em dash. A past day lists the balance, a future
                   day lists the forecast — never both. */
                if (!series && !numeric) return []
                return [
                  {
                    name: series ? spec.name : undefined,
                    color: spec.color,
                    value: numeric ? number(value, { maximumFractionDigits: 2 }) : '—',
                  },
                ]
              })}
            />
          )}
        </div>
      </div>
    </figure>
  )
}
/* -------------------------------- bar charts ------------------------------- */

/** How tall a column is drawn: a value of exactly zero keeps a hairline stub. */
interface ColumnShape {
  y: number
  height: number
}

function columnShape(value: number, zero: number, at: (value: number) => number): ColumnShape {
  if (value === 0) return { y: zero - 1, height: 1 }
  const top = at(value)
  return { y: Math.min(zero, top), height: Math.abs(zero - top) }
}

function ChartFrame({
  points,
  height,
  className,
  ariaLabel,
  kind,
  columns,
  formatValue,
}: {
  points: Array<Record<string, number | null>>
  height: number
  className?: string
  ariaLabel: string
  kind: 'bar' | 'value-bar'
  columns: Array<{ key: string; color: string; name?: string }>
  formatValue: (value: number) => string
}) {
  const compact = useCompactNumber()
  const reduced = Boolean(useReducedMotion())
  const { ref, width } = useChartWidth()
  const [node, setNode] = useState<HTMLDivElement | null>(null)
  const phase = useEntrance(node, reduced)
  const [hover, setHover] = useState<number | null>(null)

  const plot = useMemo(() => {
    const plotWidth = Math.max(width - PAD.left - PAD.right, 0)
    const plotHeight = Math.max(height - PAD.top - PAD.bottom, 0)
    const values = collectValues(points, columns.map((column) => column.key))
    const [lo, hi] = valueDomain(values)
    const y = scaleLinear().domain([lo, hi]).range([PAD.top + plotHeight, PAD.top])
    const count = Math.max(points.length, 1)
    const ticks = niceTicks(lo, hi, TICKS)

    /* Thirty-one days in a narrow card leave three pixels a day: at the slot
       width the columns turn into hairlines and the chart stops being readable.
       So a column gets a floor of MIN_BAR and the row grows wider than the box
       to hold it — the frame scrolls sideways instead of squeezing the bars —
       with the gaps staying at the same share of the column. Past that width
       the bars spread out again to fill the plot. */
    const minBar = columns.length > 1 ? MIN_BAR * 2 + MIN_BAR / 2 : MIN_BAR
    const naturalSlot = plotWidth / count
    const slot = Math.max(naturalSlot, minBar / 0.62)
    const rowWidth = slot * count
    /** Two rows share a column; one row takes most of it. */
    const groupWidth = slot * 0.62
    const barWidth = columns.length > 1 ? Math.max((groupWidth - 2) / 2, MIN_BAR / 2) : Math.max(groupWidth, MIN_BAR)
    const groupLeft = (index: number) => PAD.left + index * slot + (slot - groupWidth) / 2
    return {
      plotWidth,
      plotHeight,
      y,
      slot,
      rowWidth,
      scrolls: rowWidth > plotWidth + 0.5,
      barWidth,
      groupLeft,
      center: (index: number) => groupLeft(index) + groupWidth / 2,
      zero: y(Math.min(Math.max(0, lo), hi)),
      ticks: ticks.length >= 2 ? ticks : [lo, hi],
    }
  }, [columns, height, points, width])

  /* Where the scrolling frame currently looks, read on render: a hover already
     re-renders, so the card is placed against what is on screen without
     re-rendering on every pixel of travel. */
  const [view, setView] = useState({ start: 0, size: 0 })
  const readView = () => {
    const frame = ref.current
    if (!frame) return
    const next = { start: frame.scrollLeft, size: frame.clientWidth }
    setView((current) => (current.start === next.start && current.size === next.size ? current : next))
  }

  const onMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const x = pointerX(event)
    /* The row can be wider than the frame and scrolls sideways: the pointer is
       then somewhere inside the whole row, not inside the visible box, so the
       bound is the content width. Using plotWidth here made every column past
       the first screen unhoverable — exactly the narrow-card case the row
       exists for. */
    const rowRight = PAD.left + (plot.scrolls ? plot.rowWidth : plot.plotWidth)
    if (x < PAD.left - 12 || x > rowRight + 12) {
      setHover(null)
      return
    }
    setHover(Math.min(Math.max(Math.floor((x - PAD.left) / Math.max(plot.slot, 1)), 0), points.length - 1))
  }

  const active = hover === null ? null : points[hover]

  return (
    <figure className={cn('m-0 w-full', className)} role="img" aria-label={ariaLabel}>
      {/* The frame always clips: a chart measured wider than the card (the box
          is one ResizeObserver tick behind) must not paint past it and give the
          whole page a horizontal scrollbar. scrolls adds the scrollbar; hidden
          without it is the same clip the other charts get from w-full.

          The height sits on the inner box, not on the frame. The app's
          ::-webkit-scrollbar is 10px tall, and a horizontal scrollbar takes
          those pixels out of the scrolling box's content area: with the height
          on the frame, clientHeight fell to 110 while the svg stayed 120, so the
          bottom 10px of the plot — and the X labels in it — were cut off and the
          hover died there. Sized from the inside, the scrollbar is added below
          the svg and the plot keeps its full height. overflow-y is still spelled
          out because overflow-x:auto silently makes it auto as well. */}
      <div
        ref={ref}
        className={cn('w-full overflow-y-hidden', plot.scrolls ? 'overflow-x-auto' : 'overflow-x-hidden')}
        /* Scrolling away from the hovered day would leave its card hanging over
           a column the reader has moved past, so the scroll ends the hover. */
        onScroll={
          plot.scrolls
            ? () => {
                setHover(null)
                readView()
              }
            : undefined
        }
      >
        <div
          ref={setNode}
          className="relative"
          style={{ height, width: plot.scrolls ? PAD.left + plot.rowWidth + PAD.right : '100%' }}
          data-chart={kind}
          onPointerMove={(event) => {
            readView()
            onMove(event)
          }}
          onPointerLeave={() => setHover(null)}
        >
          {width > 0 && (
            <svg
              width={plot.scrolls ? PAD.left + plot.rowWidth + PAD.right : width}
              height={height}
              role="presentation"
              className="block overflow-visible"
            >
              <ValueAxis
                ticks={plot.ticks}
                gutter={PAD.left - 6}
                plotLeft={PAD.left}
                plotRight={PAD.left + plot.plotWidth}
                at={plot.y}
                format={compact}
              />

              {/* The hovered column is lit as one slab behind both bars. The slab
                  is the slot itself — slot wide, starting where the slot starts —
                  so it stays on the column it names when the row is wide enough
                  to scroll; grown instead from the bar group it drifted half a
                  gap off, and a negative width would have painted every bar. */}
              {active && hover !== null && (
                <rect
                  x={PAD.left + hover * plot.slot}
                  y={PAD.top}
                  width={plot.slot}
                  height={plot.plotHeight}
                  rx={4}
                  fill="var(--surface-2)"
                  opacity={0.6}
                />
              )}

              {points.map((point, index) =>
                columns.map((column, row) => {
                  const raw = point[column.key]
                  const value = typeof raw === 'number' && Number.isFinite(raw) ? raw : 0
                  const body = columnShape(value, plot.zero, plot.y)
                  const grown = Math.min(index, MAX_STAGGER_ITEMS - 1) * STAGGER_CHILDREN + row * STAGGER_CHILDREN
                  return (
                    <motion.rect
                      key={point.label + column.key}
                      data-bar={point.label + ':' + column.key}
                      x={plot.groupLeft(index) + row * (plot.barWidth + 2)}
                      width={plot.barWidth}
                      rx={3}
                      ry={3}
                      fill={column.color}
                      initial={
                        reduced || phase !== 'drawing'
                          ? false
                          : { y: plot.zero, height: 0 }
                      }
                      animate={{ y: body.y, height: body.height }}
                      transition={
                        phase === 'drawing' && !reduced
                          ? { duration: GROW, ease: EASE_DRAW, delay: grown }
                          : reduced
                            ? { duration: 0 }
                            : { duration: MORPH, ease: EASE_OUT }
                      }
                    />
                  )
                }),
              )}

              <PeriodAxis
                labels={points.map((point) => String(point.label ?? ''))}
                xs={points.map((_, index) => plot.center(index))}
                y={PAD.top + plot.plotHeight}
                plotWidth={plot.plotWidth}
              />
            </svg>
          )}

          {active && hover !== null && (
            <TooltipCard
              x={plot.center(hover)}
              y={Math.min(...columns.map((column) => columnShape(Number(active[column.key]) || 0, plot.zero, plot.y).y)) - 12}
              width={width}
              height={height}
              /* The card lives in row coordinates, but only this slice of the
                 row is on screen once the chart scrolls. */
              viewStart={plot.scrolls ? view.start : 0}
              viewSize={plot.scrolls && view.size > 0 ? view.size : undefined}
              title={String(active.label)}
              rows={columns.map((column) => {
                const raw = active[column.key]
                return {
                  name: column.name,
                  color: column.color,
                  value: typeof raw === 'number' && Number.isFinite(raw) ? formatValue(raw) : '—',
                }
              })}
            />
          )}
        </div>
      </div>
    </figure>
  )
}

function BarChartImpl({
  points,
  height = 160,
  positiveColor = 'var(--positive)',
  negativeColor = 'var(--negative)',
  className,
  ariaLabel,
}: {
  points: CashflowPoint[]
  height?: number
  positiveColor?: string
  negativeColor?: string
  className?: string
  ariaLabel: string
}) {
  const { number } = useI18n()
  const format = useMemo(() => (value: number) => number(value, { maximumFractionDigits: 2 }), [number])
  return (
    <ChartFrame
      points={points as unknown as Array<Record<string, number | null>>}
      height={height}
      className={className}
      ariaLabel={ariaLabel}
      kind="bar"
      columns={[
        { key: 'income', color: positiveColor },
        { key: 'expense', color: negativeColor },
      ]}
      formatValue={format}
    />
  )
}

function ValueBarChartImpl({
  points,
  height = 160,
  color = 'var(--negative)',
  className,
  ariaLabel,
}: {
  points: SeriesPoint[]
  height?: number
  color?: string
  className?: string
  ariaLabel: string
}) {
  const { number } = useI18n()
  const format = useMemo(() => (value: number) => number(value, { maximumFractionDigits: 2 }), [number])
  return (
    <ChartFrame
      points={points as unknown as Array<Record<string, number | null>>}
      height={height}
      className={className}
      ariaLabel={ariaLabel}
      kind="value-bar"
      columns={[{ key: 'value', color, name: ariaLabel }]}
      formatValue={format}
    />
  )
}
/* ---------------------------------- donut ---------------------------------- */

/** One ring segment: the arc it occupies once the gaps are taken out. */
interface Slice {
  start: number
  end: number
}

/** What a segment's path is drawn from: two angles, two radii. */
interface ArcShape {
  startAngle: number
  endAngle: number
  innerRadius: number
  outerRadius: number
}

/* innerRadius / outerRadius are read as constants and startAngle / endAngle as
   accessors: spelled the other way round, an empty arc is drawn with the value
   undefined as a radius, which d3 turns into the string "undefined" — a NaN
   path that svg refuses. Constants also mean a missing field can never throw. */
const arc = d3Arc<ArcShape>().padAngle(0)

/** Degrees with 0 at three o'clock (the ring's own layout) → d3 radians from twelve. */
const RAD = Math.PI / 180
const toD3Angle = (degrees: number) => (degrees + 90) * RAD

/** The svg path of one segment, from the numbers the tween holds right now. */
function slicePath(shape: ArcShape): string {
  const { startAngle, endAngle, innerRadius, outerRadius } = shape
  if (![startAngle, endAngle, innerRadius, outerRadius].every((value) => Number.isFinite(value))) return ''
  /* d3-shape measures arcs in radians from twelve o'clock; the chart keeps its
     own angles in degrees from three o'clock. Without the conversion every
     segment is drawn as if its sweep were hundreds of degrees, so the ring
     collapses into one nearly full circle painted in the last colour. */
  return (
    arc
      .innerRadius(innerRadius)
      .outerRadius(Math.max(outerRadius, 0))({
      startAngle: toD3Angle(startAngle),
      endAngle: toD3Angle(endAngle),
      innerRadius,
      outerRadius,
      padAngle: 0,
    } as ArcShape) ?? ''
  )
}

/**
 * A segment of the ring, animated number by number.
 *
 * framer-motion 10 animates a motion value only when its keyframes are numbers:
 * handing it a whole shape throws "No valid element provided", which is what
 * took the dashboard down. So the four arc numbers are four separate tweens,
 * and the path is written from their sum through the ref — the ring moves, but
 * React does not render a frame of it.
 *
 * First appearance: the ring unwinds from its start, one segment per turn of
 * the cascade. After that a change — a new breakdown, a segment being pushed
 * out — starts from where the ring stands, so nothing is ever drawn from zero
 * again. Reduced motion has no tween at all: the picture is the props plus one
 * fade.
 */
function SlicePath({
  shape,
  from,
  reduced,
  phase,
  index,
  attributes,
  onPointerEnter,
  onClick,
}: {
  shape: ArcShape
  from: ArcShape
  reduced: boolean
  phase: 'idle' | 'drawing' | 'ready'
  /** Which segment this is: the sweep runs them one after another. */
  index: number
  attributes: Record<string, string>
  onPointerEnter: () => void
  onClick: () => void
}) {
  const node = useRef<SVGPathElement | null>(null)
  const drawn = useRef<ArcShape>(from)
  /** Only a segment that is still in its sweep starts from the preset. */
  const sweeping = useRef(phase === 'drawing')
  const [startAngle, setStartAngle] = useState(from.startAngle)
  const [endAngle, setEndAngle] = useState(from.endAngle)
  const [innerRadius, setInnerRadius] = useState(from.innerRadius)
  const [outerRadius, setOuterRadius] = useState(from.outerRadius)

  const animation = phase === 'drawing' && !reduced ? GROW : reduced ? 0 : MORPH
  const delay = Math.min(index, MAX_STAGGER_ITEMS - 1) * STAGGER_CHILDREN

  /* Where a change starts from: the preset while the segment is still drawing
     in, otherwise the shape it is showing right now. */
  const origin = (): ArcShape => (sweeping.current ? from : drawn.current)

  useEffect(() => {
    if (phase === 'ready') sweeping.current = false
  }, [phase])

  useEffect(() => {
    const fromShape = origin()
    sweeping.current = false
    const controls = [
      animate(motionValue(fromShape.startAngle), shape.startAngle, {
        duration: animation,
        ease: EASE_OUT,
        delay,
        onUpdate: setStartAngle,
      }),
      animate(motionValue(fromShape.endAngle), shape.endAngle, { duration: animation, ease: EASE_OUT, delay, onUpdate: setEndAngle }),
      animate(motionValue(fromShape.innerRadius), shape.innerRadius, {
        duration: animation,
        ease: EASE_OUT,
        delay,
        onUpdate: setInnerRadius,
      }),
      animate(motionValue(fromShape.outerRadius), shape.outerRadius, {
        duration: animation,
        ease: EASE_OUT,
        delay,
        onUpdate: setOuterRadius,
      }),
    ]
    return () => controls.forEach((control) => control.stop())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape.startAngle, shape.endAngle, shape.innerRadius, shape.outerRadius, animation])

  /* The path follows the numbers, whatever moved them (a tween, reduced motion,
     the first paint) — and the ref keeps what it last drew, so the next change
     starts exactly where the ring stands. */
  const current: ArcShape = { startAngle, endAngle, innerRadius, outerRadius }
  const d = slicePath(current)
  useLayoutEffect(() => {
    drawn.current = current
    node.current?.setAttribute('d', d)
  }, [d]) // eslint-disable-line react-hooks/exhaustive-deps

  return <path ref={node} {...attributes} onPointerEnter={onPointerEnter} onClick={onClick} className="cursor-pointer" />
}

/**
 * DonutChart — a ring of d3 arcs with a 2° gap between neighbours.
 *
 * Hovering a segment pushes it out of the ring, clicking keeps it out (a second
 * click lets it back in): the same toggle the recharts version had through
 * activeShape, without a library deciding the shape.
 */
function DonutChartImpl({
  segments,
  size = 168,
  thickness = 16,
  className,
  ariaLabel,
  center,
}: {
  segments: Array<{ name: string; value: number; color: string }>
  size?: number
  thickness?: number
  className?: string
  ariaLabel: string
  center?: ReactNode
}) {
  const { number } = useI18n()
  const reduced = Boolean(useReducedMotion())
  const [node, setNode] = useState<HTMLDivElement | null>(null)
  const phase = useEntrance(node, reduced)
  const [hover, setHover] = useState<number | null>(null)
  const [pinned, setPinned] = useState<number | null>(null)

  const centre = size / 2
  const outer = centre - 2
  const inner = Math.max(outer - thickness, 0)
  const lift = Math.min(outer * 0.03, 4)
  const visible = segments.filter((segment) => Number.isFinite(segment.value) && segment.value > 0)
  const total = visible.reduce((sum, segment) => sum + segment.value, 0)

  /* 2° of air between neighbours, half off each side of a segment; a ring too
     crowded for that keeps a hairline gap instead of inverting. */
  const gap = visible.length > 1 ? Math.min(2, 360 / visible.length / 3) : 0

  const slices = useMemo<Slice[]>(() => {
    let cursor = -90
    return visible.map((segment) => {
      const sweep = total > 0 ? (segment.value / total) * 360 : 0
      const slice = { start: cursor + gap / 2, end: cursor + sweep - gap / 2 }
      cursor += sweep
      return slice
    })
  }, [gap, total, visible])

  const lifted = hover ?? pinned

  return (
    <figure className={cn('relative m-0', className)} role="img" aria-label={ariaLabel}>
      <div
        ref={setNode}
        className="relative"
        style={{ width: size, height: size }}
        data-chart="donut"
        onPointerLeave={() => setHover(null)}
      >
        <svg width={size} height={size} role="presentation" className="block overflow-visible">
          {/* d3 builds every arc around (0,0): without this translate the ring is
              drawn a half-diameter up and to the left of its own box and, with
              overflow-visible, spills over the card around it. */}
          <g transform={'translate(' + centre + ',' + centre + ')'}>
          {slices.map((slice, index) => {
            const segment = visible[index]
            const shape: ArcShape = {
              startAngle: slice.start,
              endAngle: Math.max(slice.end, slice.start + 0.01),
              innerRadius: inner + (lifted === index ? lift : 0),
              outerRadius: outer,
            }
            /* First appearance: every segment sweeps closed around the start of
               the ring, one after another. */
            const from: ArcShape =
              reduced || phase !== 'drawing'
                ? shape
                : { startAngle: -90, endAngle: -90, innerRadius: inner, outerRadius: outer }
            return (
              <SlicePath
                key={segment.name}
                shape={shape}
                from={from}
                reduced={reduced}
                phase={phase}
                index={index}
                attributes={{ 'data-slice': segment.name, fill: segment.color, stroke: 'none' }}
                onPointerEnter={() => setHover(index)}
                onClick={() => setPinned((current) => (current === index ? null : index))}
              />
            )
          })}
          </g>
        </svg>

        {center && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">{center}</div>
        )}

        {/* The card hangs at the top of the ring, clear of every segment. */}
        {hover !== null && visible[hover] && (
          <div className="pointer-events-none absolute left-1/2 top-0 -translate-x-1/2 -translate-y-full pb-1.5">
            <div className="glass glass--sm rounded-sm px-2.5 py-1.5 text-caption text-fg-primary shadow-md">
              <p className="mb-0.5 truncate font-medium">{visible[hover].name}</p>
              <p className="flex items-center gap-1.5 tabular-nums">
                <span
                  className="size-1.5 shrink-0 rounded-pill"
                  style={{ backgroundColor: visible[hover].color }}
                  aria-hidden="true"
                />
                <span className="font-medium">
                  {number(visible[hover].value, { maximumFractionDigits: 2 })}
                  {total > 0
                    ? ' · ' + number((visible[hover].value / total) * 100, { maximumFractionDigits: 1 }) + '%'
                    : ''}
                </span>
              </p>
            </div>
          </div>
        )}
      </div>
    </figure>
  )
}

/* =============================================================================
   Charts on a plain svg layer — the second family (t18)
   =============================================================================

   The five charts below are built on exactly the frame of the first family
   above: d3 works out the geometry, framer-motion moves it, React renders no
   frame of it, the box is measured so the svg is in real pixels, the hover card
   is the same glass card, and the clock is the same one (useEntrance →
   'idle' / 'drawing' / 'ready', reduced motion starts ready).

   Every animated thing writes the same kind of data attribute as its older
   sibling — data-series-path, data-slice, data-bar — plus data-cell for the
   calendar, so each chart can be read straight from the DOM in a browser check.
   ============================================================================= */

/** A chart series with the colour a page wants it drawn in. */
export interface ColoredSeries {
  key: string
  name: string
  color: string
}

/** A calendar day: the date as the API writes it (YYYY-MM-DD) and what was spent. */
export interface HeatmapDay {
  date: string
  value: number
}

/** One step of the waterfall: a running total, or a change to it. */
export interface WaterfallStep {
  label: string
  value: number
  kind: 'total' | 'delta'
}

/** One category, this period and the one before it. */
export interface DeltaPoint {
  label: string
  current: number
  previous: number
}

/** A finite number, or the fallback — never NaN in the geometry. */
function finite(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

/** The value of a point field as a number (missing → 0, so a gap does not break a stack). */
function pointValue(point: Record<string, unknown> | undefined, key: string): number {
  return finite(point?.[key])
}

/** A short note instead of an empty box: no data is a state, not a crash. */
function NoData({ height, className }: { height: number; className?: string }) {
  return (
    <div
      className={cn('grid w-full place-items-center text-caption text-fg-tertiary', className)}
      style={{ height }}
      data-chart-empty=""
    >
      —
    </div>
  )
}

/** The zero line, unless zero is already one of the axis ticks. */
function ZeroLine({
  at,
  plotLeft,
  plotRight,
  ticks,
}: {
  at: (value: number) => number
  plotLeft: number
  plotRight: number
  ticks: number[]
}) {
  if (ticks.some((tick) => Math.abs(tick) < 1e-9)) return null
  const y = at(0)
  if (!Number.isFinite(y)) return null
  return (
    <line x1={plotLeft} x2={plotRight} y1={y} y2={y} stroke="var(--border-strong)" strokeDasharray="3 4" aria-hidden="true" />
  )
}

/** The pointer's y inside an svg, in the svg's own pixels. */
function pointerY(event: ReactPointerEvent<SVGElement>): number {
  const svg = event.currentTarget.ownerSVGElement ?? event.currentTarget
  return event.clientY - svg.getBoundingClientRect().top
}

/** A band between two edges: along the top, back along the bottom. */
function bandAreaPath(xs: number[], lowerYs: Maybe[], upperYs: Maybe[]): string {
  if (!xs.length) return ''
  const top: string[] = []
  for (let index = 0; index < xs.length; index += 1) {
    const value = upperYs[index]
    if (isNumber(value)) top.push(xs[index] + ',' + value)
  }
  if (top.length < 2) return ''
  const bottom: string[] = []
  for (let index = xs.length - 1; index >= 0; index -= 1) {
    const value = lowerYs[index]
    if (isNumber(value)) bottom.push(xs[index] + ',' + value)
  }
  return 'M' + top.join('L') + 'L' + bottom.join('L') + 'Z'
}
/* ----------------------------- stacked area -------------------------------- */

/**
 * StackedAreaChart — a quantity split into series over time (expenses by
 * category, cash flow by account).
 *
 * One band per series, stacked bottom-up in the order the series are given, so
 * the first series sits on the axis. Bands arrive bottom-up, one
 * STAGGER_CHILDREN after the other: each fades in and rises by RISE, which
 * reads as the stack filling from the ground rather than appearing at once.
 *
 * Hovering the column lights the band under the pointer (the others step back),
 * and the card lists every series with its own value, plus the total.
 */
function StackedAreaChartImpl({
  points,
  series,
  height = 200,
  className,
  ariaLabel,
  fillOpacity = 0.52,
}: {
  points: Array<{ label: string } & Record<string, string | number | null>>
  series: ColoredSeries[]
  height?: number
  className?: string
  ariaLabel: string
  /** How solid a band is when no band is lit; the lit one is drawn at 1. */
  fillOpacity?: number
}) {
  const { number } = useI18n()
  const compact = useCompactNumber()
  const reduced = Boolean(useReducedMotion())
  const { ref, width } = useChartWidth()
  const [node, setNode] = useState<HTMLDivElement | null>(null)
  const phase = useEntrance(node, reduced)
  const [hover, setHover] = useState<number | null>(null)
  const [lit, setLit] = useState<string | null>(null)

  const plot = useMemo(() => {
    const plotWidth = Math.max(width - PAD.left - PAD.right, 0)
    const plotHeight = Math.max(height - PAD.top - PAD.bottom, 0)
    const xs = pointXs(points.length, PAD.left, plotWidth)

    let lower = points.map(() => 0)
    const bands = series.map((item) => {
      const base = lower
      const own = points.map((point) => pointValue(point as Record<string, unknown>, item.key))
      const edge = lower.map((value, index) => value + own[index])
      lower = edge
      return { key: item.key, name: item.name, color: item.color, own, base, edge }
    })
    const totals = lower

    const [lo, hi] = valueDomain([0, ...totals])
    const y = scaleLinear().domain([lo, hi]).range([PAD.top + plotHeight, PAD.top])
    const ticks = niceTicks(lo, hi, TICKS)

    return {
      plotWidth,
      plotHeight,
      xs,
      y,
      totals,
      ticks: ticks.length >= 2 ? ticks : [lo, hi],
      bands: bands.map((band) => ({
        ...band,
        lowerYs: band.base.map((value) => y(value)),
        upperYs: band.edge.map((value) => y(value)),
        d: bandAreaPath(
          xs,
          band.base.map((value) => y(value)),
          band.edge.map((value) => y(value)),
        ),
      })),
    }
  }, [height, points, series, width])

  const onMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    setHover(nearestIndex(plot.xs, pointerX(event), PAD.left, plot.plotWidth))
  }

  /* Which band the pointer is over: the band it entered is lit only while the
     pointer is still inside that band's own slab at the hovered column, so
     moving up the stack hands the light to the next band instead of keeping it
     on the first one entered. */
  const onBandMove = (event: ReactPointerEvent<SVGGElement>, key: string) => {
    const band = plot.bands.find((item) => item.key === key)
    if (!band) return
    const index = hover
    if (index === null) {
      setLit(key)
      return
    }
    const upper = band.upperYs[index]
    const lower = band.lowerYs[index]
    if (!Number.isFinite(upper) || !Number.isFinite(lower)) return
    const y = pointerY(event)
    setLit(y >= upper - 0.5 && y <= lower + 0.5 ? key : null)
  }

  const active = hover === null ? null : points[hover]

  if (!points.length || !series.length) return <NoData height={height} className={className} />

  return (
    <figure className={cn('m-0 w-full', className)} role="img" aria-label={ariaLabel}>
      <div ref={ref} className="w-full overflow-x-hidden" style={{ height }}>
        <div
          ref={setNode}
          className="relative h-full w-full"
          data-chart="stacked-area"
          onPointerMove={onMove}
          onPointerLeave={() => {
            setHover(null)
            setLit(null)
          }}
        >
          {width > 0 && (
            <svg width={width} height={height} role="presentation" className="block overflow-visible">
              <ValueAxis
                ticks={plot.ticks}
                gutter={PAD.left - 6}
                plotLeft={PAD.left}
                plotRight={PAD.left + plot.plotWidth}
                at={plot.y}
                format={compact}
              />

              {plot.bands.map((band, index) => {
                if (!band.d) return null
                const dim = lit !== null && lit !== band.key
                return (
                  <motion.path
                    key={band.key}
                    d={band.d}
                    data-series-path={band.key}
                    fill={band.color}
                    stroke={band.color}
                    strokeWidth={1}
                    strokeOpacity={0.6}
                    initial={reduced || phase !== 'drawing' ? false : { opacity: 0, y: RISE }}
                    animate={{ opacity: dim ? fillOpacity * 0.45 : lit === band.key ? 1 : fillOpacity, y: 0 }}
                    transition={
                      phase === 'drawing' && !reduced
                        ? {
                            duration: drawTransition.duration,
                            ease: EASE_DRAW,
                            delay: Math.min(index, MAX_STAGGER_ITEMS - 1) * STAGGER_CHILDREN,
                          }
                        : { duration: reduced ? 0 : durations.base, ease: EASE_OUT }
                    }
                    onPointerEnter={() => setLit(band.key)}
                    onPointerMove={(event) => onBandMove(event, band.key)}
                  />
                )
              })}

              {hover !== null && (
                <line
                  x1={plot.xs[hover]}
                  x2={plot.xs[hover]}
                  y1={PAD.top}
                  y2={PAD.top + plot.plotHeight}
                  stroke="var(--border-strong)"
                  strokeDasharray="3 4"
                />
              )}

              <PeriodAxis
                labels={points.map((point) => String(point.label ?? ''))}
                xs={plot.xs}
                y={PAD.top + plot.plotHeight}
                plotWidth={plot.plotWidth}
              />
            </svg>
          )}

          {active && hover !== null && (
            <TooltipCard
              x={plot.xs[hover]}
              y={Math.max(plot.y(plot.totals[hover] ?? 0) - 12, 0)}
              width={width}
              height={height}
              title={String(active.label)}
              rows={[
                ...plot.bands.map((band) => ({
                  name: band.name,
                  color: band.color,
                  value: number(band.own[hover] ?? 0, { maximumFractionDigits: 2 }),
                })),
                {
                  name: 'Σ',
                  color: 'var(--text-tertiary)',
                  value: number(plot.totals[hover] ?? 0, { maximumFractionDigits: 2 }),
                },
              ]}
            />
          )}
        </div>
      </div>
    </figure>
  )
}
/* ------------------------------- waterfall --------------------------------- */

/** One bar of the waterfall: where it starts and where it ends, in the data. */
interface WaterfallColumn {
  label: string
  kind: 'total' | 'delta'
  value: number
  from: number
  to: number
}

/**
 * WaterfallChart — from income to what is left.
 *
 * A 'total' step is a level and is drawn from the axis (income, the remainder);
 * a 'delta' step spans from the level the previous step ended on to the new one,
 * so an expense pulls the staircase down and an income lifts it. A dashed
 * connector runs from the end of each bar to the start of the next, which is
 * what makes the row read as one staircase instead of seven bars.
 *
 * The bars grow left to right, one STAGGER_CHILDREN after the other, so the eye
 * is walked along the same path the money takes.
 */
function WaterfallChartImpl({
  steps,
  height = 200,
  className,
  ariaLabel,
  positiveColor = 'var(--positive)',
  negativeColor = 'var(--negative)',
  totalColor = 'var(--accent)',
}: {
  steps: WaterfallStep[]
  height?: number
  className?: string
  ariaLabel: string
  positiveColor?: string
  negativeColor?: string
  totalColor?: string
}) {
  const { number } = useI18n()
  const compact = useCompactNumber()
  const reduced = Boolean(useReducedMotion())
  const { ref, width } = useChartWidth()
  const [node, setNode] = useState<HTMLDivElement | null>(null)
  const phase = useEntrance(node, reduced)
  const [hover, setHover] = useState<number | null>(null)

  const columns = useMemo<WaterfallColumn[]>(() => {
    let level = 0
    return steps.map((step) => {
      const value = finite(step.value)
      if (step.kind === 'total') {
        level = value
        return { label: step.label, kind: step.kind, value, from: 0, to: value }
      }
      const from = level
      level += value
      return { label: step.label, kind: step.kind, value, from, to: level }
    })
  }, [steps])

  const plot = useMemo(() => {
    const plotWidth = Math.max(width - PAD.left - PAD.right, 0)
    const plotHeight = Math.max(height - PAD.top - PAD.bottom, 0)
    const numbers: number[] = [0]
    for (const column of columns) numbers.push(column.from, column.to)
    const [lo, hi] = valueDomain(numbers)
    const y = scaleLinear().domain([lo, hi]).range([PAD.top + plotHeight, PAD.top])
    const count = Math.max(columns.length, 1)
    const slot = plotWidth / count
    const barWidth = Math.min(Math.max(slot * 0.52, 2), 64)
    const ticks = niceTicks(lo, hi, TICKS)
    return {
      plotWidth,
      plotHeight,
      y,
      slot,
      barWidth,
      left: (index: number) => PAD.left + index * slot,
      center: (index: number) => PAD.left + index * slot + slot / 2,
      zero: y(Math.min(Math.max(0, lo), hi)),
      ticks: ticks.length >= 2 ? ticks : [lo, hi],
    }
  }, [columns, height, width])

  const onMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const x = pointerX(event)
    if (x < PAD.left - 12 || x > PAD.left + plot.plotWidth + 12) {
      setHover(null)
      return
    }
    setHover(Math.min(Math.max(Math.floor((x - PAD.left) / Math.max(plot.slot, 1)), 0), steps.length - 1))
  }

  const active = hover === null ? null : columns[hover]

  if (!steps.length) return <NoData height={height} className={className} />

  return (
    <figure className={cn('m-0 w-full', className)} role="img" aria-label={ariaLabel}>
      <div ref={ref} className="w-full overflow-x-hidden" style={{ height }}>
        <div
          ref={setNode}
          className="relative h-full w-full"
          data-chart="waterfall"
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
        >
          {width > 0 && (
            <svg width={width} height={height} role="presentation" className="block overflow-visible">
              <ValueAxis
                ticks={plot.ticks}
                gutter={PAD.left - 6}
                plotLeft={PAD.left}
                plotRight={PAD.left + plot.plotWidth}
                at={plot.y}
                format={compact}
              />
              <ZeroLine at={plot.y} plotLeft={PAD.left} plotRight={PAD.left + plot.plotWidth} ticks={plot.ticks} />

              {hover !== null && (
                <rect
                  x={plot.left(hover) + 2}
                  y={PAD.top}
                  width={Math.max(plot.slot - 4, 1)}
                  height={plot.plotHeight}
                  rx={4}
                  fill="var(--surface-2)"
                  opacity={0.6}
                />
              )}

              <g data-connector="" aria-hidden="true">
                {columns.slice(1).map((column, index) => {
                  const previous = columns[index]
                  const y = plot.y(previous.to)
                  const x1 = plot.center(index) + plot.barWidth / 2
                  const x2 = plot.center(index + 1) - plot.barWidth / 2
                  if (!(x2 > x1) || !Number.isFinite(y)) return null
                  return (
                    <line
                      key={column.label + '-' + index}
                      x1={x1}
                      x2={x2}
                      y1={y}
                      y2={y}
                      stroke="var(--text-tertiary)"
                      strokeWidth={1}
                      strokeDasharray="3 3"
                    />
                  )
                })}
              </g>

              {columns.map((column, index) => {
                const top = plot.y(column.to)
                const bottom = plot.y(column.from)
                const span = Math.abs(bottom - top)
                const body =
                  span < 1 ? { y: Math.min(top, bottom) - 1, height: 2 } : { y: Math.min(top, bottom), height: span }
                const color = column.kind === 'total' ? totalColor : column.value >= 0 ? positiveColor : negativeColor
                return (
                  <motion.rect
                    key={column.label + '-' + index}
                    data-bar={column.label}
                    x={plot.center(index) - plot.barWidth / 2}
                    width={plot.barWidth}
                    rx={3}
                    ry={3}
                    fill={color}
                    initial={reduced || phase !== 'drawing' ? false : { y: plot.y(column.from), height: 0 }}
                    animate={{ y: body.y, height: body.height }}
                    transition={
                      phase === 'drawing' && !reduced
                        ? {
                            duration: GROW,
                            ease: EASE_DRAW,
                            delay: Math.min(index, MAX_STAGGER_ITEMS - 1) * STAGGER_CHILDREN,
                          }
                        : reduced
                          ? { duration: 0 }
                          : { duration: MORPH, ease: EASE_OUT }
                    }
                  />
                )
              })}

              <PeriodAxis
                labels={columns.map((column) => column.label)}
                xs={columns.map((_, index) => plot.center(index))}
                y={PAD.top + plot.plotHeight}
                plotWidth={plot.plotWidth}
              />
            </svg>
          )}

          {active && hover !== null && (
            <TooltipCard
              x={plot.center(hover)}
              y={Math.min(plot.y(active.from), plot.y(active.to)) - 12}
              width={width}
              height={height}
              title={active.label}
              rows={[
                {
                  name: active.kind === 'total' ? 'Σ' : active.value >= 0 ? '+' : '−',
                  color: active.kind === 'total' ? totalColor : active.value >= 0 ? positiveColor : negativeColor,
                  value: number(Math.abs(active.value), { maximumFractionDigits: 2 }),
                },
                { name: '→', color: 'var(--text-tertiary)', value: number(active.to, { maximumFractionDigits: 2 }) },
              ]}
            />
          )}
        </div>
      </div>
    </figure>
  )
}
/* ------------------------------ delta bars --------------------------------- */

/**
 * DeltaBarChart — a category against its own past.
 *
 * Two thin bars per category, this period in front of the previous one, so the
 * pair is read as a comparison rather than as a trend. The card names both
 * numbers and the change between them as a percentage; a previous value of zero
 * has no percentage to report and says so instead of dividing by zero.
 */
function DeltaBarChartImpl({
  points,
  height = 200,
  className,
  ariaLabel,
  currentColor = 'var(--accent)',
  previousColor = 'var(--text-tertiary)',
}: {
  points: DeltaPoint[]
  height?: number
  className?: string
  ariaLabel: string
  currentColor?: string
  previousColor?: string
}) {
  const { t, number } = useI18n()
  const compact = useCompactNumber()
  const reduced = Boolean(useReducedMotion())
  const { ref, width } = useChartWidth()
  const [node, setNode] = useState<HTMLDivElement | null>(null)
  const phase = useEntrance(node, reduced)
  const [hover, setHover] = useState<number | null>(null)

  const plot = useMemo(() => {
    const plotWidth = Math.max(width - PAD.left - PAD.right, 0)
    const plotHeight = Math.max(height - PAD.top - PAD.bottom, 0)
    const values: number[] = [0]
    for (const point of points) values.push(finite(point.current), finite(point.previous))
    const [lo, hi] = valueDomain(values)
    const y = scaleLinear().domain([lo, hi]).range([PAD.top + plotHeight, PAD.top])
    const count = Math.max(points.length, 1)
    const slot = plotWidth / count
    const groupWidth = Math.min(slot * 0.68, 56)
    const barWidth = Math.max((groupWidth - 3) / 2, 1)
    const ticks = niceTicks(lo, hi, TICKS)
    return {
      plotWidth,
      plotHeight,
      y,
      slot,
      barWidth,
      groupLeft: (index: number) => PAD.left + index * slot + (slot - groupWidth) / 2,
      center: (index: number) => PAD.left + index * slot + slot / 2,
      zero: y(Math.min(Math.max(0, lo), hi)),
      ticks: ticks.length >= 2 ? ticks : [lo, hi],
    }
  }, [height, points, width])

  const onMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const x = pointerX(event)
    if (x < PAD.left - 12 || x > PAD.left + plot.plotWidth + 12) {
      setHover(null)
      return
    }
    setHover(Math.min(Math.max(Math.floor((x - PAD.left) / Math.max(plot.slot, 1)), 0), points.length - 1))
  }

  const active = hover === null ? null : points[hover]
  const change = (() => {
    if (!active) return null
    const previous = finite(active.previous)
    const current = finite(active.current)
    if (previous === 0) return current === 0 ? 0 : null
    return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10
  })()
  /* The row names are read from the dictionary, not hard-coded: the hover card
     is the only place these two words are shown. */
  const rows = [
    { key: 'current', color: currentColor, name: t('charts.delta.now') },
    { key: 'previous', color: previousColor, name: t('charts.delta.before') },
  ] as const

  if (!points.length) return <NoData height={height} className={className} />

  return (
    <figure className={cn('m-0 w-full', className)} role="img" aria-label={ariaLabel}>
      <div ref={ref} className="w-full overflow-x-hidden" style={{ height }}>
        <div
          ref={setNode}
          className="relative h-full w-full"
          data-chart="delta"
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
        >
          {width > 0 && (
            <svg width={width} height={height} role="presentation" className="block overflow-visible">
              <ValueAxis
                ticks={plot.ticks}
                gutter={PAD.left - 6}
                plotLeft={PAD.left}
                plotRight={PAD.left + plot.plotWidth}
                at={plot.y}
                format={compact}
              />
              <ZeroLine at={plot.y} plotLeft={PAD.left} plotRight={PAD.left + plot.plotWidth} ticks={plot.ticks} />

              {hover !== null && (
                <rect
                  x={plot.groupLeft(hover) - 4}
                  y={PAD.top}
                  width={Math.max(plot.slot - 4, 1)}
                  height={plot.plotHeight}
                  rx={4}
                  fill="var(--surface-2)"
                  opacity={0.6}
                />
              )}

              {points.map((point, index) =>
                rows.map((row, order) => {
                  const body = columnShape(finite(point[row.key]), plot.zero, plot.y)
                  return (
                    <motion.rect
                      key={point.label + '-' + row.key}
                      data-bar={point.label + ':' + row.key}
                      x={plot.groupLeft(index) + order * (plot.barWidth + 3)}
                      width={plot.barWidth}
                      rx={3}
                      ry={3}
                      fill={row.color}
                      opacity={row.key === 'previous' ? 0.55 : 1}
                      initial={reduced || phase !== 'drawing' ? false : { y: plot.zero, height: 0 }}
                      animate={{ y: body.y, height: body.height }}
                      transition={
                        phase === 'drawing' && !reduced
                          ? {
                              duration: GROW,
                              ease: EASE_DRAW,
                              delay:
                                Math.min(index, MAX_STAGGER_ITEMS - 1) * STAGGER_CHILDREN + order * STAGGER_CHILDREN,
                            }
                          : reduced
                            ? { duration: 0 }
                            : { duration: MORPH, ease: EASE_OUT }
                      }
                    />
                  )
                }),
              )}

              <PeriodAxis
                labels={points.map((point) => point.label)}
                xs={points.map((_, index) => plot.center(index))}
                y={PAD.top + plot.plotHeight}
                plotWidth={plot.plotWidth}
              />
            </svg>
          )}

          {active && hover !== null && (
            <TooltipCard
              x={plot.center(hover)}
              y={
                Math.min(
                  columnShape(finite(active.current), plot.zero, plot.y).y,
                  columnShape(finite(active.previous), plot.zero, plot.y).y,
                ) - 12
              }
              width={width}
              height={height}
              title={active.label}
              rows={[
                {
                  name: rows[0].name,
                  color: currentColor,
                  value: number(finite(active.current), { maximumFractionDigits: 2 }),
                },
                {
                  name: rows[1].name,
                  color: previousColor,
                  value: number(finite(active.previous), { maximumFractionDigits: 2 }),
                },
                {
                  name: 'Δ',
                  color: 'var(--text-tertiary)',
                  value:
                    change === null ? '—' : (change > 0 ? '+' : '') + number(change, { maximumFractionDigits: 1 }) + '%',
                },
              ]}
            />
          )}
        </div>
      </div>
    </figure>
  )
}
/* ------------------------- stacked balance (net worth) --------------------- */

/**
 * StackedBalanceChart — net worth over time, split by account.
 *
 * The same stack as StackedAreaChart, read as a balance: the whole stack is net
 * worth and each band is one account's share of it. Positive accounts stack
 * upward from zero and negative ones downward, so a credit line does not eat
 * the savings above it.
 */
function StackedBalanceChartImpl({
  points,
  series,
  height = 200,
  className,
  ariaLabel,
}: {
  points: Array<{ label: string } & Record<string, string | number | null>>
  series: ColoredSeries[]
  height?: number
  className?: string
  ariaLabel: string
}) {
  const { number } = useI18n()
  const compact = useCompactNumber()
  const reduced = Boolean(useReducedMotion())
  const { ref, width } = useChartWidth()
  const [node, setNode] = useState<HTMLDivElement | null>(null)
  const phase = useEntrance(node, reduced)
  const [hover, setHover] = useState<number | null>(null)

  const plot = useMemo(() => {
    const plotWidth = Math.max(width - PAD.left - PAD.right, 0)
    const plotHeight = Math.max(height - PAD.top - PAD.bottom, 0)
    const xs = pointXs(points.length, PAD.left, plotWidth)

    let up = points.map(() => 0)
    let down = points.map(() => 0)
    const totals = points.map(() => 0)
    const bands = series.map((item) => {
      const own = points.map((point) => pointValue(point as Record<string, unknown>, item.key))
      const base = own.map((value, index) => (value >= 0 ? up[index] : down[index]))
      const edge = own.map((value, index) => (value >= 0 ? up[index] + value : down[index] + value))
      up = up.map((value, index) => (own[index] >= 0 ? value + own[index] : value))
      down = down.map((value, index) => (own[index] < 0 ? value + own[index] : value))
      for (let index = 0; index < points.length; index += 1) totals[index] += own[index]
      return { key: item.key, name: item.name, color: item.color, own, base, edge }
    })

    const numbers: number[] = [0]
    for (const band of bands) numbers.push(...band.base, ...band.edge)
    const [lo, hi] = valueDomain(numbers)
    const y = scaleLinear().domain([lo, hi]).range([PAD.top + plotHeight, PAD.top])
    const ticks = niceTicks(lo, hi, TICKS)

    return {
      plotWidth,
      plotHeight,
      xs,
      y,
      totals,
      ticks: ticks.length >= 2 ? ticks : [lo, hi],
      bands: bands.map((band) => ({
        ...band,
        lowerYs: band.base.map((value) => y(value)),
        upperYs: band.edge.map((value) => y(value)),
        d: bandAreaPath(
          xs,
          band.base.map((value) => y(value)),
          band.edge.map((value) => y(value)),
        ),
      })),
    }
  }, [height, points, series, width])

  const onMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    setHover(nearestIndex(plot.xs, pointerX(event), PAD.left, plot.plotWidth))
  }

  const active = hover === null ? null : points[hover]

  if (!points.length || !series.length) return <NoData height={height} className={className} />

  return (
    <figure className={cn('m-0 w-full', className)} role="img" aria-label={ariaLabel}>
      <div ref={ref} className="w-full overflow-x-hidden" style={{ height }}>
        <div
          ref={setNode}
          className="relative h-full w-full"
          data-chart="stacked-balance"
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
        >
          {width > 0 && (
            <svg width={width} height={height} role="presentation" className="block overflow-visible">
              <ValueAxis
                ticks={plot.ticks}
                gutter={PAD.left - 6}
                plotLeft={PAD.left}
                plotRight={PAD.left + plot.plotWidth}
                at={plot.y}
                format={compact}
              />
              <ZeroLine at={plot.y} plotLeft={PAD.left} plotRight={PAD.left + plot.plotWidth} ticks={plot.ticks} />

              {plot.bands.map((band, index) => {
                if (!band.d) return null
                return (
                  <motion.path
                    key={band.key}
                    d={band.d}
                    data-series-path={band.key}
                    fill={band.color}
                    fillOpacity={hover === null ? 0.62 : 0.85}
                    stroke={band.color}
                    strokeWidth={1}
                    initial={reduced || phase !== 'drawing' ? false : { opacity: 0, y: RISE }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={
                      phase === 'drawing' && !reduced
                        ? {
                            duration: drawTransition.duration,
                            ease: EASE_DRAW,
                            delay: Math.min(index, MAX_STAGGER_ITEMS - 1) * STAGGER_CHILDREN,
                          }
                        : { duration: reduced ? 0 : durations.base, ease: EASE_OUT }
                    }
                  />
                )
              })}

              {hover !== null && (
                <g>
                  <line
                    x1={plot.xs[hover]}
                    x2={plot.xs[hover]}
                    y1={PAD.top}
                    y2={PAD.top + plot.plotHeight}
                    stroke="var(--border-strong)"
                    strokeDasharray="3 4"
                  />
                  {plot.bands.map((band) => {
                    const cy = band.upperYs[hover]
                    if (!Number.isFinite(cy)) return null
                    return (
                      <motion.circle
                        key={band.key}
                        cx={plot.xs[hover]}
                        cy={cy}
                        fill={band.color}
                        stroke="var(--bg-base)"
                        strokeWidth={2}
                        initial={reduced ? { r: 3 } : { r: 0 }}
                        animate={{ r: 3 }}
                        transition={reduced ? { duration: 0 } : spring.soft}
                      />
                    )
                  })}
                </g>
              )}

              <PeriodAxis
                labels={points.map((point) => String(point.label ?? ''))}
                xs={plot.xs}
                y={PAD.top + plot.plotHeight}
                plotWidth={plot.plotWidth}
              />
            </svg>
          )}

          {active && hover !== null && (
            <TooltipCard
              x={plot.xs[hover]}
              y={Math.max(Math.min(...plot.bands.map((band) => band.lowerYs[hover] ?? PAD.top)) - 12, 0)}
              width={width}
              height={height}
              title={String(active.label)}
              rows={[
                ...plot.bands.map((band) => ({
                  name: band.name,
                  color: band.color,
                  value: number(band.own[hover] ?? 0, { maximumFractionDigits: 2 }),
                })),
                {
                  name: 'Σ',
                  color: 'var(--text-tertiary)',
                  value: number(plot.totals[hover] ?? 0, { maximumFractionDigits: 2 }),
                },
              ]}
            />
          )}
        </div>
      </div>
    </figure>
  )
}
/* ---------------------------- calendar heatmap ----------------------------- */

/** How many levels of intensity a day can take (0 is "nothing spent"). */
const HEAT_LEVELS = 5
/** The intensity of each level, from --negative-soft up to --negative. */
const HEAT_FILL = [
  'var(--negative-soft)',
  'color-mix(in oklab, var(--negative) 34%, var(--negative-soft))',
  'color-mix(in oklab, var(--negative) 58%, var(--negative-soft))',
  'color-mix(in oklab, var(--negative) 80%, var(--negative-soft))',
  'var(--negative)',
] as const
/** Cell edge and the gap between cells, in px. */
const HEAT_CELL = 13
const HEAT_GAP = 3
const DAY_MS = 86_400_000

/** YYYY-MM-DD as a local date; an unreadable string is left out, not thrown on. */
function parseDay(date: string): { time: number; weekday: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date)
  if (!match) return null
  const time = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).getTime()
  if (!Number.isFinite(time)) return null
  return { time, weekday: (new Date(time).getDay() + 6) % 7 }
}

/**
 * CalendarHeatmap — what was spent on each day, as a GitHub-style grid.
 *
 * Columns are weeks (Monday on top), rows are weekdays. A day takes one of
 * HEAT_LEVELS intensities of --negative, from --negative-soft up, so the
 * calendar reads as density. Every cell is a button: it takes keyboard focus,
 * answers Enter / Space, and carries its date and amount as an accessible name.
 */
function CalendarHeatmapImpl({
  days,
  ariaLabel,
  className,
  onSelectDay,
}: {
  days: HeatmapDay[]
  ariaLabel: string
  className?: string
  onSelectDay?: (date: string) => void
}) {
  const { number, locale } = useI18n()
  const reduced = Boolean(useReducedMotion())
  const { ref, width } = useChartWidth()
  const [node, setNode] = useState<HTMLDivElement | null>(null)
  const phase = useEntrance(node, reduced)
  const [hover, setHover] = useState<number | null>(null)

  const grid = useMemo(() => {
    const cells = days
      .map((day) => ({ date: day.date, value: finite(day.value), parsed: parseDay(day.date) }))
      .filter((day) => day.parsed !== null)
      .sort((a, b) => (a.parsed && b.parsed ? a.parsed.time - b.parsed.time : 0))
    if (!cells.length) return null

    /* The calendar starts on the Monday of the first day's week, so every
       column is a full week and the weekday rows line up. */
    const first = cells[0].parsed as { time: number; weekday: number }
    const start = first.time - first.weekday * DAY_MS
    const last = cells[cells.length - 1].parsed as { time: number; weekday: number }
    const weeks = Math.floor((last.time - start) / DAY_MS / 7) + 1
    const peak = cells.reduce((max, day) => Math.max(max, Math.abs(day.value)), 0)

    const placed = cells.map((day) => {
      const { time } = day.parsed as { time: number; weekday: number }
      const offset = Math.round((time - start) / DAY_MS)
      const ratio = peak > 0 ? Math.abs(day.value) / peak : 0
      const level = day.value <= 0 || peak <= 0 ? 0 : Math.min(HEAT_LEVELS, Math.max(1, Math.ceil(ratio * HEAT_LEVELS)))
      /* Monday is the top row, as on a wall calendar: the weekday index counts
         from Monday, so it is flipped for the drawing order. */
      return { date: day.date, value: day.value, column: Math.floor(offset / 7), row: 6 - (offset % 7), level }
    })
    return { cells: placed, weeks }
  }, [days])

  const formatDay = (date: string) => {
    const parsed = parseDay(date)
    return parsed ? new Date(parsed.time).toLocaleDateString(locale, { day: 'numeric', month: 'short' }) : date
  }

  if (!grid) return <NoData height={HEAT_CELL * 7 + HEAT_GAP * 6} className={className} />

  const active = hover === null ? null : grid.cells[hover]
  const height = HEAT_CELL * 7 + HEAT_GAP * 6
  /* The cells take the width of the card: whatever is left after the gaps is
     shared between the weeks, and the pill radius is capped so a wide cell does
     not turn into a lozenge. A grid too narrow to spread falls back to the
     fixed cell and scrolls instead of shrinking to nothing. */
  const natural = grid.weeks * (HEAT_CELL + HEAT_GAP) - HEAT_GAP
  const cell =
    width > 0 && grid.weeks > 0 ? Math.max(HEAT_CELL, Math.floor((width - (grid.weeks - 1) * HEAT_GAP) / grid.weeks)) : HEAT_CELL
  const radius = Math.min(3, cell / 3)
  const span = grid.weeks * (cell + HEAT_GAP) - HEAT_GAP
  const box = Math.max(span, 0)

  return (
    <figure className={cn('m-0 w-full overflow-x-auto', className)} role="img" aria-label={ariaLabel}>
      <div ref={ref} className="w-full" style={{ minWidth: natural }}>
        <div
          ref={setNode}
          className="relative"
          style={{ width: '100%', height }}
          data-chart="calendar-heatmap"
          onPointerLeave={() => setHover(null)}
        >
        <svg width={box} height={height} role="presentation" className="block overflow-visible">
          {grid.cells.map((day, index) => (
            <motion.rect
              key={day.date}
              data-cell={day.date}
              data-level={day.level}
              x={day.column * (cell + HEAT_GAP)}
              y={day.row * (HEAT_CELL + HEAT_GAP)}
              width={cell}
              height={HEAT_CELL}
              rx={radius}
              ry={radius}
              fill={day.level === 0 ? 'var(--surface-3)' : HEAT_FILL[day.level - 1]}
              role="button"
              tabIndex={0}
              aria-label={formatDay(day.date) + ' — ' + number(day.value, { maximumFractionDigits: 2 })}
              className="cursor-pointer outline-none focus-visible:stroke-2 focus-visible:stroke-[var(--focus-ring)]"
              initial={reduced || phase !== 'drawing' ? false : { opacity: 0 }}
              animate={{ opacity: hover === null || hover === index ? 1 : 0.5 }}
              transition={
                phase === 'drawing' && !reduced
                  ? {
                      duration: durations.base,
                      ease: EASE_OUT,
                      delay: Math.min(day.column, MAX_STAGGER_ITEMS - 1) * STAGGER_CHILDREN,
                    }
                  : { duration: reduced ? 0 : durations.fast, ease: EASE_OUT }
              }
              onPointerEnter={() => setHover(index)}
              onClick={() => onSelectDay?.(day.date)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  onSelectDay?.(day.date)
                }
              }}
            />
          ))}
        </svg>

          {active && (
            <div className="pointer-events-none absolute bottom-full left-0 z-10 mb-1.5">
              <div className="glass glass--sm whitespace-nowrap rounded-sm px-2.5 py-1.5 text-caption text-fg-primary shadow-md">
                <p className="font-medium">{formatDay(active.date)}</p>
                <p className="tabular-nums text-fg-secondary">{number(active.value, { maximumFractionDigits: 2 })}</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </figure>
  )
}

/*
 * Chart component caching: a page re-renders on any state change (filters,
 * menus, toasts), while a chart depends on its props alone. memo keeps the svg
 * out of that path. The data itself is not cached.
 */
export const StackedAreaChart = memo(StackedAreaChartImpl)
export const CalendarHeatmap = memo(CalendarHeatmapImpl)
export const WaterfallChart = memo(WaterfallChartImpl)
export const DeltaBarChart = memo(DeltaBarChartImpl)
export const StackedBalanceChart = memo(StackedBalanceChartImpl)

/*
 * Chart component caching: a page re-renders on any state change (filters,
 * menus, toasts), while a chart depends on its points alone. memo keeps the
 * svg out of that path. The data itself is not cached.
 */
export const LineChart = memo(LineChartImpl)
export const BarChart = memo(BarChartImpl)
export const ValueBarChart = memo(ValueBarChartImpl)
export const DonutChart = memo(DonutChartImpl)
