import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildDateOptions, filterMatchesByDate, matchDateKey } from '../ui-utils.mjs';

const matches = [
  {
    title: 'Canada vs. Qatar',
    date: '2026-06-18',
    endDate: '2026-06-18T22:00:00Z',
  },
  {
    title: 'Mexico vs. Korea Republic',
    date: '',
    endDate: '2026-06-19T01:00:00Z',
  },
  {
    title: 'Brazil vs. Haiti',
    date: '2026-06-19',
    endDate: '2026-06-20T00:30:00Z',
  },
];

test('matchDateKey prefers explicit match date', () => {
  assert.equal(matchDateKey(matches[0]), '2026-06-18');
});

test('matchDateKey falls back to end date', () => {
  assert.equal(matchDateKey(matches[1]), '2026-06-19');
});

test('buildDateOptions returns all plus sorted date counts', () => {
  assert.deepEqual(buildDateOptions(matches), [
    { key: 'all', label: '全部日期', count: 3 },
    { key: '2026-06-18', label: '2026-06-18', count: 1 },
    { key: '2026-06-19', label: '2026-06-19', count: 2 },
  ]);
});

test('filterMatchesByDate keeps all or selected date only', () => {
  assert.equal(filterMatchesByDate(matches, 'all').length, 3);
  assert.deepEqual(
    filterMatchesByDate(matches, '2026-06-19').map((match) => match.title),
    ['Mexico vs. Korea Republic', 'Brazil vs. Haiti'],
  );
});
