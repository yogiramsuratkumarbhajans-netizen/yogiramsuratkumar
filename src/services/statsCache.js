import { databases, DATABASE_ID, COLLECTIONS } from '../appwriteClient';

// Shared loader for the single `stats_cache` document (id "main") that backs the
// public Reports page and the Moderator Reports tab.
//
// Cost: exactly ONE Appwrite read per call. It NEVER falls back to live
// listDocuments() queries. On failure it degrades to the last snapshot saved
// in this browser's localStorage, and then to an empty "unavailable" state.

export const STATS_CACHE_DOC_ID = 'main';
export const LOCAL_CACHE_KEY = 'namavruksha_reports_local_cache';

// Stats older than this (refresh runs every 12h) mean a refresh was missed.
export const REFRESH_OVERDUE_MS = 14 * 60 * 60 * 1000;

export const normalizeStatsPayload = (parsed = {}) => ({
    allEntries:   parsed.allEntries   || [],
    entriesTotal: parsed.entriesTotal || 0,
    allUsers:     parsed.allUsers     || [],
    usersTotal:   parsed.usersTotal   || 0,
    allAccounts:  parsed.allAccounts  || [],
    allLinks:     parsed.allLinks     || [],
    usersMap:     Object.fromEntries((parsed.allUsers || []).map(u => [u.$id, u])),
    accountsMap:  Object.fromEntries((parsed.allAccounts || []).map(a => [a.$id, a]))
});

// Returns { shared, generatedAt, usingFallback, isStale }
export const loadStatsCache = async () => {
    try {
        const doc = await databases.getDocument(DATABASE_ID, COLLECTIONS.STATS_CACHE, STATS_CACHE_DOC_ID);
        const parsed = JSON.parse(doc.payload);
        try { localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(parsed)); } catch { /* non-fatal */ }
        return { shared: normalizeStatsPayload(parsed), generatedAt: parsed.generatedAt || null, usingFallback: false, isStale: false };
    } catch (cacheErr) {
        console.warn('Cache read failed, trying local backup:', cacheErr?.message);
        try {
            const backup = localStorage.getItem(LOCAL_CACHE_KEY);
            if (backup) {
                const parsed = JSON.parse(backup);
                return { shared: normalizeStatsPayload(parsed), generatedAt: parsed.generatedAt || null, usingFallback: true, isStale: true };
            }
        } catch (backupErr) {
            console.warn('Local backup unavailable:', backupErr?.message);
        }
        return { shared: normalizeStatsPayload({}), generatedAt: null, usingFallback: true, isStale: true };
    }
};
