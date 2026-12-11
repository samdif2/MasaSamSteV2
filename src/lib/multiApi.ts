import { getSupabaseClient } from '../supabaseClient';

export interface MultiMadreConfig {
  initialBankroll: number;
  totalEvents: number;
  expectedWins: number;
  averageOdds: number;
}

export interface MultiMadreEvent {
  id: number;
  date: string;
  time: string;
  odds: number;
  status: 'pending' | 'won' | 'lost';
  placedStake?: number;
  figlioCode?: string;
  figlioTitle?: string;
}

export interface MultiMadreSession {
  id?: string;
  code: string;
  title: string;
  config: MultiMadreConfig;
  events: MultiMadreEvent[];
  updatedAt: string;
}

export interface MultiFiglioConfig {
  initialBankroll: number;
  totalEvents: number;
  expectedWins: number;
  averageOdds: number;
}

export interface MultiFiglioEvent {
  id: number;
  date: string;
  time: string;
  market: string;
  odds: number;
  match: string;
  competition: string;
  country: string;
  status: 'pending' | 'won' | 'lost';
  placedStake?: number;
}

export interface MultiFiglioSession {
  id?: string;
  code: string;
  madreId?: string;
  madreCode: string;
  eventoIndex: number; // 1-based event index in Madre
  title: string;
  config: MultiFiglioConfig;
  events: MultiFiglioEvent[];
  status: 'in_progress' | 'won' | 'lost';
  updatedAt: string;
}

const MULTI_MADRI_CACHE_KEY = 'masaniello_multi_madri_cache_v1';
const MULTI_FIGLI_CACHE_KEY = 'masaniello_multi_figli_cache_v1';
export const MULTI_ACTIVE_MADRE_CODE_KEY = 'masaniello_multi_active_madre_code_v1';

export function getTodayRomeSlashDate(): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Rome',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  return `${map.day}/${map.month}/${map.year}`;
}

export function getDefaultMadreTitle(): string {
  return `Madre ${getTodayRomeSlashDate()}`;
}

export function createDefaultMadreEvents(totalEvents = 10, averageOdds = 1.1, madreCode = ''): MultiMadreEvent[] {
  const arr: MultiMadreEvent[] = [];
  for (let i = 1; i <= totalEvents; i++) {
    arr.push({
      id: i,
      date: '',
      time: '',
      odds: averageOdds,
      status: 'pending',
      figlioCode: madreCode ? `${madreCode}-F${i}` : undefined,
      figlioTitle: `Figlio #${i}`,
    });
  }
  return arr;
}

export function createDefaultFiglioEvents(totalEvents = 6, averageOdds = 3.0): MultiFiglioEvent[] {
  const arr: MultiFiglioEvent[] = [];
  for (let i = 1; i <= totalEvents; i++) {
    arr.push({
      id: i,
      date: '',
      time: '',
      market: '',
      odds: averageOdds,
      match: '',
      competition: '',
      country: '',
      status: 'pending',
    });
  }
  return arr;
}

export function splitCompetitionAndCountry(rawCompetition: string): { competition: string; country: string } {
  const clean = (rawCompetition || '').trim();
  if (!clean) return { competition: '', country: '' };
  const match = clean.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  if (match) {
    return {
      competition: match[1].trim(),
      country: match[2].trim(),
    };
  }
  return { competition: clean, country: '' };
}

function readLocalMap<T>(storageKey: string): Record<string, T> {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalMap<T>(storageKey: string, map: Record<string, T>): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function cacheMadreLocally(session: MultiMadreSession): void {
  const map = readLocalMap<MultiMadreSession>(MULTI_MADRI_CACHE_KEY);
  map[session.code.toUpperCase()] = session;
  writeLocalMap(MULTI_MADRI_CACHE_KEY, map);
}

export function getCachedMadriLocally(): MultiMadreSession[] {
  const map = readLocalMap<MultiMadreSession>(MULTI_MADRI_CACHE_KEY);
  return Object.values(map).sort(
    (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
  );
}

export function cacheFiglioLocally(session: MultiFiglioSession): void {
  const map = readLocalMap<MultiFiglioSession>(MULTI_FIGLI_CACHE_KEY);
  map[session.code.toUpperCase()] = session;
  writeLocalMap(MULTI_FIGLI_CACHE_KEY, map);
}

export function getCachedFigliForMadreLocally(madreCode: string): MultiFiglioSession[] {
  const upperMadre = madreCode.trim().toUpperCase();
  const map = readLocalMap<MultiFiglioSession>(MULTI_FIGLI_CACHE_KEY);
  return Object.values(map).filter((f) => f.madreCode?.toUpperCase() === upperMadre);
}

function parseJsonField(raw: unknown): any {
  if (!raw) return null;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (typeof raw === 'object') return raw;
  return null;
}

export function mapRowToMadreSession(row: any): MultiMadreSession {
  const code = String(row.codice || row.code || '').trim().toUpperCase();
  const rawState = parseJsonField(row.dettaglio_eventi ?? row.state ?? row.dati) || {};
  const title = String(row.titolo || row.nome || rawState.title || getDefaultMadreTitle()).trim();

  const rawConfig = rawState.config || {};
  const config: MultiMadreConfig = {
    initialBankroll: Number(rawConfig.initialBankroll ?? row.cassa) || 100,
    totalEvents: Number(rawConfig.totalEvents ?? row.puntate) || 10,
    expectedWins: Number(rawConfig.expectedWins) || 8,
    averageOdds: Number(rawConfig.averageOdds) || 1.1,
  };

  const rawEvents: any[] = Array.isArray(rawState.events) ? rawState.events : [];
  const events: MultiMadreEvent[] =
    rawEvents.length > 0
      ? rawEvents.map((ev, idx) => ({
          id: Number(ev.id) || idx + 1,
          date: typeof ev.date === 'string' ? ev.date : '',
          time: typeof ev.time === 'string' ? ev.time : '',
          odds: Number(ev.odds) > 1 ? Number(ev.odds) : config.averageOdds,
          status: ev.status === 'won' || ev.status === 'lost' ? ev.status : 'pending',
          placedStake: typeof ev.placedStake === 'number' ? ev.placedStake : undefined,
          figlioCode:
            typeof ev.figlioCode === 'string' && ev.figlioCode
              ? ev.figlioCode
              : `${code}-F${idx + 1}`,
          figlioTitle:
            typeof ev.figlioTitle === 'string' && ev.figlioTitle
              ? ev.figlioTitle
              : `Figlio #${idx + 1}`,
        }))
      : createDefaultMadreEvents(config.totalEvents, config.averageOdds, code);

  return {
    id: row.id ? String(row.id) : undefined,
    code,
    title,
    config,
    events,
    updatedAt: row.updated_at || row.created_at || new Date().toISOString(),
  };
}

export function mapRowToFiglioSession(row: any): MultiFiglioSession {
  const code = String(row.codice || row.code || '').trim().toUpperCase();
  const rawState = parseJsonField(row.dettaglio_eventi ?? row.state ?? row.dati) || {};
  const madreId = row.madre_id
    ? String(row.madre_id)
    : rawState.madreId
    ? String(rawState.madreId)
    : undefined;
  const madreCode = String(row.madre_codice || rawState.madreCode || '').trim().toUpperCase();
  const eventoIndex = Number(row.evento_index ?? rawState.eventoIndex) || 1;
  const title = String(row.titolo || row.nome || rawState.title || `Figlio #${eventoIndex}`).trim();

  const rawConfig = rawState.config || {};
  const config: MultiFiglioConfig = {
    initialBankroll: Number(rawConfig.initialBankroll ?? row.cassa) || 10,
    totalEvents: Number(rawConfig.totalEvents ?? row.puntate) || 6,
    expectedWins: Number(rawConfig.expectedWins) || 1,
    averageOdds: Number(rawConfig.averageOdds) || 3.0,
  };

  const rawEvents: any[] = Array.isArray(rawState.events) ? rawState.events : [];
  const events: MultiFiglioEvent[] =
    rawEvents.length > 0
      ? rawEvents.map((ev, idx) => ({
          id: Number(ev.id) || idx + 1,
          date: typeof ev.date === 'string' ? ev.date : '',
          time: typeof ev.time === 'string' ? ev.time : '',
          market: typeof ev.market === 'string' ? ev.market : '',
          odds: Number(ev.odds) > 1 ? Number(ev.odds) : config.averageOdds,
          match: typeof ev.match === 'string' ? ev.match : '',
          competition: typeof ev.competition === 'string' ? ev.competition : '',
          country: typeof ev.country === 'string' ? ev.country : '',
          status: ev.status === 'won' || ev.status === 'lost' ? ev.status : 'pending',
          placedStake: typeof ev.placedStake === 'number' ? ev.placedStake : undefined,
        }))
      : createDefaultFiglioEvents(config.totalEvents, config.averageOdds);

  const rawStatus = row.stato || rawState.status;
  const status: 'in_progress' | 'won' | 'lost' =
    rawStatus === 'won' || rawStatus === 'vinto'
      ? 'won'
      : rawStatus === 'lost' || rawStatus === 'perso'
      ? 'lost'
      : 'in_progress';

  return {
    id: row.id ? String(row.id) : undefined,
    code,
    madreId,
    madreCode,
    eventoIndex,
    title,
    config,
    events,
    status,
    updatedAt: row.updated_at || row.created_at || new Date().toISOString(),
  };
}

/**
 * Traccia i salvataggi in corso delle Madri per evitare race condition quando un Figlio
 * viene salvato subito dopo la creazione/generazione della Madre.
 */
const pendingMadreSaves = new Map<string, Promise<MultiMadreSession>>();

async function resolveMadreIdFromDb(madreCode: string): Promise<string | undefined> {
  const client = getSupabaseClient();
  if (!client) return undefined;
  const cleanMadre = madreCode.trim().toUpperCase();
  if (!cleanMadre) return undefined;

  const { data, error } = await client
    .from('masanielli_multi_madri')
    .select('id')
    .eq('codice', cleanMadre)
    .maybeSingle();

  if (!error && data?.id) {
    return String(data.id);
  }
  return undefined;
}

/**
 * Esegue upsert resiliente su Supabase gestendo automaticamente eventuali colonne opzionali non presenti nello schema
 * o assenza del vincolo unique per onConflict, restituendo sempre il record salvato (incluso l'id uuid).
 */
async function resilientUpsert(
  table: string,
  initialPayload: Record<string, any>,
  requiredKeys: string[] = ['codice', 'dettaglio_eventi']
): Promise<any> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase non configurato.');
  }

  let payload = { ...initialPayload };
  for (let attempt = 0; attempt < 8; attempt++) {
    const upsertRes = await client
      .from(table)
      .upsert(payload, { onConflict: 'codice' })
      .select('*')
      .maybeSingle();

    let savedRow = upsertRes.data;
    let error = upsertRes.error;

    if (error) {
      const msg = error.message || '';
      const missingColMatch =
        msg.match(/Could not find the '([^']+)' column/i) ||
        msg.match(/column "([^"]+)" of relation/i);

      if (missingColMatch && missingColMatch[1]) {
        const missingCol = missingColMatch[1];
        if (!requiredKeys.includes(missingCol) && missingCol in payload) {
          delete payload[missingCol];
          continue;
        }
      }

      // Fallback update/insert se il vincolo onConflict su codice non è presente o ha conflitto su (madre_id, evento_index)
      let existingId: string | undefined;
      const byCode = await client
        .from(table)
        .select('id, codice')
        .eq('codice', payload.codice)
        .maybeSingle();

      if (!byCode.error && byCode.data?.id) {
        existingId = String(byCode.data.id);
      } else if (
        table === 'masanielli_multi_figli' &&
        payload.madre_id &&
        payload.evento_index !== undefined
      ) {
        const byParentSlot = await client
          .from(table)
          .select('id')
          .eq('madre_id', payload.madre_id)
          .eq('evento_index', payload.evento_index)
          .maybeSingle();
        if (!byParentSlot.error && byParentSlot.data?.id) {
          existingId = String(byParentSlot.data.id);
        }
      }

      if (existingId) {
        const updRes = await client
          .from(table)
          .update(payload)
          .eq('id', existingId)
          .select('*')
          .maybeSingle();
        savedRow = updRes.data;
        error = updRes.error;
      } else {
        const insRes = await client.from(table).insert(payload).select('*').maybeSingle();
        savedRow = insRes.data;
        error = insRes.error;
      }

      if (error) {
        const retryMsg = error.message || '';
        const retryMissing =
          retryMsg.match(/Could not find the '([^']+)' column/i) ||
          retryMsg.match(/column "([^"]+)" of relation/i);
        if (
          retryMissing &&
          retryMissing[1] &&
          !requiredKeys.includes(retryMissing[1]) &&
          retryMissing[1] in payload
        ) {
          delete payload[retryMissing[1]];
          continue;
        }
        throw new Error(`Errore Supabase (${table}): ${error.message}`);
      }
    }

    if (!savedRow && payload.codice) {
      const refetch = await client
        .from(table)
        .select('*')
        .eq('codice', payload.codice)
        .maybeSingle();
      if (!refetch.error && refetch.data) {
        savedRow = refetch.data;
      }
    }

    return savedRow || null;
  }

  return null;
}

export const multiApi = {
  async listMadri(): Promise<MultiMadreSession[]> {
    const client = getSupabaseClient();
    const localList = getCachedMadriLocally();
    if (!client) return localList;

    const { data, error } = await client
      .from('masanielli_multi_madri')
      .select('*')
      .order('updated_at', { ascending: false });

    if (error) {
      throw new Error(`Errore lettura masanielli_multi_madri: ${error.message}`);
    }

    const remoteList = Array.isArray(data) ? data.map(mapRowToMadreSession) : [];
    const merged = new Map<string, MultiMadreSession>();
    for (const item of localList) {
      if (item.code) merged.set(item.code.toUpperCase(), item);
    }
    for (const item of remoteList) {
      if (item.code) {
        merged.set(item.code.toUpperCase(), item);
        cacheMadreLocally(item);
      }
    }
    return Array.from(merged.values()).sort(
      (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
    );
  },

  async saveMadre(session: MultiMadreSession): Promise<MultiMadreSession> {
    const cleanCode = session.code.trim().toUpperCase();
    const run = (async (): Promise<MultiMadreSession> => {
      const now = new Date().toISOString();
      const draft: MultiMadreSession = {
        ...session,
        code: cleanCode,
        updatedAt: now,
      };

      cacheMadreLocally(draft);

      const payload = {
        codice: cleanCode,
        titolo: draft.title,
        cassa: Number(draft.config.initialBankroll) || 100,
        puntate: Number(draft.config.totalEvents) || 10,
        dettaglio_eventi: {
          title: draft.title,
          config: draft.config,
          events: draft.events,
        },
        updated_at: now,
      };

      const savedRow = await resilientUpsert('masanielli_multi_madri', payload, [
        'codice',
        'dettaglio_eventi',
      ]);
      const resolvedId =
        (savedRow?.id ? String(savedRow.id) : undefined) ||
        draft.id ||
        (await resolveMadreIdFromDb(cleanCode));

      const updated: MultiMadreSession = {
        ...draft,
        id: resolvedId,
      };
      cacheMadreLocally(updated);
      return updated;
    })();

    pendingMadreSaves.set(cleanCode, run);
    try {
      return await run;
    } finally {
      if (pendingMadreSaves.get(cleanCode) === run) {
        pendingMadreSaves.delete(cleanCode);
      }
    }
  },

  async listFigliByMadre(madreCode: string, madreId?: string): Promise<MultiFiglioSession[]> {
    const cleanMadre = madreCode.trim().toUpperCase();
    const localList = getCachedFigliForMadreLocally(cleanMadre);
    const client = getSupabaseClient();
    if (!client) return localList;

    let rows: any[] = [];
    if (madreId) {
      const byId = await client
        .from('masanielli_multi_figli')
        .select('*')
        .eq('madre_id', madreId);
      if (!byId.error && Array.isArray(byId.data)) {
        rows = byId.data;
      }
    }

    if (rows.length === 0) {
      const { data, error } = await client
        .from('masanielli_multi_figli')
        .select('*')
        .eq('madre_codice', cleanMadre);

      if (error) {
        const fallback = await client.from('masanielli_multi_figli').select('*');
        if (fallback.error) {
          throw new Error(`Errore lettura masanielli_multi_figli: ${fallback.error.message}`);
        }
        rows = Array.isArray(fallback.data) ? fallback.data : [];
      } else {
        rows = Array.isArray(data) ? data : [];
      }
    }

    const remoteList = rows
      .map(mapRowToFiglioSession)
      .filter(
        (f) =>
          (madreId && f.madreId === madreId) ||
          f.madreCode.toUpperCase() === cleanMadre ||
          f.code.startsWith(`${cleanMadre}-F`)
      );

    const merged = new Map<string, MultiFiglioSession>();
    for (const f of localList) merged.set(f.code.toUpperCase(), f);
    for (const f of remoteList) {
      merged.set(f.code.toUpperCase(), f);
      cacheFiglioLocally(f);
    }

    return Array.from(merged.values()).sort((a, b) => a.eventoIndex - b.eventoIndex);
  },

  async saveFiglio(session: MultiFiglioSession): Promise<MultiFiglioSession> {
    const cleanCode = session.code.trim().toUpperCase();
    const cleanMadre = session.madreCode.trim().toUpperCase();

    // Attendi l'eventuale salvataggio in corso della Madre per ottenere il madre_id (uuid) reale
    let pendingMadre: MultiMadreSession | undefined;
    const inFlight = pendingMadreSaves.get(cleanMadre);
    if (inFlight) {
      try {
        pendingMadre = await inFlight;
      } catch {
        // gestito sotto tramite lookup o errore esplicito
      }
    }

    const resolvedMadreId =
      (session.madreId && session.madreId.trim()) ||
      (pendingMadre?.id && pendingMadre.id.trim()) ||
      (await resolveMadreIdFromDb(cleanMadre));

    if (!resolvedMadreId) {
      throw new Error(
        `Impossibile salvare il Figlio (${cleanCode}): madre_id non trovato su masanielli_multi_madri per la Madre ${cleanMadre}.`
      );
    }

    const now = new Date().toISOString();
    const draft: MultiFiglioSession = {
      ...session,
      code: cleanCode,
      madreId: resolvedMadreId,
      madreCode: cleanMadre,
      updatedAt: now,
    };

    cacheFiglioLocally(draft);

    const payload = {
      codice: cleanCode,
      madre_id: resolvedMadreId,
      madre_codice: cleanMadre,
      evento_index: draft.eventoIndex,
      titolo: draft.title,
      cassa: Number(draft.config.initialBankroll) || 0,
      puntate: Number(draft.config.totalEvents) || 6,
      stato: draft.status,
      dettaglio_eventi: {
        title: draft.title,
        madreId: resolvedMadreId,
        madreCode: cleanMadre,
        eventoIndex: draft.eventoIndex,
        status: draft.status,
        config: draft.config,
        events: draft.events,
      },
      updated_at: now,
    };

    const savedRow = await resilientUpsert('masanielli_multi_figli', payload, [
      'codice',
      'madre_id',
      'dettaglio_eventi',
    ]);

    const updated: MultiFiglioSession = {
      ...draft,
      id: savedRow?.id ? String(savedRow.id) : draft.id,
      madreId: savedRow?.madre_id ? String(savedRow.madre_id) : resolvedMadreId,
    };
    cacheFiglioLocally(updated);
    return updated;
  },
};
