import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Download,
  Eye,
  EyeOff,
  Filter,
  KeyRound,
  ListChecks,
  Loader2,
  Plus,
  Save,
  Sparkles,
  Trash2,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';
import {
  analyzeStep4Matches,
  cacheLocalPalinsestoConfig,
  createEmptyCampionatoRow,
  DEFAULT_BOOKMAKER,
  fetchPalinsestoFixtures,
  fetchQuotesForFilteredFixtures,
  filterFixturesByCampionati,
  formatTabella4ToTsv,
  formatYmdToItalian,
  getLocalCampionati,
  getLocalPalinsestoConfig,
  getTodayRomeYmd,
  getTomorrowRomeYmd,
  loadCampionatiAmmessi,
  loadPalinsestoConfig,
  parseCampionatiTsv,
  saveCampionatiAmmessi,
  savePalinsestoConfig,
  type CampionatoAmmesso,
  type PalinsestoAnalyzedRow,
  type PalinsestoConfig,
  type PalinsestoFixtureRow,
  type PalinsestoQuoteRow,
} from '../lib/palinsestoApi';

interface PalinsestoViewProps {
  onInsertMatchesTsv: (tsvText: string) => void;
}

export const PalinsestoView: React.FC<PalinsestoViewProps> = ({ onInsertMatchesTsv }) => {
  // Configurazione salvata su public.palinsesto_configurazione
  const [config, setConfig] = useState<PalinsestoConfig>(() => getLocalPalinsestoConfig());
  const [showApiKey, setShowApiKey] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [configFeedback, setConfigFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // Data selezionata (default: oggi + 1 giorno in Europe/Rome)
  const [selectedDate, setSelectedDate] = useState<string>(() => getTomorrowRomeYmd());
  const dateInputRef = useRef<HTMLInputElement | null>(null);

  // Campionati ammessi (public.palinsesto_campionati_ammessi)
  const [showCampionatiPanel, setShowCampionatiPanel] = useState(false);
  const [campionati, setCampionati] = useState<CampionatoAmmesso[]>(() => getLocalCampionati());
  const [pasteTsvText, setPasteTsvText] = useState('');
  const [savingCampionati, setSavingCampionati] = useState(false);
  const [campionatiFeedback, setCampionatiFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const tsvFileInputRef = useRef<HTMLInputElement | null>(null);

  // Tabelle sequenziali (1 -> 2 -> 3 -> 4)
  const [tabella1, setTabella1] = useState<PalinsestoFixtureRow[]>([]);
  const [tabella2, setTabella2] = useState<PalinsestoFixtureRow[]>([]);
  const [tabella3, setTabella3] = useState<PalinsestoQuoteRow[]>([]);
  const [tabella4, setTabella4] = useState<PalinsestoAnalyzedRow[]>([]);

  // Stati operativi & feedback
  const [step1Loading, setStep1Loading] = useState(false);
  const [step3Loading, setStep3Loading] = useState(false);
  const [step3Progress, setStep3Progress] = useState<string>('');
  const [step3Stats, setStep3Stats] = useState<{ preGame: number; discarded: number } | null>(null);
  const [pipelineError, setPipelineError] = useState<string>('');
  const [step2Info, setStep2Info] = useState<string>('');
  const [step4Info, setStep4Info] = useState<string>('');
  const [copiedInsertInfo, setCopiedInsertInfo] = useState(false);

  // Caricamento iniziale configurazione e campionati da Supabase
  useEffect(() => {
    let active = true;
    (async () => {
      const [cfgRes, campRes] = await Promise.all([
        loadPalinsestoConfig(),
        loadCampionatiAmmessi(),
      ]);
      if (!active) return;
      setConfig(cfgRes.config);
      setCampionati(campRes.rows);
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleConfigFieldChange = (field: keyof PalinsestoConfig, value: string) => {
    setConfig((prev) => {
      const next = { ...prev, [field]: value };
      cacheLocalPalinsestoConfig(next);
      return next;
    });
    setConfigFeedback(null);
  };

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    setConfigFeedback(null);
    const res = await savePalinsestoConfig(config);
    setSavingConfig(false);
    if (res.savedToDb) {
      setConfig((prev) => ({
        ...prev,
        oddspapiApiKey: prev.oddspapiApiKey.trim(),
        bookmakerPalinsesto: prev.bookmakerPalinsesto.trim() || DEFAULT_BOOKMAKER,
        bookmakerQuote: prev.bookmakerQuote.trim() || DEFAULT_BOOKMAKER,
      }));
      setConfigFeedback({ type: 'ok', msg: 'Configurazione salvata su Supabase.' });
    } else {
      setConfigFeedback({
        type: 'err',
        msg: res.error ? `Salvato in locale (DB: ${res.error})` : 'Salvato in locale.',
      });
    }
  };

  const openNativeDatePicker = () => {
    const input = dateInputRef.current as (HTMLInputElement & { showPicker?: () => void }) | null;
    if (!input) return;
    input.focus();
    if (typeof input.showPicker === 'function') {
      try {
        input.showPicker();
      } catch {
        // ignore if unsupported or blocked
      }
    }
  };

  // ==========================================
  // GESTIONE CAMPIONATI AMMESSI
  // ==========================================

  const handleUpdateCampionatoCell = (
    localId: string,
    field: keyof Omit<CampionatoAmmesso, 'localId'>,
    value: string
  ) => {
    setCampionati((prev) =>
      prev.map((row) => (row.localId === localId ? { ...row, [field]: value } : row))
    );
    setCampionatiFeedback(null);
  };

  const handleAddCampionatoRow = () => {
    setCampionati((prev) => [...prev, createEmptyCampionatoRow()]);
    setCampionatiFeedback(null);
  };

  const handleRemoveCampionatoRow = (localId: string) => {
    setCampionati((prev) => prev.filter((r) => r.localId !== localId));
    setCampionatiFeedback(null);
  };

  const handleApplyPastedTsv = (mode: 'replace' | 'append') => {
    const parsed = parseCampionatiTsv(pasteTsvText);
    if (parsed.length === 0) {
      setCampionatiFeedback({
        type: 'err',
        msg: 'Nessuna riga valida rilevata nel testo TSV incollato.',
      });
      return;
    }
    setCampionati((prev) => (mode === 'replace' ? parsed : [...prev, ...parsed]));
    setPasteTsvText('');
    setCampionatiFeedback({
      type: 'ok',
      msg: `${parsed.length} campionati importati dal testo TSV. Premi "Salva Campionati" per salvare su database.`,
    });
  };

  const handleFileImportTsv = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const parsed = parseCampionatiTsv(content);
      if (parsed.length === 0) {
        setCampionatiFeedback({
          type: 'err',
          msg: 'Il file selezionato non contiene righe TSV valide.',
        });
        return;
      }
      setCampionati(parsed);
      setCampionatiFeedback({
        type: 'ok',
        msg: `${parsed.length} campionati caricati dal file "${file.name}". Premi "Salva Campionati" per confermare su database.`,
      });
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleSaveCampionati = async () => {
    setSavingCampionati(true);
    setCampionatiFeedback(null);
    const res = await saveCampionatiAmmessi(campionati);
    setSavingCampionati(false);
    setCampionati(res.rows);
    if (res.savedToDb) {
      setCampionatiFeedback({
        type: 'ok',
        msg: `${res.rows.length} campionati salvati su Supabase.`,
      });
    } else {
      setCampionatiFeedback({
        type: 'err',
        msg: res.error
          ? `Salvati in locale (errore DB: ${res.error})`
          : 'Salvati solo in locale.',
      });
    }
  };

  // ==========================================
  // PIPELINE SEQUENZIALE 5 STEP
  // ==========================================

  // Step 1: Importa (Tabella 1)
  const handleStep1Importa = async () => {
    const trimmedDate = selectedDate.trim();
    const trimmedKey = config.oddspapiApiKey.trim();

    if (!trimmedDate) {
      setPipelineError('Seleziona una data valida prima di importare.');
      return;
    }
    if (!trimmedKey) {
      setPipelineError('Inserisci la API Key OddsPapi prima di procedere.');
      return;
    }

    setStep1Loading(true);
    setPipelineError('');
    setStep2Info('');
    setStep3Stats(null);
    setStep4Info('');
    setTabella2([]);
    setTabella3([]);
    setTabella4([]);

    try {
      const rows = await fetchPalinsestoFixtures({
        dateYmd: trimmedDate,
        apiKey: trimmedKey,
        bookmakerPalinsesto: config.bookmakerPalinsesto.trim() || DEFAULT_BOOKMAKER,
      });
      setTabella1(rows);
      if (rows.length === 0) {
        setPipelineError(
          `Nessuna partita trovata su OddsPapi per il ${formatYmdToItalian(trimmedDate)} (${config.bookmakerPalinsesto || DEFAULT_BOOKMAKER}).`
        );
      }
    } catch (err: any) {
      setTabella1([]);
      setPipelineError(err?.message || 'Errore durante il recupero del palinsesto da OddsPapi.');
    } finally {
      setStep1Loading(false);
    }
  };

  // Step 2: Filtra Campionati (Tabella 2)
  const handleStep2FiltraCampionati = () => {
    if (tabella1.length === 0) return;
    setPipelineError('');
    setStep3Stats(null);
    setStep4Info('');
    setTabella3([]);
    setTabella4([]);

    if (campionati.length === 0) {
      setTabella2([]);
      setStep2Info('Nessun campionato configurato nella tabella "Campionati". Aggiungine almeno uno prima di filtrare.');
      return;
    }

    const filtered = filterFixturesByCampionati(tabella1, campionati);
    setTabella2(filtered);
    setStep2Info(
      filtered.length === 0
        ? `0 partite corrispondono ai ${campionati.length} campionati ammessi.`
        : `${filtered.length} partite filtrate su ${tabella1.length} in base ai campionati ammessi.`
    );
  };

  // Step 3: Recupera Quote (Tabella 3)
  const handleStep3RecuperaQuote = async () => {
    if (tabella2.length === 0) return;
    const trimmedKey = config.oddspapiApiKey.trim();
    if (!trimmedKey) {
      setPipelineError('Inserisci la API Key OddsPapi per recuperare le quote.');
      return;
    }

    setStep3Loading(true);
    setPipelineError('');
    setStep3Progress('Verifica status Pre-Game e preparazione chiamate...');
    setStep3Stats(null);
    setStep4Info('');
    setTabella4([]);

    try {
      const result = await fetchQuotesForFilteredFixtures({
        fixtures: tabella2,
        apiKey: trimmedKey,
        bookmakerQuote: config.bookmakerQuote.trim() || DEFAULT_BOOKMAKER,
        onProgress: ({ label }) => {
          setStep3Progress(label);
        },
      });
      setTabella3(result.rows);
      setStep3Stats({ preGame: result.preGameCount, discarded: result.discardedCount });
      if (result.preGameCount === 0) {
        setPipelineError(
          `Nessuna partita con status Pre-Game / Upcoming trovata (scartate ${result.discardedCount} partite Live, Finished o non idonee).`
        );
      }
    } catch (err: any) {
      setPipelineError(err?.message || 'Errore durante il recupero delle quote 1X2.');
    } finally {
      setStep3Loading(false);
      setStep3Progress('');
    }
  };

  // Step 4: Analizza (Tabella 4)
  const handleStep4Analizza = () => {
    if (tabella3.length === 0) return;
    setPipelineError('');
    const analyzed = analyzeStep4Matches(tabella3);
    setTabella4(analyzed);
    setStep4Info(
      analyzed.length === 0
        ? 'Nessuna partita ha superato i criteri di analisi (quote 1X2 valide, prob_X > 25% e finestra 2 ore).'
        : `${analyzed.length} partite selezionate (prob_X > 25% con finestra temporale di 2 ore).`
    );
  };

  // Step 5: Inserisci le partite
  const handleStep5InserisciPartite = async () => {
    if (tabella4.length === 0) return;
    const tsv = formatTabella4ToTsv(tabella4);

    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(tsv);
      } else {
        const ta = document.createElement('textarea');
        ta.value = tsv;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedInsertInfo(true);
      setTimeout(() => setCopiedInsertInfo(false), 1800);
    } catch {
      // Anche se gli appunti falliscono, procedi con inserimento diretto in Mod.Elenco
    }

    onInsertMatchesTsv(tsv);
  };

  return (
    <main className="flex-1 max-w-7xl mx-auto w-full p-4 sm:p-6 lg:p-8 space-y-5">
      <section className="bg-slate-900 border border-slate-800 rounded-xl p-4 sm:p-6 space-y-5">
        {/* Intestazione principale Palinsesto + pulsante Campionati */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
          <div className="flex items-center gap-2.5">
            <Download className="w-5 h-5 text-amber-400" />
            <h2 className="text-base sm:text-lg font-semibold text-white">Palinsesto</h2>
          </div>

          <button
            type="button"
            onClick={() => setShowCampionatiPanel((prev) => !prev)}
            className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold flex items-center gap-2 border transition-colors cursor-pointer ${
              showCampionatiPanel
                ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
            }`}
          >
            <ListChecks className="w-4 h-4 text-amber-400" />
            <span>Campionati</span>
            <span className="px-1.5 py-0.5 rounded bg-slate-950/70 text-[11px] font-mono text-amber-300">
              {campionati.length}
            </span>
          </button>
        </div>

        {/* Barra Configurazione API Key & Bookmaker (Supabase: palinsesto_configurazione) */}
        <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-5 flex flex-col gap-1.5">
              <label htmlFor="palinsesto-api-key" className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                <span>API Key OddsPapi</span>
              </label>
              <div className="relative">
                <input
                  id="palinsesto-api-key"
                  type={showApiKey ? 'text' : 'password'}
                  value={config.oddspapiApiKey}
                  onChange={(e) => handleConfigFieldChange('oddspapiApiKey', e.target.value)}
                  placeholder="Inserisci la tua API Key OddsPapi..."
                  autoComplete="off"
                  className="w-full bg-slate-900 border border-slate-700 hover:border-slate-600 focus:border-blue-500 rounded-lg pl-3 pr-9 py-2 text-xs sm:text-sm text-white font-mono placeholder-slate-500 focus:outline-none transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey((v) => !v)}
                  title={showApiKey ? 'Nascondi API Key' : 'Mostra API Key'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="md:col-span-2 flex flex-col gap-1.5">
              <label htmlFor="bookmaker-palinsesto" className="text-xs font-medium text-slate-300">
                Bookmaker Palinsesto
              </label>
              <input
                id="bookmaker-palinsesto"
                type="text"
                value={config.bookmakerPalinsesto}
                onChange={(e) => handleConfigFieldChange('bookmakerPalinsesto', e.target.value)}
                placeholder="bet365.it"
                className="w-full bg-slate-900 border border-slate-700 hover:border-slate-600 focus:border-blue-500 rounded-lg px-3 py-2 text-xs sm:text-sm text-white font-mono placeholder-slate-500 focus:outline-none transition-colors"
              />
            </div>

            <div className="md:col-span-2 flex flex-col gap-1.5">
              <label htmlFor="bookmaker-quote" className="text-xs font-medium text-slate-300">
                Bookmaker Quote
              </label>
              <input
                id="bookmaker-quote"
                type="text"
                value={config.bookmakerQuote}
                onChange={(e) => handleConfigFieldChange('bookmakerQuote', e.target.value)}
                placeholder="bet365.it"
                className="w-full bg-slate-900 border border-slate-700 hover:border-slate-600 focus:border-blue-500 rounded-lg px-3 py-2 text-xs sm:text-sm text-white font-mono placeholder-slate-500 focus:outline-none transition-colors"
              />
            </div>

            <div className="md:col-span-3 flex items-end">
              <button
                type="button"
                onClick={handleSaveConfig}
                disabled={savingConfig}
                className="w-full bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-slate-100 font-medium px-3.5 py-2 rounded-lg text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {savingConfig ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4 text-blue-400" />}
                <span>Salva Config</span>
              </button>
            </div>
          </div>

          {configFeedback && (
            <div
              className={`text-xs flex items-center gap-1.5 ${
                configFeedback.type === 'ok' ? 'text-emerald-400' : 'text-amber-300'
              }`}
            >
              {configFeedback.type === 'ok' ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{configFeedback.msg}</span>
            </div>
          )}
        </div>

        {/* Pannello dedicato Campionati (toggle) */}
        {showCampionatiPanel && (
          <div className="bg-slate-950/80 border border-amber-500/40 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
              <div>
                <h3 className="text-sm sm:text-base font-semibold text-amber-300 flex items-center gap-2">
                  <ListChecks className="w-4 h-4" />
                  <span>Campionati Ammessi</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Configura gli ID torneo ammessi e gli eventuali override di Competizione e Nazione per il filtro Palinsesto.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCampionatiPanel(false)}
                className="text-slate-400 hover:text-white p-1 rounded cursor-pointer"
                title="Chiudi pannello Campionati"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Controlli rapidi: Aggiungi riga, Importa TSV/TXT, Salva */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleAddCampionatoRow}
                  className="bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Aggiungi riga</span>
                </button>

                <input
                  ref={tsvFileInputRef}
                  type="file"
                  accept=".tsv,.txt,text/tab-separated-values,text/plain"
                  onChange={handleFileImportTsv}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => tsvFileInputRef.current?.click()}
                  className="bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-blue-400" />
                  <span>Importa file TSV/TXT</span>
                </button>
              </div>

              <button
                type="button"
                onClick={handleSaveCampionati}
                disabled={savingCampionati}
                className="bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white px-4 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                {savingCampionati ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>Salva Campionati</span>
              </button>
            </div>

            {/* Area Incolla TSV */}
            <div className="bg-slate-900/70 border border-slate-800 rounded-lg p-3 space-y-2">
              <label className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
                <ClipboardPaste className="w-3.5 h-3.5 text-amber-400" />
                <span>Incolla TSV (6 colonne: Tournament ID, Competizione, Nazione, M/F, Età, Divisione/coppa)</span>
              </label>
              <textarea
                rows={3}
                value={pasteTsvText}
                onChange={(e) => setPasteTsvText(e.target.value)}
                placeholder={'Tournament ID\tCompetizione\tNazione\tM/F\tEtà\tDivisione/coppa\n17\tPremier League\tEngland\tM\tSenior\t1'}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2.5 text-xs font-mono text-slate-100 placeholder-slate-600 focus:outline-none focus:border-amber-500"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!pasteTsvText.trim()}
                  onClick={() => handleApplyPastedTsv('append')}
                  className="bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-slate-200 px-3 py-1.5 rounded text-xs font-medium cursor-pointer disabled:cursor-not-allowed"
                >
                  Aggiungi da TSV
                </button>
                <button
                  type="button"
                  disabled={!pasteTsvText.trim()}
                  onClick={() => handleApplyPastedTsv('replace')}
                  className="bg-blue-600/20 hover:bg-blue-600/30 disabled:opacity-40 border border-blue-500/40 text-blue-300 px-3 py-1.5 rounded text-xs font-medium cursor-pointer disabled:cursor-not-allowed"
                >
                  Sostituisci tabella da TSV
                </button>
              </div>
            </div>

            {campionatiFeedback && (
              <div
                className={`p-2.5 rounded-lg text-xs flex items-center gap-2 border ${
                  campionatiFeedback.type === 'ok'
                    ? 'bg-emerald-950/40 border-emerald-800/50 text-emerald-300'
                    : 'bg-rose-950/40 border-rose-800/50 text-rose-300'
                }`}
              >
                {campionatiFeedback.type === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{campionatiFeedback.msg}</span>
              </div>
            )}

            {/* Tabella editabile 6 colonne */}
            <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900/50 max-h-[380px] overflow-y-auto">
              <table className="w-full text-left text-xs border-collapse min-w-[740px]">
                <thead className="sticky top-0 z-10 bg-slate-950 border-b border-slate-800 text-slate-300">
                  <tr>
                    <th className="py-2.5 px-2.5">Tournament ID</th>
                    <th className="py-2.5 px-2.5">Competizione</th>
                    <th className="py-2.5 px-2.5">Nazione</th>
                    <th className="py-2.5 px-2.5 w-20">M/F</th>
                    <th className="py-2.5 px-2.5 w-24">Età</th>
                    <th className="py-2.5 px-2.5">Divisione/coppa</th>
                    <th className="py-2.5 px-2 w-10 text-center"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {campionati.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 px-4 text-center text-slate-500">
                        Nessun campionato presente. Aggiungi una riga manualmente, importa un file TSV/TXT o incolla il testo TSV qui sopra.
                      </td>
                    </tr>
                  ) : (
                    campionati.map((row) => (
                      <tr key={row.localId} className="hover:bg-slate-900/80">
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={row.tournamentId}
                            onChange={(e) => handleUpdateCampionatoCell(row.localId, 'tournamentId', e.target.value)}
                            placeholder="es. 17"
                            className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500 rounded px-2 py-1.5 text-xs font-mono text-white focus:outline-none"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={row.competizione}
                            onChange={(e) => handleUpdateCampionatoCell(row.localId, 'competizione', e.target.value)}
                            placeholder="Competizione"
                            className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500 rounded px-2 py-1.5 text-xs text-white focus:outline-none"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={row.nazione}
                            onChange={(e) => handleUpdateCampionatoCell(row.localId, 'nazione', e.target.value)}
                            placeholder="Nazione"
                            className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500 rounded px-2 py-1.5 text-xs text-white focus:outline-none"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={row.mf}
                            onChange={(e) => handleUpdateCampionatoCell(row.localId, 'mf', e.target.value)}
                            placeholder="M/F"
                            className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500 rounded px-2 py-1.5 text-xs text-white focus:outline-none"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={row.eta}
                            onChange={(e) => handleUpdateCampionatoCell(row.localId, 'eta', e.target.value)}
                            placeholder="Età"
                            className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500 rounded px-2 py-1.5 text-xs text-white focus:outline-none"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={row.divisioneCoppa}
                            onChange={(e) => handleUpdateCampionatoCell(row.localId, 'divisioneCoppa', e.target.value)}
                            placeholder="Divisione/coppa"
                            className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500 rounded px-2 py-1.5 text-xs text-white focus:outline-none"
                          />
                        </td>
                        <td className="p-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveCampionatoRow(row.localId)}
                            className="text-slate-500 hover:text-rose-400 p-1 cursor-pointer"
                            title="Rimuovi riga"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Selezione Data (GG/MM/AAAA + picker nativo) + Pulsanti Oggi / Domani */}
        <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="palinsesto-date-picker" className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-blue-400" />
                <span>Data ({formatYmdToItalian(selectedDate)})</span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  ref={dateInputRef}
                  id="palinsesto-date-picker"
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  onClick={openNativeDatePicker}
                  className="bg-slate-900 border border-slate-700 hover:border-slate-600 focus:border-blue-500 rounded-lg px-3 py-2 text-xs sm:text-sm text-white font-mono cursor-pointer focus:outline-none transition-colors"
                />
                <span
                  onClick={openNativeDatePicker}
                  className="px-2.5 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs sm:text-sm font-mono text-blue-300 cursor-pointer select-none"
                  title="Data selezionata (GG/MM/AAAA)"
                >
                  {formatYmdToItalian(selectedDate) || '--/--/----'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedDate(getTodayRomeYmd())}
                className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold border transition-colors cursor-pointer ${
                  selectedDate === getTodayRomeYmd()
                    ? 'bg-blue-600/20 border-blue-500 text-blue-300'
                    : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
                }`}
              >
                Oggi
              </button>
              <button
                type="button"
                onClick={() => setSelectedDate(getTomorrowRomeYmd())}
                className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold border transition-colors cursor-pointer ${
                  selectedDate === getTomorrowRomeYmd()
                    ? 'bg-blue-600/20 border-blue-500 text-blue-300'
                    : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
                }`}
              >
                Domani
              </button>
            </div>
          </div>

          {pipelineError && (
            <div className="p-3 rounded-lg bg-rose-950/50 border border-rose-800/60 text-rose-200 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{pipelineError}</span>
            </div>
          )}
        </div>

        {/* ============================================================ */}
        {/* STEP 1: IMPORTA -> TABELLA 1                                 */}
        {/* ============================================================ */}
        <div className="space-y-3 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleStep1Importa}
              disabled={step1Loading}
              className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold px-5 py-2 rounded-lg text-xs sm:text-sm flex items-center gap-2 shadow-sm transition-colors cursor-pointer"
            >
              {step1Loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Importazione...</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>Importa</span>
                </>
              )}
            </button>

            <span className="text-xs font-mono text-slate-400">
              Tabella 1 — Palinsesto grezzo: {tabella1.length} partite
            </span>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950/40 max-h-[340px] overflow-y-auto">
            <table className="w-full text-left text-xs border-collapse min-w-[920px]">
              <thead className="sticky top-0 z-10 bg-slate-950 border-b border-slate-800 text-slate-300">
                <tr>
                  <th className="py-2.5 px-2.5">Fixture ID</th>
                  <th className="py-2.5 px-2.5">Data</th>
                  <th className="py-2.5 px-2.5">Ora</th>
                  <th className="py-2.5 px-2.5">Squadra A</th>
                  <th className="py-2.5 px-2.5">Squadra B</th>
                  <th className="py-2.5 px-2.5">Competizione</th>
                  <th className="py-2.5 px-2.5">Nazione</th>
                  <th className="py-2.5 px-2.5">Tournament ID</th>
                  <th className="py-2.5 px-2.5">Status</th>
                  <th className="py-2.5 px-2.5 text-center">Has Odds</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {tabella1.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-8 px-4 text-center text-slate-500">
                      {step1Loading
                        ? 'Caricamento palinsesto da OddsPapi in corso...'
                        : 'Premi "Importa" per scaricare le partite del giorno selezionato.'}
                    </td>
                  </tr>
                ) : (
                  tabella1.map((row) => (
                    <tr key={row.fixtureId} className="hover:bg-slate-900/60">
                      <td className="py-2 px-2.5 font-mono text-slate-400 whitespace-nowrap">{row.fixtureId}</td>
                      <td className="py-2 px-2.5 font-mono text-slate-200 whitespace-nowrap">{row.data}</td>
                      <td className="py-2 px-2.5 font-mono text-slate-200 whitespace-nowrap">{row.ora}</td>
                      <td className="py-2 px-2.5 font-medium text-white">{row.squadraA}</td>
                      <td className="py-2 px-2.5 font-medium text-white">{row.squadraB}</td>
                      <td className="py-2 px-2.5 text-slate-300">{row.competizione || '--'}</td>
                      <td className="py-2 px-2.5 text-slate-300">{row.nazione || '--'}</td>
                      <td className="py-2 px-2.5 font-mono text-amber-300 whitespace-nowrap">{row.tournamentId || '--'}</td>
                      <td className="py-2 px-2.5 font-mono text-slate-300 whitespace-nowrap">{row.status}</td>
                      <td className="py-2 px-2.5 text-center font-mono text-emerald-400">
                        {row.hasOdds ? 'true' : 'false'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* ============================================================ */}
        {/* STEP 2: FILTRA CAMPIONATI (SOTTO TABELLA 1) -> TABELLA 2    */}
        {/* ============================================================ */}
        <div className="space-y-3 pt-2 border-t border-slate-800/70">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleStep2FiltraCampionati}
              disabled={tabella1.length === 0}
              className="bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-500 disabled:border disabled:border-slate-700 disabled:cursor-not-allowed text-white font-semibold px-4 py-2 rounded-lg text-xs sm:text-sm flex items-center gap-2 shadow-sm transition-colors cursor-pointer"
            >
              <Filter className="w-4 h-4" />
              <span>Filtra Campionati</span>
            </button>

            <span className="text-xs font-mono text-slate-400">
              Tabella 2 — Campionati ammessi: {tabella2.length} partite
            </span>
          </div>

          {step2Info && (
            <p className="text-xs text-slate-300">{step2Info}</p>
          )}

          {tabella2.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950/40 max-h-[320px] overflow-y-auto">
              <table className="w-full text-left text-xs border-collapse min-w-[840px]">
                <thead className="sticky top-0 z-10 bg-slate-950 border-b border-slate-800 text-slate-300">
                  <tr>
                    <th className="py-2.5 px-2.5">Fixture ID</th>
                    <th className="py-2.5 px-2.5">Data</th>
                    <th className="py-2.5 px-2.5">Ora</th>
                    <th className="py-2.5 px-2.5">Squadra A</th>
                    <th className="py-2.5 px-2.5">Squadra B</th>
                    <th className="py-2.5 px-2.5">Competizione</th>
                    <th className="py-2.5 px-2.5">Nazione</th>
                    <th className="py-2.5 px-2.5">Tournament ID</th>
                    <th className="py-2.5 px-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {tabella2.map((row) => (
                    <tr key={row.fixtureId} className="hover:bg-slate-900/60">
                      <td className="py-2 px-2.5 font-mono text-slate-400 whitespace-nowrap">{row.fixtureId}</td>
                      <td className="py-2 px-2.5 font-mono text-slate-200 whitespace-nowrap">{row.data}</td>
                      <td className="py-2 px-2.5 font-mono text-slate-200 whitespace-nowrap">{row.ora}</td>
                      <td className="py-2 px-2.5 font-medium text-white">{row.squadraA}</td>
                      <td className="py-2 px-2.5 font-medium text-white">{row.squadraB}</td>
                      <td className="py-2 px-2.5 text-amber-200">{row.competizione || '--'}</td>
                      <td className="py-2 px-2.5 text-slate-300">{row.nazione || '--'}</td>
                      <td className="py-2 px-2.5 font-mono text-amber-300 whitespace-nowrap">{row.tournamentId}</td>
                      <td className="py-2 px-2.5 font-mono text-slate-300 whitespace-nowrap">{row.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* ============================================================ */}
        {/* STEP 3: RECUPERA QUOTE (SOTTO TABELLA 2) -> TABELLA 3        */}
        {/* ============================================================ */}
        <div className="space-y-3 pt-2 border-t border-slate-800/70">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleStep3RecuperaQuote}
              disabled={tabella2.length === 0 || step3Loading}
              className="bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 disabled:text-slate-500 disabled:border disabled:border-slate-700 disabled:cursor-not-allowed text-white font-semibold px-4 py-2 rounded-lg text-xs sm:text-sm flex items-center gap-2 shadow-sm transition-colors cursor-pointer"
            >
              {step3Loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Recupero Quote...</span>
                </>
              ) : (
                <>
                  <TrendingUp className="w-4 h-4" />
                  <span>Recupera Quote</span>
                </>
              )}
            </button>

            <span className="text-xs font-mono text-slate-400">
              Tabella 3 — Quote 1X2 ({config.bookmakerQuote || DEFAULT_BOOKMAKER}): {tabella3.length} partite
            </span>
          </div>

          {step3Loading && step3Progress && (
            <div className="p-2.5 rounded-lg bg-indigo-950/40 border border-indigo-800/50 text-indigo-200 text-xs flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>{step3Progress}</span>
            </div>
          )}

          {step3Stats && (
            <p className="text-xs text-slate-300">
              Partite Pre-Game mantenute: <span className="font-mono text-emerald-400">{step3Stats.preGame}</span>
              {' • '}
              Scartate per status non Pre-Game: <span className="font-mono text-slate-400">{step3Stats.discarded}</span>
            </p>
          )}

          {tabella3.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950/40 max-h-[320px] overflow-y-auto">
              <table className="w-full text-left text-xs border-collapse min-w-[780px]">
                <thead className="sticky top-0 z-10 bg-slate-950 border-b border-slate-800 text-slate-300">
                  <tr>
                    <th className="py-2.5 px-2.5">Data</th>
                    <th className="py-2.5 px-2.5">Ora</th>
                    <th className="py-2.5 px-2.5">Partita</th>
                    <th className="py-2.5 px-2.5">Competizione (Nazione)</th>
                    <th className="py-2.5 px-2.5 text-right">1</th>
                    <th className="py-2.5 px-2.5 text-right">X</th>
                    <th className="py-2.5 px-2.5 text-right">2</th>
                    <th className="py-2.5 px-2.5">Tournament ID</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {tabella3.map((row) => (
                    <tr key={row.fixtureId} className="hover:bg-slate-900/60">
                      <td className="py-2 px-2.5 font-mono text-slate-200 whitespace-nowrap">{row.data}</td>
                      <td className="py-2 px-2.5 font-mono text-slate-200 whitespace-nowrap">{row.ora}</td>
                      <td className="py-2 px-2.5 font-medium text-white">{row.partita}</td>
                      <td className="py-2 px-2.5 text-slate-300">{row.competizioneNazioneDisplay || '--'}</td>
                      <td className={`py-2 px-2.5 text-right font-mono font-semibold ${row.quota1 === 'NN' ? 'text-rose-400' : 'text-slate-100'}`}>
                        {row.quota1}
                      </td>
                      <td className={`py-2 px-2.5 text-right font-mono font-bold ${row.quotaX === 'NN' ? 'text-rose-400' : 'text-amber-300'}`}>
                        {row.quotaX}
                      </td>
                      <td className={`py-2 px-2.5 text-right font-mono font-semibold ${row.quota2 === 'NN' ? 'text-rose-400' : 'text-slate-100'}`}>
                        {row.quota2}
                      </td>
                      <td className="py-2 px-2.5 font-mono text-slate-400 whitespace-nowrap">{row.tournamentId}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* ============================================================ */}
        {/* STEP 4: ANALIZZA (SOTTO TABELLA 3) -> TABELLA 4              */}
        {/* ============================================================ */}
        <div className="space-y-3 pt-2 border-t border-slate-800/70">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleStep4Analizza}
              disabled={tabella3.length === 0}
              className="bg-amber-600 hover:bg-amber-500 disabled:bg-slate-800 disabled:text-slate-500 disabled:border disabled:border-slate-700 disabled:cursor-not-allowed text-white font-semibold px-4 py-2 rounded-lg text-xs sm:text-sm flex items-center gap-2 shadow-sm transition-colors cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>Analizza</span>
            </button>

            <span className="text-xs font-mono text-slate-400">
              Tabella 4 — Selezione finale (X &gt; 25%, finestra 2h): {tabella4.length} partite
            </span>
          </div>

          {step4Info && <p className="text-xs text-slate-300">{step4Info}</p>}

          {tabella4.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950/40">
              <table className="w-full text-left text-xs sm:text-sm border-collapse min-w-[780px]">
                <thead>
                  <tr className="bg-slate-950/80 border-b border-slate-800 text-xs font-semibold tracking-wide text-slate-300">
                    <th className="py-2.5 px-3">Data</th>
                    <th className="py-2.5 px-3">Ora</th>
                    <th className="py-2.5 px-3">Segno</th>
                    <th className="py-2.5 px-3">Probabilità</th>
                    <th className="py-2.5 px-3">Partita</th>
                    <th className="py-2.5 px-3">Competizione</th>
                    <th className="py-2.5 px-3 text-right">Quota</th>
                    <th className="py-2.5 px-3 text-right">Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {tabella4.map((row) => (
                    <tr key={row.fixtureId} className="hover:bg-slate-900/60 transition-colors">
                      <td className="py-2.5 px-3 font-mono whitespace-nowrap text-xs text-slate-200">{row.data}</td>
                      <td className="py-2.5 px-3 font-mono whitespace-nowrap text-xs text-slate-200">{row.ora}</td>
                      <td className="py-2.5 px-3 font-mono whitespace-nowrap text-xs font-bold text-blue-300">{row.segno}</td>
                      <td className="py-2.5 px-3 font-mono whitespace-nowrap text-xs font-semibold text-emerald-400">{row.probabilita}</td>
                      <td className="py-2.5 px-3 font-medium text-xs sm:text-sm text-white">{row.partita}</td>
                      <td className="py-2.5 px-3 text-xs text-slate-300">{row.competizione || '--'}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-xs sm:text-sm text-amber-300">{row.quota}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-xs text-slate-200">{row.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* ============================================================ */}
        {/* STEP 5: INSERISCI LE PARTITE (SOTTO TABELLA 4)               */}
        {/* ============================================================ */}
        <div className="pt-2 border-t border-slate-800/70 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleStep5InserisciPartite}
            disabled={tabella4.length === 0}
            className="bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-500 disabled:border disabled:border-slate-700 disabled:cursor-not-allowed text-white font-semibold px-5 py-2.5 rounded-lg text-xs sm:text-sm flex items-center gap-2 shadow-sm transition-colors cursor-pointer"
          >
            {copiedInsertInfo ? <Check className="w-4 h-4 text-emerald-300" /> : <Plus className="w-4 h-4" />}
            <span>Inserisci le partite</span>
          </button>
        </div>
      </section>
    </main>
  );
};
