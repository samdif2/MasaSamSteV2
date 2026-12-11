import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  GitFork,
  Plus,
  FolderOpen,
  FolderArchive,
  Lock,
  ChevronDown,
  ChevronUp,
  Play,
  Trophy,
  XCircle,
  X,
  Check,
  Copy,
  Loader2,
  AlertCircle,
  RefreshCw,
  ArrowRight,
  Search,
} from 'lucide-react';
import {
  multiApi,
  getDefaultMadreTitle,
  createDefaultMadreEvents,
  createDefaultFiglioEvents,
  splitCompetitionAndCountry,
  cacheMadreLocally,
  cacheFiglioLocally,
  MULTI_ACTIVE_MADRE_CODE_KEY,
  type MultiMadreConfig,
  type MultiMadreEvent,
  type MultiMadreSession,
  type MultiFiglioConfig,
  type MultiFiglioEvent,
  type MultiFiglioSession,
} from '../lib/multiApi';

export interface MultiNumericInputProps {
  value: number;
  onCommit: (val: number) => void;
  min?: number;
  max?: number;
  allowDecimal?: boolean;
  decimals?: number;
  disabled?: boolean;
  className?: string;
  title?: string;
  placeholder?: string;
  required?: boolean;
}

export interface MultiParsedMatchItem {
  id: number;
  date: string;
  time: string;
  market: string;
  probability: number | null;
  probabilityRaw: string;
  match: string;
  competition: string;
  odds: number;
  valueEdge: string;
  rawLine?: string;
}

interface MultiModeViewProps {
  calculateStake: (
    currentBankroll: number,
    eventOdds: number,
    remainingWins: number,
    remainingEventsCount: number,
    futureOdds?: number[]
  ) => number;
  calculatePotentialPayout: (
    initialBankroll: number,
    totalEvents: number,
    expectedWins: number,
    averageOdds: number
  ) => number;
  FreeNumericInput: React.ComponentType<MultiNumericInputProps>;
  generateSyncCode: () => string;
  formatDateShort: (rawDate: string | undefined) => string;
  formatTimeShort: (rawTime: string | undefined) => string;
  onOpenMatchPicker: (
    figlioEvents: MultiFiglioEvent[],
    onSelect: (item: MultiParsedMatchItem) => void
  ) => void;
}

function evaluateMadreProgression(
  madre: MultiMadreSession,
  calculateStakeFn: MultiModeViewProps['calculateStake'],
  calculatePayoutFn: MultiModeViewProps['calculatePotentialPayout']
) {
  let currentBankroll = madre.config.initialBankroll;
  let wins = 0;
  let losses = 0;
  const maxAllowedLosses = madre.config.totalEvents - madre.config.expectedWins;
  let status: 'in_progress' | 'won' | 'lost' = 'in_progress';
  let nextFound = false;

  const evaluatedEvents: Array<
    MultiMadreEvent & {
      bankrollBefore: number;
      calculatedStake: number;
      bankrollAfter: number;
      isNextToPlay: boolean;
    }
  > = [];

  for (let index = 0; index < madre.events.length; index++) {
    const ev = madre.events[index];
    const remainingEventsCount = madre.config.totalEvents - index;
    const remainingWins = madre.config.expectedWins - wins;
    const bankrollBefore = currentBankroll;

    const futureOddsList: number[] = [];
    for (let j = index + 1; j < madre.events.length; j++) {
      futureOddsList.push(madre.events[j].odds || madre.config.averageOdds);
    }

    let calculatedStake = 0;
    let isNextToPlay = false;

    if (ev.status === 'won' || ev.status === 'lost') {
      calculatedStake =
        ev.placedStake ??
        calculateStakeFn(
          currentBankroll,
          ev.odds,
          remainingWins,
          remainingEventsCount,
          futureOddsList
        );
    } else if (status === 'in_progress') {
      if (ev.status === 'pending' && !nextFound) {
        isNextToPlay = true;
        nextFound = true;
      }
      calculatedStake = calculateStakeFn(
        currentBankroll,
        ev.odds,
        remainingWins,
        remainingEventsCount,
        futureOddsList
      );
    }

    let bankrollAfter = currentBankroll;
    if (ev.status === 'won') {
      wins++;
      currentBankroll += calculatedStake * (ev.odds - 1);
      bankrollAfter = currentBankroll;
    } else if (ev.status === 'lost') {
      losses++;
      currentBankroll -= calculatedStake;
      bankrollAfter = currentBankroll;
    }

    if (wins >= madre.config.expectedWins) {
      status = 'won';
    } else if (losses > maxAllowedLosses) {
      status = 'lost';
    }

    evaluatedEvents.push({
      ...ev,
      bankrollBefore,
      calculatedStake,
      bankrollAfter,
      isNextToPlay,
    });
  }

  const potentialPayout = calculatePayoutFn(
    madre.config.initialBankroll,
    madre.config.totalEvents,
    madre.config.expectedWins,
    madre.config.averageOdds
  );
  const potentialNetProfit = potentialPayout - madre.config.initialBankroll;
  const currentProfit = currentBankroll - madre.config.initialBankroll;

  return {
    evaluatedEvents,
    wins,
    losses,
    maxAllowedLosses,
    status: status as 'in_progress' | 'won' | 'lost',
    currentBankroll,
    currentProfit,
    potentialPayout,
    potentialNetProfit,
  };
}

function evaluateFiglioProgression(
  figlio: MultiFiglioSession,
  calculateStakeFn: MultiModeViewProps['calculateStake'],
  calculatePayoutFn: MultiModeViewProps['calculatePotentialPayout']
) {
  let currentBankroll = figlio.config.initialBankroll;
  let wins = 0;
  let losses = 0;
  const maxAllowedLosses = figlio.config.totalEvents - figlio.config.expectedWins;
  let status: 'in_progress' | 'won' | 'lost' = 'in_progress';
  let nextFound = false;

  const evaluatedEvents: Array<
    MultiFiglioEvent & {
      bankrollBefore: number;
      calculatedStake: number;
      bankrollAfter: number;
      isNextToPlay: boolean;
    }
  > = [];

  for (let index = 0; index < figlio.events.length; index++) {
    const ev = figlio.events[index];
    const remainingEventsCount = figlio.config.totalEvents - index;
    const remainingWins = figlio.config.expectedWins - wins;
    const bankrollBefore = currentBankroll;

    const futureOddsList: number[] = [];
    for (let j = index + 1; j < figlio.events.length; j++) {
      futureOddsList.push(figlio.events[j].odds || figlio.config.averageOdds);
    }

    let calculatedStake = 0;
    let isNextToPlay = false;

    if (ev.status === 'won' || ev.status === 'lost') {
      calculatedStake =
        ev.placedStake ??
        calculateStakeFn(
          currentBankroll,
          ev.odds,
          remainingWins,
          remainingEventsCount,
          futureOddsList
        );
    } else if (status === 'in_progress') {
      if (ev.status === 'pending' && !nextFound) {
        isNextToPlay = true;
        nextFound = true;
      }
      calculatedStake = calculateStakeFn(
        currentBankroll,
        ev.odds,
        remainingWins,
        remainingEventsCount,
        futureOddsList
      );
    }

    let bankrollAfter = currentBankroll;
    if (ev.status === 'won') {
      wins++;
      currentBankroll += calculatedStake * (ev.odds - 1);
      bankrollAfter = currentBankroll;
    } else if (ev.status === 'lost') {
      losses++;
      currentBankroll -= calculatedStake;
      bankrollAfter = currentBankroll;
    }

    if (wins >= figlio.config.expectedWins) {
      status = 'won';
    } else if (losses > maxAllowedLosses) {
      status = 'lost';
    }

    evaluatedEvents.push({
      ...ev,
      bankrollBefore,
      calculatedStake,
      bankrollAfter,
      isNextToPlay,
    });
  }

  const potentialPayout = calculatePayoutFn(
    figlio.config.initialBankroll,
    figlio.config.totalEvents,
    figlio.config.expectedWins,
    figlio.config.averageOdds
  );
  const potentialNetProfit = potentialPayout - figlio.config.initialBankroll;
  const currentProfit = currentBankroll - figlio.config.initialBankroll;

  return {
    evaluatedEvents,
    wins,
    losses,
    maxAllowedLosses,
    status: status as 'in_progress' | 'won' | 'lost',
    currentBankroll,
    currentProfit,
    potentialPayout,
    potentialNetProfit,
  };
}

export const MultiModeView: React.FC<MultiModeViewProps> = ({
  calculateStake,
  calculatePotentialPayout,
  FreeNumericInput,
  generateSyncCode,
  formatDateShort,
  formatTimeShort,
  onOpenMatchPicker,
}) => {
  const [madre, setMadre] = useState<MultiMadreSession>(() => {
    const code = generateSyncCode();
    return {
      code,
      title: getDefaultMadreTitle(),
      config: {
        initialBankroll: 100,
        totalEvents: 10,
        expectedWins: 8,
        averageOdds: 1.1,
      },
      events: createDefaultMadreEvents(10, 1.1, code),
      updatedAt: new Date().toISOString(),
    };
  });

  const [figliByIndex, setFigliByIndex] = useState<Record<number, MultiFiglioSession>>({});
  const [activeEventIndex, setActiveEventIndex] = useState<number | null>(null);
  const [isMadreCollapsed, setIsMadreCollapsed] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem('masaniello_multi_madre_collapsed_v1');
      if (stored === 'false') return false;
      if (stored === 'true') return true;
      return true;
    } catch {
      return true;
    }
  });

  const [loadingInitial, setLoadingInitial] = useState(true);
  const [syncError, setSyncError] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedFiglioMatchKey, setCopiedFiglioMatchKey] = useState<string | null>(null);

  // Modale elenco Madri
  const [showMadriModal, setShowMadriModal] = useState(false);
  const [madriList, setMadriList] = useState<MultiMadreSession[]>([]);
  const [loadingMadriList, setLoadingMadriList] = useState(false);
  const [madriSearch, setMadriSearch] = useState('');

  const hydratedRef = useRef(false);
  const madreSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const figlioSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const madreProgression = useMemo(
    () => evaluateMadreProgression(madre, calculateStake, calculatePotentialPayout),
    [madre, calculateStake, calculatePotentialPayout]
  );

  const isMadreStarted = useMemo(
    () => madre.events.some((ev) => ev.status === 'won' || ev.status === 'lost'),
    [madre.events]
  );

  const activeFiglio = activeEventIndex !== null ? figliByIndex[activeEventIndex + 1] ?? null : null;

  const activeFiglioProgression = useMemo(
    () =>
      activeFiglio
        ? evaluateFiglioProgression(activeFiglio, calculateStake, calculatePotentialPayout)
        : null,
    [activeFiglio, calculateStake, calculatePotentialPayout]
  );

  const isActiveFiglioStarted = useMemo(() => {
    if (!activeFiglio) return false;
    return activeFiglio.events.some((ev) => ev.status === 'won' || ev.status === 'lost');
  }, [activeFiglio]);

  const isActiveFiglioParamsLocked = useMemo(() => {
    if (!activeFiglio || !activeFiglioProgression) return false;
    return isActiveFiglioStarted || activeFiglioProgression.status !== 'in_progress';
  }, [activeFiglio, activeFiglioProgression, isActiveFiglioStarted]);

  // Persist helper (debounced or immediate)
  const persistMadre = (
    target: MultiMadreSession,
    immediate = false
  ): Promise<MultiMadreSession | null> => {
    cacheMadreLocally(target);
    try {
      localStorage.setItem(MULTI_ACTIVE_MADRE_CODE_KEY, target.code);
    } catch {
      // ignore
    }
    if (madreSaveTimerRef.current) {
      clearTimeout(madreSaveTimerRef.current);
      madreSaveTimerRef.current = null;
    }
    const runSave = async (): Promise<MultiMadreSession | null> => {
      try {
        const saved = await multiApi.saveMadre(target);
        setSyncError('');
        if (saved.id) {
          setMadre((prev) =>
            prev.code === saved.code && prev.id !== saved.id
              ? { ...prev, id: saved.id }
              : prev
          );
        }
        return saved;
      } catch (err: any) {
        setSyncError(err?.message || 'Errore salvataggio Madre su Supabase');
        return null;
      }
    };
    if (immediate) {
      return runSave();
    }
    return new Promise((resolve) => {
      madreSaveTimerRef.current = setTimeout(() => {
        void runSave().then(resolve);
      }, 700);
    });
  };

  const persistFiglio = (
    target: MultiFiglioSession,
    immediate = false
  ): Promise<MultiFiglioSession | null> => {
    cacheFiglioLocally(target);
    if (figlioSaveTimerRef.current) {
      clearTimeout(figlioSaveTimerRef.current);
      figlioSaveTimerRef.current = null;
    }
    const runSave = async (): Promise<MultiFiglioSession | null> => {
      try {
        const saved = await multiApi.saveFiglio(target);
        setSyncError('');
        if (saved.id || saved.madreId) {
          setFigliByIndex((prev) => {
            const existing = prev[saved.eventoIndex];
            if (!existing || existing.code !== saved.code) return prev;
            if (existing.id === saved.id && existing.madreId === saved.madreId) return prev;
            return {
              ...prev,
              [saved.eventoIndex]: {
                ...existing,
                id: saved.id ?? existing.id,
                madreId: saved.madreId ?? existing.madreId,
              },
            };
          });
        }
        return saved;
      } catch (err: any) {
        setSyncError(err?.message || 'Errore salvataggio Figlio su Supabase');
        return null;
      }
    };
    if (immediate) {
      return runSave();
    }
    return new Promise((resolve) => {
      figlioSaveTimerRef.current = setTimeout(() => {
        void runSave().then(resolve);
      }, 700);
    });
  };

  const loadFigliForMadre = async (
    madreCode: string,
    madreId?: string
  ): Promise<Record<number, MultiFiglioSession>> => {
    try {
      const list = await multiApi.listFigliByMadre(madreCode, madreId);
      const map: Record<number, MultiFiglioSession> = {};
      for (const f of list) {
        map[f.eventoIndex] = f;
      }
      setFigliByIndex(map);
      setSyncError('');
      return map;
    } catch (err: any) {
      setSyncError(err?.message || 'Errore caricamento Figli da Supabase');
      return {};
    }
  };

  // Determina l'indice (0-based) del Figlio da aprire automaticamente per la Madre corrente
  const pickDefaultFiglioIndex = (
    targetMadre: MultiMadreSession,
    figliMap: Record<number, MultiFiglioSession>
  ): number => {
    if (!targetMadre.events || targetMadre.events.length === 0) return -1;

    const evalMadre = evaluateMadreProgression(
      targetMadre,
      calculateStake,
      calculatePotentialPayout
    );

    // 1. Se esiste un evento Madre ancora pending con un Figlio già avviato e in corso (badge "In corso"), apri quello (l'ultimo in ordine)
    let inProgressChildIdx = -1;
    for (let i = 0; i < targetMadre.events.length; i++) {
      if (targetMadre.events[i].status !== 'pending') continue;
      const f = figliMap[i + 1];
      if (!f) continue;
      const fEval = evaluateFiglioProgression(f, calculateStake, calculatePotentialPayout);
      const hasClassified = f.events.some((ev) => ev.status === 'won' || ev.status === 'lost');
      if (hasClassified && fEval.status === 'in_progress') {
        inProgressChildIdx = i;
      }
    }
    if (inProgressChildIdx !== -1) {
      return inProgressChildIdx;
    }

    // 2. Evento attualmente in corso nella progressione Madre (isNextToPlay)
    const nextIdx = evalMadre.evaluatedEvents.findIndex((ev) => ev.isNextToPlay);
    if (nextIdx !== -1) {
      return nextIdx;
    }

    // 3. Se tutti gli eventi utili o la Madre sono già chiusi, apri l'ultimo evento chiuso o collegato a un Figlio
    for (let i = targetMadre.events.length - 1; i >= 0; i--) {
      const ev = targetMadre.events[i];
      if (ev.status === 'won' || ev.status === 'lost' || Boolean(figliMap[i + 1])) {
        return i;
      }
    }

    // 4. Fallback al primo evento (#1)
    return 0;
  };

  // Apre (o crea automaticamente se mancante) il Figlio corrispondente all'indice `index` della Madre,
  // assicurandosi sempre che la Madre sia prima salvata su Supabase con un id (uuid) valido.
  const openFiglioForMadreState = async (
    targetMadre: MultiMadreSession,
    currentFigliMap: Record<number, MultiFiglioSession>,
    index: number
  ) => {
    if (index < 0 || index >= targetMadre.events.length) {
      setActiveEventIndex(null);
      return;
    }

    let resolvedMadre = targetMadre;
    if (!resolvedMadre.id) {
      const savedMadre = await persistMadre(resolvedMadre, true);
      if (savedMadre) {
        resolvedMadre = savedMadre;
      }
    }

    const evalMadre = evaluateMadreProgression(
      resolvedMadre,
      calculateStake,
      calculatePotentialPayout
    );
    const eventoIdx = index + 1;
    const madreEv = resolvedMadre.events[index];
    const evalEv = evalMadre.evaluatedEvents[index];
    if (!madreEv || !evalEv) {
      setActiveEventIndex(null);
      return;
    }

    const existing = currentFigliMap[eventoIdx];
    if (existing) {
      const childHasStarted = existing.events.some(
        (ev) => ev.status === 'won' || ev.status === 'lost'
      );
      const needsBankrollSync =
        !childHasStarted &&
        existing.status === 'in_progress' &&
        evalEv.calculatedStake > 0 &&
        Math.abs(existing.config.initialBankroll - evalEv.calculatedStake) > 0.001;
      const needsMadreIdSync = Boolean(resolvedMadre.id && !existing.madreId);

      if (needsBankrollSync || needsMadreIdSync) {
        const updatedExisting: MultiFiglioSession = {
          ...existing,
          madreId: existing.madreId || resolvedMadre.id,
          config: needsBankrollSync
            ? { ...existing.config, initialBankroll: evalEv.calculatedStake }
            : existing.config,
        };
        setFigliByIndex((prev) => ({ ...prev, [eventoIdx]: updatedExisting }));
        if (resolvedMadre.id) {
          await persistFiglio(updatedExisting, true);
        }
      }
      setActiveEventIndex(index);
      return;
    }

    const childBankroll =
      evalEv.calculatedStake > 0
        ? evalEv.calculatedStake
        : Math.max(1, madreEv.placedStake || resolvedMadre.config.initialBankroll);

    const figlioCode = madreEv.figlioCode || `${resolvedMadre.code}-F${eventoIdx}`;
    const figlioTitle = madreEv.figlioTitle || `Figlio #${eventoIdx}`;

    if (!madreEv.figlioCode || !madreEv.figlioTitle) {
      const nextEvents = [...resolvedMadre.events];
      nextEvents[index] = {
        ...madreEv,
        figlioCode,
        figlioTitle,
      };
      const updatedMadre = { ...resolvedMadre, events: nextEvents };
      setMadre(updatedMadre);
      const savedUpdated = await persistMadre(updatedMadre, true);
      if (savedUpdated) {
        resolvedMadre = savedUpdated;
      }
    }

    const newFiglio: MultiFiglioSession = {
      code: figlioCode,
      madreId: resolvedMadre.id,
      madreCode: resolvedMadre.code,
      eventoIndex: eventoIdx,
      title: figlioTitle,
      config: {
        initialBankroll: Math.round(childBankroll * 100) / 100,
        totalEvents: 6,
        expectedWins: 1,
        averageOdds: 3.0,
      },
      events: createDefaultFiglioEvents(6, 3.0),
      status: 'in_progress',
      updatedAt: new Date().toISOString(),
    };

    setFigliByIndex((prev) => ({ ...prev, [eventoIdx]: newFiglio }));
    setActiveEventIndex(index);

    if (resolvedMadre.id) {
      await persistFiglio(newFiglio, true);
    } else {
      cacheFiglioLocally(newFiglio);
    }
  };

  // Initial load of Multi mode from Supabase
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingInitial(true);
      try {
        const list = await multiApi.listMadri();
        if (cancelled) return;
        let storedCode = '';
        try {
          storedCode = localStorage.getItem(MULTI_ACTIVE_MADRE_CODE_KEY) || '';
        } catch {
          // ignore
        }

        let chosen: MultiMadreSession | undefined;
        if (storedCode) {
          chosen = list.find((m) => m.code.toUpperCase() === storedCode.toUpperCase());
        }
        if (!chosen && list.length > 0) {
          chosen = list[0];
        }

        if (chosen) {
          setMadre(chosen);
          const loadedFigliMap = await loadFigliForMadre(chosen.code, chosen.id);
          if (!cancelled) {
            const targetIdx = pickDefaultFiglioIndex(chosen, loadedFigliMap);
            await openFiglioForMadreState(chosen, loadedFigliMap, targetIdx);
          }
        } else {
          // Prima inizializzazione: salva prima la Madre per ottenere id (uuid) e poi crea/salva Figlio #1
          const newCode = generateSyncCode();
          const initialMadre: MultiMadreSession = {
            code: newCode,
            title: getDefaultMadreTitle(),
            config: {
              initialBankroll: 100,
              totalEvents: 10,
              expectedWins: 8,
              averageOdds: 1.1,
            },
            events: createDefaultMadreEvents(10, 1.1, newCode),
            updatedAt: new Date().toISOString(),
          };
          setMadre(initialMadre);
          setFigliByIndex({});
          const savedMadre = await persistMadre(initialMadre, true);
          if (!cancelled) {
            await openFiglioForMadreState(savedMadre || initialMadre, {}, 0);
          }
        }
      } catch (err: any) {
        if (!cancelled) {
          setSyncError(err?.message || 'Errore caricamento Masanielli Multi');
        }
      } finally {
        if (!cancelled) {
          hydratedRef.current = true;
          setLoadingInitial(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Create a brand new Masaniello Madre (salva prima Madre -> ottieni id uuid -> poi salva Figlio #1)
  const handleCreateNewMadre = async () => {
    const newCode = generateSyncCode();
    const nextMadre: MultiMadreSession = {
      code: newCode,
      title: getDefaultMadreTitle(),
      config: {
        initialBankroll: 100,
        totalEvents: 10,
        expectedWins: 8,
        averageOdds: 1.1,
      },
      events: createDefaultMadreEvents(10, 1.1, newCode),
      updatedAt: new Date().toISOString(),
    };
    setMadre(nextMadre);
    setFigliByIndex({});
    const savedMadre = await persistMadre(nextMadre, true);
    await openFiglioForMadreState(savedMadre || nextMadre, {}, 0);
  };

  const handleOpenMadriList = async () => {
    setShowMadriModal(true);
    setLoadingMadriList(true);
    try {
      const list = await multiApi.listMadri();
      setMadriList(list);
      setSyncError('');
    } catch (err: any) {
      setSyncError(err?.message || 'Errore lettura elenco Madri');
    } finally {
      setLoadingMadriList(false);
    }
  };

  const handleSelectMadreFromList = async (selected: MultiMadreSession) => {
    setMadre(selected);
    setShowMadriModal(false);
    try {
      localStorage.setItem(MULTI_ACTIVE_MADRE_CODE_KEY, selected.code);
    } catch {
      // ignore
    }
    const loadedFigliMap = await loadFigliForMadre(selected.code, selected.id);
    const targetIdx = pickDefaultFiglioIndex(selected, loadedFigliMap);
    await openFiglioForMadreState(selected, loadedFigliMap, targetIdx);
  };

  // Update Madre config (only when unlocked)
  const updateMadreConfig = (updates: Partial<MultiMadreConfig>) => {
    if (isMadreStarted) return;
    setMadre((prev) => {
      const nextConfig: MultiMadreConfig = { ...prev.config, ...updates };
      if (nextConfig.expectedWins >= nextConfig.totalEvents) {
        nextConfig.expectedWins = Math.max(1, nextConfig.totalEvents - 1);
      }
      const nextEvents = prev.events.map((ev) =>
        ev.status === 'pending' && updates.averageOdds !== undefined
          ? { ...ev, odds: updates.averageOdds }
          : ev
      );
      const nextMadre = { ...prev, config: nextConfig, events: nextEvents };
      void persistMadre(nextMadre);
      return nextMadre;
    });
  };

  const handleGenerateMadreEvents = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isMadreStarted) return;
    const nextEvents = createDefaultMadreEvents(
      madre.config.totalEvents,
      madre.config.averageOdds,
      madre.code
    );
    const nextMadre = { ...madre, events: nextEvents };
    setMadre(nextMadre);
    setFigliByIndex({});
    const savedMadre = await persistMadre(nextMadre, true);
    await openFiglioForMadreState(savedMadre || nextMadre, {}, 0);
  };

  // Helper: check whether a specific Mother event has a Figlio currently in progress (started & not closed)
  const isEventLockedByInProgressFiglio = (eventoIndex1Based: number): boolean => {
    const f = figliByIndex[eventoIndex1Based];
    if (!f) return false;
    const fEval = evaluateFiglioProgression(f, calculateStake, calculatePotentialPayout);
    const hasClassified = f.events.some((ev) => ev.status === 'won' || ev.status === 'lost');
    return hasClassified && fEval.status === 'in_progress';
  };

  const updateMadreEvent = (index: number, updates: Partial<MultiMadreEvent>) => {
    setMadre((prev) => {
      const ev = prev.events[index];
      if (!ev || ev.status !== 'pending') return prev;
      if (isEventLockedByInProgressFiglio(index + 1)) return prev;
      const nextEvents = [...prev.events];
      nextEvents[index] = { ...ev, ...updates };
      const nextMadre = { ...prev, events: nextEvents };
      persistMadre(nextMadre);
      return nextMadre;
    });
  };

  const setMadreEventStatus = (index: number, newStatus: 'pending' | 'won' | 'lost') => {
    if (isEventLockedByInProgressFiglio(index + 1)) return;
    setMadre((prev) => {
      const ev = prev.events[index];
      if (!ev) return prev;
      const nextEvents = [...prev.events];
      if (newStatus === 'pending') {
        nextEvents[index] = { ...ev, status: 'pending', placedStake: undefined };
      } else {
        const currentStake = madreProgression.evaluatedEvents[index]?.calculatedStake || 0;
        nextEvents[index] = {
          ...ev,
          status: newStatus,
          placedStake: ev.placedStake ?? currentStake,
        };
      }
      const nextMadre = { ...prev, events: nextEvents };
      persistMadre(nextMadre, true);
      return nextMadre;
    });
  };

  // Sync unstarted Figlio initialBankroll if Madre's calculated stake changed
  useEffect(() => {
    if (!hydratedRef.current || activeEventIndex === null) return;
    const eventoIdx = activeEventIndex + 1;
    const currentChild = figliByIndex[eventoIdx];
    if (!currentChild) return;
    const childHasStarted = currentChild.events.some((ev) => ev.status === 'won' || ev.status === 'lost');
    if (childHasStarted || currentChild.status !== 'in_progress') return;

    const targetStake = madreProgression.evaluatedEvents[activeEventIndex]?.calculatedStake || 0;
    if (targetStake > 0 && Math.abs(currentChild.config.initialBankroll - targetStake) > 0.001) {
      const syncedChild: MultiFiglioSession = {
        ...currentChild,
        madreId: currentChild.madreId || madre.id,
        config: { ...currentChild.config, initialBankroll: targetStake },
      };
      setFigliByIndex((prev) => ({ ...prev, [eventoIdx]: syncedChild }));
      void persistFiglio(syncedChild);
    }
  }, [madreProgression, activeEventIndex]);

  // Open or auto-create Masaniello Figlio for Mother event `index` (0-based)
  const handleOpenFiglio = (index: number) => {
    void openFiglioForMadreState(madre, figliByIndex, index);
  };

  // Figlio updates
  const updateActiveFiglioConfig = (updates: Partial<MultiFiglioConfig>) => {
    if (activeEventIndex === null || !activeFiglio || isActiveFiglioParamsLocked) return;
    const eventoIdx = activeEventIndex + 1;
    const nextConfig: MultiFiglioConfig = { ...activeFiglio.config, ...updates };
    if (nextConfig.expectedWins >= nextConfig.totalEvents) {
      nextConfig.expectedWins = Math.max(1, nextConfig.totalEvents - 1);
    }
    const nextEvents = activeFiglio.events.map((ev) =>
      ev.status === 'pending' && updates.averageOdds !== undefined
        ? { ...ev, odds: updates.averageOdds }
        : ev
    );
    const updatedFiglio: MultiFiglioSession = {
      ...activeFiglio,
      config: nextConfig,
      events: nextEvents,
    };
    setFigliByIndex((prev) => ({ ...prev, [eventoIdx]: updatedFiglio }));
    persistFiglio(updatedFiglio);
  };

  const handleGenerateFiglioEvents = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (activeEventIndex === null || !activeFiglio || isActiveFiglioParamsLocked) return;
    const eventoIdx = activeEventIndex + 1;
    const updatedFiglio: MultiFiglioSession = {
      ...activeFiglio,
      events: createDefaultFiglioEvents(
        activeFiglio.config.totalEvents,
        activeFiglio.config.averageOdds
      ),
      status: 'in_progress',
    };
    setFigliByIndex((prev) => ({ ...prev, [eventoIdx]: updatedFiglio }));
    persistFiglio(updatedFiglio, true);
  };

  const updateActiveFiglioEvent = (evIndex: number, updates: Partial<MultiFiglioEvent>) => {
    if (activeEventIndex === null || !activeFiglio) return;
    const currentEv = activeFiglio.events[evIndex];
    if (!currentEv || currentEv.status !== 'pending') return;
    const eventoIdx = activeEventIndex + 1;
    const nextEvents = [...activeFiglio.events];
    nextEvents[evIndex] = { ...currentEv, ...updates };
    const updatedFiglio: MultiFiglioSession = {
      ...activeFiglio,
      events: nextEvents,
    };
    setFigliByIndex((prev) => ({ ...prev, [eventoIdx]: updatedFiglio }));
    persistFiglio(updatedFiglio);
  };

  // Imposta esito su un evento del Figlio, valuta chiusura (VINTO / PERSO) e aggiorna automaticamente la Madre
  const setActiveFiglioEventStatus = (evIndex: number, newStatus: 'pending' | 'won' | 'lost') => {
    if (activeEventIndex === null || !activeFiglio || !activeFiglioProgression) return;
    const eventoIdx = activeEventIndex + 1;
    const currentEv = activeFiglio.events[evIndex];
    if (!currentEv) return;

    // Se il Figlio è già chiuso, consenti comunque di premere 'X' su un evento già giocato per eventuale reset
    if (activeFiglioProgression.status !== 'in_progress' && newStatus !== 'pending') {
      return;
    }

    const nextEvents = [...activeFiglio.events];
    if (newStatus === 'pending') {
      nextEvents[evIndex] = { ...currentEv, status: 'pending', placedStake: undefined };
    } else {
      const stakeToFreeze = activeFiglioProgression.evaluatedEvents[evIndex]?.calculatedStake || 0;
      nextEvents[evIndex] = {
        ...currentEv,
        status: newStatus,
        placedStake: currentEv.placedStake ?? stakeToFreeze,
      };
    }

    const draftFiglio: MultiFiglioSession = {
      ...activeFiglio,
      events: nextEvents,
    };
    const nextEval = evaluateFiglioProgression(draftFiglio, calculateStake, calculatePotentialPayout);
    const finalFiglio: MultiFiglioSession = {
      ...draftFiglio,
      status: nextEval.status,
    };

    setFigliByIndex((prev) => ({ ...prev, [eventoIdx]: finalFiglio }));
    persistFiglio(finalFiglio, true);

    // Sincronizzazione automatica verso l'evento corrispondente nella Madre
    const madreEv = madre.events[activeEventIndex];
    if (madreEv) {
      const targetMadreStatus: 'pending' | 'won' | 'lost' =
        nextEval.status === 'won'
          ? 'won'
          : nextEval.status === 'lost'
          ? 'lost'
          : 'pending';

      if (madreEv.status !== targetMadreStatus) {
        const nextMadreEvents = [...madre.events];
        if (targetMadreStatus === 'pending') {
          nextMadreEvents[activeEventIndex] = {
            ...madreEv,
            status: 'pending',
            placedStake: undefined,
          };
        } else {
          const madreStake =
            madreProgression.evaluatedEvents[activeEventIndex]?.calculatedStake ||
            finalFiglio.config.initialBankroll;
          nextMadreEvents[activeEventIndex] = {
            ...madreEv,
            status: targetMadreStatus,
            placedStake: madreEv.placedStake ?? madreStake,
          };
        }
        const updatedMadre: MultiMadreSession = { ...madre, events: nextMadreEvents };
        setMadre(updatedMadre);
        persistMadre(updatedMadre, true);
      }
    }
  };

  // Pick match from Partite popup into Figlio event
  const handleOpenFiglioMatchPicker = (evIndex: number) => {
    if (!activeFiglio || !activeFiglioProgression) return;
    if (activeFiglio.events[evIndex]?.status !== 'pending' || activeFiglioProgression.status !== 'in_progress') {
      return;
    }

    onOpenMatchPicker(activeFiglio.events, (picked) => {
      const { competition, country } = splitCompetitionAndCountry(picked.competition);
      const formattedDate = formatDateShort(picked.date) || '';
      const formattedTime =
        picked.time && picked.time !== '--:--' ? formatTimeShort(picked.time) : '';

      setFigliByIndex((prev) => {
        if (activeEventIndex === null) return prev;
        const eventoIdx = activeEventIndex + 1;
        const latestChild = prev[eventoIdx];
        if (!latestChild) return prev;
        const targetEv = latestChild.events[evIndex];
        if (!targetEv || targetEv.status !== 'pending') return prev;

        const nextEvents = [...latestChild.events];
        nextEvents[evIndex] = {
          ...targetEv,
          date: formattedDate || targetEv.date,
          time: formattedTime || targetEv.time,
          market: picked.market || targetEv.market,
          odds: picked.odds || targetEv.odds,
          match: picked.match || targetEv.match,
          competition,
          country,
        };
        const updatedChild: MultiFiglioSession = {
          ...latestChild,
          events: nextEvents,
        };
        persistFiglio(updatedChild, true);
        return { ...prev, [eventoIdx]: updatedChild };
      });
    });
  };

  return (
    <main className="flex-1 max-w-7xl mx-auto w-full p-3 sm:p-5 lg:p-6 space-y-4">
      {syncError && (
        <div className="p-3 rounded-lg bg-rose-950/50 border border-rose-800/60 text-rose-200 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span className="truncate">{syncError}</span>
          </div>
          <button
            type="button"
            onClick={() => setSyncError('')}
            className="text-rose-300 hover:text-white p-0.5 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {loadingInitial ? (
        <div className="bg-slate-900 border border-slate-800 rounded-xl py-16 text-center space-y-3">
          <Loader2 className="w-8 h-8 text-orange-400 animate-spin mx-auto" />
          <p className="text-xs text-slate-400">Caricamento modalità Multi (Madre / Figli)…</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 portrait:grid-cols-1 gap-4 items-start">
          {/* ===================================================== */}
          {/* PANNELLO SINISTRA / SOPRA: MASANIELLO MADRE (arancio leggero) */}
          {/* ===================================================== */}
          <section className="rounded-xl border border-orange-500/35 bg-orange-950/25 p-4 sm:p-5 space-y-4 shadow-sm">
            {/* Header Madre */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-orange-500/20">
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-orange-500/20 border border-orange-400/40 text-orange-300 shrink-0">
                  <GitFork className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-300 border border-orange-500/30">
                      Madre
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(madre.code);
                        setCopiedCode(true);
                        setTimeout(() => setCopiedCode(false), 1500);
                      }}
                      className="font-mono text-[11px] text-orange-200 bg-slate-950/70 border border-orange-500/30 rounded px-1.5 py-0.5 flex items-center gap-1 cursor-pointer hover:bg-slate-900"
                      title="Copia codice Madre"
                    >
                      {madre.code}
                      {copiedCode ? (
                        <Check className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3 text-orange-300/70" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={handleOpenMadriList}
                  className="text-xs bg-slate-900/80 hover:bg-slate-800 text-orange-200 border border-orange-500/30 px-2.5 py-1.5 rounded-lg flex items-center gap-1 font-medium transition-colors cursor-pointer"
                  title="Elenco Masanielli Madre salvati"
                >
                  <FolderArchive className="w-3.5 h-3.5 text-orange-400" />
                  <span>Elenco</span>
                </button>

                <button
                  type="button"
                  onClick={handleCreateNewMadre}
                  className="text-xs bg-orange-600 hover:bg-orange-500 text-white px-2.5 py-1.5 rounded-lg flex items-center gap-1 font-semibold shadow-xs transition-colors cursor-pointer"
                  title="Crea un nuovo Masaniello Madre"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Nuova Madre</span>
                </button>

                {/* Pulsante per espandere / ritrarre il riquadro Madre */}
                <button
                  type="button"
                  onClick={() =>
                    setIsMadreCollapsed((prev) => {
                      const next = !prev;
                      try {
                        localStorage.setItem('masaniello_multi_madre_collapsed_v1', String(next));
                      } catch {
                        // ignore
                      }
                      return next;
                    })
                  }
                  className="inline-flex items-center gap-1 text-xs bg-slate-900/90 hover:bg-slate-800 text-orange-200 border border-orange-500/30 px-2.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer"
                  title={isMadreCollapsed ? 'Espandi riquadro Madre' : 'Ritrai riquadro Madre'}
                >
                  {isMadreCollapsed ? (
                    <>
                      <ChevronDown className="w-3.5 h-3.5" />
                      <span>Espandi</span>
                    </>
                  ) : (
                    <>
                      <ChevronUp className="w-3.5 h-3.5" />
                      <span>Ritrai</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Nome Madre + Metriche sintetiche sempre leggibili */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex-1 min-w-0">
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-orange-300/80 mb-1">
                  Nome Masaniello Madre
                </label>
                <input
                  type="text"
                  value={madre.title}
                  onChange={(e) => {
                    const next = { ...madre, title: e.target.value };
                    setMadre(next);
                    persistMadre(next);
                  }}
                  placeholder="Madre GG/MM/AAAA"
                  className="w-full bg-slate-950/70 border border-orange-500/30 focus:border-orange-400 rounded-lg px-2.5 py-1.5 text-sm font-semibold text-white focus:outline-none transition-colors"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 shrink-0">
                <div className="bg-slate-950/60 border border-orange-500/25 rounded-lg px-3 py-1.5">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    Capitale attuale
                  </div>
                  <div
                    className={`text-sm sm:text-base font-bold font-mono tabular-nums ${
                      madreProgression.currentProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    € {madreProgression.currentBankroll.toFixed(2)}
                  </div>
                </div>
                <div className="bg-slate-950/60 border border-orange-500/25 rounded-lg px-3 py-1.5">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    Profitto netto atteso
                  </div>
                  <div className="text-sm sm:text-base font-bold font-mono tabular-nums text-orange-300">
                    {madreProgression.potentialNetProfit >= 0 ? '+' : ''}€{' '}
                    {madreProgression.potentialNetProfit.toFixed(2)}
                  </div>
                </div>
              </div>
            </div>

            {!isMadreCollapsed && (
              <>
                {/* Parametri Madre */}
                <form
                  onSubmit={handleGenerateMadreEvents}
                  className="bg-slate-950/45 border border-orange-500/20 rounded-xl p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-orange-200">Parametri Madre</span>
                    {isMadreStarted && (
                      <span className="text-[10px] font-semibold text-amber-300 bg-amber-950/70 border border-amber-600/50 px-2 py-0.5 rounded flex items-center gap-1">
                        <Lock className="w-3 h-3 text-amber-400" />
                        Parametri bloccati
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">Cassa (€)</label>
                      <FreeNumericInput
                        min={1}
                        allowDecimal
                        disabled={isMadreStarted}
                        value={madre.config.initialBankroll}
                        onCommit={(val) => updateMadreConfig({ initialBankroll: val })}
                        className="w-full bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-orange-400 disabled:opacity-50 disabled:cursor-not-allowed"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">Eventi (N)</label>
                      <FreeNumericInput
                        min={2}
                        max={50}
                        allowDecimal={false}
                        disabled={isMadreStarted}
                        value={madre.config.totalEvents}
                        onCommit={(val) => updateMadreConfig({ totalEvents: val })}
                        className="w-full bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-orange-400 disabled:opacity-50 disabled:cursor-not-allowed"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">Attesi (K)</label>
                      <FreeNumericInput
                        min={1}
                        max={Math.max(1, madre.config.totalEvents - 1)}
                        allowDecimal={false}
                        disabled={isMadreStarted}
                        value={madre.config.expectedWins}
                        onCommit={(val) => updateMadreConfig({ expectedWins: val })}
                        className="w-full bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-orange-400 disabled:opacity-50 disabled:cursor-not-allowed"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">Quota Media</label>
                      <FreeNumericInput
                        min={1.01}
                        max={20}
                        allowDecimal
                        decimals={2}
                        disabled={isMadreStarted}
                        value={madre.config.averageOdds}
                        onCommit={(val) => updateMadreConfig({ averageOdds: val })}
                        className="w-full bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-orange-400 disabled:opacity-50 disabled:cursor-not-allowed"
                        required
                      />
                    </div>
                    <div className="col-span-2 sm:col-span-1 flex items-end">
                      <button
                        type="submit"
                        disabled={isMadreStarted}
                        className="w-full bg-orange-600 hover:bg-orange-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold px-2.5 py-1.5 rounded text-xs flex items-center justify-center gap-1 transition-colors cursor-pointer"
                      >
                        <Play className="w-3 h-3 fill-white" />
                        <span>Genera</span>
                      </button>
                    </div>
                  </div>
                </form>

                {/* Tabella progressione Madre (2 righe per ciascun evento) */}
                <div className="rounded-xl border border-orange-500/25 bg-slate-950/50 divide-y divide-slate-800/80 overflow-hidden">
                  {madreProgression.evaluatedEvents.map((ev, index) => {
                    const eventoIdx = index + 1;
                    const linkedFiglio = figliByIndex[eventoIdx];
                    const linkedFiglioEval = linkedFiglio
                      ? evaluateFiglioProgression(linkedFiglio, calculateStake, calculatePotentialPayout)
                      : null;
                    const lockedByChild = isEventLockedByInProgressFiglio(eventoIdx);
                    const isClosed = ev.status === 'won' || ev.status === 'lost';
                    const isOpenRightNow = activeEventIndex === index;

                    const prevEv = index > 0 ? madreProgression.evaluatedEvents[index - 1] : null;
                    const isPrevFinished =
                      index === 0 || (prevEv ? prevEv.status === 'won' || prevEv.status === 'lost' : false);
                    const shouldShowStake =
                      isClosed ||
                      (index === 0 && madreProgression.status === 'in_progress') ||
                      (isPrevFinished && ev.isNextToPlay && madreProgression.status === 'in_progress') ||
                      Boolean(linkedFiglio);

                    return (
                      <div
                        key={ev.id}
                        className={`p-2.5 space-y-2 transition-colors ${
                          isOpenRightNow
                            ? 'bg-orange-500/15 ring-1 ring-inset ring-orange-400/50'
                            : ev.status === 'won'
                            ? 'bg-emerald-950/20'
                            : ev.status === 'lost'
                            ? 'bg-rose-950/20'
                            : ev.isNextToPlay
                            ? 'bg-orange-950/35'
                            : 'hover:bg-slate-900/50'
                        }`}
                      >
                        {/* Layout Desktop / Orizzontale (invariato) */}
                        <div className="hidden md:block portrait:hidden space-y-2">
                          {/* Riga 1 Madre: # | Data | Ora | Quota | Puntata | V / P / X */}
                          <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
                            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                              <span
                                className={`font-mono text-[11px] font-bold w-6 text-center shrink-0 ${
                                  ev.isNextToPlay ? 'text-orange-300' : 'text-slate-400'
                                }`}
                              >
                                #{ev.id}
                              </span>

                              {/* Data */}
                              <input
                                type="text"
                                disabled={isClosed || lockedByChild}
                                value={ev.date}
                                onChange={(e) => updateMadreEvent(index, { date: e.target.value })}
                                placeholder="GG/MM/AA"
                                className="w-16 bg-slate-950/80 border border-slate-800 rounded px-1 py-1 text-[11px] text-center font-mono text-white placeholder-slate-600 focus:outline-none focus:border-orange-400 disabled:opacity-50 disabled:cursor-not-allowed"
                                title="Data"
                              />

                              {/* Ora */}
                              <input
                                type="text"
                                disabled={isClosed || lockedByChild}
                                value={ev.time}
                                onChange={(e) => updateMadreEvent(index, { time: e.target.value })}
                                placeholder="OO:MM"
                                className="w-12 bg-slate-950/80 border border-slate-800 rounded px-1 py-1 text-[11px] text-center font-mono text-white placeholder-slate-600 focus:outline-none focus:border-orange-400 disabled:opacity-50 disabled:cursor-not-allowed"
                                title="Ora"
                              />

                              {/* Quota */}
                              <div className="flex items-center gap-0.5">
                                <span className="text-[10px] text-slate-500">Q:</span>
                                <FreeNumericInput
                                  min={1.01}
                                  allowDecimal
                                  decimals={2}
                                  disabled={isClosed || lockedByChild}
                                  value={ev.odds}
                                  onCommit={(val) => updateMadreEvent(index, { odds: val })}
                                  className="w-12 bg-slate-950/80 border border-slate-800 rounded px-1 py-1 text-[11px] text-center font-mono text-white focus:outline-none focus:border-orange-400 disabled:opacity-50 disabled:cursor-not-allowed"
                                  title="Quota evento Madre"
                                />
                              </div>
                            </div>

                            <div className="flex items-center gap-2 ml-auto shrink-0">
                              {/* Puntata */}
                              <div className="font-mono font-bold text-xs tabular-nums text-right min-w-[58px]">
                                {shouldShowStake && ev.calculatedStake > 0 ? (
                                  <span className={ev.isNextToPlay ? 'text-orange-300' : 'text-slate-100'}>
                                    € {ev.calculatedStake.toFixed(2)}
                                  </span>
                                ) : (
                                  <span className="text-slate-600">—</span>
                                )}
                              </div>

                              {/* Esito V / P / X */}
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={lockedByChild}
                                  onClick={() => setMadreEventStatus(index, 'won')}
                                  className={`w-6 h-6 rounded text-[11px] font-bold flex items-center justify-center transition-all ${
                                    lockedByChild
                                      ? 'opacity-40 cursor-not-allowed bg-slate-800 text-slate-500'
                                      : ev.status === 'won'
                                      ? 'bg-emerald-600 text-white ring-1 ring-emerald-400 cursor-pointer'
                                      : 'bg-slate-800 text-slate-400 hover:text-emerald-300 hover:bg-emerald-950/60 cursor-pointer'
                                  }`}
                                  title={
                                    lockedByChild
                                      ? 'Figlio in corso: esito gestito automaticamente dal Figlio'
                                      : 'Vinta (V)'
                                  }
                                >
                                  V
                                </button>
                                <button
                                  type="button"
                                  disabled={lockedByChild}
                                  onClick={() => setMadreEventStatus(index, 'lost')}
                                  className={`w-6 h-6 rounded text-[11px] font-bold flex items-center justify-center transition-all ${
                                    lockedByChild
                                      ? 'opacity-40 cursor-not-allowed bg-slate-800 text-slate-500'
                                      : ev.status === 'lost'
                                      ? 'bg-rose-600 text-white ring-1 ring-rose-400 cursor-pointer'
                                      : 'bg-slate-800 text-slate-400 hover:text-rose-300 hover:bg-rose-950/60 cursor-pointer'
                                  }`}
                                  title={
                                    lockedByChild
                                      ? 'Figlio in corso: esito gestito automaticamente dal Figlio'
                                      : 'Persa (P)'
                                  }
                                >
                                  P
                                </button>
                                <button
                                  type="button"
                                  disabled={lockedByChild}
                                  onClick={() => setMadreEventStatus(index, 'pending')}
                                  className={`w-6 h-6 rounded text-[11px] font-bold flex items-center justify-center transition-all ${
                                    lockedByChild
                                      ? 'opacity-40 cursor-not-allowed bg-slate-800 text-slate-500'
                                      : ev.status === 'pending'
                                      ? 'bg-slate-700 text-slate-300 cursor-pointer'
                                      : 'text-slate-500 hover:text-slate-200 hover:bg-slate-800 cursor-pointer'
                                  }`}
                                  title={
                                    lockedByChild
                                      ? 'Figlio in corso: reset gestito dal Figlio'
                                      : 'Reset (X)'
                                  }
                                >
                                  X
                                </button>
                              </div>
                            </div>
                          </div>

                          {/* Riga 2 Madre: Nome/Identificativo Masa Figlio + Tasto "Apri" */}
                          <div className="flex items-center justify-between gap-2 pl-7 text-xs">
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <span className="font-semibold text-slate-200 truncate">
                                {ev.figlioTitle || `Figlio #${eventoIdx}`}
                              </span>
                              <span className="font-mono text-[10px] text-slate-400 shrink-0">
                                ({ev.figlioCode || `${madre.code}-F${eventoIdx}`})
                              </span>
                              {linkedFiglioEval && (
                                <span
                                  className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded shrink-0 ${
                                    linkedFiglioEval.status === 'won'
                                      ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-700/60'
                                      : linkedFiglioEval.status === 'lost'
                                      ? 'bg-rose-950/80 text-rose-300 border border-rose-700/60'
                                      : lockedByChild
                                      ? 'bg-sky-950/80 text-sky-300 border border-sky-700/60'
                                      : 'bg-slate-800 text-slate-300 border border-slate-700'
                                  }`}
                                >
                                  {linkedFiglioEval.status === 'won'
                                    ? 'VINTO'
                                    : linkedFiglioEval.status === 'lost'
                                    ? 'PERSO'
                                    : lockedByChild
                                    ? 'In corso'
                                    : 'Aperto'}
                                </span>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => handleOpenFiglio(index)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer shrink-0 border ${
                                isOpenRightNow
                                  ? 'bg-sky-600 text-white border-sky-400 shadow-xs'
                                  : 'bg-sky-950/60 hover:bg-sky-800/70 text-sky-200 border-sky-500/40'
                              }`}
                              title={`Apri ${ev.figlioTitle || `Figlio #${eventoIdx}`}`}
                            >
                              <FolderOpen className="w-3.5 h-3.5" />
                              <span>Apri</span>
                            </button>
                          </div>
                        </div>

                        {/* Layout Verticale / Smartphone (2 righe compatte) */}
                        <div className="md:hidden portrait:block space-y-1.5">
                          {/* Riga 1: #N | Data | Ora | Q: Quota | Apri */}
                          <div className="flex items-center justify-between gap-1 flex-nowrap text-xs">
                            <div className="flex items-center gap-1 flex-nowrap min-w-0">
                              <span
                                className={`font-mono text-[11px] font-bold w-5 text-center shrink-0 ${
                                  ev.isNextToPlay ? 'text-orange-300' : 'text-slate-400'
                                }`}
                              >
                                #{ev.id}
                              </span>

                              <input
                                type="text"
                                disabled={isClosed || lockedByChild}
                                value={ev.date}
                                onChange={(e) => updateMadreEvent(index, { date: e.target.value })}
                                placeholder="GG/MM/AA"
                                className="w-[62px] shrink-0 bg-slate-950/80 border border-slate-800 rounded px-1 py-0.5 text-[11px] text-center font-mono text-white placeholder-slate-600 focus:outline-none focus:border-orange-400 disabled:opacity-50 disabled:cursor-not-allowed"
                                title="Data"
                              />

                              <input
                                type="text"
                                disabled={isClosed || lockedByChild}
                                value={ev.time}
                                onChange={(e) => updateMadreEvent(index, { time: e.target.value })}
                                placeholder="00:MM"
                                className="w-[40px] shrink-0 bg-slate-950/80 border border-slate-800 rounded px-1 py-0.5 text-[11px] text-center font-mono text-white placeholder-slate-600 focus:outline-none focus:border-orange-400 disabled:opacity-50 disabled:cursor-not-allowed"
                                title="Ora"
                              />

                              <div className="flex items-center gap-0.5 shrink-0">
                                <span className="text-[10px] text-slate-500">Q:</span>
                                <FreeNumericInput
                                  min={1.01}
                                  allowDecimal
                                  decimals={2}
                                  disabled={isClosed || lockedByChild}
                                  value={ev.odds}
                                  onCommit={(val) => updateMadreEvent(index, { odds: val })}
                                  className="w-[40px] bg-slate-950/80 border border-slate-800 rounded px-1 py-0.5 text-[11px] text-center font-mono text-white focus:outline-none focus:border-orange-400 disabled:opacity-50 disabled:cursor-not-allowed"
                                  title="Quota evento Madre"
                                />
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleOpenFiglio(index)}
                              className={`px-2 py-0.5 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer shrink-0 whitespace-nowrap border ${
                                isOpenRightNow
                                  ? 'bg-sky-600 text-white border-sky-400 shadow-xs'
                                  : 'bg-sky-950/60 hover:bg-sky-800/70 text-sky-200 border-sky-500/40'
                              }`}
                              title={`Apri ${ev.figlioTitle || `Figlio #${eventoIdx}`}`}
                            >
                              <FolderOpen className="w-3 h-3 shrink-0" />
                              <span>Apri</span>
                            </button>
                          </div>

                          {/* Riga 2: Figlio #N (codice) + badge | Importo | V P X */}
                          <div className="flex items-center justify-between gap-1.5 flex-nowrap text-xs">
                            <div className="flex items-center gap-1 min-w-0 flex-1 overflow-hidden">
                              <span className="font-semibold text-[11px] text-slate-200 truncate">
                                {ev.figlioTitle || `Figlio #${eventoIdx}`}
                              </span>
                              <span className="font-mono text-[10px] text-slate-400 whitespace-nowrap shrink-0">
                                ({ev.figlioCode || `${madre.code}-F${eventoIdx}`})
                              </span>
                              {linkedFiglioEval && (
                                <span
                                  className={`text-[9px] font-bold uppercase px-1 py-0.5 rounded whitespace-nowrap shrink-0 ${
                                    linkedFiglioEval.status === 'won'
                                      ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-700/60'
                                      : linkedFiglioEval.status === 'lost'
                                      ? 'bg-rose-950/80 text-rose-300 border border-rose-700/60'
                                      : lockedByChild
                                      ? 'bg-sky-950/80 text-sky-300 border border-sky-700/60'
                                      : 'bg-slate-800 text-slate-300 border border-slate-700'
                                  }`}
                                >
                                  {linkedFiglioEval.status === 'won'
                                    ? 'VINTO'
                                    : linkedFiglioEval.status === 'lost'
                                    ? 'PERSO'
                                    : lockedByChild
                                    ? 'In corso'
                                    : 'Aperto'}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <div className="font-mono font-bold text-[11px] tabular-nums whitespace-nowrap text-right">
                                {shouldShowStake && ev.calculatedStake > 0 ? (
                                  <span className={ev.isNextToPlay ? 'text-orange-300' : 'text-slate-100'}>
                                    € {ev.calculatedStake.toFixed(2)}
                                  </span>
                                ) : (
                                  <span className="text-slate-600">—</span>
                                )}
                              </div>

                              <div className="flex items-center gap-0.5 shrink-0 whitespace-nowrap">
                                <button
                                  type="button"
                                  disabled={lockedByChild}
                                  onClick={() => setMadreEventStatus(index, 'won')}
                                  className={`w-5 h-5 rounded text-[10px] font-bold flex items-center justify-center transition-all ${
                                    lockedByChild
                                      ? 'opacity-40 cursor-not-allowed bg-slate-800 text-slate-500'
                                      : ev.status === 'won'
                                      ? 'bg-emerald-600 text-white ring-1 ring-emerald-400 cursor-pointer'
                                      : 'bg-slate-800 text-slate-400 hover:text-emerald-300 hover:bg-emerald-950/60 cursor-pointer'
                                  }`}
                                  title={
                                    lockedByChild
                                      ? 'Figlio in corso: esito gestito automaticamente dal Figlio'
                                      : 'Vinta (V)'
                                  }
                                >
                                  V
                                </button>
                                <button
                                  type="button"
                                  disabled={lockedByChild}
                                  onClick={() => setMadreEventStatus(index, 'lost')}
                                  className={`w-5 h-5 rounded text-[10px] font-bold flex items-center justify-center transition-all ${
                                    lockedByChild
                                      ? 'opacity-40 cursor-not-allowed bg-slate-800 text-slate-500'
                                      : ev.status === 'lost'
                                      ? 'bg-rose-600 text-white ring-1 ring-rose-400 cursor-pointer'
                                      : 'bg-slate-800 text-slate-400 hover:text-rose-300 hover:bg-rose-950/60 cursor-pointer'
                                  }`}
                                  title={
                                    lockedByChild
                                      ? 'Figlio in corso: esito gestito automaticamente dal Figlio'
                                      : 'Persa (P)'
                                  }
                                >
                                  P
                                </button>
                                <button
                                  type="button"
                                  disabled={lockedByChild}
                                  onClick={() => setMadreEventStatus(index, 'pending')}
                                  className={`w-5 h-5 rounded text-[10px] font-bold flex items-center justify-center transition-all ${
                                    lockedByChild
                                      ? 'opacity-40 cursor-not-allowed bg-slate-800 text-slate-500'
                                      : ev.status === 'pending'
                                      ? 'bg-slate-700 text-slate-300 cursor-pointer'
                                      : 'text-slate-500 hover:text-slate-200 hover:bg-slate-800 cursor-pointer'
                                  }`}
                                  title={
                                    lockedByChild
                                      ? 'Figlio in corso: reset gestito dal Figlio'
                                      : 'Reset (X)'
                                  }
                                >
                                  X
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {madreProgression.status !== 'in_progress' && (
                  <div
                    className={`rounded-xl p-3 text-center font-bold text-sm uppercase tracking-wider border ${
                      madreProgression.status === 'won'
                        ? 'bg-emerald-950/60 border-emerald-500/60 text-emerald-300'
                        : 'bg-rose-950/60 border-rose-500/60 text-rose-300'
                    }`}
                  >
                    {madreProgression.status === 'won'
                      ? `Madre Vinta • Cassa Finale: € ${madreProgression.currentBankroll.toFixed(2)}`
                      : `Madre Persa • Cassa Residua: € ${madreProgression.currentBankroll.toFixed(2)}`}
                  </div>
                )}
              </>
            )}
          </section>

          {/* ===================================================== */}
          {/* PANNELLO DESTRA / SOTTO: MASANIELLO FIGLIO (azzurro leggero, poi verde VINTO / rosso PERSO) */}
          {/* ===================================================== */}
          <section
            className={`rounded-xl border p-4 sm:p-5 space-y-4 shadow-sm transition-colors ${
              !activeFiglio || !activeFiglioProgression
                ? 'border-sky-500/30 bg-sky-950/20'
                : activeFiglioProgression.status === 'won'
                ? 'border-emerald-500/60 bg-emerald-950/35'
                : activeFiglioProgression.status === 'lost'
                ? 'border-rose-500/60 bg-rose-950/35'
                : 'border-sky-500/35 bg-sky-950/25'
            }`}
          >
            {!activeFiglio || !activeFiglioProgression ? (
              <div className="py-16 text-center space-y-3">
                <div className="w-11 h-11 rounded-full bg-sky-500/15 border border-sky-400/30 text-sky-300 flex items-center justify-center mx-auto">
                  <FolderOpen className="w-5 h-5" />
                </div>
                <h3 className="text-sm font-semibold text-white">Nessun Masaniello Figlio aperto</h3>
                <p className="text-xs text-slate-400 max-w-sm mx-auto">
                  Clicca sul tasto <strong className="text-sky-300">"Apri"</strong> di una riga del Masaniello Madre per aprire o creare il Masaniello Figlio corrispondente.
                </p>
              </div>
            ) : (
              <>
                {/* Header Figlio */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-sky-500/20">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/30">
                      Figlio #{activeFiglio.eventoIndex}
                    </span>
                    <span className="font-mono text-[11px] text-sky-200 bg-slate-950/70 border border-sky-500/30 rounded px-1.5 py-0.5">
                      {activeFiglio.code}
                    </span>
                    {isActiveFiglioParamsLocked && (
                      <span className="text-[10px] font-semibold text-amber-300 bg-amber-950/70 border border-amber-600/50 px-1.5 py-0.5 rounded flex items-center gap-1">
                        <Lock className="w-3 h-3 text-amber-400" />
                        Bloccato
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setActiveEventIndex(null)}
                    className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800/70 transition-colors cursor-pointer"
                    title="Chiudi pannello Figlio"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Nome Figlio + Capitale attuale + Profitto netto atteso */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex-1 min-w-0">
                    <label className="block text-[10px] font-semibold uppercase tracking-wider text-sky-300/80 mb-1">
                      Nome Masaniello Figlio
                    </label>
                    <input
                      type="text"
                      value={activeFiglio.title}
                      onChange={(e) => {
                        if (activeEventIndex === null) return;
                        const eventoIdx = activeEventIndex + 1;
                        const updated: MultiFiglioSession = {
                          ...activeFiglio,
                          title: e.target.value,
                        };
                        setFigliByIndex((prev) => ({ ...prev, [eventoIdx]: updated }));
                        persistFiglio(updated);
                      }}
                      className="w-full bg-slate-950/70 border border-sky-500/30 focus:border-sky-400 rounded-lg px-2.5 py-1.5 text-sm font-semibold text-white focus:outline-none transition-colors"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2 shrink-0">
                    <div className="bg-slate-950/60 border border-sky-500/25 rounded-lg px-3 py-1.5">
                      <div className="text-[10px] uppercase tracking-wider text-slate-400">
                        Capitale attuale
                      </div>
                      <div
                        className={`text-sm sm:text-base font-bold font-mono tabular-nums ${
                          activeFiglioProgression.currentProfit >= 0
                            ? 'text-emerald-400'
                            : 'text-rose-400'
                        }`}
                      >
                        € {activeFiglioProgression.currentBankroll.toFixed(2)}
                      </div>
                    </div>
                    <div className="bg-slate-950/60 border border-sky-500/25 rounded-lg px-3 py-1.5">
                      <div className="text-[10px] uppercase tracking-wider text-slate-400">
                        Profitto netto atteso
                      </div>
                      <div className="text-sm sm:text-base font-bold font-mono tabular-nums text-sky-300">
                        {activeFiglioProgression.potentialNetProfit >= 0 ? '+' : ''}€{' '}
                        {activeFiglioProgression.potentialNetProfit.toFixed(2)}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Parametri Figlio */}
                <form
                  onSubmit={handleGenerateFiglioEvents}
                  className="bg-slate-950/45 border border-sky-500/20 rounded-xl p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-sky-200">
                      Parametri Figlio (Cassa da Puntata Madre #{activeFiglio.eventoIndex})
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">Cassa iniziale (€)</label>
                      <FreeNumericInput
                        min={1}
                        allowDecimal
                        decimals={2}
                        disabled={isActiveFiglioParamsLocked}
                        value={activeFiglio.config.initialBankroll}
                        onCommit={(val) => updateActiveFiglioConfig({ initialBankroll: val })}
                        className="w-full bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-sky-400 disabled:opacity-50 disabled:cursor-not-allowed"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">Eventi (N)</label>
                      <FreeNumericInput
                        min={2}
                        max={30}
                        allowDecimal={false}
                        disabled={isActiveFiglioParamsLocked}
                        value={activeFiglio.config.totalEvents}
                        onCommit={(val) => updateActiveFiglioConfig({ totalEvents: val })}
                        className="w-full bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-sky-400 disabled:opacity-50 disabled:cursor-not-allowed"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">Attesi (K)</label>
                      <FreeNumericInput
                        min={1}
                        max={Math.max(1, activeFiglio.config.totalEvents - 1)}
                        allowDecimal={false}
                        disabled={isActiveFiglioParamsLocked}
                        value={activeFiglio.config.expectedWins}
                        onCommit={(val) => updateActiveFiglioConfig({ expectedWins: val })}
                        className="w-full bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-sky-400 disabled:opacity-50 disabled:cursor-not-allowed"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">Quota Media</label>
                      <FreeNumericInput
                        min={1.01}
                        max={50}
                        allowDecimal
                        decimals={2}
                        disabled={isActiveFiglioParamsLocked}
                        value={activeFiglio.config.averageOdds}
                        onCommit={(val) => updateActiveFiglioConfig({ averageOdds: val })}
                        className="w-full bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-sky-400 disabled:opacity-50 disabled:cursor-not-allowed"
                        required
                      />
                    </div>
                    <div className="col-span-2 sm:col-span-1 flex items-end">
                      <button
                        type="submit"
                        disabled={isActiveFiglioParamsLocked}
                        className="w-full bg-sky-600 hover:bg-sky-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold px-2.5 py-1.5 rounded text-xs flex items-center justify-center gap-1 transition-colors cursor-pointer"
                      >
                        <Play className="w-3 h-3 fill-white" />
                        <span>Genera</span>
                      </button>
                    </div>
                  </div>
                </form>

                {/* Tabella progressione Figlio (2 righe per ciascun evento) */}
                <div className="rounded-xl border border-sky-500/25 bg-slate-950/50 divide-y divide-slate-800/80 overflow-hidden">
                  {activeFiglioProgression.evaluatedEvents.map((ev, evIndex) => {
                    const isWon = ev.status === 'won';
                    const isLost = ev.status === 'lost';
                    const isClosed = isWon || isLost;
                    const isChildClosed = activeFiglioProgression.status !== 'in_progress';
                    const isRowLocked = isClosed || isChildClosed;

                    const prevEv =
                      evIndex > 0 ? activeFiglioProgression.evaluatedEvents[evIndex - 1] : null;
                    const isPrevFinished =
                      evIndex === 0 || (prevEv ? prevEv.status === 'won' || prevEv.status === 'lost' : false);
                    const shouldShowStake =
                      isClosed ||
                      (evIndex === 0 && !isChildClosed) ||
                      (isPrevFinished && ev.isNextToPlay && !isChildClosed);

                    return (
                      <div
                        key={ev.id}
                        className={`p-2.5 space-y-2 transition-colors ${
                          ev.isNextToPlay
                            ? 'bg-sky-500/15 ring-1 ring-inset ring-sky-400/40'
                            : isWon
                            ? 'bg-emerald-950/25'
                            : isLost
                            ? 'bg-rose-950/25'
                            : 'hover:bg-slate-900/50'
                        }`}
                      >
                        {(() => {
                          const comp = (ev.competition || '').trim();
                          const ctry = (ev.country || '').trim();
                          const combinedCompetition =
                            comp && ctry
                              ? comp.includes(ctry)
                                ? comp
                                : `${comp} (${ctry})`
                              : comp || ctry;
                          const copyKey = `${activeFiglio.code}-${ev.id}`;
                          const isCopiedMatch = copiedFiglioMatchKey === copyKey;
                          const matchText = (ev.match || '').trim();
                          const hasMatchText = Boolean(matchText);
                          const sofascoreSearchUrl = hasMatchText
                            ? `https://www.google.com/search?q=${encodeURIComponent(`sofascore ${matchText}`)}`
                            : '';

                          return (
                            <>
                              {/* Layout Desktop / Orizzontale (invariato) */}
                              <div className="hidden md:block portrait:hidden space-y-2">
                                {/* Riga 1 Figlio: Data | Ora | Segno | Quota | Puntata | V / P / X */}
                                <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
                                  <div className="flex items-center gap-1 flex-wrap min-w-0">
                                    <span
                                      className={`font-mono text-[11px] font-bold w-5 text-center shrink-0 ${
                                        ev.isNextToPlay ? 'text-sky-300' : 'text-slate-400'
                                      }`}
                                    >
                                      #{ev.id}
                                    </span>

                                    {/* Data */}
                                    <input
                                      type="text"
                                      disabled={isRowLocked}
                                      value={ev.date}
                                      onChange={(e) =>
                                        updateActiveFiglioEvent(evIndex, { date: e.target.value })
                                      }
                                      placeholder="GG/MM/AA"
                                      className="w-15 bg-slate-950/80 border border-slate-800 rounded px-1 py-1 text-[11px] text-center font-mono text-white placeholder-slate-600 focus:outline-none focus:border-sky-400 disabled:opacity-50 disabled:cursor-not-allowed"
                                      title="Data"
                                    />

                                    {/* Ora */}
                                    <input
                                      type="text"
                                      disabled={isRowLocked}
                                      value={ev.time}
                                      onChange={(e) =>
                                        updateActiveFiglioEvent(evIndex, { time: e.target.value })
                                      }
                                      placeholder="OO:MM"
                                      className="w-11 bg-slate-950/80 border border-slate-800 rounded px-1 py-1 text-[11px] text-center font-mono text-white placeholder-slate-600 focus:outline-none focus:border-sky-400 disabled:opacity-50 disabled:cursor-not-allowed"
                                      title="Ora"
                                    />

                                    {/* Copia partita + ricerca Google Sofascore */}
                                    {hasMatchText ? (
                                      <a
                                        href={sofascoreSearchUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={() => {
                                          navigator.clipboard?.writeText(matchText);
                                        }}
                                        className="w-5 h-6 rounded bg-slate-800/90 hover:bg-sky-700/80 border border-slate-700 flex items-center justify-center shrink-0 text-sky-300 hover:text-white transition-colors cursor-pointer"
                                        title={`Copia e cerca su Sofascore: ${matchText}`}
                                        aria-label={`Copia e cerca su Sofascore: ${matchText}`}
                                      >
                                        <Search className="w-3 h-3" />
                                      </a>
                                    ) : (
                                      <span
                                        className="w-5 h-6 rounded bg-slate-900/60 border border-slate-800/80 flex items-center justify-center shrink-0 text-slate-600 opacity-40 cursor-not-allowed"
                                        title="Inserisci una partita per cercare su Sofascore"
                                        aria-disabled="true"
                                      >
                                        <Search className="w-3 h-3" />
                                      </span>
                                    )}

                                    {/* Segno */}
                                    <input
                                      type="text"
                                      disabled={isRowLocked}
                                      value={ev.market}
                                      onChange={(e) =>
                                        updateActiveFiglioEvent(evIndex, { market: e.target.value })
                                      }
                                      placeholder="Segno"
                                      className="w-13 bg-slate-950/80 border border-slate-800 rounded px-1 py-1 text-[11px] text-center font-mono text-white placeholder-slate-600 focus:outline-none focus:border-sky-400 disabled:opacity-50 disabled:cursor-not-allowed"
                                      title="Segno"
                                    />

                                    {/* Quota con tasti - e + */}
                                    <div className="flex items-center gap-0.5 shrink-0">
                                      <button
                                        type="button"
                                        disabled={isRowLocked}
                                        onClick={() => {
                                          const newOdds = Math.round((ev.odds - 0.01) * 100) / 100;
                                          updateActiveFiglioEvent(evIndex, {
                                            odds: Math.max(1.01, newOdds),
                                          });
                                        }}
                                        className="bg-blue-950 hover:bg-blue-900 border border-blue-800 active:scale-95 disabled:opacity-30 disabled:cursor-not-allowed text-white font-bold text-xs w-5 h-6 rounded flex items-center justify-center cursor-pointer transition-all shrink-0 select-none"
                                        title="Riduci quota di 0,01"
                                      >
                                        -
                                      </button>
                                      <FreeNumericInput
                                        min={1.01}
                                        allowDecimal
                                        decimals={2}
                                        disabled={isRowLocked}
                                        value={ev.odds}
                                        onCommit={(val) =>
                                          updateActiveFiglioEvent(evIndex, { odds: val })
                                        }
                                        className="w-11 bg-slate-950/80 border border-slate-800 rounded px-1 py-1 text-[11px] text-center font-mono text-white focus:outline-none focus:border-sky-400 disabled:opacity-50 disabled:cursor-not-allowed"
                                        title="Quota"
                                      />
                                      <button
                                        type="button"
                                        disabled={isRowLocked}
                                        onClick={() => {
                                          const newOdds = Math.round((ev.odds + 0.01) * 100) / 100;
                                          updateActiveFiglioEvent(evIndex, {
                                            odds: Math.max(1.01, newOdds),
                                          });
                                        }}
                                        className="bg-blue-950 hover:bg-blue-900 border border-blue-800 active:scale-95 disabled:opacity-30 disabled:cursor-not-allowed text-white font-bold text-xs w-5 h-6 rounded flex items-center justify-center cursor-pointer transition-all shrink-0 select-none"
                                        title="Aumenta quota di 0,01"
                                      >
                                        +
                                      </button>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2 ml-auto shrink-0">
                                    {/* Puntata */}
                                    <div className="font-mono font-bold text-xs tabular-nums text-right min-w-[54px]">
                                      {shouldShowStake && ev.calculatedStake > 0 ? (
                                        <span className={ev.isNextToPlay ? 'text-sky-300' : 'text-slate-100'}>
                                          € {ev.calculatedStake.toFixed(2)}
                                        </span>
                                      ) : (
                                        <span className="text-slate-600">—</span>
                                      )}
                                    </div>

                                    {/* V / P / X */}
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={isChildClosed}
                                        onClick={() => setActiveFiglioEventStatus(evIndex, 'won')}
                                        className={`w-6 h-6 rounded text-[11px] font-bold flex items-center justify-center transition-all ${
                                          isWon
                                            ? 'bg-emerald-600 text-white ring-1 ring-emerald-400 cursor-pointer'
                                            : isChildClosed
                                            ? 'bg-slate-800/50 text-slate-600 cursor-not-allowed'
                                            : 'bg-slate-800 text-slate-400 hover:text-emerald-300 hover:bg-emerald-950/60 cursor-pointer'
                                        }`}
                                        title="Vinta (V)"
                                      >
                                        V
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isChildClosed}
                                        onClick={() => setActiveFiglioEventStatus(evIndex, 'lost')}
                                        className={`w-6 h-6 rounded text-[11px] font-bold flex items-center justify-center transition-all ${
                                          isLost
                                            ? 'bg-rose-600 text-white ring-1 ring-rose-400 cursor-pointer'
                                            : isChildClosed
                                            ? 'bg-slate-800/50 text-slate-600 cursor-not-allowed'
                                            : 'bg-slate-800 text-slate-400 hover:text-rose-300 hover:bg-rose-950/60 cursor-pointer'
                                        }`}
                                        title="Persa (P)"
                                      >
                                        P
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setActiveFiglioEventStatus(evIndex, 'pending')}
                                        className={`w-6 h-6 rounded text-[11px] font-bold flex items-center justify-center transition-all cursor-pointer ${
                                          ev.status === 'pending'
                                            ? 'bg-slate-700 text-slate-300'
                                            : 'text-slate-400 hover:text-white hover:bg-slate-800'
                                        }`}
                                        title="Reset (X)"
                                      >
                                        X
                                      </button>
                                    </div>
                                  </div>
                                </div>

                                {/* Riga 2 Figlio: [+] | Partita | Campionato (Nazione) non modificabile */}
                                <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 pl-6 text-xs">
                                  <button
                                    type="button"
                                    disabled={isRowLocked}
                                    onClick={() => handleOpenFiglioMatchPicker(evIndex)}
                                    className={`w-6 h-6 rounded flex items-center justify-center shrink-0 shadow-xs transition-all ${
                                      isRowLocked
                                        ? 'bg-slate-800 text-slate-600 border border-slate-700/60 cursor-not-allowed opacity-40'
                                        : 'bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white cursor-pointer'
                                    }`}
                                    title="Pesca partita dall'elenco Partite"
                                  >
                                    <Plus className="w-3.5 h-3.5 stroke-[3]" />
                                  </button>

                                  <input
                                    type="text"
                                    disabled={isRowLocked}
                                    value={ev.match}
                                    onChange={(e) =>
                                      updateActiveFiglioEvent(evIndex, { match: e.target.value })
                                    }
                                    placeholder="Partita"
                                    className="flex-[2] min-w-[120px] bg-slate-950/80 border border-slate-800 rounded px-2 py-1 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-sky-400 disabled:opacity-50 disabled:cursor-not-allowed"
                                  />

                                  <input
                                    type="text"
                                    readOnly
                                    tabIndex={-1}
                                    value={combinedCompetition}
                                    placeholder="Campionato (Nazione)"
                                    title={
                                      combinedCompetition ||
                                      'Campionato (Nazione) — non modificabile manualmente'
                                    }
                                    className="flex-1 min-w-[130px] bg-slate-900/60 border border-slate-800/80 rounded px-2 py-1 text-[11px] text-slate-300 placeholder-slate-600 cursor-default select-none focus:outline-none truncate"
                                  />
                                </div>
                              </div>

                              {/* Layout Verticale / Smartphone (3 righe) */}
                              <div className="md:hidden portrait:block space-y-1.5">
                                {/* Riga 1 Figlio: #N | Data (8 char visibile) | Ora | Cerca | Segno | - Quota + */}
                                <div className="flex items-center justify-between gap-0.5 flex-nowrap text-xs">
                                  <span
                                    className={`font-mono text-[11px] font-bold w-5 text-center shrink-0 ${
                                      ev.isNextToPlay ? 'text-sky-300' : 'text-slate-400'
                                    }`}
                                  >
                                    #{ev.id}
                                  </span>

                                  <input
                                    type="text"
                                    disabled={isRowLocked}
                                    value={ev.date}
                                    onChange={(e) =>
                                      updateActiveFiglioEvent(evIndex, { date: e.target.value })
                                    }
                                    placeholder="GG/MM/AA"
                                    className="min-w-[64px] w-[64px] shrink-0 bg-slate-950/80 border border-slate-800 rounded px-0.5 py-1 text-[11px] text-center font-mono text-white placeholder-slate-600 focus:outline-none focus:border-sky-400 disabled:opacity-50 disabled:cursor-not-allowed"
                                    title="Data"
                                  />

                                  <input
                                    type="text"
                                    disabled={isRowLocked}
                                    value={ev.time}
                                    onChange={(e) =>
                                      updateActiveFiglioEvent(evIndex, { time: e.target.value })
                                    }
                                    placeholder="00:MM"
                                    className="w-[40px] shrink-0 bg-slate-950/80 border border-slate-800 rounded px-0.5 py-1 text-[11px] text-center font-mono text-white placeholder-slate-600 focus:outline-none focus:border-sky-400 disabled:opacity-50 disabled:cursor-not-allowed"
                                    title="Ora"
                                  />

                                  {hasMatchText ? (
                                    <a
                                      href={sofascoreSearchUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={() => {
                                        navigator.clipboard?.writeText(matchText);
                                      }}
                                      className="w-5 h-6 rounded bg-slate-800/90 hover:bg-sky-700/80 border border-slate-700 flex items-center justify-center shrink-0 text-sky-300 hover:text-white transition-colors cursor-pointer"
                                      title={`Copia e cerca su Sofascore: ${matchText}`}
                                      aria-label={`Copia e cerca su Sofascore: ${matchText}`}
                                    >
                                      <Search className="w-3 h-3" />
                                    </a>
                                  ) : (
                                    <span
                                      className="w-5 h-6 rounded bg-slate-900/60 border border-slate-800/80 flex items-center justify-center shrink-0 text-slate-600 opacity-40 cursor-not-allowed"
                                      title="Inserisci una partita per cercare su Sofascore"
                                      aria-disabled="true"
                                    >
                                      <Search className="w-3 h-3" />
                                    </span>
                                  )}

                                  <input
                                    type="text"
                                    disabled={isRowLocked}
                                    value={ev.market}
                                    onChange={(e) =>
                                      updateActiveFiglioEvent(evIndex, { market: e.target.value })
                                    }
                                    placeholder="Segno"
                                    className="w-[38px] shrink-0 bg-slate-950/80 border border-slate-800 rounded px-0.5 py-1 text-[11px] text-center font-mono text-white placeholder-slate-600 focus:outline-none focus:border-sky-400 disabled:opacity-50 disabled:cursor-not-allowed"
                                    title="Segno"
                                  />

                                  <div className="flex items-center gap-0.5 shrink-0 ml-auto">
                                    <button
                                      type="button"
                                      disabled={isRowLocked}
                                      onClick={() => {
                                        const newOdds = Math.round((ev.odds - 0.01) * 100) / 100;
                                        updateActiveFiglioEvent(evIndex, {
                                          odds: Math.max(1.01, newOdds),
                                        });
                                      }}
                                      className="bg-blue-950 hover:bg-blue-900 border border-blue-800 active:scale-95 disabled:opacity-30 disabled:cursor-not-allowed text-white font-bold text-xs w-5 h-6 rounded flex items-center justify-center cursor-pointer transition-all shrink-0 select-none"
                                      title="Riduci quota di 0,01"
                                    >
                                      -
                                    </button>
                                    <FreeNumericInput
                                      min={1.01}
                                      allowDecimal
                                      decimals={2}
                                      disabled={isRowLocked}
                                      value={ev.odds}
                                      onCommit={(val) =>
                                        updateActiveFiglioEvent(evIndex, { odds: val })
                                      }
                                      className="w-[40px] bg-slate-950/80 border border-slate-800 rounded px-0.5 py-1 text-[11px] text-center font-mono text-white focus:outline-none focus:border-sky-400 disabled:opacity-50 disabled:cursor-not-allowed"
                                      title="Quota"
                                    />
                                    <button
                                      type="button"
                                      disabled={isRowLocked}
                                      onClick={() => {
                                        const newOdds = Math.round((ev.odds + 0.01) * 100) / 100;
                                        updateActiveFiglioEvent(evIndex, {
                                          odds: Math.max(1.01, newOdds),
                                        });
                                      }}
                                      className="bg-blue-950 hover:bg-blue-900 border border-blue-800 active:scale-95 disabled:opacity-30 disabled:cursor-not-allowed text-white font-bold text-xs w-5 h-6 rounded flex items-center justify-center cursor-pointer transition-all shrink-0 select-none"
                                      title="Aumenta quota di 0,01"
                                    >
                                      +
                                    </button>
                                  </div>
                                </div>

                                {/* Riga 2 Figlio: [+] | Partita | [Copia] | Importo */}
                                <div className="flex items-center gap-1.5 flex-nowrap text-xs">
                                  <button
                                    type="button"
                                    disabled={isRowLocked}
                                    onClick={() => handleOpenFiglioMatchPicker(evIndex)}
                                    className={`w-6 h-6 rounded flex items-center justify-center shrink-0 shadow-xs transition-all ${
                                      isRowLocked
                                        ? 'bg-slate-800 text-slate-600 border border-slate-700/60 cursor-not-allowed opacity-40'
                                        : 'bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white cursor-pointer'
                                    }`}
                                    title="Pesca partita dall'elenco Partite"
                                  >
                                    <Plus className="w-3.5 h-3.5 stroke-[3]" />
                                  </button>

                                  <input
                                    type="text"
                                    disabled={isRowLocked}
                                    value={ev.match}
                                    onChange={(e) =>
                                      updateActiveFiglioEvent(evIndex, { match: e.target.value })
                                    }
                                    placeholder="Partita"
                                    className="flex-1 min-w-0 bg-slate-950/80 border border-slate-800 rounded px-2 py-1 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-sky-400 disabled:opacity-50 disabled:cursor-not-allowed"
                                  />

                                  <button
                                    type="button"
                                    disabled={!hasMatchText}
                                    onClick={() => {
                                      const matchText = (ev.match || '').trim();
                                      if (!matchText) return;
                                      navigator.clipboard?.writeText(matchText);
                                      setCopiedFiglioMatchKey(copyKey);
                                      setTimeout(() => {
                                        setCopiedFiglioMatchKey((curr) =>
                                          curr === copyKey ? null : curr
                                        );
                                      }, 1500);
                                    }}
                                    className="w-6 h-6 rounded bg-slate-800/90 hover:bg-slate-700 border border-slate-700 flex items-center justify-center shrink-0 text-slate-300 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
                                    title={
                                      hasMatchText
                                        ? `Copia squadre (${ev.match.trim()})`
                                        : 'Nessuna partita da copiare'
                                    }
                                  >
                                    {isCopiedMatch ? (
                                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                  </button>

                                  <div className="font-mono font-bold text-xs tabular-nums whitespace-nowrap text-right shrink-0">
                                    {shouldShowStake && ev.calculatedStake > 0 ? (
                                      <span className={ev.isNextToPlay ? 'text-sky-300' : 'text-slate-100'}>
                                        € {ev.calculatedStake.toFixed(2)}
                                      </span>
                                    ) : (
                                      <span className="text-slate-600">—</span>
                                    )}
                                  </div>
                                </div>

                                {/* Riga 3 Figlio: Testo corsivo Campionato (Nazione) | V P X */}
                                <div className="flex items-center justify-between gap-2 flex-nowrap text-xs">
                                  <span
                                    className="italic text-[11px] text-slate-400 truncate flex-1 min-w-0 pl-1"
                                    title={combinedCompetition || ''}
                                  >
                                    {combinedCompetition || '—'}
                                  </span>

                                  <div className="flex items-center gap-1 shrink-0 whitespace-nowrap">
                                    <button
                                      type="button"
                                      disabled={isChildClosed}
                                      onClick={() => setActiveFiglioEventStatus(evIndex, 'won')}
                                      className={`w-6 h-6 rounded text-[11px] font-bold flex items-center justify-center transition-all ${
                                        isWon
                                          ? 'bg-emerald-600 text-white ring-1 ring-emerald-400 cursor-pointer'
                                          : isChildClosed
                                          ? 'bg-slate-800/50 text-slate-600 cursor-not-allowed'
                                          : 'bg-slate-800 text-slate-400 hover:text-emerald-300 hover:bg-emerald-950/60 cursor-pointer'
                                      }`}
                                      title="Vinta (V)"
                                    >
                                      V
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isChildClosed}
                                      onClick={() => setActiveFiglioEventStatus(evIndex, 'lost')}
                                      className={`w-6 h-6 rounded text-[11px] font-bold flex items-center justify-center transition-all ${
                                        isLost
                                          ? 'bg-rose-600 text-white ring-1 ring-rose-400 cursor-pointer'
                                          : isChildClosed
                                          ? 'bg-slate-800/50 text-slate-600 cursor-not-allowed'
                                          : 'bg-slate-800 text-slate-400 hover:text-rose-300 hover:bg-rose-950/60 cursor-pointer'
                                      }`}
                                      title="Persa (P)"
                                    >
                                      P
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setActiveFiglioEventStatus(evIndex, 'pending')}
                                      className={`w-6 h-6 rounded text-[11px] font-bold flex items-center justify-center transition-all cursor-pointer ${
                                        ev.status === 'pending'
                                          ? 'bg-slate-700 text-slate-300'
                                          : 'text-slate-400 hover:text-white hover:bg-slate-800'
                                      }`}
                                      title="Reset (X)"
                                    >
                                      X
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </>
                          );
                        })()}
                      </div>
                    );
                  })}
                </div>

                {/* Banner stato finale Figlio in basso: VINTO (verde) / PERSO (rosso) */}
                {activeFiglioProgression.status === 'won' && (
                  <div className="rounded-xl bg-emerald-600/25 border-2 border-emerald-500 p-4 flex items-center justify-between gap-3 shadow-sm">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-full bg-emerald-500/25 text-emerald-300 flex items-center justify-center shrink-0">
                        <Trophy className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-lg font-extrabold tracking-wider text-emerald-300">
                          VINTO
                        </div>
                        <div className="text-xs text-emerald-200/80">
                          Figlio chiuso positivamente • Evento #{activeFiglio.eventoIndex} della Madre impostato su "V"
                        </div>
                      </div>
                    </div>
                    <div className="text-right font-mono">
                      <div className="text-[10px] uppercase text-emerald-300/80">Cassa Finale</div>
                      <div className="text-base font-bold text-white">
                        € {activeFiglioProgression.currentBankroll.toFixed(2)}
                      </div>
                    </div>
                  </div>
                )}

                {activeFiglioProgression.status === 'lost' && (
                  <div className="rounded-xl bg-rose-600/25 border-2 border-rose-500 p-4 flex items-center justify-between gap-3 shadow-sm">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-full bg-rose-500/25 text-rose-300 flex items-center justify-center shrink-0">
                        <XCircle className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-lg font-extrabold tracking-wider text-rose-300">
                          PERSO
                        </div>
                        <div className="text-xs text-rose-200/80">
                          Figlio chiuso con {activeFiglioProgression.losses} "P" • Evento #{activeFiglio.eventoIndex} della Madre impostato su "P"
                        </div>
                      </div>
                    </div>
                    <div className="text-right font-mono">
                      <div className="text-[10px] uppercase text-rose-300/80">Cassa Residua</div>
                      <div className="text-base font-bold text-white">
                        € {activeFiglioProgression.currentBankroll.toFixed(2)}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {/* Modale Elenco Madri salvate su public.masanielli_multi_madri */}
      {showMadriModal && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
          onClick={() => setShowMadriModal(false)}
        >
          <div
            className="bg-slate-900 border border-slate-700/80 rounded-2xl max-w-2xl w-full max-h-[85vh] flex flex-col shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 sm:p-5 border-b border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <FolderArchive className="w-5 h-5 text-orange-400" />
                <h3 className="text-sm sm:text-base font-bold text-white">
                  Elenco Masanielli Madre ({madriList.length})
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleOpenMadriList}
                  disabled={loadingMadriList}
                  className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingMadriList ? 'animate-spin text-orange-400' : ''}`} />
                  <span>Aggiorna</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowMadriModal(false)}
                  className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="px-4 sm:px-5 py-3 border-b border-slate-800 bg-slate-950/40">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2" />
                <input
                  type="text"
                  value={madriSearch}
                  onChange={(e) => setMadriSearch(e.target.value)}
                  placeholder="Cerca Madre per nome o codice..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-9 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-orange-500"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-2.5">
              {loadingMadriList ? (
                <div className="py-12 text-center space-y-2">
                  <Loader2 className="w-7 h-7 text-orange-400 animate-spin mx-auto" />
                  <p className="text-xs text-slate-400">Lettura da Supabase…</p>
                </div>
              ) : (
                madriList
                  .filter((item) => {
                    const q = madriSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      item.title.toLowerCase().includes(q) || item.code.toLowerCase().includes(q)
                    );
                  })
                  .map((item) => {
                    const isActive = item.code.toUpperCase() === madre.code.toUpperCase();
                    return (
                      <div
                        key={item.code}
                        onClick={() => handleSelectMadreFromList(item)}
                        className={`border rounded-xl p-3.5 transition-all cursor-pointer flex items-center justify-between gap-3 ${
                          isActive
                            ? 'bg-orange-950/35 border-orange-500/60'
                            : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-sm text-white truncate">
                              {item.title}
                            </span>
                            <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-orange-300">
                              {item.code}
                            </span>
                            {isActive && (
                              <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-400 border border-emerald-800/60">
                                Attiva
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-400 font-mono">
                            Cassa: €{item.config.initialBankroll} • Eventi: {item.config.expectedWins}/
                            {item.config.totalEvents} • Q.{item.config.averageOdds.toFixed(2)}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelectMadreFromList(item);
                          }}
                          className="text-xs bg-orange-600 hover:bg-orange-500 text-white font-medium px-3 py-1.5 rounded-lg flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <span>Apri</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
};
