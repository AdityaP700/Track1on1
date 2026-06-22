'use client';

import React from 'react';

/**
 * Small white L-shaped ticks at each corner of an `.ef-card`. Always faintly
 * visible, brighten on card hover (see `.ef-card:hover .ef-corner` in
 * globals.css). Must be a direct child of a `position: relative` `.ef-card`.
 */
export function CardCorners() {
  return (
    <>
      <span className="ef-corner ef-corner-tl" />
      <span className="ef-corner ef-corner-tr" />
      <span className="ef-corner ef-corner-bl" />
      <span className="ef-corner ef-corner-br" />
    </>
  );
}
