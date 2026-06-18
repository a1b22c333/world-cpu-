import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  inferGoalsFromSettledTeamTotals,
  parseWorldCupSlug,
  resolvedYesPrice,
  summarizeHistoryRows,
} from '../history-utils.mjs';

test('parseWorldCupSlug extracts teams and date', () => {
  assert.deepEqual(parseWorldCupSlug('fifwc-mex-rsa-2026-06-11-draw'), {
    key: 'fifwc-mex-rsa-2026-06-11',
    homeCode: 'mex',
    awayCode: 'rsa',
    date: '2026-06-11',
  });
});

test('resolvedYesPrice reads the Yes settlement value', () => {
  assert.equal(
    resolvedYesPrice({
      outcomes: '["Yes","No"]',
      outcomePrices: '["1","0"]',
    }),
    1,
  );
});

test('inferGoalsFromSettledTeamTotals converts half-goal lines to score', () => {
  assert.equal(
    inferGoalsFromSettledTeamTotals([
      [0.5, 1],
      [1.5, 1],
      [2.5, 0],
    ]),
    2,
  );
  assert.equal(
    inferGoalsFromSettledTeamTotals([
      [0.5, 0],
      [1.5, 0],
    ]),
    0,
  );
});

test('summarizeHistoryRows calculates accuracy and draw misses', () => {
  const summary = summarizeHistoryRows([
    { hit: true, actual: 'Mexico', predicted: 'Mexico', complete: true },
    { hit: false, actual: 'Draw', predicted: 'Spain', complete: true },
    { hit: false, actual: 'Australia', predicted: 'Türkiye', complete: true },
  ]);
  assert.deepEqual(summary, {
    matches: 3,
    validMatches: 3,
    hits: 1,
    accuracy: 1 / 3,
    actualDraws: 1,
    predictedDraws: 0,
    nonDrawUpsets: 1,
  });
});
