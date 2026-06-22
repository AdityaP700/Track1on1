import { Decimal } from '@prisma/client/runtime/library';

/**
 * Attribution Engine — 5 models for revenue allocation
 *
 * Calculates how much revenue each content piece should receive based on:
 * 1. First Touch — 100% to first interaction
 * 2. Last Touch — 100% to last interaction
 * 3. Linear — Equal split across all touches
 * 4. Time Decay — Exponential weight favoring recent touches
 * 5. Position Based — 40% first + 40% last + 20% distributed middle
 */

export enum AttributionModel {
  FIRST_TOUCH = 'FIRST_TOUCH',
  LAST_TOUCH = 'LAST_TOUCH',
  LINEAR = 'LINEAR',
  TIME_DECAY = 'TIME_DECAY',
  POSITION_BASED = 'POSITION_BASED',
}

export interface Touch {
  contentId: string;
  touchedAt: Date;
  sequence: number; // 1-indexed position in journey
}

export interface AttributionResult {
  model: AttributionModel;
  allocations: Map<string, number>; // contentId -> revenue allocation
}

/**
 * First Touch Attribution
 * Give 100% credit to the first content interaction in the journey
 */
export function attributeFirstTouch(
  touches: Touch[],
  revenueUsd: number,
): Map<string, number> {
  const allocation = new Map<string, number>();

  if (touches.length === 0) return allocation;

  // Sort by timestamp to find first touch
  const sortedTouches = [...touches].sort((a, b) => a.touchedAt.getTime() - b.touchedAt.getTime());
  const firstTouch = sortedTouches[0];

  allocation.set(firstTouch.contentId, revenueUsd);
  return allocation;
}

/**
 * Last Touch Attribution
 * Give 100% credit to the last content interaction before conversion
 */
export function attributeLastTouch(
  touches: Touch[],
  revenueUsd: number,
): Map<string, number> {
  const allocation = new Map<string, number>();

  if (touches.length === 0) return allocation;

  // Sort by timestamp to find last touch
  const sortedTouches = [...touches].sort((a, b) => b.touchedAt.getTime() - a.touchedAt.getTime());
  const lastTouch = sortedTouches[0];

  allocation.set(lastTouch.contentId, revenueUsd);
  return allocation;
}

/**
 * Linear Attribution
 * Split revenue equally across all touches
 */
export function attributeLinear(
  touches: Touch[],
  revenueUsd: number,
): Map<string, number> {
  const allocation = new Map<string, number>();

  if (touches.length === 0) return allocation;

  const creditPerTouch = revenueUsd / touches.length;

  for (const touch of touches) {
    const current = allocation.get(touch.contentId) ?? 0;
    allocation.set(touch.contentId, current + creditPerTouch);
  }

  return allocation;
}

/**
 * Time Decay Attribution
 * Recent touches get more credit than older touches
 * Uses exponential decay: weight = e^(decay_rate * days_before_conversion)
 */
export function attributeTimeDecay(
  touches: Touch[],
  revenueUsd: number,
  decayRate: number = -0.5, // Adjust steepness of decay
): Map<string, number> {
  const allocation = new Map<string, number>();

  if (touches.length === 0) return allocation;

  // Find conversion time (use latest touch as proxy for conversion time)
  const conversionTime = Math.max(...touches.map((t) => t.touchedAt.getTime()));

  // Calculate weights using exponential decay
  let totalWeight = 0;
  const weights = touches.map((touch) => {
    const daysBeforeConversion = (conversionTime - touch.touchedAt.getTime()) / (1000 * 60 * 60 * 24);
    const weight = Math.exp(decayRate * daysBeforeConversion);
    totalWeight += weight;
    return weight;
  });

  // Allocate revenue proportional to weights
  touches.forEach((touch, idx) => {
    const proportion = weights[idx] / totalWeight;
    const credit = revenueUsd * proportion;
    const current = allocation.get(touch.contentId) ?? 0;
    allocation.set(touch.contentId, current + credit);
  });

  return allocation;
}

/**
 * Position-Based Attribution (U-shaped)
 * 40% to first touch, 40% to last touch, 20% distributed equally among middle touches
 */
export function attributePositionBased(
  touches: Touch[],
  revenueUsd: number,
): Map<string, number> {
  const allocation = new Map<string, number>();
  const addCredit = (contentId: string, amount: number) => {
    allocation.set(contentId, (allocation.get(contentId) ?? 0) + amount);
  };

  if (touches.length === 0) return allocation;

  const sortedTouches = [...touches].sort((a, b) => a.touchedAt.getTime() - b.touchedAt.getTime());

  if (sortedTouches.length === 1) {
    // Only one touch: 100% to that touch
    addCredit(sortedTouches[0].contentId, revenueUsd);
  } else if (sortedTouches.length === 2) {
    // Two touches: 50% each
    addCredit(sortedTouches[0].contentId, revenueUsd * 0.5);
    addCredit(sortedTouches[1].contentId, revenueUsd * 0.5);
  } else {
    // 3+ touches: 40% first + 40% last + 20% distributed among middle
    const firstTouch = sortedTouches[0];
    const lastTouch = sortedTouches[sortedTouches.length - 1];
    const middleTouches = sortedTouches.slice(1, -1);

    const firstCredit = revenueUsd * 0.4;
    const lastCredit = revenueUsd * 0.4;
    const middleCredit = revenueUsd * 0.2;
    const creditPerMiddle = middleCredit / middleTouches.length;

    addCredit(firstTouch.contentId, firstCredit);
    addCredit(lastTouch.contentId, lastCredit);

    for (const touch of middleTouches) {
      addCredit(touch.contentId, creditPerMiddle);
    }
  }

  return allocation;
}

/**
 * Calculate all 5 attribution models for a single conversion
 */
export function calculateMultipleAttributions(
  touches: Touch[],
  revenueUsd: number,
): Map<AttributionModel, Map<string, number>> {
  return new Map([
    [AttributionModel.FIRST_TOUCH, attributeFirstTouch(touches, revenueUsd)],
    [AttributionModel.LAST_TOUCH, attributeLastTouch(touches, revenueUsd)],
    [AttributionModel.LINEAR, attributeLinear(touches, revenueUsd)],
    [AttributionModel.TIME_DECAY, attributeTimeDecay(touches, revenueUsd)],
    [AttributionModel.POSITION_BASED, attributePositionBased(touches, revenueUsd)],
  ]);
}

/**
 * Aggregate attributions across all conversions
 * Returns total attributed revenue per content per model
 */
export function aggregateAttributions(
  allAllocations: Map<AttributionModel, Map<string, number>>,
): Map<string, Map<AttributionModel, number>> {
  const result = new Map<string, Map<AttributionModel, number>>();

  for (const [model, allocations] of allAllocations) {
    for (const [contentId, amount] of allocations) {
      if (!result.has(contentId)) {
        result.set(contentId, new Map());
      }
      result.get(contentId)!.set(model, (result.get(contentId)?.get(model) ?? 0) + amount);
    }
  }

  return result;
}

/**
 * Format attributions for database storage
 */
export function formatAttributionForDb(
  contentId: string,
  model: AttributionModel,
  revenueUsd: number,
): {
  contentId: string;
  modelType: string;
  revenueUsd: Decimal;
} {
  return {
    contentId,
    modelType: model,
    revenueUsd: new Decimal(revenueUsd.toFixed(2)),
  };
}
