import { getSupabaseClient } from '../supabaseClient';

export const ODDSPAPI_BASE_URL = 'https://api.oddspapi.io/v4';
export const ODDSPAPI_SPORT_ID = '10';
export const DEFAULT_BOOKMAKER = 'bet365.it';

const PALINSESTO_CONFIG_LOCAL_KEY = 'palinsesto_configurazione_v1';
const PALINSESTO_CAMPIONATI_LOCAL_KEY = 'palinsesto_campionati_ammessi_v1';
const LEGACY_ODDSPAPI_KEY_STORAGE = 'oddspapi_api_key';

export interface PalinsestoConfig {
  id?: string;
  oddspapiApiKey: string;
  bookmakerPalinsesto: string;
  bookmakerQuote: string;
}

export interface CampionatoAmmesso {
  localId: string;
  tournamentId: string;
  competizione: string;
  nazione: string;
  mf: string;
  eta: string;
  divisioneCoppa: string;
}

export interface PalinsestoFixtureRow {
  fixtureId: string;
  data: string; // GG/MM/AAAA
  ora: string; // HH:MM
  squadraA: string;
  squadraB: string;
  competizione: string;
  nazione: string;
  tournamentId: string;
  status: string;
  hasOdds: boolean;
  timestampMs: number;
}

export interface PalinsestoQuoteRow {
  fixtureId: string;
  data: string;
  ora: string;
  partita: string;
  competizione: string;
  nazione: string;
  competizioneNazioneDisplay: string;
  quota1: string; // e.g. "2.10" or "NN"
  quotaX: string;
  quota2: string;
  tournamentId: string;
  timestampMs: number;
}

export interface PalinsestoAnalyzedRow {
  fixtureId: string;
  data: string; // GG/MM/AAAA
  ora: string; // HH:MM
  segno: 'X';
  probabilita: string; // e.g. "29,4%"
  probXNumeric: number;
  partita: string; // "Squadra A - Squadra B"
  competizione: string; // "Competizione-Nazione"
  quota: string; // e.g. "3,30"
  value: '1';
  timestampMs: number;
}

// ==========================================
// EUROPE/ROME DATE UTILITIES
// ==========================================

export function getTodayRomeYmd(): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Rome',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  return `${map.year}-${map.month}-${map.day}`;
}

export function addDaysToYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  const dt = new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0));
  const year = dt.getUTCFullYear();
  const month = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const day = String(dt.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getTomorrowRomeYmd(): string {
  return addDaysToYmd(getTodayRomeYmd(), 1);
}

export function formatYmdToItalian(ymd: string): string {
  const match = (ymd || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return ymd || '';
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function getRomeOffsetMs(utcMs: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Rome',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(utcMs));
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  const romeAsUtc = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(map.hour),
    Number(map.minute),
    Number(map.second)
  );
  return romeAsUtc - utcMs;
}

export function getRomeExactDayRangeUtc(ymd: string): { fromIso: string; toIso: string } {
  const [y, m, d] = ymd.split('-').map(Number);
  const approxStartUtc = Date.UTC(y, m - 1, d, 0, 0, 0);
  const startOffset1 = getRomeOffsetMs(approxStartUtc);
  const romeStartGuess = approxStartUtc - startOffset1;
  const startOffset2 = getRomeOffsetMs(romeStartGuess);
  const romeStartUtc = approxStartUtc - startOffset2;

  const approxNextDayUtc = Date.UTC(y, m - 1, d + 1, 0, 0, 0);
  const nextOffset1 = getRomeOffsetMs(approxNextDayUtc);
  const romeNextDayGuess = approxNextDayUtc - nextOffset1;
  const nextOffset2 = getRomeOffsetMs(romeNextDayGuess);
  const romeNextDayStartUtc = approxNextDayUtc - nextOffset2;

  const fromIso = new Date(romeStartUtc).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const toIso = new Date(romeNextDayStartUtc).toISOString().replace(/\.\d{3}Z$/, 'Z');
  return { fromIso, toIso };
}

export function formatDateTimeRome(
  isoDateStr: string
): { ymd: string; data: string; ora: string; timestampMs: number } | null {
  const dt = new Date(isoDateStr);
  if (isNaN(dt.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Rome',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(dt);
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  if (!map.year || !map.month || !map.day || !map.hour || !map.minute) return null;
  return {
    ymd: `${map.year}-${map.month}-${map.day}`,
    data: `${map.day}/${map.month}/${map.year}`,
    ora: `${map.hour}:${map.minute}`,
    timestampMs: dt.getTime(),
  };
}

// ==========================================
// SUPABASE CONFIGURAZIONE PALINSESTO
// ==========================================

export function getLocalPalinsestoConfig(): PalinsestoConfig {
  try {
    const raw = localStorage.getItem(PALINSESTO_CONFIG_LOCAL_KEY);
    const legacyKey = localStorage.getItem(LEGACY_ODDSPAPI_KEY_STORAGE) || '';
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        id: 'default',
        oddspapiApiKey: String(parsed.oddspapiApiKey ?? legacyKey ?? ''),
        bookmakerPalinsesto: String(parsed.bookmakerPalinsesto || DEFAULT_BOOKMAKER),
        bookmakerQuote: String(parsed.bookmakerQuote || DEFAULT_BOOKMAKER),
      };
    }
    return {
      id: 'default',
      oddspapiApiKey: legacyKey,
      bookmakerPalinsesto: DEFAULT_BOOKMAKER,
      bookmakerQuote: DEFAULT_BOOKMAKER,
    };
  } catch {
    return {
      id: 'default',
      oddspapiApiKey: '',
      bookmakerPalinsesto: DEFAULT_BOOKMAKER,
      bookmakerQuote: DEFAULT_BOOKMAKER,
    };
  }
}

export function cacheLocalPalinsestoConfig(config: PalinsestoConfig): void {
  try {
    localStorage.setItem(PALINSESTO_CONFIG_LOCAL_KEY, JSON.stringify(config));
    if (config.oddspapiApiKey) {
      localStorage.setItem(LEGACY_ODDSPAPI_KEY_STORAGE, config.oddspapiApiKey);
    }
  } catch {
    // ignore storage errors
  }
}

export async function loadPalinsestoConfig(): Promise<{ config: PalinsestoConfig; fromDb: boolean; error?: string }> {
  const localFallback = getLocalPalinsestoConfig();
  const client = getSupabaseClient();
  if (!client) {
    return { config: localFallback, fromDb: false };
  }

  try {
    const { data, error } = await client
      .from('palinsesto_configurazione')
      .select('*')
      .eq('id', 'default')
      .maybeSingle();

    if (error) {
      return { config: localFallback, fromDb: false, error: error.message };
    }

    if (!data) {
      return { config: localFallback, fromDb: true };
    }

    const loaded: PalinsestoConfig = {
      id: 'default',
      oddspapiApiKey: String(data.oddspapi_api_key ?? localFallback.oddspapiApiKey ?? ''),
      bookmakerPalinsesto: String(data.bookmaker_palinsesto || localFallback.bookmakerPalinsesto || DEFAULT_BOOKMAKER),
      bookmakerQuote: String(data.bookmaker_quote || localFallback.bookmakerQuote || DEFAULT_BOOKMAKER),
    };
    cacheLocalPalinsestoConfig(loaded);
    return { config: loaded, fromDb: true };
  } catch (err: any) {
    return { config: localFallback, fromDb: false, error: err?.message || 'Errore lettura configurazione' };
  }
}

export async function savePalinsestoConfig(config: PalinsestoConfig): Promise<{ savedToDb: boolean; error?: string }> {
  const normalized: PalinsestoConfig = {
    id: 'default',
    oddspapiApiKey: config.oddspapiApiKey.trim(),
    bookmakerPalinsesto: config.bookmakerPalinsesto.trim() || DEFAULT_BOOKMAKER,
    bookmakerQuote: config.bookmakerQuote.trim() || DEFAULT_BOOKMAKER,
  };
  cacheLocalPalinsestoConfig(normalized);

  const client = getSupabaseClient();
  if (!client) {
    return { savedToDb: false, error: 'Supabase non configurato.' };
  }

  const payload = {
    id: 'default',
    oddspapi_api_key: normalized.oddspapiApiKey,
    bookmaker_palinsesto: normalized.bookmakerPalinsesto,
    bookmaker_quote: normalized.bookmakerQuote,
  };

  try {
    let { error } = await client
      .from('palinsesto_configurazione')
      .upsert(payload, { onConflict: 'id' });

    if (error) {
      const { data: existing } = await client
        .from('palinsesto_configurazione')
        .select('id')
        .eq('id', 'default')
        .maybeSingle();

      if (existing) {
        const res = await client.from('palinsesto_configurazione').update(payload).eq('id', 'default');
        error = res.error;
      } else {
        const res = await client.from('palinsesto_configurazione').insert(payload);
        error = res.error;
      }
    }

    if (error) {
      return { savedToDb: false, error: error.message };
    }

    return { savedToDb: true };
  } catch (err: any) {
    return { savedToDb: false, error: err?.message || 'Errore salvataggio configurazione' };
  }
}

// ==========================================
// SUPABASE CAMPIONATI AMMESSI
// ==========================================

function makeLocalId(seed?: number): string {
  return `camp_${Date.now()}_${seed ?? Math.random().toString(36).slice(2, 8)}`;
}

export function createEmptyCampionatoRow(): CampionatoAmmesso {
  return {
    localId: makeLocalId(),
    tournamentId: '',
    competizione: '',
    nazione: '',
    mf: '',
    eta: '',
    divisioneCoppa: '',
  };
}

function mapDbRowToCampionato(row: any, idx: number): CampionatoAmmesso {
  return {
    localId: String(row.id ?? makeLocalId(idx)),
    tournamentId: String(row.tournament_id ?? row.tournamentId ?? row.id_torneo ?? '').trim(),
    competizione: String(row.competizione ?? row.competition ?? '').trim(),
    nazione: String(row.nazione ?? row.country ?? '').trim(),
    mf: String(row.mf ?? row.m_f ?? row.genere ?? '').trim(),
    eta: String(row.eta ?? row['età'] ?? row.age ?? '').trim(),
    divisioneCoppa: String(row.divisione_coppa ?? row['divisione/coppa'] ?? row.divisione ?? '').trim(),
  };
}

export function getLocalCampionati(): CampionatoAmmesso[] {
  try {
    const raw = localStorage.getItem(PALINSESTO_CAMPIONATI_LOCAL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item, i) => ({
      localId: String(item.localId || makeLocalId(i)),
      tournamentId: String(item.tournamentId || '').trim(),
      competizione: String(item.competizione || '').trim(),
      nazione: String(item.nazione || '').trim(),
      mf: String(item.mf || '').trim(),
      eta: String(item.eta || '').trim(),
      divisioneCoppa: String(item.divisioneCoppa || '').trim(),
    }));
  } catch {
    return [];
  }
}

export function cacheLocalCampionati(rows: CampionatoAmmesso[]): void {
  try {
    localStorage.setItem(PALINSESTO_CAMPIONATI_LOCAL_KEY, JSON.stringify(rows));
  } catch {
    // ignore storage errors
  }
}

export function parseCampionatiTsv(rawText: string): CampionatoAmmesso[] {
  if (!rawText || !rawText.trim()) return [];
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.replace(/\r$/, ''))
    .filter((l) => l.trim().length > 0);

  const parsed: CampionatoAmmesso[] = [];
  lines.forEach((line, idx) => {
    const cols = line.split('\t').map((c) => c.trim());
    if (idx === 0) {
      const c0 = (cols[0] || '').toLowerCase();
      const c1 = (cols[1] || '').toLowerCase();
      if (
        c0.includes('tournament') ||
        c0 === 'id' ||
        c1.includes('competiz') ||
        c1.includes('campionat')
      ) {
        return;
      }
    }
    const tournamentId = cols[0] || '';
    const competizione = cols[1] || '';
    const nazione = cols[2] || '';
    const mf = cols[3] || '';
    const eta = cols[4] || '';
    const divisioneCoppa = cols[5] || '';
    if (!tournamentId && !competizione && !nazione) return;

    parsed.push({
      localId: makeLocalId(idx),
      tournamentId,
      competizione,
      nazione,
      mf,
      eta,
      divisioneCoppa,
    });
  });
  return parsed;
}

export async function loadCampionatiAmmessi(): Promise<{
  rows: CampionatoAmmesso[];
  fromDb: boolean;
  error?: string;
}> {
  const localFallback = getLocalCampionati();
  const client = getSupabaseClient();
  if (!client) {
    return { rows: localFallback, fromDb: false };
  }

  try {
    const { data, error } = await client
      .from('palinsesto_campionati_ammessi')
      .select('*');

    if (error) {
      return { rows: localFallback, fromDb: false, error: error.message };
    }

    const mapped = Array.isArray(data) ? data.map((r, i) => mapDbRowToCampionato(r, i)) : [];
    cacheLocalCampionati(mapped);
    return { rows: mapped, fromDb: true };
  } catch (err: any) {
    return { rows: localFallback, fromDb: false, error: err?.message || 'Errore lettura campionati' };
  }
}

export async function saveCampionatiAmmessi(
  rows: CampionatoAmmesso[]
): Promise<{ savedToDb: boolean; rows: CampionatoAmmesso[]; error?: string }> {
  const cleanedRows = rows
    .map((r) => ({
      ...r,
      tournamentId: r.tournamentId.trim(),
      competizione: r.competizione.trim(),
      nazione: r.nazione.trim(),
      mf: r.mf.trim(),
      eta: r.eta.trim(),
      divisioneCoppa: r.divisioneCoppa.trim(),
    }))
    .filter((r) => r.tournamentId.length > 0 || r.competizione.length > 0);

  cacheLocalCampionati(cleanedRows);

  const client = getSupabaseClient();
  if (!client) {
    return { savedToDb: false, rows: cleanedRows, error: 'Supabase non configurato.' };
  }

  try {
    // Verifica eventuali righe esistenti per rilevare colonne effettive e pulire in sicurezza
    const { data: existingRows, error: readErr } = await client
      .from('palinsesto_campionati_ammessi')
      .select('*');

    if (readErr) {
      return { savedToDb: false, rows: cleanedRows, error: readErr.message };
    }

    const sampleKeys =
      Array.isArray(existingRows) && existingRows.length > 0 ? Object.keys(existingRows[0]) : [];

    const hasCol = (name: string) => sampleKeys.length === 0 || sampleKeys.includes(name);

    const mfKey = sampleKeys.includes('m_f') ? 'm_f' : 'mf';
    const etaKey = sampleKeys.includes('età') ? 'età' : 'eta';
    const divKey =
      sampleKeys.includes('divisione_coppa') || sampleKeys.length === 0
        ? 'divisione_coppa'
        : sampleKeys.includes('divisione/coppa')
        ? 'divisione/coppa'
        : 'divisione';

    // Elimina righe esistenti in modo sicuro
    if (Array.isArray(existingRows) && existingRows.length > 0) {
      if (hasCol('id') && existingRows[0].id !== undefined) {
        const ids = existingRows.map((r) => r.id).filter((v) => v !== undefined && v !== null);
        if (ids.length > 0) {
          const { error: delErr } = await client
            .from('palinsesto_campionati_ammessi')
            .delete()
            .in('id', ids);
          if (delErr) {
            return { savedToDb: false, rows: cleanedRows, error: delErr.message };
          }
        }
      } else {
        const tids = existingRows
          .map((r) => r.tournament_id)
          .filter((v) => v !== undefined && v !== null);
        if (tids.length > 0) {
          const { error: delErr } = await client
            .from('palinsesto_campionati_ammessi')
            .delete()
            .in('tournament_id', tids);
          if (delErr) {
            return { savedToDb: false, rows: cleanedRows, error: delErr.message };
          }
        }
      }
    }

    if (cleanedRows.length === 0) {
      return { savedToDb: true, rows: [] };
    }

    const buildPayloads = (keys: { mf: string; eta: string; div: string }) =>
      cleanedRows.map((r) => ({
        tournament_id: r.tournamentId,
        competizione: r.competizione,
        nazione: r.nazione,
        [keys.mf]: r.mf,
        [keys.eta]: r.eta,
        [keys.div]: r.divisioneCoppa,
      }));

    const payloads = buildPayloads({ mf: mfKey, eta: etaKey, div: divKey });
    let { error: insErr } = await client
      .from('palinsesto_campionati_ammessi')
      .insert(payloads);

    // Fallback se il DB usa nomi di colonna alternativi
    if (insErr && insErr.message) {
      const msg = insErr.message;
      const altMf = msg.includes("'mf'") ? 'm_f' : msg.includes("'m_f'") ? 'mf' : mfKey;
      const altEta = msg.includes("'eta'") ? 'età' : msg.includes("'età'") ? 'eta' : etaKey;
      const altDiv = msg.includes("'divisione_coppa'")
        ? 'divisione'
        : msg.includes("'divisione'")
        ? 'divisione_coppa'
        : divKey;

      if (altMf !== mfKey || altEta !== etaKey || altDiv !== divKey) {
        const retryPayloads = buildPayloads({ mf: altMf, eta: altEta, div: altDiv });
        const retryRes = await client
          .from('palinsesto_campionati_ammessi')
          .insert(retryPayloads);
        insErr = retryRes.error;
      }
    }

    if (insErr) {
      return { savedToDb: false, rows: cleanedRows, error: insErr.message };
    }

    return { savedToDb: true, rows: cleanedRows };
  } catch (err: any) {
    return { savedToDb: false, rows: cleanedRows, error: err?.message || 'Errore salvataggio campionati' };
  }
}

// ==========================================
// ODDSPAPI STEP 1 — IMPORTA FIXTURES
// ==========================================

function extractFixturesArray(payload: any): any[] {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== 'object') return [];
  const candidates = [
    payload.data,
    payload.fixtures,
    payload.results,
    payload.items,
    payload.matches,
  ];
  for (const c of candidates) {
    if (Array.isArray(c)) return c;
  }
  return [];
}

function extractFixtureStatus(f: any): string {
  const raw =
    f.statusName ??
    f.status_name ??
    (typeof f.status === 'object' && f.status !== null
      ? f.status.name ?? f.status.statusName ?? f.status.label
      : f.status) ??
    f.matchStatus ??
    f.state;

  if (typeof raw === 'number') {
    if (raw === 0) return 'Pre-Game';
    if (raw === 1) return 'Live';
    if (raw === 2 || raw === 3) return 'Finished';
    if (raw === 4) return 'Cancelled';
    if (raw === 5) return 'Postponed';
    if (raw === 6) return 'Suspended';
    if (raw === 7) return 'Abandoned';
    return String(raw);
  }

  const str = String(raw ?? '').trim();
  if (str) return str;

  const sid = f.statusId ?? f.status_id;
  if (sid === 0 || sid === '0') return 'Pre-Game';
  if (sid === 1 || sid === '1') return 'Live';
  if (sid === 2 || sid === '2' || sid === 3 || sid === '3') return 'Finished';
  if (sid === 4 || sid === '4') return 'Cancelled';
  if (sid === 5 || sid === '5') return 'Postponed';
  if (sid === 6 || sid === '6') return 'Suspended';
  if (sid === 7 || sid === '7') return 'Abandoned';

  return '';
}

export async function fetchPalinsestoFixtures(params: {
  dateYmd: string;
  apiKey: string;
  bookmakerPalinsesto: string;
}): Promise<PalinsestoFixtureRow[]> {
  const { dateYmd, apiKey, bookmakerPalinsesto } = params;
  const { fromIso, toIso } = getRomeExactDayRangeUtc(dateYmd);

  const query = new URLSearchParams({
    sportId: ODDSPAPI_SPORT_ID,
    from: fromIso,
    to: toIso,
    hasOdds: 'true',
    bookmakers: bookmakerPalinsesto.trim() || DEFAULT_BOOKMAKER,
    language: 'en',
    apiKey: apiKey.trim(),
  });

  const response = await fetch(`${ODDSPAPI_BASE_URL}/fixtures?${query.toString()}`);
  let payload: any = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const apiMsg =
      payload?.message ||
      payload?.error ||
      payload?.detail ||
      `Errore HTTP ${response.status} durante la chiamata a OddsPapi.`;
    throw new Error(String(apiMsg));
  }

  const rawFixtures = extractFixturesArray(payload);
  const rows: PalinsestoFixtureRow[] = [];
  const seenIds = new Set<string>();

  for (const f of rawFixtures) {
    if (!f || typeof f !== 'object') continue;
    if (f.hasOdds === false) continue;

    const rawId = f.fixtureId ?? f.id;
    const fixtureId = rawId !== undefined && rawId !== null ? String(rawId).trim() : '';

    const rawTournamentId =
      f.tournamentId ?? f.tournament?.id ?? f.categoryId ?? f.category?.id;
    const tournamentId =
      rawTournamentId !== undefined && rawTournamentId !== null
        ? String(rawTournamentId).trim()
        : '';

    const startIso = f.startTime ?? f.start_time ?? f.date;
    if (!fixtureId || !startIso) continue;
    if (seenIds.has(fixtureId)) continue;

    const romeInfo = formatDateTimeRome(String(startIso));
    if (!romeInfo || romeInfo.ymd !== dateYmd) continue;

    seenIds.add(fixtureId);

    const squadraA = String(
      f.participant1Name ||
        f.homeTeamName ||
        f.homeTeam ||
        f.home ||
        f.participant1?.name ||
        ''
    ).trim();
    const squadraB = String(
      f.participant2Name ||
        f.awayTeamName ||
        f.awayTeam ||
        f.away ||
        f.participant2?.name ||
        ''
    ).trim();

    const competizione = String(f.tournamentName || f.tournament?.name || '').trim();
    const nazione = String(
      f.categoryName || f.countryName || f.category?.name || f.country || ''
    ).trim();

    const status = extractFixtureStatus(f) || 'Pre-Game';
    const hasOdds = f.hasOdds !== false;

    rows.push({
      fixtureId,
      data: romeInfo.data,
      ora: romeInfo.ora,
      squadraA,
      squadraB,
      competizione,
      nazione,
      tournamentId,
      status,
      hasOdds,
      timestampMs: romeInfo.timestampMs,
    });
  }

  rows.sort((a, b) => a.ora.localeCompare(b.ora) || a.timestampMs - b.timestampMs);
  return rows;
}

// ==========================================
// ODDSPAPI STEP 2 — FILTRA CAMPIONATI
// ==========================================

export function filterFixturesByCampionati(
  fixtures: PalinsestoFixtureRow[],
  campionati: CampionatoAmmesso[]
): PalinsestoFixtureRow[] {
  const allowedMap = new Map<string, CampionatoAmmesso>();
  for (const c of campionati) {
    const tid = (c.tournamentId || '').trim();
    if (tid) {
      allowedMap.set(tid, c);
    }
  }

  const filtered: PalinsestoFixtureRow[] = [];
  for (const row of fixtures) {
    const tid = (row.tournamentId || '').trim();
    const matched = allowedMap.get(tid);
    if (!matched) continue;

    filtered.push({
      ...row,
      competizione: matched.competizione || row.competizione,
      nazione: matched.nazione || row.nazione,
    });
  }

  filtered.sort((a, b) => a.ora.localeCompare(b.ora) || a.timestampMs - b.timestampMs);
  return filtered;
}

// ==========================================
// ODDSPAPI STEP 3 — RECUPERA QUOTE 1X2
// ==========================================

export function isPreGameStatus(status: string): boolean {
  const normalized = (status || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

  if (!normalized) return false;

  const discardedTerms = [
    'live',
    'inplay',
    'finished',
    'ended',
    'closed',
    'cancelled',
    'canceled',
    'postponed',
    'abandoned',
    'suspended',
    'interrupted',
    'walkover',
    'retired',
    'halftime',
    '1sthalf',
    '2ndhalf',
    'extratime',
    'penalties',
    'afterpenalties',
    'afteret',
    'ft',
    'ht',
    'aet',
  ];

  for (const bad of discardedTerms) {
    if (normalized === bad || normalized.includes(bad)) {
      return false;
    }
  }

  const allowedPreGame = ['pregame', 'upcoming', 'notstarted', 'scheduled', 'prematch'];
  return allowedPreGame.includes(normalized);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseNumericOdd(val: unknown): number | null {
  if (typeof val === 'number') {
    return isFinite(val) && val > 1 ? val : null;
  }
  if (typeof val === 'string') {
    const cleaned = val.trim().replace(',', '.');
    if (!cleaned) return null;
    const num = parseFloat(cleaned);
    return isFinite(num) && num > 1 ? num : null;
  }
  return null;
}

function formatOddForTable3(val: number | null): string {
  if (val === null || !isFinite(val) || val <= 1) return 'NN';
  return val.toFixed(2);
}

function isExcludedMarketName(name: string): boolean {
  const lower = name.toLowerCase();
  const excluded = [
    'double chance',
    'doppia chance',
    'over/under',
    'over / under',
    'totals',
    'total goals',
    'asian handicap',
    'handicap',
    'half time',
    'halftime',
    '1st half',
    '2nd half',
    'first half',
    'second half',
    'draw no bet',
    'both teams',
    'btts',
    'corner',
    'card',
    'booking',
    'exact score',
    'correct score',
    'odd/even',
    'clean sheet',
  ];
  return excluded.some((term) => lower.includes(term));
}

function is1X2Market(marketKey: string, marketObj: any): boolean {
  if (!marketObj || typeof marketObj !== 'object') return false;
  if (marketObj.active === false || marketObj.suspended === true || marketObj.isSuspended === true) {
    return false;
  }
  const marketStatus = String(marketObj.status || '').toLowerCase();
  if (marketStatus === 'suspended' || marketStatus === 'closed' || marketStatus === 'inactive') {
    return false;
  }

  const rawName = String(
    marketObj.marketName ??
      marketObj.name ??
      marketObj.bookmakerMarketName ??
      marketObj.marketType ??
      ''
  ).trim();

  if (rawName && isExcludedMarketName(rawName)) {
    return false;
  }

  const lower = rawName.toLowerCase();
  const idStr = String(marketObj.marketId ?? marketObj.id ?? marketKey ?? '').trim();

  if (
    lower === '1x2' ||
    lower === 'match result' ||
    lower === 'full time result' ||
    lower === 'fulltime result' ||
    lower === 'esito finale' ||
    lower === '3-way' ||
    lower === '3 way' ||
    lower === 'match winner' ||
    lower === 'result' ||
    lower.includes('match result') ||
    lower.includes('full time result') ||
    lower.includes('esito finale') ||
    lower.includes('1x2')
  ) {
    return true;
  }

  // OddsPapi marketId 101 è tipicamente 1X2 / Full Time Result
  if (idStr === '101' && !rawName) {
    return true;
  }
  if (idStr === '101' && !isExcludedMarketName(rawName)) {
    return true;
  }

  return false;
}

function extract1X2FromOutcomes(
  outcomesRaw: any,
  squadraA: string,
  squadraB: string
): { q1: number | null; qX: number | null; q2: number | null } {
  if (!outcomesRaw) return { q1: null, qX: null, q2: null };

  const entries: Array<{ key: string; obj: any }> = Array.isArray(outcomesRaw)
    ? outcomesRaw.map((o, i) => ({ key: String(o?.outcomeId ?? o?.id ?? i), obj: o }))
    : typeof outcomesRaw === 'object'
    ? Object.entries(outcomesRaw).map(([k, v]) => ({ key: k, obj: v }))
    : [];

  let q1: number | null = null;
  let qX: number | null = null;
  let q2: number | null = null;

  const homeLower = squadraA.trim().toLowerCase();
  const awayLower = squadraB.trim().toLowerCase();

  for (const { key, obj } of entries) {
    if (!obj || typeof obj !== 'object') continue;
    if (obj.active === false || obj.suspended === true || obj.isSuspended === true) continue;

    // In OddsPapi, un outcome può avere `players` (es. {"0": { price: 2.1, active: true }}) o price diretto
    let price = parseNumericOdd(
      obj.price ?? obj.odds ?? obj.decimal ?? obj.value ?? obj.odd
    );
    if (price === null && obj.players && typeof obj.players === 'object') {
      const playerEntries = Array.isArray(obj.players)
        ? obj.players
        : Object.values(obj.players);
      for (const p of playerEntries as any[]) {
        if (!p || typeof p !== 'object') continue;
        if (p.active === false || p.suspended === true) continue;
        const pPrice = parseNumericOdd(p.price ?? p.odds ?? p.decimal ?? p.value);
        if (pPrice !== null) {
          price = pPrice;
          break;
        }
      }
    }
    if (price === null) continue;

    const label = String(
      obj.bookmakerOutcomeId ??
        obj.outcomeName ??
        obj.name ??
        obj.label ??
        obj.outcome ??
        key
    )
      .trim()
      .toLowerCase();

    const idKey = String(obj.outcomeId ?? obj.id ?? key).trim().toLowerCase();

    if (
      label === '1' ||
      label === 'home' ||
      label === 'casa' ||
      label === 'w1' ||
      (homeLower && label === homeLower) ||
      (idKey === '101' && label !== 'x' && label !== '2' && label !== 'draw' && label !== 'away')
    ) {
      if (q1 === null) q1 = price;
    } else if (
      label === 'x' ||
      label === 'draw' ||
      label === 'pareggio' ||
      label === 'tie' ||
      (idKey === '102' && label !== '1' && label !== '2' && label !== 'home' && label !== 'away')
    ) {
      if (qX === null) qX = price;
    } else if (
      label === '2' ||
      label === 'away' ||
      label === 'ospite' ||
      label === 'trasferta' ||
      label === 'w2' ||
      (awayLower && label === awayLower) ||
      (idKey === '103' && label !== '1' && label !== 'x' && label !== 'home' && label !== 'draw')
    ) {
      if (q2 === null) q2 = price;
    }
  }

  return { q1, qX, q2 };
}

function findBookmakerNode(fixtureNode: any, bookmakerSlug: string): any {
  if (!fixtureNode || typeof fixtureNode !== 'object') return null;

  const bookiesMap =
    fixtureNode.bookmakerOdds ??
    fixtureNode.bookmakers ??
    fixtureNode.oddsByBookmaker ??
    null;

  if (!bookiesMap || typeof bookiesMap !== 'object') {
    // Può darsi che `markets` sia direttamente su fixtureNode
    if (fixtureNode.markets) return fixtureNode;
    return null;
  }

  const target = bookmakerSlug.trim().toLowerCase();
  if (bookiesMap[bookmakerSlug]) return bookiesMap[bookmakerSlug];

  for (const [k, v] of Object.entries(bookiesMap)) {
    const kl = k.toLowerCase();
    if (kl === target || kl.replace('.it', '') === target.replace('.it', '')) {
      return v;
    }
  }

  // Fallback se il server ha già filtrato per il bookmaker richiesto e c'è un'unica chiave
  const keys = Object.keys(bookiesMap);
  if (keys.length === 1) {
    return bookiesMap[keys[0]];
  }

  return null;
}

function extract1X2FromFixturePayload(
  fixtureNode: any,
  bookmakerSlug: string,
  squadraA: string,
  squadraB: string
): { q1: number | null; qX: number | null; q2: number | null } {
  const bookieNode = findBookmakerNode(fixtureNode, bookmakerSlug);
  if (!bookieNode || typeof bookieNode !== 'object') {
    return { q1: null, qX: null, q2: null };
  }
  if (bookieNode.bookmakerIsActive === false) {
    return { q1: null, qX: null, q2: null };
  }

  const marketsRaw = bookieNode.markets ?? bookieNode.odds ?? bookieNode;
  if (!marketsRaw || typeof marketsRaw !== 'object') {
    return { q1: null, qX: null, q2: null };
  }

  const marketEntries: Array<{ key: string; obj: any }> = Array.isArray(marketsRaw)
    ? marketsRaw.map((m, i) => ({ key: String(m?.marketId ?? m?.id ?? i), obj: m }))
    : Object.entries(marketsRaw).map(([k, v]) => ({ key: k, obj: v }));

  for (const { key, obj } of marketEntries) {
    if (!is1X2Market(key, obj)) continue;
    const outcomesRaw = obj.outcomes ?? obj.selections ?? obj.odds ?? obj;
    const extracted = extract1X2FromOutcomes(outcomesRaw, squadraA, squadraB);
    if (extracted.q1 !== null || extracted.qX !== null || extracted.q2 !== null) {
      return extracted;
    }
  }

  return { q1: null, qX: null, q2: null };
}

function indexFixturesOddsPayload(
  payload: any,
  bookmakerSlug: string
): Map<string, any> {
  const map = new Map<string, any>();
  if (!payload) return map;

  const pushFixture = (f: any, keyHint?: string) => {
    if (!f || typeof f !== 'object') return;
    const fid = String(f.fixtureId ?? f.id ?? keyHint ?? '').trim();
    if (fid) {
      map.set(fid, f);
    }
  };

  if (Array.isArray(payload)) {
    payload.forEach((item) => pushFixture(item));
    return map;
  }

  if (typeof payload === 'object') {
    const arrayContainer =
      payload.data ?? payload.fixtures ?? payload.results ?? payload.items ?? payload.odds;
    if (Array.isArray(arrayContainer)) {
      arrayContainer.forEach((item) => pushFixture(item));
      return map;
    }

    if (payload.fixtureId || payload.id || payload.bookmakerOdds || payload.bookmakers) {
      pushFixture(payload);
      return map;
    }

    // Oggetto indicizzato per fixtureId o per data/fixtures map
    for (const [k, v] of Object.entries(payload)) {
      if (v && typeof v === 'object') {
        if ((v as any).fixtureId || (v as any).bookmakerOdds || (v as any).bookmakers || (v as any).markets) {
          pushFixture(v, k);
        } else if (k === 'data' || k === 'fixtures') {
          for (const [subK, subV] of Object.entries(v)) {
            if (subV && typeof subV === 'object') {
              pushFixture(subV, subK);
            }
          }
        }
      }
    }
  }

  // Silence unused param warning while keeping signature explicit
  void bookmakerSlug;
  return map;
}

export async function fetchQuotesForFilteredFixtures(params: {
  fixtures: PalinsestoFixtureRow[];
  apiKey: string;
  bookmakerQuote: string;
  onProgress?: (info: { current: number; total: number; label: string }) => void;
}): Promise<{
  rows: PalinsestoQuoteRow[];
  preGameCount: number;
  discardedCount: number;
}> {
  const { fixtures, apiKey, bookmakerQuote, onProgress } = params;
  const cleanKey = apiKey.trim();
  const cleanBookmaker = bookmakerQuote.trim() || DEFAULT_BOOKMAKER;

  const preGameFixtures = fixtures.filter((f) => isPreGameStatus(f.status));
  const discardedCount = fixtures.length - preGameFixtures.length;

  if (preGameFixtures.length === 0) {
    return { rows: [], preGameCount: 0, discardedCount };
  }

  const uniqueTournamentIds = Array.from(
    new Set(preGameFixtures.map((f) => f.tournamentId.trim()).filter(Boolean))
  );

  // Chunk di massimo 3 tournamentId
  const chunks: string[][] = [];
  for (let i = 0; i < uniqueTournamentIds.length; i += 3) {
    chunks.push(uniqueTournamentIds.slice(i, i + 3));
  }

  const fixtureQuotesMap = new Map<string, { q1: number | null; qX: number | null; q2: number | null }>();
  const fixtureById = new Map<string, PalinsestoFixtureRow>();
  preGameFixtures.forEach((f) => fixtureById.set(f.fixtureId, f));

  let requestCount = 0;
  const totalEstimatedSteps = Math.max(chunks.length, 1);

  const performThrottledFetch = async (url: string): Promise<{ ok: boolean; status: number; payload: any }> => {
    if (requestCount > 0) {
      await sleep(1100);
    }
    requestCount++;
    const res = await fetch(url);
    let payload: any = null;
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }
    return { ok: res.ok, status: res.status, payload };
  };

  const absorbOddsPayload = (payload: any) => {
    const indexed = indexFixturesOddsPayload(payload, cleanBookmaker);
    indexed.forEach((fNode, fid) => {
      const targetRow = fixtureById.get(fid);
      if (!targetRow) return;
      const extracted = extract1X2FromFixturePayload(
        fNode,
        cleanBookmaker,
        targetRow.squadraA,
        targetRow.squadraB
      );
      if (extracted.q1 !== null && extracted.qX !== null && extracted.q2 !== null) {
        fixtureQuotesMap.set(fid, extracted);
      } else if (!fixtureQuotesMap.has(fid) && (extracted.q1 !== null || extracted.qX !== null || extracted.q2 !== null)) {
        fixtureQuotesMap.set(fid, extracted);
      }
    });
  };

  // 1) Chiamate odds-by-tournaments a chunk da max 3 tornei
  for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
    const chunk = chunks[cIdx];
    onProgress?.({
      current: cIdx + 1,
      total: totalEstimatedSteps,
      label: `Recupero quote tornei ${cIdx + 1}/${chunks.length} (${chunk.join(', ')})...`,
    });

    const qParams = new URLSearchParams({
      tournamentIds: chunk.join(','),
      bookmakers: cleanBookmaker,
      apiKey: cleanKey,
    });

    const chunkRes = await performThrottledFetch(
      `${ODDSPAPI_BASE_URL}/odds-by-tournaments?${qParams.toString()}`
    );

    if (chunkRes.ok && chunkRes.payload) {
      absorbOddsPayload(chunkRes.payload);
    }

    // Verifica se tutti i match di questo chunk hanno ottenuto almeno una quota; altrimenti fallback singolo torneo
    const chunkMatches = preGameFixtures.filter((f) => chunk.includes(f.tournamentId.trim()));
    const missingAnyInChunk = chunkMatches.some((f) => !fixtureQuotesMap.has(f.fixtureId));

    if ((!chunkRes.ok || missingAnyInChunk) && chunk.length > 1) {
      for (const singleTid of chunk) {
        const matchesForTid = chunkMatches.filter(
          (f) => f.tournamentId.trim() === singleTid && !fixtureQuotesMap.has(f.fixtureId)
        );
        if (matchesForTid.length === 0) continue;

        onProgress?.({
          current: cIdx + 1,
          total: totalEstimatedSteps,
          label: `Fallback torneo singolo (${singleTid})...`,
        });

        const singleParams = new URLSearchParams({
          tournamentIds: singleTid,
          bookmakers: cleanBookmaker,
          apiKey: cleanKey,
        });
        const singleRes = await performThrottledFetch(
          `${ODDSPAPI_BASE_URL}/odds-by-tournaments?${singleParams.toString()}`
        );
        if (singleRes.ok && singleRes.payload) {
          absorbOddsPayload(singleRes.payload);
        }
      }
    }
  }

  // 2) Fallback per singola partita su /v4/odds per quelle ancora prive di quote complete
  const missingFixtures = preGameFixtures.filter((f) => {
    const q = fixtureQuotesMap.get(f.fixtureId);
    return !q || q.q1 === null || q.qX === null || q.q2 === null;
  });

  for (let mIdx = 0; mIdx < missingFixtures.length; mIdx++) {
    const mf = missingFixtures[mIdx];
    onProgress?.({
      current: mIdx + 1,
      total: missingFixtures.length,
      label: `Fallback partita ${mIdx + 1}/${missingFixtures.length}: ${mf.squadraA} - ${mf.squadraB}...`,
    });

    const singleFixtureParams = new URLSearchParams({
      fixtureId: mf.fixtureId,
      bookmakers: cleanBookmaker,
      apiKey: cleanKey,
    });
    const fRes = await performThrottledFetch(
      `${ODDSPAPI_BASE_URL}/odds?${singleFixtureParams.toString()}`
    );
    if (fRes.ok && fRes.payload) {
      const indexed = indexFixturesOddsPayload(fRes.payload, cleanBookmaker);
      const node = indexed.get(mf.fixtureId) ?? fRes.payload;
      const extracted = extract1X2FromFixturePayload(
        node,
        cleanBookmaker,
        mf.squadraA,
        mf.squadraB
      );
      if (extracted.q1 !== null || extracted.qX !== null || extracted.q2 !== null) {
        fixtureQuotesMap.set(mf.fixtureId, extracted);
      }
    }
  }

  const rows: PalinsestoQuoteRow[] = preGameFixtures.map((f) => {
    const q = fixtureQuotesMap.get(f.fixtureId);
    const q1Val = q?.q1 ?? null;
    const qXVal = q?.qX ?? null;
    const q2Val = q?.q2 ?? null;
    const partita =
      f.squadraA && f.squadraB ? `${f.squadraA} - ${f.squadraB}` : f.squadraA || f.squadraB || '';
    const compDisplay =
      f.competizione && f.nazione ? `${f.competizione} (${f.nazione})` : f.competizione || f.nazione || '';

    return {
      fixtureId: f.fixtureId,
      data: f.data,
      ora: f.ora,
      partita,
      competizione: f.competizione,
      nazione: f.nazione,
      competizioneNazioneDisplay: compDisplay,
      quota1: formatOddForTable3(q1Val),
      quotaX: formatOddForTable3(qXVal),
      quota2: formatOddForTable3(q2Val),
      tournamentId: f.tournamentId,
      timestampMs: f.timestampMs,
    };
  });

  rows.sort((a, b) => a.ora.localeCompare(b.ora) || a.timestampMs - b.timestampMs);
  return {
    rows,
    preGameCount: preGameFixtures.length,
    discardedCount,
  };
}

// ==========================================
// ODDSPAPI STEP 4 — ANALIZZA E SELEZIONA (FINESTRA 2H)
// ==========================================

function parseTableOdd(raw: string): number | null {
  const clean = (raw || '').trim();
  if (!clean || clean.toUpperCase() === 'NN') return null;
  const num = parseFloat(clean.replace(',', '.'));
  if (!isFinite(num) || num <= 1) return null;
  return num;
}

export function analyzeStep4Matches(quoteRows: PalinsestoQuoteRow[]): PalinsestoAnalyzedRow[] {
  interface Candidate {
    row: PalinsestoQuoteRow;
    q1: number;
    qX: number;
    q2: number;
    probX: number;
    timeMs: number;
  }

  const candidates: Candidate[] = [];

  for (const row of quoteRows) {
    const q1 = parseTableOdd(row.quota1);
    const qX = parseTableOdd(row.quotaX);
    const q2 = parseTableOdd(row.quota2);
    if (q1 === null || qX === null || q2 === null) continue;

    const p1 = 1 / q1;
    const pX = 1 / qX;
    const p2 = 1 / q2;
    const tot = p1 + pX + p2;
    if (!isFinite(tot) || tot <= 0) continue;

    const probX = (pX / tot) * 100;
    if (!(probX > 25)) continue;

    candidates.push({
      row,
      q1,
      qX,
      q2,
      probX,
      timeMs: row.timestampMs,
    });
  }

  // Ordina per Ora crescente e poi prob_X decrescente
  candidates.sort((a, b) => {
    const oraCmp = a.row.ora.localeCompare(b.row.ora);
    if (oraCmp !== 0) return oraCmp;
    if (a.timeMs !== b.timeMs) return a.timeMs - b.timeMs;
    return b.probX - a.probX;
  });

  const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
  const selected: Candidate[] = [];
  let remaining = [...candidates];

  while (remaining.length > 0) {
    const tStart = remaining[0].timeMs;
    const tWindowEnd = tStart + TWO_HOURS_MS;

    const inWindow = remaining.filter((c) => c.timeMs <= tWindowEnd);
    if (inWindow.length === 0) break;

    let best = inWindow[0];
    for (let i = 1; i < inWindow.length; i++) {
      const curr = inWindow[i];
      if (curr.probX > best.probX) {
        best = curr;
      } else if (curr.probX === best.probX && curr.timeMs < best.timeMs) {
        best = curr;
      }
    }

    selected.push(best);

    const cutoffMs = best.timeMs + TWO_HOURS_MS;
    remaining = remaining.filter((c) => c.timeMs >= cutoffMs);
  }

  return selected.map((c) => {
    const compCombined =
      c.row.competizione && c.row.nazione
        ? `${c.row.competizione}-${c.row.nazione}`
        : c.row.competizione || c.row.nazione || '';

    return {
      fixtureId: c.row.fixtureId,
      data: c.row.data,
      ora: c.row.ora,
      segno: 'X',
      probabilita: `${c.probX.toFixed(1).replace('.', ',')}%`,
      probXNumeric: c.probX,
      partita: c.row.partita,
      competizione: compCombined,
      quota: c.qX.toFixed(2).replace('.', ','),
      value: '1',
      timestampMs: c.timeMs,
    };
  });
}

export function formatTabella4ToTsv(rows: PalinsestoAnalyzedRow[]): string {
  return rows
    .map((r) =>
      [r.data, r.ora, r.segno, r.probabilita, r.partita, r.competizione, r.quota, r.value].join('\t')
    )
    .join('\n');
}
