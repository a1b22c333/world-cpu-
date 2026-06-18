export function parseArray(value) {
  if (Array.isArray(value)) return value;
  if (value == null || value === '') return [];
  if (typeof value !== 'string') return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function parseWorldCupSlug(slug) {
  const match = String(slug || '').match(/^fifwc-([a-z0-9]+)-([a-z0-9]+)-(\d{4}-\d{2}-\d{2})-/i);
  if (!match) return null;
  const [, homeCode, awayCode, date] = match;
  return {
    key: `fifwc-${homeCode}-${awayCode}-${date}`.toLowerCase(),
    homeCode: homeCode.toLowerCase(),
    awayCode: awayCode.toLowerCase(),
    date,
  };
}

export function resolvedYesPrice(market) {
  const outcomes = parseArray(market?.outcomes).map((outcome) => String(outcome).toLowerCase());
  const prices = parseArray(market?.outcomePrices);
  const index = outcomes.includes('yes') ? outcomes.indexOf('yes') : 0;
  const price = Number(prices[index]);
  return Number.isFinite(price) ? price : null;
}

export function resolvedOverPrice(market) {
  const outcomes = parseArray(market?.outcomes).map((outcome) => String(outcome).toLowerCase());
  const prices = parseArray(market?.outcomePrices);
  const index = outcomes.includes('over') ? outcomes.indexOf('over') : 0;
  const price = Number(prices[index]);
  return Number.isFinite(price) ? price : null;
}

export function firstClobTokenId(market) {
  const tokenIds = parseArray(market?.clobTokenIds);
  return tokenIds[0] == null ? '' : String(tokenIds[0]);
}

export function thresholdFromSlug(slug) {
  const match = String(slug || '').match(/-(\d+)pt(\d+)$/);
  if (!match) return null;
  return Number(`${match[1]}.${match[2]}`);
}

export function inferGoalsFromSettledTeamTotals(lines) {
  const overs = lines
    .filter(([, overPrice]) => Number(overPrice) >= 0.99)
    .map(([threshold]) => Number(threshold));
  const unders = lines
    .filter(([, overPrice]) => Number(overPrice) <= 0.01)
    .map(([threshold]) => Number(threshold));

  if (overs.length) return Math.floor(Math.max(...overs) + 0.5);
  if (unders.length && Math.min(...unders) === 0.5) return 0;
  return null;
}

export function summarizeHistoryRows(rows) {
  const validRows = rows.filter((row) => row.complete);
  const hits = validRows.filter((row) => row.hit).length;
  return {
    matches: rows.length,
    validMatches: validRows.length,
    hits,
    accuracy: validRows.length ? hits / validRows.length : null,
    actualDraws: rows.filter((row) => row.actual === 'Draw').length,
    predictedDraws: rows.filter((row) => row.predicted === 'Draw').length,
    nonDrawUpsets: rows.filter((row) => !row.hit && row.actual !== 'Draw').length,
  };
}
