import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const THEME = {
  bg: '#1a1b27',
  title: '#70a5fd',
  text: '#38bdae',
  icon: '#bf91f3',
  secondary: '#e4e2e2',
  divider: '#292e42',
  muted: '#7a82a6',
};

const FONT_FAMILY = "'Segoe UI', Ubuntu, Sans-Serif";

const FALLBACK_LANG_COLORS = {
  javascript: '#f1e05a',
  typescript: '#3178c6',
  html: '#e34c26',
  css: '#663399',
  lua: '#51a0cf',
  'c++': '#f34b7d',
  c: '#555555',
  python: '#3572A5',
  shell: '#89e051',
  powershell: '#012456',
  scss: '#c6538c',
  astro: '#ff5a03',
  svelte: '#ff3e00',
  vue: '#41b883',
  php: '#4F5D95',
};

const DARK_BG_COLOR_OVERRIDES = {
  lua: '#51a0cf',
  c: '#8b949e',
  powershell: '#4da3ff',
};

const PT_BR_MONTHS_SHORT = [
  'jan.',
  'fev.',
  'mar.',
  'abr.',
  'mai.',
  'jun.',
  'jul.',
  'ago.',
  'set.',
  'out.',
  'nov.',
  'dez.',
];

/**
 * Escapes special XML characters so dynamic text never breaks SVG structure.
 */
export function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Formats integers using Brazilian Portuguese grouping separators (e.g. 2.449).
 */
export function formatNumberPtBr(num) {
  return new Intl.NumberFormat('pt-BR').format(Math.round(Number(num) || 0));
}

/**
 * Formats a YYYY-MM-DD date string in pt-BR, omitting the year when requested.
 */
export function formatDatePtBr(dateStr, { includeYear = true } = {}) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const monthLabel = PT_BR_MONTHS_SHORT[m - 1] ?? '';
  if (includeYear) {
    return `${d} de ${monthLabel} de ${y}`;
  }
  return `${d} de ${monthLabel}`;
}

/**
 * Returns today's YYYY-MM-DD string in the target IANA timezone.
 */
export function getTodayInTimezone(timezone, now = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(now);
}

/**
 * Returns today's YYYY-MM-DD string in UTC.
 */
export function getUtcToday(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

/**
 * Formats an update timestamp in pt-BR for the target timezone (e.g. "Atualizado em 17/12 às 22:30").
 */
export function formatUpdatedAtPtBr(timezone, now = new Date()) {
  const parts = new Intl.DateTimeFormat('pt-BR', {
    timeZone: timezone,
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const get = (type) => parts.find((p) => p.type === type)?.value ?? '00';
  return `Atualizado em ${get('day')}/${get('month')} às ${get('hour')}:${get('minute')}`;
}

/**
 * Ensures hex colors have enough perceived brightness against the dark #1a1b27 background.
 */
function ensureReadableColor(hexColor) {
  if (typeof hexColor !== 'string' || !/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hexColor)) {
    return THEME.title;
  }
  const normalized =
    hexColor.length === 4
      ? `#${hexColor[1]}${hexColor[1]}${hexColor[2]}${hexColor[2]}${hexColor[3]}${hexColor[3]}`
      : hexColor;
  const r = Number.parseInt(normalized.slice(1, 3), 16);
  const g = Number.parseInt(normalized.slice(3, 5), 16);
  const b = Number.parseInt(normalized.slice(5, 7), 16);
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  return luminance < 65 ? THEME.title : normalized;
}

/**
 * Adds or subtracts UTC calendar days on a YYYY-MM-DD date string.
 */
export function addDays(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/**
 * Truncates text cleanly with ellipsis to prevent horizontal overlap in SVGs.
 */
export function truncateText(text, maxLength) {
  const str = String(text ?? '');
  if (str.length <= maxLength) return str;
  return `${str.slice(0, Math.max(1, maxLength - 1))}…`;
}

/**
 * Standard exponential CDF used by github-readme-stats rank calculation.
 */
function exponentialCdf(x) {
  return 1 - Math.pow(2, -x);
}

/**
 * Standard log-normal CDF approximation used by github-readme-stats rank calculation.
 */
function logNormalCdf(x) {
  return x / (1 + x);
}

/**
 * Computes the GitHub stats rank letter and percentile (0-100, lower is better).
 */
export function calculateRank({
  allCommits = false,
  commits = 0,
  prs = 0,
  issues = 0,
  reviews = 0,
  stars = 0,
  followers = 0,
}) {
  const COMMITS_MEDIAN = allCommits ? 1000 : 250;
  const COMMITS_WEIGHT = 2;
  const PRS_MEDIAN = 50;
  const PRS_WEIGHT = 3;
  const ISSUES_MEDIAN = 25;
  const ISSUES_WEIGHT = 1;
  const REVIEWS_MEDIAN = 2;
  const REVIEWS_WEIGHT = 1;
  const STARS_MEDIAN = 50;
  const STARS_WEIGHT = 4;
  const FOLLOWERS_MEDIAN = 10;
  const FOLLOWERS_WEIGHT = 1;

  const TOTAL_WEIGHT =
    COMMITS_WEIGHT +
    PRS_WEIGHT +
    ISSUES_WEIGHT +
    REVIEWS_WEIGHT +
    STARS_WEIGHT +
    FOLLOWERS_WEIGHT;

  const THRESHOLDS = [1, 12.5, 25, 37.5, 50, 62.5, 75, 87.5, 100];
  const LEVELS = ['S', 'A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C'];

  const rank =
    1 -
    (COMMITS_WEIGHT * exponentialCdf(commits / COMMITS_MEDIAN) +
      PRS_WEIGHT * exponentialCdf(prs / PRS_MEDIAN) +
      ISSUES_WEIGHT * exponentialCdf(issues / ISSUES_MEDIAN) +
      REVIEWS_WEIGHT * exponentialCdf(reviews / REVIEWS_MEDIAN) +
      STARS_WEIGHT * logNormalCdf(stars / STARS_MEDIAN) +
      FOLLOWERS_WEIGHT * logNormalCdf(followers / FOLLOWERS_MEDIAN)) /
      TOTAL_WEIGHT;

  const percentile = Math.min(100, Math.max(0, rank * 100));
  const level = LEVELS[THRESHOLDS.findIndex((t) => percentile <= t)] ?? 'C';
  return { level, percentile };
}

/**
 * Aggregates language scores across non-fork repositories using log-scaled repo weights
 * so massive single-language repositories do not eclipse recent multi-repo work.
 */
export function computeTopLanguages(
  repos,
  { hideLangs = new Set(['vue', 'php']), hideRepos = new Set(), langsCount = 8 } = {}
) {
  const scores = new Map();
  let analyzedReposCount = 0;

  for (const repo of repos) {
    if (repo.isFork) continue;
    const repoNameLower = String(repo.name || '').toLowerCase();
    if (hideRepos.has(repoNameLower)) continue;

    const edges = (repo.languages?.edges ?? []).filter((edge) => {
      const langName = edge?.node?.name;
      return langName && edge.size > 0 && !hideLangs.has(langName.toLowerCase());
    });

    if (edges.length === 0) continue;
    analyzedReposCount += 1;

    const repoBytes = edges.reduce((sum, edge) => sum + edge.size, 0);
    const repoWeight = Math.log10(Math.max(repoBytes, 100));

    for (const edge of edges) {
      const name = edge.node.name;
      const lowerName = name.toLowerCase();
      const overrideColor = DARK_BG_COLOR_OVERRIDES[lowerName];
      const fallbackColor = FALLBACK_LANG_COLORS[lowerName] ?? THEME.title;
      const color = overrideColor || ensureReadableColor(edge.node.color || fallbackColor);
      const contribution = repoWeight * (edge.size / repoBytes);
      const prev = scores.get(name) ?? { name, color, score: 0, bytes: 0 };
      prev.score += contribution;
      prev.bytes += edge.size;
      if (!prev.color && color) prev.color = color;
      scores.set(name, prev);
    }
  }

  const sorted = [...scores.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(1, langsCount));

  const totalScore = sorted.reduce((sum, item) => sum + item.score, 0);
  const languages = sorted.map((item) => ({
    name: item.name,
    color: item.color,
    percentage: totalScore > 0 ? (item.score / totalScore) * 100 : 0,
  }));

  return { languages, analyzedReposCount };
}

/**
 * Computes total contributions, current streak, and longest streak from a deduplicated date map.
 * Rolls late-evening local contributions that GitHub already bucketed into utcTodayStr back onto todayStr.
 */
export function computeStreaks(dayMap, { todayStr, utcTodayStr = todayStr, createdAtDate }) {
  const effectiveMap = new Map(dayMap);
  if (utcTodayStr > todayStr) {
    const overflowCount = effectiveMap.get(utcTodayStr) ?? 0;
    if (overflowCount > 0) {
      effectiveMap.set(todayStr, (effectiveMap.get(todayStr) ?? 0) + overflowCount);
    }
    effectiveMap.delete(utcTodayStr);
  }

  const validDates = [...effectiveMap.keys()].filter((d) => d <= todayStr).sort();
  let totalContributions = 0;
  let firstContributionDate = null;

  for (const date of validDates) {
    const count = effectiveMap.get(date) ?? 0;
    totalContributions += count;
    if (count > 0 && !firstContributionDate) {
      firstContributionDate = date;
    }
  }

  if (!firstContributionDate) {
    firstContributionDate = createdAtDate <= todayStr ? createdAtDate : todayStr;
  }

  let longestStreak = 0;
  let longestStart = null;
  let longestEnd = null;

  if (validDates.length > 0) {
    let runLength = 0;
    let runStart = null;
    let cursor = validDates[0];

    while (cursor <= todayStr) {
      const count = effectiveMap.get(cursor) ?? 0;
      if (count > 0) {
        if (runLength === 0) runStart = cursor;
        runLength += 1;
        // On tie, prefer the most recent longest streak.
        if (runLength >= longestStreak) {
          longestStreak = runLength;
          longestStart = runStart;
          longestEnd = cursor;
        }
      } else {
        runLength = 0;
        runStart = null;
      }
      cursor = addDays(cursor, 1);
    }
  }

  const yesterdayStr = addDays(todayStr, -1);
  let currentStreak = 0;
  let currentStart = todayStr;
  let currentEnd = todayStr;

  let streakCursor = null;
  if ((effectiveMap.get(todayStr) ?? 0) > 0) {
    streakCursor = todayStr;
  } else if ((effectiveMap.get(yesterdayStr) ?? 0) > 0) {
    streakCursor = yesterdayStr;
  }

  if (streakCursor) {
    currentEnd = streakCursor;
    while (streakCursor >= (validDates[0] ?? streakCursor) && (effectiveMap.get(streakCursor) ?? 0) > 0) {
      currentStart = streakCursor;
      currentStreak += 1;
      streakCursor = addDays(streakCursor, -1);
    }
  }

  return {
    totalContributions,
    firstContributionDate,
    currentStreak,
    currentStart,
    currentEnd,
    longestStreak,
    longestStart: longestStart ?? todayStr,
    longestEnd: longestEnd ?? todayStr,
    todayStr,
  };
}

/**
 * Renders the main GitHub stats card in Tokyo Night (no border, pt-BR).
 */
export function renderStatsSvg({
  displayName,
  totalStars,
  commitsLastYear,
  publicReposCount,
  contributedTo,
  rank,
  updatedAtLabel = '',
}) {
  const width = 415;
  const height = 165;
  const radius = 33;
  const circumference = 2 * Math.PI * radius;
  const progressRatio = Math.max(0.05, Math.min(1, (100 - rank.percentile) / 100));
  const strokeDashoffset = (circumference * (1 - progressRatio)).toFixed(2);

  const rows = [
    {
      y: 60,
      label: 'Total de estrelas:',
      value: formatNumberPtBr(totalStars),
      iconPath:
        'M8 .25a.75.75 0 01.673.418l1.882 3.815 4.21.612a.75.75 0 01.416 1.279l-3.046 2.97.719 4.192a.75.75 0 01-1.088.791L8 12.347l-3.766 1.98a.75.75 0 01-1.088-.79l.72-4.194L.818 6.374a.75.75 0 01.416-1.28l4.21-.611L7.327.668A.75.75 0 018 .25z',
    },
    {
      y: 82,
      label: 'Commits (último ano):',
      value: formatNumberPtBr(commitsLastYear),
      iconPath:
        'M10.5 7.75a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0zm1.43.75a4.002 4.002 0 01-7.86 0H.75a.75.75 0 110-1.5h3.32a4.001 4.001 0 017.86 0h3.32a.75.75 0 110 1.5h-3.32z',
    },
    {
      y: 104,
      label: 'Repositórios públicos:',
      value: formatNumberPtBr(publicReposCount),
      iconPath:
        'M2 2.5A2.5 2.5 0 014.5 0h8.75a.75.75 0 01.75.75v12.5a.75.75 0 01-.75.75h-2.5a.75.75 0 110-1.5h1.75v-2h-8a1 1 0 00-.714 1.7.75.75 0 01-1.072 1.05A2.495 2.495 0 012 11.5v-9zm10.5-1V9h-8c-.356 0-.694.074-1 .208V2.5a1 1 0 011-1h8zM5 12.25v3.25a.25.25 0 00.4.2l1.45-1.087a.25.25 0 01.3 0L8.6 15.7a.25.25 0 00.4-.2v-3.25a.25.25 0 00-.25-.25h-3.5a.25.25 0 00-.25.25z',
    },
    {
      y: 126,
      label: 'Contribuiu para (ano):',
      value: formatNumberPtBr(contributedTo),
      iconPath:
        'M2 2.5A2.5 2.5 0 014.5 0h8.75a.75.75 0 01.75.75v12.5a.75.75 0 01-.75.75h-2.5a.75.75 0 110-1.5h1.75v-2h-8a1 1 0 00-.714 1.7.75.75 0 01-1.072 1.05A2.495 2.495 0 012 11.5v-9zm10.5-1V9h-8c-.356 0-.694.074-1 .208V2.5a1 1 0 011-1h8z',
    },
  ];

  const rowsMarkup = rows
    .map(
      (row) => `  <g transform="translate(20, ${row.y - 12})">
    <svg width="16" height="16" viewBox="0 0 16 16" fill="${THEME.icon}">
      <path fill-rule="evenodd" d="${row.iconPath}" />
    </svg>
    <text x="24" y="12" class="stat-label">${escapeXml(row.label)}</text>
    <text x="194" y="12" class="stat-value">${escapeXml(row.value)}</text>
  </g>`
    )
    .join('\n');

  const title = `Estatísticas de ${displayName}`;
  const updatedMarkup = updatedAtLabel
    ? `\n  <text x="395" y="154" text-anchor="end" class="updated-at">${escapeXml(updatedAtLabel)}</text>`
    : '';

  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-labelledby="statsTitle statsDesc">
  <title id="statsTitle">${escapeXml(title)}, Rank: ${escapeXml(rank.level)}</title>
  <desc id="statsDesc">${escapeXml(
    `Total de estrelas: ${formatNumberPtBr(totalStars)}, Commits no último ano: ${formatNumberPtBr(
      commitsLastYear
    )}, Repositórios públicos: ${formatNumberPtBr(publicReposCount)}`
  )}</desc>
  <style>
    .header { font: 600 17px ${FONT_FAMILY}; fill: ${THEME.title}; }
    .stat-label { font: 600 13.5px ${FONT_FAMILY}; fill: ${THEME.text}; }
    .stat-value { font: 700 13.5px ${FONT_FAMILY}; fill: ${THEME.text}; }
    .rank-text { font: 800 22px ${FONT_FAMILY}; fill: ${THEME.text}; }
    .updated-at { font: 400 9.5px ${FONT_FAMILY}; fill: ${THEME.muted}; opacity: 0.85; }
  </style>
  <rect x="0" y="0" width="${width}" height="${height}" rx="4.5" fill="${THEME.bg}" stroke="none" />
  <text x="20" y="32" class="header">${escapeXml(title)}</text>
${rowsMarkup}
  <g transform="translate(350, 88)">
    <circle cx="0" cy="0" r="${radius}" fill="none" stroke="${THEME.title}" stroke-width="5.5" opacity="0.2" />
    <circle cx="0" cy="0" r="${radius}" fill="none" stroke="${THEME.title}" stroke-width="5.5" stroke-linecap="round" stroke-dasharray="${circumference.toFixed(
      2
    )}" stroke-dashoffset="${strokeDashoffset}" transform="rotate(-90)" />
    <text x="0" y="8" text-anchor="middle" class="rank-text">${escapeXml(rank.level)}</text>
  </g>${updatedMarkup}
</svg>
`;
}

/**
 * Renders the top languages compact card in Tokyo Night (no border, pt-BR).
 */
export function renderTopLangsSvg({ languages, analyzedReposCount }) {
  const width = 370;
  const height = 165;
  const barX = 20;
  const barY = 46;
  const barWidth = 330;
  const barHeight = 8;

  let currentX = barX;
  const segments = languages
    .map((lang, idx) => {
      const isLast = idx === languages.length - 1;
      const segWidth = isLast
        ? Math.max(0, barX + barWidth - currentX)
        : (lang.percentage / 100) * barWidth;
      const rect = `      <rect x="${currentX.toFixed(2)}" y="${barY}" width="${segWidth.toFixed(
        2
      )}" height="${barHeight}" fill="${escapeXml(lang.color)}" />`;
      currentX += segWidth;
      return rect;
    })
    .join('\n');

  const legendItems = languages
    .map((lang, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = col === 0 ? 20 : 195;
      const y = 76 + row * 22;
      const label = `${truncateText(lang.name, 12)} ${lang.percentage.toFixed(2)}%`;
      return `  <g transform="translate(${x}, ${y})">
    <circle cx="5" cy="-4" r="5" fill="${escapeXml(lang.color)}" />
    <text x="15" y="0" class="lang-name">${escapeXml(label)}</text>
  </g>`;
    })
    .join('\n');

  const emptyMarkup =
    languages.length === 0
      ? `  <text x="20" y="92" class="lang-name">Nenhuma linguagem encontrada</text>`
      : legendItems;

  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-labelledby="langsTitle langsDesc">
  <title id="langsTitle">Linguagens mais usadas</title>
  <desc id="langsDesc">${escapeXml(
    languages.map((l) => `${l.name} ${l.percentage.toFixed(2)}%`).join(', ')
  )}</desc>
  <style>
    .header { font: 600 17px ${FONT_FAMILY}; fill: ${THEME.title}; }
    .subtitle { font: 400 11px ${FONT_FAMILY}; fill: ${THEME.muted}; }
    .lang-name { font: 400 11.5px ${FONT_FAMILY}; fill: ${THEME.text}; }
  </style>
  <defs>
    <clipPath id="progressClip">
      <rect x="${barX}" y="${barY}" width="${barWidth}" height="${barHeight}" rx="4" />
    </clipPath>
  </defs>
  <rect x="0" y="0" width="${width}" height="${height}" rx="4.5" fill="${THEME.bg}" stroke="none" />
  <text x="20" y="32" class="header">Linguagens mais usadas</text>
  <text x="350" y="32" text-anchor="end" class="subtitle">${escapeXml(
    `${formatNumberPtBr(analyzedReposCount)} repos`
  )}</text>
  <g clip-path="url(#progressClip)">
    <rect x="${barX}" y="${barY}" width="${barWidth}" height="${barHeight}" fill="${THEME.divider}" />
${segments}
  </g>
${emptyMarkup}
</svg>
`;
}

/**
 * Formats a streak range in pt-BR, keeping the label compact inside a 165px column.
 */
function formatStreakRange(startDate, endDate, currentYear) {
  const startYear = Number(startDate.slice(0, 4));
  const endYear = Number(endDate.slice(0, 4));
  if (startDate === endDate) {
    return formatDatePtBr(startDate, { includeYear: startYear !== currentYear });
  }
  const showYear = startYear !== currentYear || endYear !== currentYear;
  return `${formatDatePtBr(startDate, { includeYear: showYear })} - ${formatDatePtBr(endDate, {
    includeYear: showYear,
  })}`;
}

/**
 * Renders the 3-column streak stats card in Tokyo Night (no border, pt-BR).
 */
export function renderStreakSvg(streakData, { updatedAtLabel = '' } = {}) {
  const width = 495;
  const height = 195;
  const currentYear = Number(streakData.todayStr.slice(0, 4));

  const firstDateLabel = formatDatePtBr(streakData.firstContributionDate, { includeYear: true });
  const currentRangeLabel =
    streakData.currentStreak > 0
      ? formatStreakRange(streakData.currentStart, streakData.currentEnd, currentYear)
      : formatDatePtBr(streakData.todayStr, { includeYear: false });
  const longestRangeLabel =
    streakData.longestStreak > 0
      ? formatStreakRange(streakData.longestStart, streakData.longestEnd, currentYear)
      : formatDatePtBr(streakData.todayStr, { includeYear: false });

  const updatedMarkup = updatedAtLabel
    ? `\n  <text x="480" y="186" text-anchor="end" class="updated-at">${escapeXml(updatedAtLabel)}</text>`
    : '';

  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-labelledby="streakTitle streakDesc">
  <title id="streakTitle">Sequência de Contribuições</title>
  <desc id="streakDesc">${escapeXml(
    `Total de contribuições: ${formatNumberPtBr(
      streakData.totalContributions
    )}, Sequência atual: ${streakData.currentStreak} dias, Maior sequência: ${streakData.longestStreak} dias`
  )}</desc>
  <style>
    .stat-num { font: 700 28px ${FONT_FAMILY}; fill: ${THEME.title}; }
    .streak-num { font: 700 28px ${FONT_FAMILY}; fill: ${THEME.secondary}; }
    .stat-label { font: 600 13px ${FONT_FAMILY}; fill: ${THEME.text}; }
    .streak-label { font: 700 14px ${FONT_FAMILY}; fill: ${THEME.title}; }
    .date-label { font: 400 12px ${FONT_FAMILY}; fill: ${THEME.secondary}; }
    .updated-at { font: 400 9.5px ${FONT_FAMILY}; fill: ${THEME.muted}; opacity: 0.85; }
  </style>
  <defs>
    <mask id="ringMask">
      <rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff" />
      <circle cx="247.5" cy="31" r="14" fill="#000000" />
    </mask>
  </defs>
  <rect x="0" y="0" width="${width}" height="${height}" rx="4.5" fill="${THEME.bg}" stroke="none" />

  <line x1="165" y1="26" x2="165" y2="166" stroke="${THEME.divider}" stroke-width="1" />
  <line x1="330" y1="26" x2="330" y2="166" stroke="${THEME.divider}" stroke-width="1" />

  <!-- Total Contributions -->
  <g transform="translate(82.5, 0)">
    <text x="0" y="68" text-anchor="middle" class="stat-num">${escapeXml(
      formatNumberPtBr(streakData.totalContributions)
    )}</text>
    <text x="0" y="102" text-anchor="middle" class="stat-label">Total de Contribuições</text>
    <text x="0" y="128" text-anchor="middle" class="date-label">
      <tspan x="0" dy="0">${escapeXml(firstDateLabel)}</tspan>
      <tspan x="0" dy="16">- Presente</tspan>
    </text>
  </g>

  <!-- Current Streak -->
  <g>
    <circle cx="247.5" cy="71" r="40" fill="none" stroke="${THEME.icon}" stroke-width="5" mask="url(#ringMask)" />
    <g transform="translate(235.5, 18)">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
        <path d="M12.7 2.2c.2 2.9-1.2 4.9-2.8 6.5-1.4 1.4-2.6 2.7-2.6 4.7a4.7 4.7 0 009.4 0c0-2-.9-3.6-2-5.1-.5-.7-1-1.4-1.3-2.3-.3 1.4-1.1 2.2-1.8 2.8.8-1.9 1.3-3.8 1.1-6.6z" fill="${THEME.icon}" />
      </svg>
    </g>
    <text x="247.5" y="81" text-anchor="middle" class="streak-num">${escapeXml(
      formatNumberPtBr(streakData.currentStreak)
    )}</text>
    <text x="247.5" y="138" text-anchor="middle" class="streak-label">Sequência Atual</text>
    <text x="247.5" y="162" text-anchor="middle" class="date-label">${escapeXml(
      currentRangeLabel
    )}</text>
  </g>

  <!-- Longest Streak -->
  <g transform="translate(412.5, 0)">
    <text x="0" y="68" text-anchor="middle" class="stat-num">${escapeXml(
      formatNumberPtBr(streakData.longestStreak)
    )}</text>
    <text x="0" y="102" text-anchor="middle" class="stat-label">Maior Sequência</text>
    <text x="0" y="136" text-anchor="middle" class="date-label">${escapeXml(
      longestRangeLabel
    )}</text>
  </g>${updatedMarkup}
</svg>
`;
}

/**
 * Executes a GraphQL query against the GitHub API.
 */
async function graphqlRequest(token, query, variables = {}) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'guuhferiani-stats-generator',
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`GitHub GraphQL HTTP ${res.status}: ${body.slice(0, 300)}`);
  }

  const json = await res.json();
  if (json.errors?.length) {
    const messages = json.errors.map((e) => e.message).join('; ');
    throw new Error(`GitHub GraphQL error: ${messages}`);
  }
  return json.data;
}

/**
 * Fetches user profile metrics, all owned repositories, and full contribution history.
 */
async function fetchGitHubStats(token, username, timezone) {
  const profileQuery = `
    query($login: String!) {
      user(login: $login) {
        name
        login
        createdAt
        followers { totalCount }
        repositories(ownerAffiliations: OWNER, privacy: PUBLIC) {
          totalCount
        }
        pullRequests(first: 1) { totalCount }
        issues(first: 1) { totalCount }
        repositoriesContributedTo(
          first: 1
          contributionTypes: [COMMIT, ISSUE, PULL_REQUEST, REPOSITORY]
        ) {
          totalCount
        }
        contributionsCollection {
          totalCommitContributions
          restrictedContributionsCount
          totalIssueContributions
          totalPullRequestContributions
          totalPullRequestReviewContributions
          totalRepositoriesWithContributedCommits
        }
      }
    }
  `;

  const profileData = await graphqlRequest(token, profileQuery, { login: username });
  const user = profileData.user;
  if (!user) {
    throw new Error(`Usuário GitHub não encontrado: ${username}`);
  }

  const reposQuery = `
    query($login: String!, $cursor: String) {
      user(login: $login) {
        repositories(
          first: 100
          after: $cursor
          ownerAffiliations: OWNER
          orderBy: { field: UPDATED_AT, direction: DESC }
        ) {
          pageInfo {
            hasNextPage
            endCursor
          }
          nodes {
            name
            isFork
            stargazerCount
            languages(first: 20, orderBy: { field: SIZE, direction: DESC }) {
              edges {
                size
                node {
                  name
                  color
                }
              }
            }
          }
        }
      }
    }
  `;

  const allRepos = [];
  let cursor = null;
  for (let page = 0; page < 20; page += 1) {
    const repoPage = await graphqlRequest(token, reposQuery, { login: username, cursor });
    const connection = repoPage.user.repositories;
    allRepos.push(...(connection.nodes ?? []));
    if (!connection.pageInfo?.hasNextPage) break;
    cursor = connection.pageInfo.endCursor;
  }

  const todayStr = getTodayInTimezone(timezone);
  const utcTodayStr = getUtcToday();
  const startYear = Number(user.createdAt.slice(0, 4));
  const endYear = Math.max(Number(todayStr.slice(0, 4)), Number(utcTodayStr.slice(0, 4)));
  const years = [];
  for (let y = startYear; y <= endYear; y += 1) {
    years.push(y);
  }

  const dayMap = new Map();
  // Query up to 4 years per GraphQL request to stay well within query complexity limits.
  for (let i = 0; i < years.length; i += 4) {
    const batch = years.slice(i, i + 4);
    const aliases = batch
      .map(
        (y) => `
      y${y}: contributionsCollection(
        from: "${y}-01-01T00:00:00Z"
        to: "${y}-12-31T23:59:59Z"
      ) {
        contributionCalendar {
          weeks {
            contributionDays {
              date
              contributionCount
            }
          }
        }
      }`
      )
      .join('\n');

    const calQuery = `
      query($login: String!) {
        user(login: $login) {
          ${aliases}
        }
      }
    `;

    const calData = await graphqlRequest(token, calQuery, { login: username });
    for (const y of batch) {
      const weeks = calData.user?.[`y${y}`]?.contributionCalendar?.weeks ?? [];
      for (const week of weeks) {
        for (const day of week.contributionDays ?? []) {
          const prev = dayMap.get(day.date) ?? 0;
          dayMap.set(day.date, Math.max(prev, day.contributionCount));
        }
      }
    }
  }

  return { user, allRepos, dayMap, todayStr, utcTodayStr };
}

/**
 * Generates realistic demo inputs for local SVG inspection without needing a token.
 */
function buildDemoData(timezone) {
  const todayStr = getTodayInTimezone(timezone);
  const utcTodayStr = getUtcToday();
  const dayMap = new Map();
  const baseDate = addDays(todayStr, -24);
  for (let i = 0; i <= 24; i += 1) {
    const d = addDays(baseDate, i);
    dayMap.set(d, i === 10 ? 0 : (i % 5) + 1);
  }
  dayMap.set('2015-11-09', 3);

  return {
    user: {
      name: 'Gustavo Feriani',
      login: 'guuhferiani',
      createdAt: '2015-11-09T00:00:00Z',
      followers: { totalCount: 258 },
      repositories: { totalCount: 157 },
      pullRequests: { totalCount: 18 },
      issues: { totalCount: 12 },
      repositoriesContributedTo: { totalCount: 3 },
      contributionsCollection: {
        totalCommitContributions: 650,
        restrictedContributionsCount: 42,
        totalIssueContributions: 5,
        totalPullRequestContributions: 10,
        totalPullRequestReviewContributions: 2,
        totalRepositoriesWithContributedCommits: 12,
      },
    },
    allRepos: [
      {
        name: 'barber-app',
        isFork: false,
        stargazerCount: 15,
        languages: {
          edges: [
            { size: 95000, node: { name: 'TypeScript', color: '#3178c6' } },
            { size: 22000, node: { name: 'CSS', color: '#663399' } },
          ],
        },
      },
      {
        name: 'docente-senai',
        isFork: false,
        stargazerCount: 184,
        languages: {
          edges: [
            { size: 120000, node: { name: 'JavaScript', color: '#f1e05a' } },
            { size: 60000, node: { name: 'HTML', color: '#e34c26' } },
            { size: 40000, node: { name: 'CSS', color: '#663399' } },
          ],
        },
      },
      {
        name: 'kanto-johto',
        isFork: false,
        stargazerCount: 1,
        languages: {
          edges: [{ size: 220000000, node: { name: 'C', color: '#555555' } }],
        },
      },
      {
        name: 'zelda-oot-pc',
        isFork: false,
        stargazerCount: 0,
        languages: {
          edges: [{ size: 21000000, node: { name: 'C++', color: '#f34b7d' } }],
        },
      },
    ],
    dayMap,
    todayStr,
    utcTodayStr,
  };
}

/**
 * Parses environment configuration with sensible defaults.
 */
function loadConfig() {
  const parseList = (val) =>
    new Set(
      String(val ?? '')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    );

  return {
    token: process.env.GITHUB_TOKEN || '',
    username: process.env.GITHUB_USERNAME || 'guuhferiani',
    outputDir: process.env.OUTPUT_DIR || 'dist',
    hideLangs: parseList(process.env.HIDE_LANGS ?? 'vue,php'),
    hideRepos: parseList(process.env.HIDE_REPOS ?? ''),
    langsCount: Number.parseInt(process.env.LANGS_COUNT || '8', 10) || 8,
    timezone: process.env.TIMEZONE || 'America/Sao_Paulo',
  };
}

/**
 * Runs internal unit tests verifying streak logic, log weights, formatting, rank, and SVG validity.
 */
function runSelfTests() {
  // 1. Deduplication across overlapping year boundaries & future date filtering
  const boundaryMap = new Map([
    ['2025-12-30', 2],
    ['2025-12-31', 4],
    ['2026-01-01', 1],
    ['2026-01-02', 0],
    ['2026-01-03', 3],
    ['2026-01-04', 2],
    ['2026-01-05', 5], // future relative to todayStr
  ]);
  const streakActive = computeStreaks(boundaryMap, {
    todayStr: '2026-01-04',
    createdAtDate: '2015-11-09',
  });
  assert.equal(streakActive.totalContributions, 12);
  assert.equal(streakActive.firstContributionDate, '2025-12-30');
  assert.equal(streakActive.currentStreak, 2);
  assert.equal(streakActive.currentStart, '2026-01-03');
  assert.equal(streakActive.currentEnd, '2026-01-04');
  assert.equal(streakActive.longestStreak, 3);
  assert.equal(streakActive.longestStart, '2025-12-30');
  assert.equal(streakActive.longestEnd, '2026-01-01');

  // 2. Yesterday streak remains active when today has 0 contributions
  const yesterdayMap = new Map([
    ['2026-12-15', 2],
    ['2026-12-16', 1],
    ['2026-12-17', 0],
  ]);
  const streakYesterday = computeStreaks(yesterdayMap, {
    todayStr: '2026-12-17',
    createdAtDate: '2015-11-09',
  });
  assert.equal(streakYesterday.currentStreak, 2);
  assert.equal(streakYesterday.currentEnd, '2026-12-16');

  // 3. Zero streak when neither today nor yesterday has contributions
  const brokenMap = new Map([
    ['2026-12-14', 4],
    ['2026-12-15', 0],
    ['2026-12-16', 0],
    ['2026-12-17', 0],
  ]);
  const streakZero = computeStreaks(brokenMap, {
    todayStr: '2026-12-17',
    createdAtDate: '2015-11-09',
  });
  assert.equal(streakZero.currentStreak, 0);
  assert.equal(streakZero.currentStart, '2026-12-17');

  // 4. Timezone day roll-over check & post-21h BRT UTC fold-in
  const utcLateNight = new Date('2026-12-18T01:30:00Z'); // 22:30 in America/Sao_Paulo on Dec 17
  assert.equal(getTodayInTimezone('America/Sao_Paulo', utcLateNight), '2026-12-17');
  assert.equal(getUtcToday(utcLateNight), '2026-12-18');
  assert.equal(
    formatUpdatedAtPtBr('America/Sao_Paulo', utcLateNight),
    'Atualizado em 17/12 às 22:30'
  );

  const post21hMap = new Map([
    ['2026-12-16', 2],
    ['2026-12-17', 0],
    ['2026-12-18', 5],
  ]);
  const streakPost21h = computeStreaks(post21hMap, {
    todayStr: '2026-12-17',
    utcTodayStr: '2026-12-18',
    createdAtDate: '2015-11-09',
  });
  assert.equal(streakPost21h.totalContributions, 7);
  assert.equal(streakPost21h.currentStreak, 2);
  assert.equal(streakPost21h.currentStart, '2026-12-16');
  assert.equal(streakPost21h.currentEnd, '2026-12-17');

  // 5. Log-weighted languages filter forks, hidden langs, balance mega-repos, and brighten dark colors
  const demoRepos = [
    {
      name: 'huge-c',
      isFork: false,
      languages: { edges: [{ size: 220_000_000, node: { name: 'C', color: '#555555' } }] },
    },
    {
      name: 'ts-app-1',
      isFork: false,
      languages: {
        edges: [
          { size: 40_000, node: { name: 'TypeScript', color: '#3178c6' } },
          { size: 5_000, node: { name: 'Vue', color: '#41b883' } },
        ],
      },
    },
    {
      name: 'ts-app-2',
      isFork: false,
      languages: { edges: [{ size: 35_000, node: { name: 'TypeScript', color: '#3178c6' } }] },
    },
    {
      name: 'lua-script',
      isFork: false,
      languages: { edges: [{ size: 15_000, node: { name: 'Lua', color: '#000080' } }] },
    },
    {
      name: 'forked-php',
      isFork: true,
      languages: { edges: [{ size: 90_000, node: { name: 'Ruby', color: '#701516' } }] },
    },
  ];
  const { languages, analyzedReposCount } = computeTopLanguages(demoRepos, {
    hideLangs: new Set(['vue', 'php']),
    langsCount: 8,
  });
  assert.equal(analyzedReposCount, 4);
  assert.equal(languages[0].name, 'TypeScript');
  assert.equal(languages.find((l) => l.name === 'Lua')?.color, '#51a0cf');
  assert.ok(!languages.some((l) => l.name === 'Vue' || l.name === 'Ruby'));
  const pctSum = languages.reduce((s, l) => s + l.percentage, 0);
  assert.ok(Math.abs(pctSum - 100) < 0.01);

  // 6. Formatting & XML escaping
  assert.equal(formatNumberPtBr(2449), '2.449');
  assert.equal(formatDatePtBr('2015-11-09'), '9 de nov. de 2015');
  assert.equal(escapeXml(`A & B <C> "D" 'E'`), 'A &amp; B &lt;C&gt; &quot;D&quot; &apos;E&apos;');

  // 7. Rank calculation & SVG structure checks
  const rank = calculateRank({
    allCommits: false,
    commits: 673,
    prs: 18,
    issues: 12,
    reviews: 2,
    stars: 199,
    followers: 258,
  });
  assert.ok(['S', 'A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C'].includes(rank.level));

  const updatedLabel = formatUpdatedAtPtBr('America/Sao_Paulo', utcLateNight);
  const svgs = [
    renderStatsSvg({
      displayName: 'Gustavo & <Feriani>',
      totalStars: 199,
      commitsLastYear: 673,
      publicReposCount: 157,
      contributedTo: 3,
      rank,
      updatedAtLabel: updatedLabel,
    }),
    renderTopLangsSvg({ languages, analyzedReposCount }),
    renderStreakSvg(streakActive, { updatedAtLabel: updatedLabel }),
  ];

  for (const svg of svgs) {
    assert.ok(svg.startsWith('<svg '), 'SVG deve iniciar com <svg');
    assert.ok(svg.includes(THEME.bg), 'SVG deve usar fundo Tokyo Night');
    assert.ok(!svg.includes('<script'), 'SVG não pode conter script');
    assert.ok(!svg.includes('<foreignObject'), 'SVG não pode conter foreignObject');
  }
  assert.ok(svgs[0].includes('width="415"'));
  assert.ok(svgs[1].includes('width="370"'));
  assert.ok(svgs[0].includes('Atualizado em'));
  assert.ok(svgs[2].includes('Atualizado em'));
  assert.ok(svgs[0].includes('Gustavo &amp; &lt;Feriani&gt;'));

  console.log('Todos os testes internos passaram com sucesso.');
}

async function main() {
  const args = new Set(process.argv.slice(2));
  if (args.has('--self-test')) {
    runSelfTests();
    return;
  }

  const config = loadConfig();
  const isDemo = args.has('--demo');

  if (!isDemo && !config.token) {
    throw new Error('GITHUB_TOKEN não definido. Use --demo ou --self-test para execução local.');
  }

  const { user, allRepos, dayMap, todayStr, utcTodayStr } = isDemo
    ? buildDemoData(config.timezone)
    : await fetchGitHubStats(config.token, config.username, config.timezone);

  const totalStars = allRepos.reduce((sum, repo) => sum + (repo.stargazerCount ?? 0), 0);
  const commitsLastYear =
    (user.contributionsCollection?.totalCommitContributions ?? 0) +
    (user.contributionsCollection?.restrictedContributionsCount ?? 0);

  const rank = calculateRank({
    allCommits: false,
    commits: commitsLastYear,
    prs: user.pullRequests?.totalCount ?? 0,
    issues: user.issues?.totalCount ?? 0,
    reviews: user.contributionsCollection?.totalPullRequestReviewContributions ?? 0,
    stars: totalStars,
    followers: user.followers?.totalCount ?? 0,
  });

  const { languages, analyzedReposCount } = computeTopLanguages(allRepos, {
    hideLangs: config.hideLangs,
    hideRepos: config.hideRepos,
    langsCount: config.langsCount,
  });

  const streakData = computeStreaks(dayMap, {
    todayStr,
    utcTodayStr,
    createdAtDate: user.createdAt.slice(0, 10),
  });

  const updatedAtLabel = formatUpdatedAtPtBr(config.timezone);

  const statsSvg = renderStatsSvg({
    displayName: user.name || user.login,
    totalStars,
    commitsLastYear,
    publicReposCount: user.repositories?.totalCount ?? allRepos.length,
    contributedTo: user.repositoriesContributedTo?.totalCount ?? 0,
    rank,
    updatedAtLabel,
  });

  const topLangsSvg = renderTopLangsSvg({ languages, analyzedReposCount });
  const streakSvg = renderStreakSvg(streakData, { updatedAtLabel });

  fs.mkdirSync(config.outputDir, { recursive: true });
  fs.writeFileSync(path.join(config.outputDir, 'stats.svg'), statsSvg, 'utf8');
  fs.writeFileSync(path.join(config.outputDir, 'top-langs.svg'), topLangsSvg, 'utf8');
  fs.writeFileSync(path.join(config.outputDir, 'streak.svg'), streakSvg, 'utf8');

  console.log(
    `SVGs gerados em ${config.outputDir}: stats.svg (stars=${totalStars}, commits=${commitsLastYear}, rank=${rank.level}), top-langs.svg (${analyzedReposCount} repos, ${languages.length} langs), streak.svg (total=${streakData.totalContributions}, atual=${streakData.currentStreak}, maior=${streakData.longestStreak})`
  );
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
