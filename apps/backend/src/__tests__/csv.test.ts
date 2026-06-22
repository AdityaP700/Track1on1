import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, csvRow } from '../services/csv.js';

describe('csvCell', () => {
  it('wraps plain values in quotes', () => {
    assert.equal(csvCell('hello'), '"hello"');
    assert.equal(csvCell(42), '"42"');
    assert.equal(csvCell(true), '"true"');
  });

  it('renders null/undefined as empty quoted cell', () => {
    assert.equal(csvCell(null), '""');
    assert.equal(csvCell(undefined), '""');
  });

  it('escapes embedded double quotes by doubling them', () => {
    assert.equal(csvCell('he said "hi"'), '"he said ""hi"""');
  });

  it('keeps commas and newlines safe inside quotes', () => {
    assert.equal(csvCell('a,b'), '"a,b"');
    assert.equal(csvCell('line1\nline2'), '"line1\nline2"');
  });
});

describe('csvRow', () => {
  it('joins escaped cells with commas', () => {
    assert.equal(csvRow(['a', 'b,c', 'd"e']), '"a","b,c","d""e"');
  });
});
