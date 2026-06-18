import { buildDateOptions, filterMatchesByDate } from './ui-utils.mjs';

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

const state = {
  snapshot: null,
  history: null,
  historyDetailsOpen: false,
  historyLoading: false,
  activeMatchDate: 'all',
  loading: false,
};

const els = {
  refreshBtn: document.querySelector('#refreshBtn'),
  historyRefreshBtn: document.querySelector('#historyRefreshBtn'),
  historyInsightToggleBtn: document.querySelector('#historyInsightToggleBtn'),
  includeClosed: document.querySelector('#includeClosed'),
  statusText: document.querySelector('#statusText'),
  updatedAt: document.querySelector('#updatedAt'),
  summaryGrid: document.querySelector('#summaryGrid'),
  historyPanel: document.querySelector('#historyPanel'),
  historyStatus: document.querySelector('#historyStatus'),
  historySummaryGrid: document.querySelector('#historySummaryGrid'),
  historyInsight: document.querySelector('#historyInsight'),
  historyTableWrap: document.querySelector('#historyTableWrap'),
  matchNavigator: document.querySelector('#matchNavigator'),
  matchBoard: document.querySelector('#matchBoard'),
  errorPanel: document.querySelector('#errorPanel'),
};

function pct(value) {
  if (value == null) return '—';
  return `${(Number(value) * 100).toFixed(Number(value) < 0.1 ? 1 : 0)}%`;
}

function dateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('zh-CN', { hour12: false });
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function domId(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const TEAM_NAME_ZH = {
  Algeria: '阿尔及利亚',
  Argentina: '阿根廷',
  Australia: '澳大利亚',
  Austria: '奥地利',
  Belgium: '比利时',
  'Bosnia-Herzegovina': '波黑',
  Brazil: '巴西',
  Canada: '加拿大',
  'Cabo Verde': '佛得角',
  Colombia: '哥伦比亚',
  Curaçao: '库拉索',
  Czechia: '捷克',
  'DR Congo': '刚果（金）',
  Ecuador: '厄瓜多尔',
  Egypt: '埃及',
  England: '英格兰',
  France: '法国',
  Germany: '德国',
  Ghana: '加纳',
  Haiti: '海地',
  Croatia: '克罗地亚',
  Iraq: '伊拉克',
  'IR Iran': '伊朗',
  Japan: '日本',
  Jordan: '约旦',
  'Korea Republic': '韩国',
  Mexico: '墨西哥',
  Morocco: '摩洛哥',
  Netherlands: '荷兰',
  'New Zealand': '新西兰',
  Norway: '挪威',
  Panama: '巴拿马',
  Paraguay: '巴拉圭',
  Portugal: '葡萄牙',
  Qatar: '卡塔尔',
  'Saudi Arabia': '沙特阿拉伯',
  Scotland: '苏格兰',
  Senegal: '塞内加尔',
  'South Africa': '南非',
  Spain: '西班牙',
  Sweden: '瑞典',
  Switzerland: '瑞士',
  Tunisia: '突尼斯',
  Türkiye: '土耳其',
  Uruguay: '乌拉圭',
  'United States': '美国',
  Uzbekistan: '乌兹别克斯坦',
  "Côte d'Ivoire": '科特迪瓦',
};

function translateTeamName(name) {
  return TEAM_NAME_ZH[name] || name;
}

function translateMatchTitle(title) {
  const parts = String(title || '').split(/\s+vs\.?\s+/i);
  if (parts.length !== 2) return title;
  return `${translateTeamName(parts[0])} vs ${translateTeamName(parts[1])}`;
}

function translateOddsLabel(label) {
  const value = String(label || '');
  if (value === 'Draw') return '平局';
  if (value === 'Both teams to score') return '双方均进球';

  const winMatch = value.match(/^(.+?) win$/i);
  if (winMatch) return `${translateTeamName(winMatch[1])}胜`;

  const totalMatch = value.match(/^Total O\/U\s+(.+)$/i);
  if (totalMatch) return `总进球 大/小 ${totalMatch[1]}`;

  const teamTotalMatch = value.match(/^(.+?) O\/U\s+(.+)$/i);
  if (teamTotalMatch) return `${translateTeamName(teamTotalMatch[1])}进球 大/小 ${teamTotalMatch[2]}`;

  return translateMatchTitle(value)
    .replace(/Both Teams to Score/i, '双方均进球')
    .replace(/1st Half O\/U/i, '上半场总进球 大/小')
    .replace(/O\/U/i, '大/小');
}

function translateOutcomeName(value) {
  return value === 'Draw' ? '平局' : translateTeamName(value);
}

function selectedTerms() {
  return DEFAULT_TERMS;
}

function setLoading(loading) {
  state.loading = loading;
  els.refreshBtn.disabled = loading;
  els.refreshBtn.textContent = loading ? '刷新中…' : '刷新数据';
}

function setHistoryLoading(loading) {
  state.historyLoading = loading;
  els.historyRefreshBtn.disabled = loading;
  els.historyRefreshBtn.textContent = loading ? '拉取中…' : '重新拉取';
}

function renderSummary() {
  const summary = state.snapshot?.summary;
  if (!summary) {
    els.summaryGrid.innerHTML = '';
    return;
  }

  const cards = [
    ['比赛', summary.matchCount],
    ['胜平负', summary.categories?.matchWinner?.count || 0],
    ['总进球', summary.categories?.totals?.count || 0],
    ['双方进球', summary.categories?.btts?.count || 0],
    ['市场总数', summary.marketCount],
  ];

  els.summaryGrid.innerHTML = cards
    .map(
      ([label, value]) => `
        <article class="summary-card">
          <div class="summary-value">${escapeHtml(value)}</div>
          <div class="summary-label">${escapeHtml(label)}</div>
        </article>
      `,
    )
    .join('');
}

function renderHistoryAnalysis() {
  const history = state.history;
  if (!history) {
    els.historySummaryGrid.innerHTML = '';
    els.historyInsightToggleBtn.classList.add('hidden');
    els.historyInsight.classList.add('hidden');
    els.historyTableWrap.classList.add('hidden');
    els.historyTableWrap.innerHTML = '';
    return;
  }

  const summary = history.summary || {};
  const cards = [
    ['已完赛', summary.matches],
    ['有效样本', summary.validMatches],
    ['命中', summary.hits],
    ['命中率', pct(summary.accuracy)],
    ['实际平局', summary.actualDraws],
  ];

  els.historyStatus.textContent = `最后拉取：${dateTime(history.updatedAt)} · 数据源：Polymarket 已关闭市场 + CLOB 历史价格`;
  els.historySummaryGrid.innerHTML = cards
    .map(
      ([label, value]) => `
        <article class="summary-card">
          <div class="summary-value">${escapeHtml(value)}</div>
          <div class="summary-label">${escapeHtml(label)}</div>
        </article>
      `,
    )
    .join('');

  els.historyInsightToggleBtn.classList.remove('hidden');
  els.historyInsightToggleBtn.textContent = state.historyDetailsOpen ? '收起观察与明细' : '展开观察与明细';
  els.historyInsight.classList.toggle('hidden', !state.historyDetailsOpen);
  els.historyTableWrap.classList.toggle('hidden', !state.historyDetailsOpen);
  els.historyInsight.innerHTML = `
    <strong>关键观察</strong>
    <span>当前误差主要来自平局：实际平局 ${summary.actualDraws || 0} 场，Polymarket 最高概率预测平局 ${summary.predictedDraws || 0} 场；非平局冷门 ${summary.nonDrawUpsets || 0} 场。</span>
  `;

  const rows = history.rows || [];
  els.historyTableWrap.innerHTML = `
    <table class="history-table">
      <thead>
        <tr>
          <th>日期</th>
          <th>比赛</th>
          <th>主/平/客概率</th>
          <th>市场预测</th>
          <th>实际结果</th>
          <th>命中</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map(
            (row) => `
              <tr class="${row.hit ? 'hit' : 'miss'}">
                <td>${escapeHtml(row.date)}</td>
                <td>${escapeHtml(translateMatchTitle(row.match))}</td>
                <td>${pct(row.homeProbability)} / ${pct(row.drawProbability)} / ${pct(row.awayProbability)}</td>
                <td>${escapeHtml(translateOutcomeName(row.predicted))}（${pct(row.predictedProbability)}）</td>
                <td>${escapeHtml(row.score || '—')} · ${escapeHtml(translateOutcomeName(row.actual))}</td>
                <td>${row.hit ? '命中' : '未命中'}</td>
              </tr>
            `,
          )
          .join('')}
      </tbody>
    </table>
  `;
}

function renderOddsRow(item) {
  return `
    <div class="odds-row" title="${escapeHtml(item.question)}">
      <div class="odds-label">${escapeHtml(translateOddsLabel(item.label))}</div>
      <div class="odds-price">${pct(item.probability)}</div>
      <a class="odds-link" href="${escapeHtml(item.url)}" target="_blank" rel="noreferrer">打开</a>
    </div>
  `;
}

function renderOddsGroup(title, items, emptyText) {
  const rows = (items || []).length
    ? items.map(renderOddsRow).join('')
    : `<div class="empty-text">${escapeHtml(emptyText)}</div>`;
  return `
    <div class="odds-group">
      <div class="odds-group-title">
        <span>${escapeHtml(title)}</span>
        <span>${(items || []).length} 个市场</span>
      </div>
      ${rows}
    </div>
  `;
}

function renderMatchNavigator() {
  const matches = state.snapshot?.matches || [];
  if (!matches.length) {
    els.matchNavigator.innerHTML = '';
    return;
  }

  const dateOptions = buildDateOptions(matches);
  const filteredMatches = filterMatchesByDate(matches, state.activeMatchDate);

  els.matchNavigator.innerHTML = `
    <div class="date-filter" aria-label="按日期筛选比赛">
      ${dateOptions
        .map((option) => {
          const active = option.key === state.activeMatchDate ? 'active' : '';
          return `<button class="date-chip ${active}" data-match-date="${escapeHtml(option.key)}">
            <span>${escapeHtml(option.label)}</span>
            <strong>${option.count}</strong>
          </button>`;
        })
        .join('')}
    </div>
    <div class="match-jump-list" aria-label="快捷选择比赛">
      ${filteredMatches
        .map((match) => `<button class="match-jump-chip" data-match-target="${escapeHtml(domId(match.key))}">
          ${escapeHtml(translateMatchTitle(match.title))}
        </button>`)
        .join('')}
    </div>
  `;
}

function renderMatchBoard() {
  const matches = state.snapshot?.matches || [];
  if (!matches.length) {
    els.matchBoard.innerHTML = `<div class="notice"><strong>暂无单场比赛盘口。</strong><span>Polymarket 当前没有返回带 sportsMarketType 的 FIFA World Cup 单场市场。</span></div>`;
    return;
  }

  const hasCorrectScore = matches.some((match) => (match.categories?.correctScore || []).length > 0);
  const correctScoreNotice = hasCorrectScore
    ? ''
    : `<div class="notice"><strong>当前未发现比分盘口。</strong><span>Polymarket 现在没有返回单场比分市场，页面不会把总进球或半场总进球误当成比分。</span></div>`;
  const visibleMatches = filterMatchesByDate(matches, state.activeMatchDate);

  els.matchBoard.innerHTML = correctScoreNotice + visibleMatches
    .map((match) => {
      const categories = match.categories || {};
      return `
        <article id="match-${escapeHtml(domId(match.key))}" class="match-card">
          <header class="match-header">
            <div>
              <h3 class="match-title">${escapeHtml(translateMatchTitle(match.title))}</h3>
              <div class="match-date">${escapeHtml(dateTime(match.endDate) || match.date || '—')}</div>
            </div>
            <span class="category-pill">${match.marketCount || 0} 个盘口</span>
          </header>
          ${renderOddsGroup('胜平负', categories.matchWinner, '暂无胜平负盘口')}
          ${renderOddsGroup('比分', categories.correctScore, '暂无比分盘口')}
          ${renderOddsGroup('总进球', categories.totals, '暂无总进球盘口')}
          ${renderOddsGroup('双方进球', categories.btts, '暂无双方进球盘口')}
        </article>
      `;
    })
    .join('');
}

function renderErrors() {
  const errors = state.snapshot?.errors || [];
  if (!errors.length) {
    els.errorPanel.classList.add('hidden');
    els.errorPanel.innerHTML = '';
    return;
  }

  els.errorPanel.classList.remove('hidden');
  els.errorPanel.innerHTML = `
    <strong>部分数据拉取失败：</strong>
    <ul>${errors.map((error) => `<li>${escapeHtml(error)}</li>`).join('')}</ul>
  `;
}

function render() {
  const updated = state.snapshot?.updatedAt ? dateTime(state.snapshot.updatedAt) : '—';
  els.updatedAt.textContent = `最后刷新：${updated}`;
  renderSummary();
  renderHistoryAnalysis();
  renderMatchNavigator();
  renderMatchBoard();
  renderErrors();
}

async function loadHistoryAnalysis() {
  els.historyStatus.textContent = '正在实时拉取已完赛历史数据，可能需要 10-20 秒…';
  setHistoryLoading(true);

  try {
    const response = await fetch('/api/history-analysis');
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    state.history = await response.json();
    renderHistoryAnalysis();
  } catch (error) {
    els.historyStatus.textContent = `历史分析拉取失败：${error.message}`;
  } finally {
    setHistoryLoading(false);
  }
}

async function refresh() {
  setLoading(true);
  els.statusText.textContent = '正在拉取 Polymarket 数据…';

  const params = new URLSearchParams();
  params.set('terms', selectedTerms().join('\n'));
  params.set('includeClosed', els.includeClosed.checked ? '1' : '0');

  try {
    const response = await fetch(`/api/snapshot?${params.toString()}`);
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    state.snapshot = await response.json();
    const dateOptions = buildDateOptions(state.snapshot.matches || []);
    if (!dateOptions.some((option) => option.key === state.activeMatchDate)) {
      state.activeMatchDate = 'all';
    }
    const focusCount = state.snapshot.summary?.focusCount || 0;
    els.statusText.textContent = focusCount
      ? `已发现 ${focusCount} 个胜平负盘口`
      : '已刷新，但未发现单场胜平负/比分盘口';
    render();
  } catch (error) {
    els.statusText.textContent = `刷新失败：${error.message}`;
  } finally {
    setLoading(false);
  }
}

els.refreshBtn.addEventListener('click', refresh);
els.historyRefreshBtn.addEventListener('click', loadHistoryAnalysis);
els.historyInsightToggleBtn.addEventListener('click', () => {
  state.historyDetailsOpen = !state.historyDetailsOpen;
  renderHistoryAnalysis();
});
els.includeClosed.addEventListener('change', refresh);
els.matchNavigator.addEventListener('click', (event) => {
  const dateButton = event.target.closest('[data-match-date]');
  if (dateButton) {
    state.activeMatchDate = dateButton.dataset.matchDate;
    renderMatchNavigator();
    renderMatchBoard();
    return;
  }

  const jumpButton = event.target.closest('[data-match-target]');
  if (!jumpButton) return;
  const card = document.querySelector(`#match-${CSS.escape(jumpButton.dataset.matchTarget)}`);
  if (!card) return;
  card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  card.classList.add('highlight');
  window.setTimeout(() => card.classList.remove('highlight'), 1400);
});

refresh();
loadHistoryAnalysis();
