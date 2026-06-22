import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AttributionModel,
  attributeFirstTouch,
  attributeLastTouch,
  attributeLinear,
  attributePositionBased,
  attributeTimeDecay,
  calculateMultipleAttributions,
  formatAttributionForDb,
  type Touch,
} from '../attribution.js';

const total = (allocation: Map<string, number>) =>
  [...allocation.values()].reduce((sum, amount) => sum + amount, 0);

const assertClose = (actual: number, expected: number) => {
  assert.ok(Math.abs(actual - expected) < 0.001, `${actual} should be close to ${expected}`);
};

describe('attribution engine', () => {
  const touches: Touch[] = [
    { contentId: 'video-b', touchedAt: new Date('2026-06-03T00:00:00Z'), sequence: 2 },
    { contentId: 'video-a', touchedAt: new Date('2026-06-01T00:00:00Z'), sequence: 1 },
    { contentId: 'video-c', touchedAt: new Date('2026-06-04T00:00:00Z'), sequence: 3 },
  ];

  it('allocates first-touch, last-touch, and linear revenue correctly', () => {
    assert.deepEqual([...attributeFirstTouch(touches, 300)], [['video-a', 300]]);
    assert.deepEqual([...attributeLastTouch(touches, 300)], [['video-c', 300]]);

    const linear = attributeLinear(touches, 300);
    assertClose(linear.get('video-a') ?? 0, 100);
    assertClose(linear.get('video-b') ?? 0, 100);
    assertClose(linear.get('video-c') ?? 0, 100);
    assertClose(total(linear), 300);
  });

  it('allocates position-based revenue without losing repeated content credit', () => {
    const repeated: Touch[] = [
      { contentId: 'video-a', touchedAt: new Date('2026-06-01T00:00:00Z'), sequence: 1 },
      { contentId: 'video-b', touchedAt: new Date('2026-06-02T00:00:00Z'), sequence: 2 },
      { contentId: 'video-a', touchedAt: new Date('2026-06-03T00:00:00Z'), sequence: 3 },
    ];

    const allocation = attributePositionBased(repeated, 1000);
    assertClose(allocation.get('video-a') ?? 0, 800);
    assertClose(allocation.get('video-b') ?? 0, 200);
    assertClose(total(allocation), 1000);
  });

  it('keeps time-decay allocations revenue-neutral while favoring recent touches', () => {
    const allocation = attributeTimeDecay(touches, 300);
    assertClose(total(allocation), 300);
    assert.ok((allocation.get('video-c') ?? 0) > (allocation.get('video-a') ?? 0));
  });

  it('calculates all five models for a conversion', () => {
    const result = calculateMultipleAttributions(touches, 300);

    assert.equal(result.size, 5);
    for (const model of Object.values(AttributionModel)) {
      assert.ok(result.has(model));
      assertClose(total(result.get(model)!), 300);
    }
  });

  it('formats attribution rows for database writes', () => {
    const row = formatAttributionForDb('video-a', AttributionModel.LINEAR, 12.345);
    assert.equal(row.contentId, 'video-a');
    assert.equal(row.modelType, AttributionModel.LINEAR);
    assert.equal(row.revenueUsd.toString(), '12.35');
  });
});
