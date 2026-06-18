import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  firstClobTokenId,
  inferGoalsFromSettledTeamTotals,
  parseWorldCupSlug,
  resolvedOverPrice,
  resolvedYesPrice,
  summarizeHistoryRows,
  thresholdFromSlug,
} from './history-utils.mjs';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const PORT = Number(process.env.PORT || 4177);
const GAMMA_BASE = 'https://gamma-api.polymarket.com';
const CLOB_BASE = 'https://clob.polymarket.com';
const USER_AGENT = 'Mozilla/5.0 PolymarketWorldCupMonitor/1.0';
const MAX_TERMS = 24;
const MAX_EVENTS_PER_TERM = 16;
const MAX_CLOB_TOKENS = 300;
const MAX_BOOK_TOKENS = 120;
const SPORTS_MARKET_PAGE_LIMIT = 100;
const MAX_SPORTS_MARKETS_PER_TYPE = 1200;
const HISTORY_PRICE_CONCURRENCY = 10;
const FIFA_WORLD_CUP_TAG_ID = '102232';
const SPORTS_MARKET_TYPES = [
  'moneyline',
  'correct_score',
  'totals',
  'both_teams_to_score',
  'soccer_team_totals',
  'double_chance',
  'first_half_moneyline',
  'first_half_totals',
];

const DEFAULT_TERMS = [
  'FIFA World Cup',
  'World Cup Winner',
  'World Cup advance knockout',
  'World Cup correct score',
  'World Cup match winner',
  'Spain Cape Verde',
  'Belgium Egypt',
  'Saudi Arabia Uruguay',
  'Iran New Zealand',
  'Argentina Algeria',
  'France Senegal',
  'USA Paraguay',
  'Canada Bosnia',
];

const CATEGORY_META = {
  focus: { label: '重点盘口', order: 0 },
  matchWinner: { label: '胜平负 / Match Winner', order: 1 },
  correctScore: { label: '比分 / Correct Score', order: 2 },
  totals: { label: '总进球 / Over-Under', order: 3 },
  btts: { label: '双方进球 / BTTS', order: 4 },
  advancement: { label: '晋级 / 小组 / 决赛', order: 5 },
  futures: { label: '冠军 / 金靴 / 期货', order: 6 },
  other: { label: '其它市场', order: 7 },
};

const TEAM_CODES = {
  alg: 'Algeria',
  arg: 'Argentina',
  aus: 'Australia',
  aut: 'Austria',
  bel: 'Belgium',
  bih: 'Bosnia-Herzegovina',
  bra: 'Brazil',
  can: 'Canada',
  cdr: 'DR Congo',
  che: 'Switzerland',
  civ: "Côte d'Ivoire",
  col: 'Colombia',
  cpi: 'Cape Verde',
  cpv: 'Cape Verde',
  cvi: 'Cabo Verde',
  cze: 'Czechia',
  ecu: 'Ecuador',
  egy: 'Egypt',
  eng: 'England',
  esp: 'Spain',
  fra: 'France',
  ger: 'Germany',
  gha: 'Ghana',
  hai: 'Haiti',
  hrv: 'Croatia',
  irn: 'IR Iran',
  irq: 'Iraq',
  jor: 'Jordan',
  jpn: 'Japan',
  kr: 'Korea Republic',
  kor: 'Curaçao',
  ksa: 'Saudi Arabia',
  mar: 'Morocco',
  mex: 'Mexico',
  nld: 'Netherlands',
  nor: 'Norway',
  nzl: 'New Zealand',
  pan: 'Panama',
  par: 'Paraguay',
  prt: 'Portugal',
  qat: 'Qatar',
  rsa: 'South Africa',
  sau: 'Saudi Arabia',
  sco: 'Scotland',
  sen: 'Senegal',
  swe: 'Sweden',
  tun: 'Tunisia',
  tur: 'Türkiye',
  ury: 'Uruguay',
  usa: 'United States',
  uzb: 'Uzbekistan',
};

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function sendJson(res, status, data) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

function parseMaybeJson(value, fallback = []) {
  if (Array.isArray(value)) return value;
  if (value == null || value === '') return fallback;
  if (typeof value !== 'string') return fallback;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function toNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function formatTokenId(value) {
  if (value == null) return '';
  return String(value).trim();
}

function normalizeTerms(rawTerms) {
  const terms = String(rawTerms || '')
    .split(/\n|,/)
    .map((term) => term.trim())
    .filter(Boolean);
  return [...new Set(terms.length ? terms : DEFAULT_TERMS)].slice(0, MAX_TERMS);
}

async function fetchJson(url, options = {}) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(url, {
        ...options,
        headers: {
          accept: 'application/json',
          'user-agent': USER_AGENT,
          ...(options.headers || {}),
        },
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`${response.status} ${response.statusText}: ${text.slice(0, 180)}`);
      }
      return response.json();
    } catch (error) {
      lastError = error;
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 350));
    }
  }
  throw lastError;
}

async function gammaSearch(term, includeClosed) {
  const params = new URLSearchParams({
    q: term,
    limit_per_type: String(MAX_EVENTS_PER_TERM),
    page: '1',
    events_status: includeClosed ? 'all' : 'active',
    keep_closed_markets: includeClosed ? '1' : '0',
  });
  return fetchJson(`${GAMMA_BASE}/public-search?${params.toString()}`);
}

async function gammaSportsMarkets(marketType, includeClosed) {
  const allMarkets = [];
  for (let offset = 0; offset < MAX_SPORTS_MARKETS_PER_TYPE; offset += SPORTS_MARKET_PAGE_LIMIT) {
    const params = new URLSearchParams({
      limit: String(SPORTS_MARKET_PAGE_LIMIT),
      offset: String(offset),
      closed: includeClosed ? 'true' : 'false',
      active: 'true',
      tag_id: FIFA_WORLD_CUP_TAG_ID,
      related_tags: 'true',
      order: 'endDate',
      ascending: 'true',
    });
    params.append('sports_market_types', marketType);
    const page = await fetchJson(`${GAMMA_BASE}/markets?${params.toString()}`);
    const markets = Array.isArray(page) ? page : [];
    allMarkets.push(...markets);
    if (markets.length < SPORTS_MARKET_PAGE_LIMIT) break;
  }
  return allMarkets;
}

async function gammaClosedSportsMarkets(marketType) {
  const allMarkets = [];
  for (let offset = 0; offset < MAX_SPORTS_MARKETS_PER_TYPE; offset += SPORTS_MARKET_PAGE_LIMIT) {
    const params = new URLSearchParams({
      limit: String(SPORTS_MARKET_PAGE_LIMIT),
      offset: String(offset),
      closed: 'true',
      active: 'true',
      tag_id: FIFA_WORLD_CUP_TAG_ID,
      related_tags: 'true',
      order: 'endDate',
      ascending: 'true',
    });
    params.append('sports_market_types', marketType);
    const page = await fetchJson(`${GAMMA_BASE}/markets?${params.toString()}`);
    const markets = Array.isArray(page) ? page : [];
    allMarkets.push(...markets);
    if (markets.length < SPORTS_MARKET_PAGE_LIMIT) break;
  }
  return allMarkets;
}

function parseKickoffTimestamp(market) {
  const rawValue = market?.gameStartTime || market?.endDate;
  if (!rawValue) return null;
  const value = String(rawValue).replace(' ', 'T').replace('+00', '+00:00');
  const normalized = value.endsWith('Z') ? value.replace(/Z$/, '+00:00') : value;
  const timestamp = Date.parse(normalized);
  return Number.isFinite(timestamp) ? Math.floor(timestamp / 1000) : null;
}

function moneylineOutcomeFromSlug(market, matchInfo) {
  const suffix = String(market?.slug || '').split('-').at(-1);
  if (suffix === 'draw') return 'Draw';
  if (suffix === matchInfo.homeCode) return TEAM_CODES[matchInfo.homeCode] || matchInfo.homeCode.toUpperCase();
  if (suffix === matchInfo.awayCode) return TEAM_CODES[matchInfo.awayCode] || matchInfo.awayCode.toUpperCase();
  return market?.question || '';
}

async function clobPriceBeforeKickoff(tokenId, kickoffTimestamp) {
  if (!tokenId || !kickoffTimestamp) return null;
  const params = new URLSearchParams({
    market: tokenId,
    interval: 'max',
  });
  const result = await fetchJson(`${CLOB_BASE}/prices-history?${params.toString()}`);
  const history = Array.isArray(result?.history) ? result.history : [];
  const beforeKickoff = history
    .filter((point) => Number(point.t) <= kickoffTimestamp)
    .sort((a, b) => Number(a.t) - Number(b.t));
  const last = beforeKickoff.at(-1);
  const price = toNumber(last?.p);
  return price == null ? null : price;
}

async function mapWithConcurrency(items, limit, mapper) {
  const results = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await mapper(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

function parseMatchInfo(market) {
  const slug = String(market.slug || '');
  const match = slug.match(/^fifwc-([a-z0-9]+)-([a-z0-9]+)-(\d{4}-\d{2}-\d{2})-/i);
  if (match) {
    const [, homeCode, awayCode, date] = match;
    const home = TEAM_CODES[homeCode.toLowerCase()] || homeCode.toUpperCase();
    const away = TEAM_CODES[awayCode.toLowerCase()] || awayCode.toUpperCase();
    return {
      matchKey: `fifwc-${homeCode}-${awayCode}-${date}`.toLowerCase(),
      matchTitle: `${home} vs. ${away}`,
      matchDate: date,
      home,
      away,
    };
  }

  const question = String(market.question || '');
  const questionMatch = question.match(/^(.+?)\s+vs\.?\s+(.+?)(?::|\s+end|\s+o\/u|\s+both|\s*$)/i);
  if (questionMatch) {
    const home = questionMatch[1].replace(/^Will\s+/i, '').trim();
    const away = questionMatch[2].trim();
    const date = String(market.endDate || '').slice(0, 10);
    return {
      matchKey: `${home}-${away}-${date}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      matchTitle: `${home} vs. ${away}`,
      matchDate: date,
      home,
      away,
    };
  }

  return {
    matchKey: '',
    matchTitle: '',
    matchDate: '',
    home: '',
    away: '',
  };
}

function classifyMarket({ eventTitle, question, market }) {
  const text = `${eventTitle || ''} ${question || ''} ${market?.slug || ''} ${market?.sportsMarketType || ''}`.toLowerCase();
  const questionText = String(question || '').toLowerCase();
  const sportsMarketType = String(market?.sportsMarketType || '');
  const looksSingleMatch = /\bvs\.?\b|\s-\s/.test(text);

  if (sportsMarketType === 'moneyline' || sportsMarketType === 'first_half_moneyline') return 'matchWinner';
  if (sportsMarketType === 'correct_score') return 'correctScore';
  if (sportsMarketType === 'totals' || sportsMarketType.includes('totals') || sportsMarketType === 'soccer_team_totals') return 'totals';
  if (sportsMarketType === 'both_teams_to_score') return 'btts';
  if (/(world cup winner|win the 2026 fifa world cup|golden boot|top goalscorer|top scorer|champion|tournament winner|continent will win)/.test(text)) {
    return 'futures';
  }
  if (/correct[-\s]?score|exact score|final score|scoreline/.test(questionText)) {
    return 'correctScore';
  }
  if (/both teams to score|btts/.test(text)) {
    return 'btts';
  }
  if (/total goals|over\s+\d|under\s+\d|o\/u|goal line/.test(text)) {
    return 'totals';
  }
  if (looksSingleMatch && /(winner|match winner|to win|draw|tie|moneyline|3-way|three-way)/.test(text)) {
    return 'matchWinner';
  }
  if (/(advance|knockout|reach final|reach semi|reach quarter|group winner|win group|finish.*group)/.test(text)) {
    return 'advancement';
  }
  return 'other';
}

function makePolymarketUrl(eventSlug, marketSlug) {
  if (eventSlug) return `https://polymarket.com/event/${eventSlug}`;
  if (marketSlug) return `https://polymarket.com/market/${marketSlug}`;
  return 'https://polymarket.com';
}

function normalizeMarket(market, event) {
  const outcomes = parseMaybeJson(market.outcomes, []);
  const outcomePrices = parseMaybeJson(market.outcomePrices, []);
  const clobTokenIds = parseMaybeJson(market.clobTokenIds, []);
  const eventTitle = event?.title || market.eventTitle || '';
  const question = market.question || market.title || '';
  const category = classifyMarket({ eventTitle, question, market });
  const matchInfo = parseMatchInfo(market);
  const outcomeRows = outcomes.map((outcome, index) => ({
    outcome: String(outcome),
    price: toNumber(outcomePrices[index]),
    tokenId: formatTokenId(clobTokenIds[index]),
  }));

  return {
    id: String(market.id || market.conditionId || market.slug || `${eventTitle}:${question}`),
    conditionId: market.conditionId || '',
    question,
    slug: market.slug || '',
    eventId: event?.id ? String(event.id) : '',
    eventTitle,
    eventSlug: event?.slug || '',
    sportsMarketType: market.sportsMarketType || null,
    ...matchInfo,
    category,
    active: Boolean(market.active),
    closed: Boolean(market.closed),
    volume: toNumber(market.volume ?? market.volumeNum),
    liquidity: toNumber(market.liquidity ?? market.liquidityNum),
    startDate: market.startDate || event?.startDate || '',
    endDate: market.endDate || event?.endDate || '',
    url: makePolymarketUrl(event?.slug, market.slug),
    outcomes: outcomeRows,
  };
}

function collectSearchResult(result, term) {
  const events = [];
  const markets = [];

  for (const event of result.events || []) {
    const eventMarkets = Array.isArray(event.markets) ? event.markets : [];
    const normalizedEvent = {
      id: String(event.id || event.slug || event.title),
      title: event.title || event.question || 'Untitled event',
      slug: event.slug || '',
      active: Boolean(event.active),
      closed: Boolean(event.closed),
      volume: toNumber(event.volume),
      liquidity: toNumber(event.liquidity),
      startDate: event.startDate || '',
      endDate: event.endDate || '',
      url: makePolymarketUrl(event.slug),
      sourceTerms: [term],
      marketCount: eventMarkets.length,
    };
    events.push(normalizedEvent);
    for (const market of eventMarkets) {
      markets.push(normalizeMarket(market, event));
    }
  }

  for (const market of result.markets || []) {
    markets.push(normalizeMarket(market, null));
  }

  return { events, markets };
}

function collectDirectMarkets(markets) {
  return (Array.isArray(markets) ? markets : []).map((market) => normalizeMarket(market, null));
}

function dedupeById(items) {
  const seen = new Map();
  for (const item of items) {
    const key = item.id || item.slug || item.question;
    if (!seen.has(key)) {
      seen.set(key, item);
    } else if (item.sourceTerms && seen.get(key).sourceTerms) {
      seen.get(key).sourceTerms = [...new Set([...seen.get(key).sourceTerms, ...item.sourceTerms])];
    }
  }
  return [...seen.values()];
}

function collectTokenIds(markets) {
  const ids = [];
  for (const market of markets) {
    for (const outcome of market.outcomes) {
      if (outcome.tokenId && outcome.tokenId.length > 20) ids.push(outcome.tokenId);
    }
  }
  return [...new Set(ids)].slice(0, MAX_CLOB_TOKENS);
}

function bestBid(book) {
  const bids = Array.isArray(book?.bids) ? book.bids : [];
  return bids
    .map((bid) => ({ price: toNumber(bid.price), size: toNumber(bid.size) }))
    .filter((bid) => bid.price != null)
    .sort((a, b) => b.price - a.price)[0] || null;
}

function bestAsk(book) {
  const asks = Array.isArray(book?.asks) ? book.asks : [];
  return asks
    .map((ask) => ({ price: toNumber(ask.price), size: toNumber(ask.size) }))
    .filter((ask) => ask.price != null)
    .sort((a, b) => a.price - b.price)[0] || null;
}

async function clobPost(path, tokenIds) {
  if (!tokenIds.length) return null;
  return fetchJson(`${CLOB_BASE}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(tokenIds.map((token_id) => ({ token_id }))),
  });
}

async function enrichMarkets(markets, errors) {
  const tokenIds = collectTokenIds(markets);
  const mids = {};
  const spreads = {};
  const books = {};

  if (!tokenIds.length) return { markets, tokenCount: 0 };

  try {
    Object.assign(mids, await clobPost('/midpoints', tokenIds));
  } catch (error) {
    errors.push(`CLOB midpoints: ${error.message}`);
  }

  try {
    Object.assign(spreads, await clobPost('/spreads', tokenIds));
  } catch (error) {
    errors.push(`CLOB spreads: ${error.message}`);
  }

  try {
    const bookRows = await clobPost('/books', tokenIds.slice(0, MAX_BOOK_TOKENS));
    for (const book of Array.isArray(bookRows) ? bookRows : []) {
      books[String(book.asset_id)] = book;
    }
  } catch (error) {
    errors.push(`CLOB books: ${error.message}`);
  }

  for (const market of markets) {
    for (const outcome of market.outcomes) {
      const tokenId = outcome.tokenId;
      const book = books[tokenId];
      const bid = bestBid(book);
      const ask = bestAsk(book);
      outcome.midpoint = toNumber(mids[tokenId]);
      outcome.spread = toNumber(spreads[tokenId]);
      outcome.bestBid = bid?.price ?? null;
      outcome.bestBidSize = bid?.size ?? null;
      outcome.bestAsk = ask?.price ?? null;
      outcome.bestAskSize = ask?.size ?? null;
      outcome.lastTradePrice = toNumber(book?.last_trade_price);
    }
  }

  return { markets, tokenCount: tokenIds.length };
}

function yesProbability(market) {
  const yes = market.outcomes.find((outcome) => outcome.outcome.toLowerCase() === 'yes') || market.outcomes[0];
  return yes?.midpoint ?? yes?.price ?? null;
}

function marketDisplayLabel(market) {
  const question = market.question || '';
  if (market.sportsMarketType === 'moneyline') {
    if (/end in a draw/i.test(question)) return 'Draw';
    const winner = question.match(/^Will\s+(.+?)\s+win(?:\s+on|\?)/i);
    if (winner) return `${winner[1]} win`;
  }
  if (market.sportsMarketType === 'totals') {
    const total = question.match(/O\/U\s+([0-9.]+)/i);
    if (total) return `Total O/U ${total[1]}`;
  }
  if (market.sportsMarketType === 'both_teams_to_score') return 'Both teams to score';
  if (market.sportsMarketType === 'soccer_team_totals') {
    const teamTotal = question.match(/:\s*(.+?)\s+O\/U\s+([0-9.]+)/i);
    if (teamTotal) return `${teamTotal[1]} O/U ${teamTotal[2]}`;
  }
  return question;
}

function buildMatches(markets) {
  const grouped = new Map();
  for (const market of markets) {
    if (!market.matchKey) continue;
    if (!grouped.has(market.matchKey)) {
      grouped.set(market.matchKey, {
        key: market.matchKey,
        title: market.matchTitle,
        date: market.matchDate || (market.endDate || '').slice(0, 10),
        endDate: market.endDate || '',
        markets: [],
        categories: {
          matchWinner: [],
          correctScore: [],
          totals: [],
          btts: [],
          other: [],
        },
      });
    }
    const group = grouped.get(market.matchKey);
    group.markets.push(market);
    const bucket = group.categories[market.category] || group.categories.other;
    bucket.push({
      id: market.id,
      question: market.question,
      label: marketDisplayLabel(market),
      category: market.category,
      sportsMarketType: market.sportsMarketType,
      probability: yesProbability(market),
      volume: market.volume,
      liquidity: market.liquidity,
      url: market.url,
    });
    if (!group.endDate && market.endDate) group.endDate = market.endDate;
  }

  return [...grouped.values()]
    .map((match) => ({
      ...match,
      marketCount: match.markets.length,
      markets: undefined,
    }))
    .sort((a, b) => String(a.endDate || a.date).localeCompare(String(b.endDate || b.date)));
}

function summarize(markets, events, tokenCount) {
  const categories = Object.fromEntries(
    Object.keys(CATEGORY_META).map((key) => [key, { ...CATEGORY_META[key], count: 0 }]),
  );

  for (const market of markets) {
    categories[market.category] ||= { label: market.category, order: 99, count: 0 };
    categories[market.category].count += 1;
    if (market.category === 'matchWinner' || market.category === 'correctScore') {
      categories.focus.count += 1;
    }
  }

  const matches = buildMatches(markets);
  return {
    eventCount: events.length,
    matchCount: matches.length,
    marketCount: markets.length,
    tokenCount,
    categories,
    activeMarketCount: markets.filter((market) => market.active && !market.closed).length,
    focusCount: categories.focus.count,
  };
}

async function buildHistoryAnalysis() {
  const [moneylineMarkets, teamTotalMarkets] = await Promise.all([
    gammaClosedSportsMarkets('moneyline'),
    gammaClosedSportsMarkets('soccer_team_totals'),
  ]);

  const matches = new Map();
  for (const market of moneylineMarkets) {
    const matchInfo = parseWorldCupSlug(market.slug);
    if (!matchInfo) continue;

    const home = TEAM_CODES[matchInfo.homeCode] || matchInfo.homeCode.toUpperCase();
    const away = TEAM_CODES[matchInfo.awayCode] || matchInfo.awayCode.toUpperCase();
    const group = matches.get(matchInfo.key) || {
      key: matchInfo.key,
      date: matchInfo.date,
      home,
      away,
      title: `${home} vs. ${away}`,
      moneyline: [],
      teamTotals: { home: [], away: [] },
    };

    group.moneyline.push({
      outcome: moneylineOutcomeFromSlug(market, matchInfo),
      settledYes: resolvedYesPrice(market),
      tokenId: firstClobTokenId(market),
      kickoffTimestamp: parseKickoffTimestamp(market),
    });
    matches.set(matchInfo.key, group);
  }

  for (const market of teamTotalMarkets) {
    const matchInfo = parseWorldCupSlug(market.slug);
    const group = matchInfo ? matches.get(matchInfo.key) : null;
    if (!group) continue;

    const threshold = thresholdFromSlug(market.slug);
    const overPrice = resolvedOverPrice(market);
    if (threshold == null || overPrice == null) continue;

    if (String(market.slug).includes('-team-total-home-')) {
      group.teamTotals.home.push([threshold, overPrice]);
    } else if (String(market.slug).includes('-team-total-away-')) {
      group.teamTotals.away.push([threshold, overPrice]);
    }
  }

  const priceJobs = [];
  for (const group of matches.values()) {
    for (const market of group.moneyline) {
      priceJobs.push({ groupKey: group.key, outcome: market.outcome, tokenId: market.tokenId, kickoffTimestamp: market.kickoffTimestamp });
    }
  }

  const priceRows = await mapWithConcurrency(priceJobs, HISTORY_PRICE_CONCURRENCY, async (job) => ({
    ...job,
    price: await clobPriceBeforeKickoff(job.tokenId, job.kickoffTimestamp).catch(() => null),
  }));
  const priceByOutcome = new Map(priceRows.map((row) => [`${row.groupKey}:${row.outcome}`, row.price]));

  const rows = [...matches.values()]
    .sort((a, b) => `${a.date}:${a.title}`.localeCompare(`${b.date}:${b.title}`))
    .map((group) => {
      for (const market of group.moneyline) {
        market.preMatchPrice = priceByOutcome.get(`${group.key}:${market.outcome}`) ?? null;
      }

      const actual = group.moneyline.find((market) => Number(market.settledYes) >= 0.99)?.outcome || 'Unknown';
      const pricedMarkets = group.moneyline.filter((market) => market.preMatchPrice != null);
      const predicted = pricedMarkets.sort((a, b) => b.preMatchPrice - a.preMatchPrice)[0] || null;
      const rawProbabilitySum = pricedMarkets.reduce((sum, market) => sum + market.preMatchPrice, 0);
      const homeGoals = inferGoalsFromSettledTeamTotals(group.teamTotals.home);
      const awayGoals = inferGoalsFromSettledTeamTotals(group.teamTotals.away);

      const homeProbability = group.moneyline.find((market) => market.outcome === group.home)?.preMatchPrice ?? null;
      const drawProbability = group.moneyline.find((market) => market.outcome === 'Draw')?.preMatchPrice ?? null;
      const awayProbability = group.moneyline.find((market) => market.outcome === group.away)?.preMatchPrice ?? null;
      const complete = pricedMarkets.length === 3 && rawProbabilitySum >= 0.9 && rawProbabilitySum <= 1.1;

      return {
        date: group.date,
        match: group.title,
        home: group.home,
        away: group.away,
        score: homeGoals == null || awayGoals == null ? '' : `${homeGoals}-${awayGoals}`,
        predicted: predicted?.outcome || 'N/A',
        predictedProbability: predicted?.preMatchPrice ?? null,
        actual,
        hit: Boolean(predicted && predicted.outcome === actual),
        homeProbability,
        drawProbability,
        awayProbability,
        rawProbabilitySum,
        complete,
      };
    });

  return {
    updatedAt: new Date().toISOString(),
    source: 'Polymarket Gamma closed sports markets + CLOB prices-history',
    summary: summarizeHistoryRows(rows),
    rows,
  };
}

async function buildSnapshot(url) {
  const terms = normalizeTerms(url.searchParams.get('terms'));
  const includeClosed = url.searchParams.get('includeClosed') === '1';
  const errors = [];
  const allEvents = [];
  const allMarkets = [];

  await Promise.all(
    terms.map(async (term) => {
      try {
        const result = await gammaSearch(term, includeClosed);
        const collected = collectSearchResult(result, term);
        allEvents.push(...collected.events);
        allMarkets.push(...collected.markets);
      } catch (error) {
        errors.push(`Gamma search "${term}": ${error.message}`);
      }
    }),
  );

  await Promise.all(
    SPORTS_MARKET_TYPES.map(async (marketType) => {
      try {
        const directMarkets = await gammaSportsMarkets(marketType, includeClosed);
        allMarkets.push(...collectDirectMarkets(directMarkets));
      } catch (error) {
        errors.push(`Gamma sports markets "${marketType}": ${error.message}`);
      }
    }),
  );

  const events = dedupeById(allEvents).sort((a, b) => (b.volume || 0) - (a.volume || 0));
  const markets = dedupeById(allMarkets)
    .filter((market) => includeClosed || !market.closed)
    .sort((a, b) => {
      const categoryDelta = (CATEGORY_META[a.category]?.order ?? 99) - (CATEGORY_META[b.category]?.order ?? 99);
      if (categoryDelta !== 0) return categoryDelta;
      return (b.volume || 0) - (a.volume || 0);
    });

  const enriched = await enrichMarkets(markets, errors);
  const matches = buildMatches(enriched.markets);
  return {
    updatedAt: new Date().toISOString(),
    terms,
    includeClosed,
    summary: summarize(enriched.markets, events, enriched.tokenCount),
    events,
    matches,
    markets: enriched.markets,
    errors,
  };
}

async function serveStatic(req, res, pathname) {
  const requested = pathname === '/' ? '/index.html' : pathname;
  const safePath = normalize(requested).replace(/^(\.\.(\/|\\|$))+/, '');
  const filePath = join(__dirname, safePath);

  if (!filePath.startsWith(__dirname)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const body = await readFile(filePath);
    res.writeHead(200, {
      'content-type': CONTENT_TYPES[extname(filePath)] || 'application/octet-stream',
      'cache-control': 'no-store',
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname === '/api/snapshot') {
      sendJson(res, 200, await buildSnapshot(url));
      return;
    }
    if (url.pathname === '/api/history-analysis') {
      sendJson(res, 200, await buildHistoryAnalysis());
      return;
    }
    if (url.pathname === '/healthz') {
      sendJson(res, 200, { ok: true, service: 'polymarket-worldcup-monitor' });
      return;
    }
    await serveStatic(req, res, url.pathname);
  } catch (error) {
    sendJson(res, 500, { error: error.message });
  }
});

server.listen(PORT, () => {
  console.log(`Polymarket World Cup monitor: http://localhost:${PORT}`);
});
