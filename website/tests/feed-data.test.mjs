import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeVex, fixedTotals, parseProduct, filterEntries, loadFeed, validateMetrics, recentReleases, latestReleases, groupReleases, advisoryUrl, ecosystemLabel, navigatorHref, searchSuggestions, vexSearchIndex, artifactSourceIndex } from '../assets/feed-data.mjs';
const statement = (overrides = {}) => ({ vulnerability: { name: 'CVE-2026-1234', aliases: ['GHSA-example'] }, products: [{ '@id': 'pkg:maven/org.example/demo@1.0' }], status: 'fixed', supplier: 'Producer', ...overrides });
const doc = statements => ({ timestamp: '2026-10-28T12:00:00Z', statements });
test('expands products, preserves evidence and deduplicates fixed pairs across differing evidence', () => {
  const a = statement({ products: [{ '@id': 'pkg:maven/org.example/demo@1.0' }, { '@id': 'pkg:maven/org.example/demo@2.0' }] });
  const result = normalizeVex(doc([a, a, statement({ timestamp: '2026-10-27T12:00:00Z' }), statement({ status: 'affected' })]));
  assert.equal(result.entries.length, 4);
  assert.deepEqual(fixedTotals(result.entries), { libraries: 1, cves: 1, fixed: 2 });
  assert.equal(result.entries.at(-1).status, 'affected');
});
test('package identity preserves namespace, strips qualifiers, handles non-PURL products', () => {
  assert.deepEqual(parseProduct('pkg:npm/%40scope/demo@1.2?arch=x#src'), { library: '@scope:demo', version: '1.2', ecosystem: 'JavaScript' });
  assert.equal(parseProduct('https://example.org/product').version, 'Not specified');
  assert.equal(parseProduct('pkg:maven/org.other/demo@1.0').library, 'org.other:demo');
});
test('filters aliases, supplier, exact library and status without treating absence as unaffected', () => {
  const entries = normalizeVex(doc([statement(), statement({ status: 'under_investigation', supplier: 'Other' })])).entries;
  assert.equal(filterEntries(entries, { q: 'ghsa-EXAMPLE', supplier: 'Producer', status: 'fixed', library: 'org.example:demo' }).length, 1);
  assert.equal(filterEntries(entries, { status: 'not_affected' }).length, 0);
  assert.equal(filterEntries(entries, { library: 'org.example:dem' }).length, 0);
});
test('rejects malformed documents instead of silently dropping records', () => {
  assert.throws(() => normalizeVex(doc([statement({ products: [{}] })])));
  assert.throws(() => normalizeVex({ statements: [] }));
  assert.throws(() => normalizeVex(doc([statement({ status: 'unknown' })])));
  assert.equal(normalizeVex(doc([])).entries.length, 0);
});
test('counts activity relative to snapshot UTC date, not browser clock', () => {
  const m = { as_of: '2026-10-28T12:00:00Z', totals: { libraries: 0, releases: 0, libraries_with_a_fixed_cve: 0, fixed_entries: 0 }, ecosystems: [], releases_per_day: [{ date: '2026-10-21', count: 100 }, { date: '2026-10-22', count: 3 }, { date: '2026-10-28', count: 2 }, { date: '2026-10-29', count: 100 }] };
  assert.equal(recentReleases(validateMetrics(m)), 5);
  assert.throws(() => validateMetrics({ ...m, totals: {} }));
});
test('network success works with unavailable browser storage', async () => {
  const result = await loadFeed('test', normalizeVex, { fetcher: async () => ({ ok: true, json: async () => doc([statement()]) }), storage: { setItem() { throw new Error('Quota'); } } });
  assert.equal(result.cached, false);
  assert.equal(result.data.entries.length, 1);
});
test('failed or invalid refresh uses only a validated cache and marks it cached', async () => {
  const storage = { getItem: () => JSON.stringify({ savedAt: Date.now(), raw: doc([statement()]) }) };
  const result = await loadFeed('test', normalizeVex, { fetcher: async () => ({ ok: true, json: async () => ({}) }), storage });
  assert.equal(result.cached, true);
  assert.equal(result.data.entries.length, 1);
});
test('failed request without valid cache stays unavailable, never zero', async () => {
  const fetcher = async () => ({ ok: false });
  await assert.rejects(loadFeed('test', normalizeVex, { fetcher, storage: { getItem: () => '{}' } }));
  await assert.rejects(loadFeed('test', normalizeVex, { fetcher, storage: null }));
});

test('GHSA-only advisories remain navigable without inflating the CVE count', () => {
  const entries = normalizeVex(doc([statement(), statement({ vulnerability: { name: 'GHSA-example-only' } })])).entries;
  assert.deepEqual(fixedTotals(entries), { libraries: 1, cves: 1, fixed: 2 });
  assert.equal(filterEntries(entries, { q: 'GHSA-example-only' }).length, 1);
});

test('latest tags are numeric, isolated by version line and supplier, never by statement date', () => {
  const make = (version, supplier = 'A') => normalizeVex(doc([statement({ products: [{ '@id': 'pkg:maven/org.example/demo@' + version }], supplier })])).entries[0];
  const entries = [make('2.13.5.1-osera-9'), make('2.13.5.1-osera-10'), make('2.15.4.1-osera-2'), make('2.13.5.1-osera-3','B'), make('3.0-RC1'), make('3.0-RC2')];
  const latest = latestReleases(entries);
  assert.deepEqual(latest.map(x => x.version), ['2.13.5.1-osera-10','2.15.4.1-osera-2','2.13.5.1-osera-3','3.0-RC1','3.0-RC2']);
  assert.equal(filterEntries(latest, {q:'osera-9'}).length, 0);
  assert.equal(filterEntries(entries, {q:'osera-9'}).length, 1);
});
test('latest evidence retains carried-forward statements but does not invent inheritance', () => {
  const make = (version, cve) => statement({products:[{'@id':'pkg:maven/org.example/demo@1.0-osera-'+version}], vulnerability:{name:cve}});
  const entries = normalizeVex(doc([make('1','CVE-2026-1111'),make('1','CVE-2026-2222'),make('5','CVE-2026-1111'),make('5','CVE-2026-3333')])).entries;
  const releases = groupReleases(latestReleases(entries));
  assert.equal(releases.length,1);
  assert.deepEqual(releases[0].entries.map(x=>x.vulnerability),['CVE-2026-1111','CVE-2026-3333']);
  assert.equal(groupReleases(entries).length,2);
});
test('advisory links allow only canonical CVE and GHSA identifiers', () => {
  assert.equal(advisoryUrl('CVE-2025-66566'),'https://nvd.nist.gov/vuln/detail/CVE-2025-66566');
  assert.equal(advisoryUrl('GHSA-cmp6-m4wj-q63q'),'https://github.com/advisories/GHSA-cmp6-m4wj-q63q');
  assert.equal(advisoryUrl('javascript:alert(1)'),null);
  assert.equal(advisoryUrl('CVE-2025-66566/../../evil'),null);
});

test('VEX suggestions cover packages, every CVE and aliases across statuses and releases', () => {
  const entries = Array.from({length: 30}, (_, i) => ({ library: 'org.example:package', ecosystem: 'Java', vulnerability: `CVE-2026-${1000+i}`, aliases: ['GHSA-abcd-efgh-ijkl'], status: i ? 'fixed' : 'affected', version: String(i), purl: `pkg:maven/org.example/package@${i}`, supplier: 'Example' }));
  const index = vexSearchIndex(entries);
  assert.equal(index.length, 32);
  assert.equal(searchSuggestions(index, 'pa').length, 0);
  assert.equal(searchSuggestions(index, 'CVE-2026-1029')[0].q, 'CVE-2026-1029');
  assert.equal(searchSuggestions(index, 'GHSA-abcd')[0].q, 'GHSA-abcd-efgh-ijkl');
  assert.equal(searchSuggestions(index, 'package')[0].detail, 'Java');
  assert.equal(searchSuggestions(index, 'catalog-only').length, 0);
  for (const suggestion of index) assert.ok(filterEntries(entries, { q: suggestion.q }).length > 0);
  assert.equal(navigatorHref({ q: 'package', releases: 'all' }), 'how-it-works.html?q=package&releases=all#search');
});

test('ecosystems use readable names while preserving future package types', () => {
  assert.equal(ecosystemLabel('maven'), 'Java');
  assert.equal(ecosystemLabel('npm'), 'JavaScript');
  assert.equal(ecosystemLabel('pypi'), 'Python');
  assert.equal(ecosystemLabel('new-package-type'), 'new-package-type');
  const entries = normalizeVex(doc([statement(), statement({products:[{'@id':'pkg:npm/%40scope/demo@1.0'}]})])).entries;
  assert.equal(filterEntries(entries,{ecosystem:'JavaScript'}).length,1);
  assert.equal(filterEntries(entries,{ecosystem:'Java'}).length,1);
});

test('new metrics preserve release-set and fixed-entry meanings without requiring old activity fields', () => {
  const result = validateMetrics({ as_of: '2026-11-02T15:22:11Z', ecosystems: ['Java', 'JavaScript'], totals: { libraries: 3, releases: 99, release_sets: 8, cve_statements: 50 }, libraries: [
    { library: 'one', ecosystem: 'Java', fixed_entries: 4 },
    { library: 'crypto-js', ecosystem: 'JavaScript', fixed_entries: 1 },
    { library: 'unpatched', ecosystem: 'Java', fixed_entries: 0 }
  ] });
  assert.equal(result.totals.releases, 99, 'a natively published releases total is preserved');
  assert.equal(result.totals.fixed_entries, 5);
  assert.equal(result.totals.libraries_with_a_fixed_cve, 2);
  const derived = validateMetrics({ as_of: '2026-11-02T15:22:11Z', ecosystems: ['Java'], totals: { libraries: 1, release_sets: 8 }, libraries: [
    { library: 'one', ecosystem: 'Java', fixed_entries: 4 }
  ] });
  assert.equal(derived.totals.releases, 8, 'releases falls back to release_sets when absent');
  assert.deepEqual(result.ecosystems, ['Java', 'JavaScript']);
  assert.throws(() => validateMetrics({ ...result, libraries: undefined }));
  assert.throws(() => validateMetrics({ ...result, totals: { libraries: 3, release_sets: -1 } }), 'a bad release_sets total still fails when it must stand in for releases');
});
test('page loads revalidate HTTP caches and replace saved snapshots', async () => {
  const writes = new Map();
  const storage = { setItem: (key, value) => writes.set(key, value), getItem: key => writes.get(key), removeItem: key => writes.delete(key) };
  let calls = 0;
  const fetcher = async (url, options) => { calls++; assert.equal(options.cache, 'no-cache'); return { ok: true, json: async () => doc([statement()]) }; };
  await loadFeed('test', normalizeVex, { fetcher, storage, now: () => 100 });
  await loadFeed('test', normalizeVex, { fetcher, storage, now: () => 200 });
  assert.equal(calls, 2);
  assert.equal(JSON.parse(writes.get('osera-feed-v2:test')).savedAt, 200);
});
test('fallback expires after 120 minutes and never accepts untimed or future snapshots', async () => {
  const now = 20_000_000;
  const fetcher = async () => { throw new Error('offline'); };
  for (const savedAt of [now - 120 * 60 * 1000, now + 1, undefined]) {
    const storage = { getItem: () => JSON.stringify({ savedAt, raw: doc([statement()]) }) };
    await assert.rejects(loadFeed('test', normalizeVex, { fetcher, storage, now: () => now }));
  }
  const storage = { getItem: () => JSON.stringify({ savedAt: now - 1000, raw: doc([statement()]) }) };
  const result = await loadFeed('test', normalizeVex, { fetcher, storage, now: () => now });
  assert.equal(result.cached, true);
});

test('source links use exact published PURL and producer mappings, never inferred repository names', () => {
  const item = { purl: 'pkg:npm/crypto-js@4.1.2-osera-00001', producer: 'moderne', fork: 'patch-crypto-js', tag: 'v4.1.2-osera-00001', links: { fork: { state: 'present' }, tag: { state: 'present' } } };
  const index = artifactSourceIndex({ artifacts: [item] });
  const source = index.get(JSON.stringify([item.purl, item.producer]));
  assert.equal(source.repository, 'https://github.com/finos-osera-forks/patch-crypto-js');
  assert.equal(source.tag, source.repository + '/tree/v4.1.2-osera-00001');
  assert.equal(index.has(JSON.stringify([item.purl, 'other'])), false);
  assert.equal(artifactSourceIndex({ artifacts: [{ ...item, fork: '../evil' }, { ...item, links: {} }] }).size, 0);
  assert.throws(() => artifactSourceIndex({}));
});
