export function matchDateKey(match) {
  if (match?.date) return String(match.date).slice(0, 10);
  if (match?.endDate) return String(match.endDate).slice(0, 10);
  return 'unknown';
}

export function buildDateOptions(matches) {
  const counts = new Map();
  for (const match of matches || []) {
    const key = matchDateKey(match);
    counts.set(key, (counts.get(key) || 0) + 1);
  }

  const dates = [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, count]) => ({ key, label: key === 'unknown' ? '未定日期' : key, count }));

  return [{ key: 'all', label: '全部日期', count: (matches || []).length }, ...dates];
}

export function filterMatchesByDate(matches, activeDate) {
  if (!activeDate || activeDate === 'all') return matches || [];
  return (matches || []).filter((match) => matchDateKey(match) === activeDate);
}
