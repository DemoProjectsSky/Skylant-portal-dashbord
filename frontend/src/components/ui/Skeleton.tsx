import type { CSSProperties } from "react";

/** Grey shimmering placeholder. Animation is disabled automatically for people who prefer reduced motion. */
export function Skeleton({ width, height = 14, radius = 6, style, className = "" }: { width?: number | string; height?: number | string; radius?: number | string; style?: CSSProperties; className?: string }) {
  return <span className={`skeleton ${className}`} style={{ width, height, borderRadius: radius, ...style }} aria-hidden="true" />;
}

/** A list of rows (avatar + two lines). Used for chat lists, notifications and tables on mobile. */
export function SkeletonList({ rows = 6, avatar = true }: { rows?: number; avatar?: boolean }) {
  return <div className="skeleton-list" role="status" aria-label="Loading">
    {Array.from({ length: rows }, (_, index) => <div className="skeleton-row" key={index}>
      {avatar && <Skeleton width={40} height={40} radius="50%" />}
      <div className="skeleton-lines"><Skeleton width={`${55 + ((index * 13) % 30)}%`} /><Skeleton width={`${30 + ((index * 17) % 40)}%`} height={11} /></div>
    </div>)}
    <span className="sr-only">Loading…</span>
  </div>;
}

export function SkeletonCards({ count = 4 }: { count?: number }) {
  return <div className="skeleton-cards" role="status" aria-label="Loading">
    {Array.from({ length: count }, (_, index) => <div className="skeleton-card" key={index}><Skeleton width="45%" height={12} /><Skeleton width="30%" height={26} /><Skeleton width="60%" height={11} /></div>)}
    <span className="sr-only">Loading…</span>
  </div>;
}

export function SkeletonTable({ rows = 6, columns = 5 }: { rows?: number; columns?: number }) {
  return <div className="skeleton-table" role="status" aria-label="Loading">
    {Array.from({ length: rows }, (_, row) => <div className="skeleton-tr" key={row} style={{ gridTemplateColumns: `repeat(${columns}, 1fr)` }}>
      {Array.from({ length: columns }, (_, col) => <Skeleton key={col} width={`${50 + ((row + col * 7) % 40)}%`} />)}
    </div>)}
    <span className="sr-only">Loading…</span>
  </div>;
}

/** Page-level fallback shown while a lazy route downloads. */
export function PageSkeleton() {
  return <div className="page-skeleton"><Skeleton width={220} height={28} /><Skeleton width={340} height={13} /><SkeletonCards count={4} /><SkeletonTable rows={5} /></div>;
}

/** Chat window placeholder: alternating bubbles. */
export function SkeletonMessages() {
  return <div className="skeleton-messages" role="status" aria-label="Loading messages">
    {[60, 40, 70, 35, 55].map((width, index) => <Skeleton key={index} width={`${width}%`} height={38} radius={14} style={{ alignSelf: index % 2 ? "flex-end" : "flex-start" }} />)}
    <span className="sr-only">Loading messages…</span>
  </div>;
}
