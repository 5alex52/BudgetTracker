import { Wordmark, Logo } from '@/components/brand/Logo'
import { GlassBackdrop } from '@/components/glass/GlassBackdrop'

/**
 * First screen while the session and the reference data load.
 *
 * A skeleton of the real layout (rail, top bar, KPI cards) rather than a
 * "Loading…" line: the page doesn't jump when the data arrives, and the wait
 * reads as "content is coming", not as an error state.
 */
export function SessionGateSkeleton() {
  return (
    <div className="relative min-h-dvh" aria-busy="true">
      <GlassBackdrop />

      {/* Left rail (md+): same geometry as SideRail */}
      <div className="fixed bottom-3 left-3 top-3 z-[var(--z-nav)] hidden w-[var(--rail-w)] flex-col items-center gap-3 rounded-xl border border-stroke-subtle bg-[var(--glass-bg-regular)] p-1.5 pt-3 md:flex">
        <Logo size={36} />
        {Array.from({ length: 6 }).map((_, index) => (
          <span key={index} className="skeleton size-6 rounded-md opacity-60" />
        ))}
      </div>

      <div className="relative z-[1] flex min-h-dvh flex-col md:pl-[calc(var(--rail-w)+12px)]">
        {/* Top bar */}
        <div className="sticky top-3 z-[var(--z-nav)] mx-3 mb-3 flex h-[var(--topbar-h)] items-center gap-3 rounded-xl border border-stroke-subtle bg-[var(--glass-bg-regular)] px-3 md:ml-[calc(var(--rail-w)+16px)] md:mr-4">
          <Wordmark size={24} />
          <div className="ml-auto flex items-center gap-2">
            <span className="skeleton h-8 w-20 rounded-pill opacity-70" />
            <span className="skeleton size-8 rounded-pill opacity-70" />
          </div>
        </div>

        <div className="mx-auto w-full max-w-container flex-1 px-4 pt-6 md:px-6">
          {/* Account cards */}
          <div className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <div
                key={index}
                className="flex h-[50px] flex-col justify-center gap-2 rounded-md bg-[var(--card-bg)] px-3"
              >
                <span className="skeleton h-2.5 w-16 rounded-pill" />
                <span className="skeleton h-3.5 w-24 rounded-pill" />
              </div>
            ))}
          </div>

          {/* KPI card + chart card */}
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="content-card p-5 lg:col-span-2">
              <span className="skeleton h-4 w-32 rounded-pill" />
              <div className="mt-5 grid grid-cols-3 gap-3">
                {Array.from({ length: 3 }).map((_, index) => (
                  <div key={index} className="flex flex-col gap-2">
                    <span className="skeleton h-2.5 w-14 rounded-pill" />
                    <span className="skeleton h-4 w-20 rounded-pill" />
                  </div>
                ))}
              </div>
              <span className="skeleton mt-5 block h-[120px] w-full rounded-md" />
            </div>
            <div className="content-card p-5">
              <span className="skeleton h-4 w-28 rounded-pill" />
              <span className="skeleton mt-5 block h-[150px] w-full rounded-md" />
            </div>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {Array.from({ length: 2 }).map((_, index) => (
              <div key={index} className="content-card p-5">
                <span className="skeleton h-4 w-24 rounded-pill" />
                <span className="skeleton mt-4 block h-6 w-32 rounded-pill" />
                <span className="skeleton mt-4 block h-[110px] w-full rounded-md" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
