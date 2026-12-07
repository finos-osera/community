export const METRICS_URL = 'https://feed.finos.org/stats/metrics.json';
export const VEX_URL = 'https://feed.finos.org/openvex.json';
export const CDX_URL = 'https://feed.finos.org/cyclonedx.json';
export const STATUSES = ['fixed', 'affected', 'not_affected', 'under_investigation'];
export function timestamp(value) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw new Error('Missing publication timestamp');
  return value;
}
export function validateMetrics(data) {
  timestamp(data?.as_of);
  const totals = { ...data?.totals };
  // New feeds distinguish release sets from individual package releases.
  if (Object.hasOwn(totals, 'release_sets')) {
    if (!Array.isArray(data.libraries) || !data.libraries.every(x =>
      typeof x?.library === 'string' && typeof x.ecosystem === 'string' &&
      Number.isSafeInteger(x.fixed_entries) && x.fixed_entries >= 0)) throw new Error('Invalid library metrics');
    // Newer feeds publish `releases` (signed releases promoted) natively; only derive what is absent.
    if (!Number.isSafeInteger(totals.releases)) totals.releases = totals.release_sets;
    if (!Number.isSafeInteger(totals.libraries_with_a_fixed_cve)) totals.libraries_with_a_fixed_cve = new Set(data.libraries.filter(x => x.fixed_entries > 0).map(x => JSON.stringify([x.ecosystem, x.library]))).size;
    // Sum explicitly fixed entries, not all vulnerability statuses.
    if (!Number.isSafeInteger(totals.fixed_entries)) totals.fixed_entries = data.libraries.reduce((sum, x) => sum + x.fixed_entries, 0);
  }
  for (const field of ['libraries', 'releases', 'libraries_with_a_fixed_cve', 'fixed_entries']) {
    if (!Number.isSafeInteger(totals[field]) || totals[field] < 0) throw new Error('Invalid metrics');
  }
  if (!Array.isArray(data.ecosystems) || !data.ecosystems.every(x => typeof x === 'string')) throw new Error('Invalid ecosystems');
  // The homepage does not consume activity series. Do not confuse artifact counts with release sets.
  if (data.releases_per_day !== undefined && (!Array.isArray(data.releases_per_day) || !data.releases_per_day.every(x => /^\d{4}-\d{2}-\d{2}$/.test(x.date) && Number.isSafeInteger(x.count) && x.count >= 0))) throw new Error('Invalid activity');
  return { ...data, totals };
}
export function recentReleases(data) {
  const end = Date.parse(data.as_of.slice(0, 10) + 'T00:00:00Z');
  return data.releases_per_day.filter(x => { const day = Date.parse(x.date); return day <= end && day >= end - 6 * 86400000; }).reduce((sum, x) => sum + x.count, 0);
}
export function ecosystemLabel(type) {
  const labels = { maven: 'Java', npm: 'JavaScript', pypi: 'Python', nuget: '.NET', cargo: 'Rust', golang: 'Go', gem: 'Ruby', composer: 'PHP', swift: 'Swift', cocoapods: 'CocoaPods', hex: 'Elixir', pub: 'Dart', cran: 'R', conan: 'C/C++', deb: 'Debian', rpm: 'RPM', apk: 'Alpine', docker: 'Docker', oci: 'OCI' };
  return labels[type] || type;
}
// One hue per ecosystem, shared by labels and card accents across the site.
// Maps registry names and display labels to the palette slug in published.css.
const ECO_ALIASES = { maven: 'java', npm: 'javascript', js: 'javascript', node: 'javascript', pypi: 'python', py: 'python', golang: 'go', nuget: 'dotnet', '.net': 'dotnet', 'c#': 'csharp', 'c++': 'cpp', 'c/c++': 'cpp' };
export function ecoSlug(name) {
  const raw = String(name || '').trim().toLowerCase();
  return ECO_ALIASES[raw] || raw.replace(/[^a-z0-9]+/g, '') || 'other';
}
export function parseProduct(id) {
  if (typeof id !== 'string' || !id) throw new Error('Missing product identifier');
  const match = /^pkg:([^/]+)\/(.+)$/.exec(id);
  if (!match) return { library: id, version: 'Not specified', ecosystem: 'Other' };
  const coordinate = match[2].split(/[?#]/)[0];
  const at = coordinate.lastIndexOf('@');
  const decode = value => { try { return decodeURIComponent(value); } catch { return value; } };
  return { library: decode(at < 0 ? coordinate : coordinate.slice(0, at)).replaceAll('/', ':'), version: at < 0 ? 'Not specified' : decode(coordinate.slice(at + 1)), ecosystem: ecosystemLabel(match[1]) };
}
export function normalizeVex(data) {
  timestamp(data?.last_updated || data?.timestamp);
  if (!Array.isArray(data.statements)) throw new Error('Invalid VEX document');
  const records = new Map();
  for (const statement of data.statements) {
    const vulnerability = statement.vulnerability?.name || statement.vulnerability?.['@id'];
    if (!vulnerability || typeof vulnerability !== 'string' || !STATUSES.includes(statement.status) || !Array.isArray(statement.products) || !statement.products.length) throw new Error('Invalid VEX statement');
    for (const product of statement.products) {
      const purl = product['@id'];
      const entry = { ...parseProduct(purl), purl, vulnerability, status: statement.status,
        aliases: Array.isArray(statement.vulnerability.aliases) ? statement.vulnerability.aliases.filter(x => typeof x === 'string') : [],
        supplier: typeof statement.supplier === 'string' ? statement.supplier : 'Not specified',
        timestamp: statement.timestamp || '', statement };
      // Preserve differing statements/statuses rather than silently overwriting evidence.
      const key = JSON.stringify([purl, vulnerability, statement]);
      records.set(key, entry);
    }
  }
  return { published: data.last_updated || data.timestamp, version: data.version, entries: [...records.values()] };
}
export function fixedTotals(entries) {
  const fixed = entries.filter(x => x.status === 'fixed');
  return { libraries: new Set(entries.map(x => x.ecosystem + ':' + x.library)).size,
    cves: new Set(fixed.filter(x => /^CVE-\d{4}-\d+$/i.test(x.vulnerability)).map(x => x.vulnerability.toUpperCase())).size,
    fixed: new Set(fixed.map(x => JSON.stringify([x.purl, x.vulnerability.toUpperCase()]))).size };
}
export function filterEntries(entries, filters) {
  const term = (filters.q || '').trim().toLowerCase();
  return entries.filter(x => (!filters.status || x.status === filters.status) && (!filters.supplier || x.supplier === filters.supplier) && (!filters.ecosystem || x.ecosystem === filters.ecosystem) && (!filters.library || x.library === filters.library) && (!term || [x.library, x.version, x.purl, x.vulnerability, ...x.aliases, x.supplier].join(' ').toLowerCase().includes(term)));
}
export const SNAPSHOT_MAX_AGE_MS = 120 * 60 * 1000;
export async function loadFeed(url, validate, { fetcher = globalThis.fetch, storage, now = Date.now } = {}) {
  const key = 'osera-feed-v2:' + url;
  if (storage === undefined) { try { storage = globalThis.localStorage; } catch { storage = null; } }
  try {
    try { storage?.removeItem('osera-feed-v1:' + url); } catch { /* Old snapshots lack a saved-at time. */ }
    const response = await fetcher(url, { cache: 'no-cache', signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('Feed request failed');
    const raw = await response.json();
    const data = validate(raw);
    try { storage?.setItem(key, JSON.stringify({ savedAt: now(), raw })); } catch { /* Browsing without storage is supported. */ }
    return { data, cached: false };
  } catch (error) {
    try {
      const raw = storage?.getItem(key);
      if (raw) {
        const snapshot = JSON.parse(raw);
        const age = now() - snapshot.savedAt;
        if (Number.isFinite(snapshot.savedAt) && age >= 0 && age < SNAPSHOT_MAX_AGE_MS) {
          return { data: validate(snapshot.raw), cached: true };
        }
        storage?.removeItem(key);
      }
    } catch { /* Invalid caches must not replace an unavailable feed with false data. */ }
    throw error;
  }
}
export function publicationLabel(value) {
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(value)) + ' UTC';
}
export function freshness(value, cached) {
  const days = Math.max(0, Math.floor((Date.now() - Date.parse(value)) / 86400000));
  return (cached ? 'Live update unavailable — showing a snapshot retrieved within the last 120 minutes. ' : '') + 'Published ' + publicationLabel(value) + (days >= 1 ? ` · ${days} day${days === 1 ? '' : 's'} old` : '');
}

export function advisoryUrl(id) {
  if (/^CVE-\d{4}-\d+$/i.test(id)) return 'https://nvd.nist.gov/vuln/detail/' + id.toUpperCase();
  if (/^GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/i.test(id)) return 'https://github.com/advisories/' + id.toLowerCase().replace('ghsa-', 'GHSA-');
  return null;
}
export function releaseIdentity(entry) { return JSON.stringify([entry.purl, entry.supplier]); }
export function versionLine(entry) {
  const match = /^(.*)-osera-(\d+)$/.exec(entry.version);
  return match ? { base: match[1], sequence: BigInt(match[2]), key: JSON.stringify([entry.ecosystem, entry.library, entry.supplier, match[1]]) } : null;
}
export function latestReleases(entries) {
  const latest = new Map();
  for (const entry of entries) {
    const line = versionLine(entry);
    if (line && (!latest.has(line.key) || line.sequence > latest.get(line.key))) latest.set(line.key, line.sequence);
  }
  // Unknown version schemes are retained; statement dates are not release dates.
  return entries.filter(entry => { const line = versionLine(entry); return !line || line.sequence === latest.get(line.key); });
}
export function navigatorHref(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === 'string' && value) search.set(key, value);
  }
  const query = search.toString();
  return 'how-it-works.html' + (query ? '?' + query : '') + '#search';
}
function fuzzyScore(query, text) {
  const q = query.toLowerCase();
  const value = String(text || '').toLowerCase();
  if (!q || !value) return 0;
  if (value === q) return 3000;
  if (value.startsWith(q)) return 2000 - Math.min(value.length, 500);
  const contains = value.indexOf(q);
  if (contains >= 0) return 1000 - contains;
  let best = 0;
  for (let start = 0; start < value.length; start++) {
    if (value[start] !== q[0]) continue;
    let cursor = start + 1;
    let gaps = 0;
    let matched = true;
    for (let index = 1; index < q.length; index++) {
      const found = value.indexOf(q[index], cursor);
      if (found < 0 || found - cursor > 2) { matched = false; break; }
      gaps += found - cursor;
      cursor = found + 1;
    }
    if (matched) best = Math.max(best, 500 - gaps);
  }
  return best;
}
export function vexSearchIndex(entries) {
  const index = new Map();
  for (const entry of entries) {
    index.set('library:' + entry.library, { kind: 'library', label: entry.library, q: entry.library, detail: entry.ecosystem });
    for (const id of [entry.vulnerability, ...entry.aliases]) {
      index.set('advisory:' + id, { kind: 'advisory', label: id, q: id, detail: '' });
    }
  }
  return [...index.values()];
}
export function searchSuggestions(index, query, limit = 10) {
  const term = String(query || '').trim().toLowerCase();
  if (term.length < 3) return [];
  return index.map(item => ({ ...item, score: fuzzyScore(term, item.label) }))
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score || a.label.localeCompare(b.label))
    .slice(0, limit)
    .map(({ score, ...item }) => item);
}
export function groupReleases(entries) {
  const groups = new Map();
  for (const entry of entries) {
    const key = releaseIdentity(entry);
    if (!groups.has(key)) groups.set(key, { ...entry, entries: [] });
    groups.get(key).entries.push(entry);
  }
  return [...groups.values()].sort((a, b) => a.library.localeCompare(b.library) || a.supplier.localeCompare(b.supplier) || b.version.localeCompare(a.version, undefined, { numeric: true }));
}

export const ARTIFACTS_URL = 'https://raw.githubusercontent.com/finos-osera-forks/backlog/main/status/artifacts.json';
export function artifactSourceIndex(data) {
  if (!Array.isArray(data?.artifacts)) throw new Error('Invalid artifact manifest');
  const index = new Map();
  for (const item of data.artifacts) {
    if (typeof item.purl !== 'string' || typeof item.producer !== 'string' ||
        typeof item.fork !== 'string' || !/^patch-[A-Za-z0-9_.-]+$/.test(item.fork) ||
        typeof item.tag !== 'string' || !item.tag || item.links?.fork?.state !== 'present' || item.links?.tag?.state !== 'present') continue;
    const repository = 'https://github.com/finos-osera-forks/' + item.fork;
    index.set(JSON.stringify([item.purl, item.producer]), { repository, tag: repository + '/tree/' + encodeURIComponent(item.tag) });
  }
  return index;
}
