export function SkeletonBlock({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-xl bg-surface-muted ${className}`}
    />
  );
}

export function DiscoverySkeleton() {
  return (
    <div className="space-y-7" aria-busy="true" aria-label="Loading events">
      {/* Featured Card Skeleton */}
      <div className="rounded-3xl bg-surface border border-line p-6 sm:p-7 space-y-5">
        <div className="flex items-center justify-between">
          <SkeletonBlock className="h-6 w-24 rounded-full" />
          <SkeletonBlock className="h-4 w-28" />
        </div>
        <SkeletonBlock className="h-7 w-2/3" />
        <div className="grid grid-cols-3 gap-4 py-4 border-y border-line">
          <div className="space-y-2">
            <SkeletonBlock className="h-5 w-20" />
            <SkeletonBlock className="h-3 w-16" />
          </div>
          <div className="flex items-center justify-center">
            <SkeletonBlock className="h-3 w-20 rounded-full" />
          </div>
          <div className="space-y-2 flex flex-col items-end">
            <SkeletonBlock className="h-5 w-20" />
            <SkeletonBlock className="h-3 w-12" />
          </div>
        </div>
        <div className="flex items-center justify-between">
          <SkeletonBlock className="h-4 w-44" />
          <SkeletonBlock className="h-9 w-28 rounded-full" />
        </div>
      </div>

      {/* Grid Cards Skeleton */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {[1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="bg-surface rounded-3xl border border-line p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <SkeletonBlock className="h-5 w-20 rounded-full" />
              <SkeletonBlock className="h-4 w-24" />
            </div>
            <SkeletonBlock className="h-6 w-3/4" />
            <SkeletonBlock className="h-3 w-full" />
            <div className="pt-3 border-t border-line flex items-center justify-between">
              <SkeletonBlock className="h-3 w-24" />
              <SkeletonBlock className="h-3 w-20" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function EventDetailSkeleton() {
  return (
    <div
      className="grid grid-cols-1 lg:grid-cols-12 gap-6"
      aria-busy="true"
      aria-label="Loading event details"
    >
      <div className="lg:col-span-6 bg-surface rounded-3xl border border-line p-6 space-y-4">
        <SkeletonBlock className="h-6 w-24 rounded-full" />
        <SkeletonBlock className="h-8 w-4/5" />
        <SkeletonBlock className="h-4 w-2/3" />
        <SkeletonBlock className="h-4 w-1/2" />
        <div className="pt-4 border-t border-line space-y-2">
          <SkeletonBlock className="h-3.5 w-full" />
          <SkeletonBlock className="h-3.5 w-5/6" />
        </div>
      </div>

      <div className="lg:col-span-6 space-y-3">
        {[1, 2].map((idx) => (
          <div
            key={idx}
            className="bg-surface rounded-3xl border border-line p-5 flex items-center justify-between"
          >
            <div className="space-y-2">
              <SkeletonBlock className="h-5 w-32" />
              <SkeletonBlock className="h-3 w-24" />
            </div>
            <div className="flex flex-col items-end gap-2">
              <SkeletonBlock className="h-6 w-16" />
              <SkeletonBlock className="h-8 w-24 rounded-full" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function BookingsSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading bookings">
      {[1, 2, 3].map((idx) => (
        <div
          key={idx}
          className="bg-surface rounded-3xl border border-line p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <SkeletonBlock className="h-5 w-20 rounded-full" />
              <SkeletonBlock className="h-4 w-28" />
            </div>
            <SkeletonBlock className="h-5 w-52" />
            <SkeletonBlock className="h-3.5 w-36" />
          </div>
          <SkeletonBlock className="h-9 w-32 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function TicketWalletSkeleton() {
  return (
    <div
      className="grid grid-cols-1 md:grid-cols-2 gap-10 justify-items-center"
      aria-busy="true"
      aria-label="Loading ticket passes"
    >
      {[1, 2].map((idx) => (
        <div key={idx} className="w-full max-w-sm">
          <div className="mb-3 px-1 space-y-1.5">
            <SkeletonBlock className="h-3 w-32" />
            <SkeletonBlock className="h-6 w-52" />
          </div>
          <div className="w-[88%] mx-auto h-3 rounded-t-2xl bg-surface-muted -mb-1" />
          <div className="bg-surface rounded-3xl border border-line overflow-hidden">
            <div className="p-6 space-y-5">
              <div className="flex items-start justify-between">
                <div className="space-y-1.5">
                  <SkeletonBlock className="h-3 w-16" />
                  <SkeletonBlock className="h-6 w-36" />
                </div>
                <SkeletonBlock className="h-6 w-16 rounded-full" />
              </div>
              <div className="space-y-2">
                <div className="flex justify-between">
                  <SkeletonBlock className="h-3 w-14" />
                  <SkeletonBlock className="h-3 w-12" />
                  <SkeletonBlock className="h-3 w-14" />
                </div>
                <SkeletonBlock className="h-2 w-full rounded-full" />
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1">
                <SkeletonBlock className="h-9 w-full" />
                <SkeletonBlock className="h-9 w-full" />
                <SkeletonBlock className="h-9 w-full" />
              </div>
            </div>
            <div className="relative flex items-center">
              <div className="w-7 h-7 rounded-full bg-canvas border-r border-line -ml-3.5 shrink-0" />
              <div className="flex-1 border-t-2 border-dashed border-line mx-1" />
              <div className="w-7 h-7 rounded-full bg-canvas border-l border-line -mr-3.5 shrink-0" />
            </div>
            <div className="p-6 flex justify-center">
              <SkeletonBlock className="w-28 h-28 rounded-2xl" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function CardListSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading content">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="bg-surface rounded-3xl border border-line p-5 flex items-center justify-between gap-4"
        >
          <div className="space-y-2 flex-1">
            <SkeletonBlock className="h-4 w-24 rounded-full" />
            <SkeletonBlock className="h-5 w-48" />
          </div>
          <SkeletonBlock className="h-8 w-24 rounded-full shrink-0" />
        </div>
      ))}
    </div>
  );
}
