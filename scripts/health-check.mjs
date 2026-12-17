// Daily read-only health check for namavruksha.org (runs in GitHub Actions).
// Only GET requests. Prints counts and PASS/FAIL only - NEVER user data
// (this repo is public, so Action logs are public).
import { appendFileSync } from 'node:fs';

const ENDPOINT = 'https://nyc.cloud.appwrite.io/v1';
const PROJECT = '6953d1b2000e392719c6';
const DB = '6953dc6900395adffa8c';
const SITE = 'https://www.namavruksha.org';

const MAX_AGE_HOURS = 14;
const MIN_TOTAL_NAMAS = 10_568_257; // must never go down
const MIN_ENTRIES = 2267;
const MIN_USERS = 60;
const SPOT_CHECK_NAME = 'Rajathangam';
const LEAK_RE = /@|\+91|password|whatsapp|auth_id/i;

const rows = [];
let failed = false;
const check = (name, ok, detail) => {
    rows.push({ name, ok, detail });
    if (!ok) failed = true;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' - ' + detail : ''}`);
};

const api = async (path) => {
    const res = await fetch(`${ENDPOINT}${path}`, {
        headers: { 'X-Appwrite-Project': PROJECT },
        signal: AbortSignal.timeout(30_000),
    });
    let body = null;
    try { body = await res.json(); } catch { /* non-JSON */ }
    return { status: res.status, body };
};

const lakh = (n) => (n >= 1e7 ? `${(n / 1e7).toFixed(2)} crore` : `${(n / 1e5).toFixed(2)} lakh`);
let headline = '';

// 1. Project reachable / not paused
try {
    const r = await api('/health/version');
    check('Appwrite project reachable', r.status === 200, `HTTP ${r.status}${r.body?.type ? ' ' + r.body.type : ''}`);
} catch (e) {
    check('Appwrite project reachable', false, `request failed: ${e.name}`);
}

// 2. Login-style lookup works (the exact failure that showed "No account found")
try {
    const q = encodeURIComponent(JSON.stringify({ method: 'limit', values: [1] }));
    const r = await api(`/databases/${DB}/collections/users/documents?queries[0]=${q}`);
    check('Users lookup (login path)', r.status === 200 && Array.isArray(r.body?.documents), `HTTP ${r.status}`);
} catch (e) {
    check('Users lookup (login path)', false, `request failed: ${e.name}`);
}

// 3. Stats snapshot
try {
    const r = await api(`/databases/${DB}/collections/stats_cache/documents/main`);
    check('Stats snapshot readable', r.status === 200 && !!r.body?.payload, `HTTP ${r.status}`);
    if (r.status === 200 && r.body?.payload) {
        const p = JSON.parse(r.body.payload);
        const entries = p.allEntries || [];
        const users = p.allUsers || [];
        const sum = entries.reduce((s, e) => s + (Number(e.count) || 0), 0);
        const ageH = p.generatedAt ? (Date.now() - new Date(p.generatedAt).getTime()) / 36e5 : Infinity;

        check('Snapshot fresh', ageH < MAX_AGE_HOURS, `${Number.isFinite(ageH) ? ageH.toFixed(1) : 'unknown'}h old (limit ${MAX_AGE_HOURS}h)`);
        check('Entries complete', entries.length === p.entriesTotal, `${entries.length}/${p.entriesTotal}`);
        check('Total Namas not decreased', sum >= MIN_TOTAL_NAMAS, `${sum.toLocaleString('en-IN')} (${lakh(sum)}), floor ${MIN_TOTAL_NAMAS.toLocaleString('en-IN')}`);
        check('Entries / users above floor', p.entriesTotal >= MIN_ENTRIES && p.usersTotal >= MIN_USERS, `entries ${p.entriesTotal} (>=${MIN_ENTRIES}), users ${p.usersTotal} (>=${MIN_USERS})`);
        const leak = LEAK_RE.test(JSON.stringify(users));
        check('CRITICAL no personal data in public snapshot', !leak, leak ? 'PERSONAL DATA FOUND in allUsers - function rolled back or replaced' : 'clean');
        check('Spot check devotee listed', JSON.stringify(users).toLowerCase().includes(SPOT_CHECK_NAME.toLowerCase()), SPOT_CHECK_NAME);
        headline = `Total Namas ${sum.toLocaleString('en-IN')} (${lakh(sum)}) | entries ${entries.length}/${p.entriesTotal} | snapshot ${ageH.toFixed(1)}h old`;
    }
} catch (e) {
    check('Stats snapshot parsed', false, `error: ${e.name}`);
}

// 4. Site liveness
for (const path of ['/', '/login']) {
    try {
        const res = await fetch(SITE + path, { signal: AbortSignal.timeout(30_000) });
        const html = await res.text();
        check(`Site ${path} loads`, res.status === 200 && html.includes('<div id="root"'), `HTTP ${res.status}`);
    } catch (e) {
        check(`Site ${path} loads`, false, `request failed: ${e.name}`);
    }
}

const summary = [
    `## Namavruksha health check: ${failed ? 'ALERT' : 'ALL OK'}`,
    headline && `**${headline}**`,
    '',
    '| Check | Result | Detail |',
    '|---|---|---|',
    ...rows.map((r) => `| ${r.name} | ${r.ok ? 'PASS' : 'FAIL'} | ${r.detail || ''} |`),
].filter((l) => l !== '').join('\n');
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n');

console.log(failed ? 'RESULT: ALERT' : 'RESULT: ALL OK');
process.exit(failed ? 1 : 0);
