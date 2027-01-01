import React from 'react';

/** Shared buyer rule: a tier with no remaining tickets is sold out. */
export function SoldOutBadge({ soldOut }: { soldOut: boolean }) {
  if (!soldOut) return null;
  return (
    <span className="sold-out-badge" role="status">
      Sold out
    </span>
  );
}
