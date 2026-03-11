/**
 * App.tsx
 * TKD AI Coach Dashboard
 * 3-Tab interface: Live Coach, Player Analytics, Fight Analyzer
 */

import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import {
  Zap, RotateCcw, ChevronUp, Brain, Camera, CameraOff,
  Loader2, AlertCircle, ShieldCheck, Mic, MicOff, UserPlus, Users,
  BarChart2, Swords, AlertOctagon, Timer, MessageSquare, Flame
} from 'lucide-react';

import { PoseTracker } from './components/PoseTracker';
import { PlayerProfileCard } from './components/PlayerProfileCard';
import { ComparisonDashboard } from './components/ComparisonDashboard';
import { FightTracker } from './components/FightTracker';

import type { TKDMetrics } from './utils/tkd-math';
import { getGrandmastersVerdict, getComparativeAnalysis, getCornerAdvice } from './utils/CoachBrain';
import { createVoiceController } from './utils/voice';
import type { VoiceController } from './utils/voice';
import type { PlayerStats } from './types';
import { loadPlayers, savePlayers, createEmptyPlayer, deletePlayer } from './utils/storage';
import type { FightState, FightMetrics } from './utils/FightEngine';

type AIStatus = 'idle' | 'thinking' | 'ready' | 'error';
type Tab = 'live' | 'analytics' | 'fight';

// ─── Metric Card Component (Live Mode) ────────────────────────────────────
interface MetricCardProps { icon: React.ReactNode; label: string; value: string; unit?: string; subLabel: string; color: 'red' | 'blue' | 'gold' | 'emerald'; score: number; }
const colorMap = {
  red:     { bar: 'bg-red-500',    text: 'text-red-400',     border: 'border-red-500/30',     glow: 'shadow-red-500/20' },
  blue:    { bar: 'bg-blue-500',   text: 'text-blue-400',    border: 'border-blue-500/30',    glow: 'shadow-blue-500/20' },
  gold:    { bar: 'bg-yellow-400', text: 'text-yellow-400',  border: 'border-yellow-400/30',  glow: 'shadow-yellow-400/20' },
  emerald: { bar: 'bg-emerald-500',text: 'text-emerald-400', border: 'border-emerald-500/30', glow: 'shadow-emerald-500/20' },
};
const MetricCard: React.FC<MetricCardProps> = ({ icon, label, value, unit, subLabel, color, score }) => {
  const c = colorMap[color];
  return (
    <div className={`glass-panel p-6 flex flex-col gap-4 rounded-2xl transition-all duration-300 hover:-translate-y-1 hover:shadow-xl ${c.glow}`} style={{ animation: 'slideIn 0.5s cubic-bezier(0.16, 1, 0.3, 1) forwards' }}>
      <div className="flex items-center justify-between"><div className={`${c.text} flex items-center gap-3 bg-white/5 p-2 rounded-xl border ${c.border}`}>{icon}<span className="text-xs font-bold uppercase tracking-widest text-slate-300">{label}</span></div><span className={`text-sm font-display font-bold ${c.text}`}>{score}%</span></div>
      <div className="flex items-end gap-2 mt-2"><span className="metric-value truncate">{value}</span>{unit && <span className="text-slate-400 text-sm font-medium mb-1">{unit}</span>}</div>
      <div className="w-full h-2 bg-slate-800/80 rounded-full overflow-hidden shadow-inner"><div className={`h-full rounded-full ${c.bar} transition-all duration-700 ease-out relative`} style={{ width: `${Math.min(score, 100)}%` }}><div className="absolute inset-0 bg-white/20 w-full animate-pulse" /></div></div>
      <p className="text-xs text-slate-400 font-medium">{subLabel}</p>
    </div>
  );
};

// ─── Main App ─────────────────────────────────────────────────────────────
const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<Tab>('live');

  // 1. Live State
  const [isTracking, setIsTracking]   = useState(false);
  const [metrics, setMetrics]         = useState<TKDMetrics | null>(null);
  const [verdict, setVerdict]         = useState<string>('');
  const [aiStatus, setAiStatus]       = useState<AIStatus>('idle');
  const [analysisCount, setAnalysis]  = useState(0);

  // Voice
  const [isMicOn, setIsMicOn]         = useState(false);
  const [transcript, setTranscript]   = useState('');
  const voiceRef                      = useRef<VoiceController | null>(null);
  const verdictTimerRef               = useRef<ReturnType<typeof setTimeout> | null>(null);
  const transcriptTimerRef            = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestVerdictRef              = useRef<string>('');
  const metricsRef                    = useRef<TKDMetrics | null>(null);

  // 2. Analytics State
  const [players, setPlayers]         = useState<PlayerStats[]>([]);
  const [activePlayerId, setActivePlayerId] = useState<string | null>(null);
  const [compareP1Id, setCompareP1Id] = useState<string | null>(null);
  const [compareP2Id, setCompareP2Id] = useState<string | null>(null);

  // 3. Fight Analyzer State
  const [isFighting, setIsFighting]   = useState(false);
  const [fightState, setFightState]   = useState<FightState | null>(null);
  const [fightMetrics, setFightMetrics]= useState<FightMetrics | null>(null);
  const [cornerAdvice, setCornerAdvice]= useState<string>('');
  const [cornerStatus, setCornerStatus]= useState<AIStatus>('idle');
  const [impactFlash, setImpactFlash] = useState(false);
  const [myCorner, setMyCorner]       = useState<'red' | 'blue'>('blue');

  useEffect(() => {
    const loaded = loadPlayers();
    setPlayers(loaded);
    if (loaded.length > 0) setActivePlayerId(loaded[0].id);
  }, []);
  const activePlayer = useMemo(() => players.find(p => p.id === activePlayerId), [players, activePlayerId]);

  // Derived metric scores (live)
  const chamberScore    = metrics ? Math.min(Math.round(metrics.chamberHeight * 100), 100) : 0;
  const pivotScore      = metrics ? Math.min(Math.round((metrics.pivotAngle / 90) * 100), 100) : 0;
  const snapScore       = metrics ? Math.min(Math.round(metrics.extensionSnap * 8000), 100) : 0;
  const confidenceScore = metrics ? Math.round(metrics.confidence * 100) : 0;

  // Voice Controller
  useEffect(() => {
    const vc = createVoiceController(
      (cmd) => {
        if (cmd === 'start') {
          setActiveTab('live'); setIsTracking(true); setIsFighting(false);
        } else if (cmd === 'stop') {
          setIsTracking(false); setIsFighting(false);
        } else if (cmd === 'analyze' && metricsRef.current) {
          setAiStatus('thinking');
          getGrandmastersVerdict(metricsRef.current).then(r => { setVerdict(r); latestVerdictRef.current = r; setAiStatus('ready'); vc.speak(r); }).catch(() => setAiStatus('error'));
        } else if (cmd === 'repeat' && latestVerdictRef.current) vc.speak(latestVerdictRef.current);
      },
      (raw) => {
        setTranscript(raw);
        if (transcriptTimerRef.current) clearTimeout(transcriptTimerRef.current);
        transcriptTimerRef.current = setTimeout(() => setTranscript(''), 3000);
      },
    );
    voiceRef.current = vc;
    return () => { vc.stopListening(); };
  }, []);

  const toggleMic = () => {
    if (!voiceRef.current) return;
    if (isMicOn) { voiceRef.current.stopListening(); setIsMicOn(false); }
    else         { voiceRef.current.startListening(); setIsMicOn(true); }
  };

  // ── Metrics Update (Live Coach) ──
  const handleMetricsUpdate = useCallback((m: TKDMetrics) => {
    setMetrics(m);
    metricsRef.current = m;
    if (verdictTimerRef.current) return;
    verdictTimerRef.current = setTimeout(async () => {
      verdictTimerRef.current = null;
      if (m.confidence < 0.25) { setVerdict('Position yourself so your full body is visible to the camera...'); return; }
      if (activePlayerId && isTracking) {
        setPlayers(prev => {
          const updated = [...prev];
          const i = updated.findIndex(p => p.id === activePlayerId);
          if (i >= 0) {
            const p = updated[i];
            updated[i] = {
              ...p,
              chamber: Math.round(p.chamber * 0.9 + Math.min(Math.round(m.chamberHeight * 100), 100) * 0.1),
              pivot:   Math.round(p.pivot * 0.9 + Math.min(Math.round((m.pivotAngle / 90) * 100), 100) * 0.1),
              snap:    Math.round(p.snap * 0.9 + Math.min(Math.round(m.extensionSnap * 8000), 100) * 0.1),
              accuracy:Math.round(p.accuracy * 0.9 + Math.round(m.confidence * 100) * 0.1),
              updatedAt: Date.now(),
            };
            savePlayers(updated);
          }
          return updated;
        });
      }
      setAiStatus('thinking');
      try {
        const result = await getGrandmastersVerdict(m);
        setVerdict(result);
        latestVerdictRef.current = result;
        setAiStatus('ready');
        setAnalysis(prev => prev + 1);
        voiceRef.current?.speak(result);
      } catch { setAiStatus('error'); }
    }, 4000);
  }, [activePlayerId, isTracking]);

  const toggleTracking = () => {
    setIsTracking(prev => {
      if (!prev && activePlayerId) {
        setPlayers(current => {
          const arr = [...current]; const i = arr.findIndex(p => p.id === activePlayerId);
          if (i >= 0) { arr[i] = { ...arr[i], sessions: arr[i].sessions + 1 }; savePlayers(arr); }
          return arr;
        });
      }
      if (prev) { setMetrics(null); setVerdict(''); setAiStatus('idle'); if (verdictTimerRef.current) clearTimeout(verdictTimerRef.current); }
      return !prev;
    });
  };

  // ── Fight Analyzer Handlers ──
  const handleFightMetrics = useCallback((state: FightState, metrics: FightMetrics) => {
    setFightState(state);
    setFightMetrics(metrics);
    if (state.impact) {
      setImpactFlash(true);
      setTimeout(() => setImpactFlash(false), 500);
    }
  }, []);

  const handleFightFrames = useCallback(async (frames: string[]) => {
    setCornerStatus('thinking');
    try {
      const advice = await getCornerAdvice(frames, myCorner);
      setCornerAdvice(advice);
      setCornerStatus('ready');
      // Speak the corner advice!
      voiceRef.current?.speak(advice);
    } catch {
      setCornerStatus('error');
    }
  }, [myCorner]);

  // ── Player Management ──
  const handleAddPlayer = () => {
    const newPlayer = createEmptyPlayer(`Athlete ${players.length + 1}`);
    const updated = [...players, newPlayer]; setPlayers(updated); savePlayers(updated); setActivePlayerId(newPlayer.id);
  };
  const handleUpdatePlayer = (updated: PlayerStats) => {
    const arr = [...players]; const i = arr.findIndex(p => p.id === updated.id);
    if (i >= 0) arr[i] = updated; setPlayers(arr); savePlayers(arr);
  };
  const handleDeletePlayer = (id: string) => {
    const arr = deletePlayer(id); setPlayers(arr);
    if (activePlayerId === id) setActivePlayerId(arr[0]?.id || null);
    if (compareP1Id === id) setCompareP1Id(null);
    if (compareP2Id === id) setCompareP2Id(null);
  };

  return (
    <div className="min-h-screen flex flex-col relative text-white overflow-x-hidden antialiased">
      {/* Dynamic Animated Background */}
      <div className="fixed inset-0 bg-slate-950 -z-20" />
      <div className="fixed inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-blue-900/20 via-slate-950 to-slate-950 -z-10 animate-pulse-slow" />

      {/* ── HEADER ── */}
      <header className="px-8 py-4 flex items-center justify-between border-b border-white/10 bg-slate-900/50 backdrop-blur-2xl relative z-20 shadow-lg">
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl flex items-center justify-center text-white font-bold text-base font-display shadow-lg border border-white/20" style={{ background: 'linear-gradient(135deg, #e63946, #3a86ff)', boxShadow: '0 0 30px rgba(58, 134, 255, 0.4)' }}>TKD</div>
            <div>
              <h1 className="font-display font-extrabold text-2xl tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-white to-slate-400 drop-shadow-sm">TKD AI Coach</h1>
              <p className="text-[10px] text-blue-400 uppercase tracking-[0.2em] font-bold mt-0.5">Biomechanical Analyzer</p>
            </div>
          </div>

          <div className="h-8 w-px bg-white/10 hidden lg:block" />

          {/* Tabs */}
          <div className="hidden lg:flex p-1.5 rounded-2xl bg-slate-800/50 backdrop-blur-md border border-white/10 shadow-inner">
            <button onClick={() => {setActiveTab('live'); setIsFighting(false);}} className={`flex items-center gap-2 px-6 py-2 rounded-xl text-xs font-bold transition-all duration-300 ${activeTab === 'live' ? 'bg-blue-500/20 text-blue-400 shadow-[0_0_20px_rgba(59,130,246,0.2)] border border-blue-500/30' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5 border border-transparent'}`}>
              <Camera size={16} /> Live Coach
            </button>
            <button onClick={() => {setActiveTab('analytics'); setIsTracking(false); setIsFighting(false);}} className={`flex items-center gap-2 px-6 py-2 rounded-xl text-xs font-bold transition-all duration-300 ${activeTab === 'analytics' ? 'bg-emerald-500/20 text-emerald-400 shadow-[0_0_20px_rgba(16,185,129,0.2)] border border-emerald-500/30' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5 border border-transparent'}`}>
              <BarChart2 size={16} /> Player Analytics
            </button>
            <button onClick={() => {setActiveTab('fight'); setIsTracking(false);}} className={`flex items-center gap-2 px-6 py-2 rounded-xl text-xs font-bold transition-all duration-300 ${activeTab === 'fight' ? 'bg-red-500/20 text-red-400 shadow-[0_0_20px_rgba(239,68,68,0.2)] border border-red-500/30' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5 border border-transparent'}`}>
              <Swords size={16} /> Fight Analyzer
            </button>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {activeTab === 'live' && isTracking && <span className="badge-live">LIVE</span>}
          {activeTab === 'fight' && isFighting && <span className="badge-live" style={{ background: 'rgba(230, 57, 70, 0.2)', color: '#e63946', borderColor: 'rgba(230, 57, 70, 0.3)' }}>SPARRING</span>}
          {transcript && <span className="text-xs text-blue-300 italic max-w-[120px] truncate">"{transcript}"</span>}

          <button onClick={toggleMic} className={`flex items-center justify-center w-9 h-9 rounded-lg border transition-all duration-200 ${isMicOn ? 'bg-blue-500/20 border-blue-500/50 text-blue-400' : 'bg-white/5 border-white/10 text-gray-500 hover:text-gray-300'}`}>
            {isMicOn ? <Mic size={15} /> : <MicOff size={15} />}
          </button>

          {activeTab === 'live' && (
            <button
              onClick={toggleTracking}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all duration-200 ${isTracking ? 'bg-red-500/20 text-red-400 border border-red-500/30' : 'text-white border border-blue-500/40'}`}
              style={isTracking ? {} : { background: 'linear-gradient(135deg, #3a86ff, #e63946)', boxShadow: '0 0 18px rgba(58, 134, 255, 0.35)' }}
            >
              {isTracking ? <><CameraOff size={15} /> Stop Session</> : <><Camera size={15} /> Start Analysis</>}
            </button>
          )}

          {activeTab === 'fight' && (
            <button
              onClick={() => setIsFighting(!isFighting)}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all duration-200 ${isFighting ? 'bg-gray-800 text-gray-400 border border-gray-700' : 'text-white border border-red-500/40'}`}
              style={isFighting ? {} : { background: 'linear-gradient(135deg, #e63946, #f97316)', boxShadow: '0 0 18px rgba(230, 57, 70, 0.35)' }}
            >
              {isFighting ? <><CameraOff size={15} /> Stop Match</> : <><Swords size={15} /> Start Match</>}
            </button>
          )}
        </div>
      </header>

      {/* ── MAIN LAYOUT ── */}
      {activeTab === 'live' && (
        <main className="flex-1 grid grid-cols-1 lg:grid-cols-5 gap-0">
          <div className="lg:col-span-3 p-4 flex flex-col gap-4" style={{ borderRight: '1px solid var(--color-border)' }}>
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xs uppercase tracking-widest text-gray-400">Live Feed</h2>
              <div className="flex items-center gap-3">
                {activePlayer && (
                  <span className="text-xs font-semibold px-2 py-1 rounded bg-white/5 border border-white/10 text-gray-300">
                    <UserPlus size={12} className="inline mr-1 text-blue-400" /> {activePlayer.name}
                  </span>
                )}
                {metrics && (
                  <span className="text-xs px-2 py-1 rounded-full font-mono" style={{ background: 'rgba(16,185,129,0.1)', color: '#10b981', border: '1px solid rgba(16,185,129,0.2)' }}>
                    Kick: {metrics.kickLeg.toUpperCase()} · Conf: {confidenceScore}%
                  </span>
                )}
              </div>
            </div>
            <div className="flex-1 rounded-2xl overflow-hidden relative min-h-[380px]" style={{ background: 'var(--color-bg-card)', border: '1px solid var(--color-border)' }}>
              {isTracking ? <PoseTracker onMetricsUpdate={handleMetricsUpdate} isActive={isTracking} verdict={verdict} /> : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-4 text-gray-600 min-h-[380px]">
                  <div className="w-20 h-20 rounded-2xl flex items-center justify-center" style={{ background: 'rgba(58,134,255,0.07)', border: '1px dashed rgba(58,134,255,0.2)' }}><Camera size={32} className="text-blue-500/40" /></div>
                  <div className="text-center"><p className="text-sm font-medium text-gray-500">Camera feed inactive</p><p className="text-xs text-gray-600 mt-1">Press "Start Analysis" to begin recording to {activePlayer?.name || 'profile'}</p></div>
                </div>
              )}
            </div>
            <div className="rounded-xl p-3 flex items-center gap-3" style={{ background: 'rgba(58,134,255,0.05)', border: '1px solid rgba(58,134,255,0.1)' }}>
              <ShieldCheck size={16} className="text-blue-400 flex-shrink-0" />
              <p className="text-xs text-gray-400">Stand 2–3 metres from camera · Full body must be visible · Perform your kick slowly first</p>
            </div>
          </div>
          <div className="lg:col-span-2 flex flex-col">
            <div className="p-4 flex flex-col gap-3" style={{ borderBottom: '1px solid var(--color-border)' }}>
              <h2 className="font-display text-xs uppercase tracking-widest text-gray-400 mb-1">Live Session Metrics</h2>
              <MetricCard icon={<ChevronUp size={14} />} label="Chamber Height" value={metrics ? metrics.chamberHeight.toFixed(2) : '—'} unit="ratio" subLabel="Knee elevation relative to hip (≥1.0 = above hip)" color="red" score={chamberScore} />
              <MetricCard icon={<RotateCcw size={14} />} label="Pivot Angle" value={metrics ? metrics.pivotAngle.toFixed(1) : '—'} unit="°" subLabel="Standing foot rotation · Target ≥ 80° for spinning kicks" color="blue" score={pivotScore} />
              <MetricCard icon={<Zap size={14} />} label="Extension Snap" value={metrics ? (metrics.extensionSnap * 1000).toFixed(1) : '—'} unit="u/f" subLabel="Ankle velocity during kick extension (higher = faster snap)" color="gold" score={snapScore} />
            </div>
            <div className="flex-1 p-4 flex flex-col gap-3">
              <div className="flex items-center gap-2"><Brain size={14} className="text-yellow-400" /><h2 className="font-display text-xs uppercase tracking-widest text-gray-400">Grandmaster's Verdict</h2></div>
              <div className="flex-1 rounded-xl p-4 flex flex-col gap-3 relative overflow-hidden" style={{ background: 'linear-gradient(135deg, rgba(255,215,0,0.04) 0%, rgba(20,23,42,0.8) 100%)', border: '1px solid rgba(255,215,0,0.12)', minHeight: 180 }}>
                <div className="absolute -top-8 -right-8 w-32 h-32 rounded-full opacity-10 blur-2xl pointer-events-none" style={{ background: 'radial-gradient(circle, #ffd700, transparent)' }} />
                {aiStatus === 'thinking' ? <div className="flex items-center gap-3 text-yellow-400/70"><Loader2 size={16} className="animate-spin" /><span className="text-xs font-medium">Analyzing form...</span></div> :
                 aiStatus === 'error' ? <div className="flex items-start gap-3 text-red-400/80"><AlertCircle size={16} className="flex-shrink-0 mt-0.5" /><span className="text-xs">Coach temporarily unavailable.</span></div> :
                 verdict ? <p className="text-sm leading-relaxed slide-in" style={{ color: 'rgba(240,244,255,0.88)', fontStyle: 'italic' }}>"{verdict}"</p> :
                 <div className="flex flex-col items-center justify-center flex-1 text-center gap-2"><Brain size={28} className="text-yellow-400/20" /><p className="text-xs text-gray-600">{isTracking ? 'Observing your technique...' : 'Start the session to receive AI coaching'}</p></div>}
                {verdict && aiStatus === 'ready' && <div className="flex items-center gap-2 mt-auto"><div className="w-1.5 h-1.5 rounded-full bg-yellow-400 animate-pulse" /><span className="text-xs text-gray-600 font-mono">Gemini Nano · On-device</span></div>}
              </div>
            </div>
          </div>
        </main>
      )}

      {activeTab === 'analytics' && (
        <main className="flex-1 overflow-y-auto p-6 flex flex-col xl:flex-row gap-6">
          <div className="xl:w-1/3 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2"><Users size={16} className="text-emerald-400" /><h2 className="font-display font-bold text-lg text-white">Roster</h2></div>
              <button onClick={handleAddPlayer} className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 border border-emerald-500/20 rounded-lg text-xs font-semibold transition-colors"><UserPlus size={14} /> Add Athlete</button>
            </div>
            {players.length === 0 ? (
              <div className="card-glow rounded-xl p-8 text-center flex flex-col items-center gap-3"><div className="w-12 h-12 rounded-full bg-white/5 flex items-center justify-center"><Users size={20} className="text-gray-500" /></div><p className="text-gray-400 text-sm">No athletes added yet.</p><button onClick={handleAddPlayer} className="text-blue-400 text-sm font-semibold hover:underline">Create first profile</button></div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 gap-4 max-h-[calc(100vh-160px)] overflow-y-auto pr-2 custom-scrollbar">
                {players.map(p => (
                  <PlayerProfileCard key={p.id} player={p} onUpdate={handleUpdatePlayer} onDelete={handleDeletePlayer} onSelect={(player) => { setActivePlayerId(player.id); if (compareP1Id === player.id) setCompareP1Id(null); else if (compareP2Id === player.id) setCompareP2Id(null); else if (!compareP1Id) setCompareP1Id(player.id); else if (!compareP2Id) setCompareP2Id(player.id); }} isSelected={compareP1Id === p.id || compareP2Id === p.id} selectionLabel={compareP1Id === p.id ? 'P1' : compareP2Id === p.id ? 'P2' : undefined} />
                ))}
              </div>
            )}
          </div>
          <div className="xl:w-2/3 flex flex-col">
            {compareP1Id && compareP2Id ? (
              <ComparisonDashboard player1={players.find(p => p.id === compareP1Id)!} player2={players.find(p => p.id === compareP2Id)!} onRequestAnalysis={getComparativeAnalysis} />
            ) : (
              <div className="flex-1 rounded-3xl border border-dashed border-white/10 flex flex-col items-center justify-center min-h-[400px] text-center p-8 gap-4" style={{ background: 'rgba(255,255,255,0.01)' }}><div className="flex items-center justify-center gap-4 text-gray-600 mb-2"><div className="w-12 h-12 rounded-full bg-white/5 flex items-center justify-center"><UserPlus size={24} /></div><span className="font-display italic text-lg opacity-50">vs</span><div className="w-12 h-12 rounded-full bg-white/5 flex items-center justify-center"><UserPlus size={24} /></div></div><h3 className="text-xl font-display font-bold text-gray-400">Head-to-Head Comparison</h3><p className="text-gray-500 text-sm max-w-sm">Select <strong className="text-blue-400">two athletes</strong> from the roster to generate a biomechanical scout report and side-by-side radar analysis.</p></div>
            )}
          </div>
        </main>
      )}

      {activeTab === 'fight' && (
        <main className="flex-1 flex flex-col">
          {/* Disclaimer */}
          <div className="bg-yellow-500/10 border-b border-yellow-500/20 px-6 py-2 flex items-center justify-center gap-3">
            <AlertOctagon size={14} className="text-yellow-500" />
            <span className="text-xs font-semibold text-yellow-500 tracking-wide">EXPERIMENTAL: Vision-Based Sparring Analysis (Sensors Not Required)</span>
          </div>

          <div className="flex-1 grid grid-cols-1 lg:grid-cols-4 gap-0">
            {/* Split Screen Video */}
            <div className={`col-span-3 p-4 flex flex-col relative transition-colors duration-200 ${impactFlash ? 'bg-red-500/10' : ''}`} style={{ borderRight: '1px solid var(--color-border)' }}>
              
              {/* Corner Selection Header */}
              {isFighting && (
                <div className="flex items-center justify-between mb-4 bg-black/40 p-3 rounded-2xl border border-white/5">
                  <span className="text-xs text-gray-400 font-bold uppercase tracking-wider flex items-center gap-2">My Corner Focus</span>
                  <div className="flex bg-black/60 rounded-lg p-1 border border-white/5">
                    <button onClick={() => setMyCorner('red')} className={`px-6 py-1.5 rounded-md text-xs font-bold transition-all ${myCorner === 'red' ? 'bg-red-500/20 text-red-500 shadow-[0_0_10px_rgba(239,68,68,0.2)]' : 'text-gray-500 hover:text-gray-300'}`}>RED</button>
                    <button onClick={() => setMyCorner('blue')} className={`px-6 py-1.5 rounded-md text-xs font-bold transition-all ${myCorner === 'blue' ? 'bg-blue-500/20 text-blue-500 shadow-[0_0_10px_rgba(59,130,246,0.2)]' : 'text-gray-500 hover:text-gray-300'}`}>BLUE</button>
                  </div>
                </div>
              )}

              <div className="flex-1 rounded-2xl overflow-hidden relative" style={{ background: 'var(--color-bg-card)', border: '1px solid var(--color-border)' }}>
                {isFighting ? (
                  <FightTracker isActive={isFighting} myCorner={myCorner} onAnalysisUpdate={handleFightMetrics} onFramesCaptured={handleFightFrames} />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-4 text-gray-600 min-h-[400px]">
                    <div className="w-20 h-20 rounded-2xl flex items-center justify-center" style={{ background: 'rgba(230,57,70,0.07)', border: '1px dashed rgba(230,57,70,0.2)' }}><Swords size={32} className="text-red-500/40" /></div>
                    <div className="text-center"><p className="text-sm font-medium text-gray-500">Fight Engine Inactive</p><p className="text-xs text-gray-600 mt-1">Ensure both athletes are visible before starting the match.</p></div>
                  </div>
                )}
                {/* Score HUD */}
                {isFighting && fightMetrics && (
                  <div className="absolute top-4 left-0 right-0 flex justify-center pointer-events-none">
                    <div className="bg-black/80 backdrop-blur-md rounded-2xl border border-white/10 flex overflow-hidden shadow-2xl">
                      
                      <div className={`px-6 py-3 flex flex-col items-center min-w-[120px] ${myCorner === 'red' ? 'bg-red-600/20' : 'bg-blue-600/20'}`}>
                        <div className="flex items-center gap-1">
                          <span className={`text-xs font-bold uppercase ${myCorner === 'red' ? 'text-red-500' : 'text-blue-400'}`}>MY SCORE</span>
                          <span className={`text-[10px] px-1.5 rounded ${myCorner === 'red' ? 'bg-red-500/20 text-red-500' : 'bg-blue-500/20 text-blue-400'}`}>YOU</span>
                        </div>
                        <span className="text-4xl font-display font-bold text-white">
                          {myCorner === 'red' ? fightMetrics.redScore : fightMetrics.blueScore}
                        </span>
                      </div>
                      
                      <div className="w-px bg-white/10" />
                      
                      <div className={`px-6 py-3 flex flex-col items-center min-w-[120px] ${myCorner === 'red' ? 'bg-blue-600/20' : 'bg-red-600/20'}`}>
                        <span className={`text-xs font-bold uppercase ${myCorner === 'red' ? 'text-blue-400' : 'text-red-500'}`}>OPPONENT</span>
                        <span className="text-4xl font-display font-bold text-white">
                          {myCorner === 'red' ? fightMetrics.blueScore : fightMetrics.redScore}
                        </span>
                      </div>
                      
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Sideline Sidebar */}
            <div className="col-span-1 flex flex-col bg-slate-900/40 backdrop-blur-md border-l border-white/10 shadow-2xl relative z-10">
              <div className="p-5 border-b border-white/10 bg-black/20">
                <h3 className="text-xs font-bold uppercase tracking-widest text-slate-400 flex items-center gap-2"><Timer size={14} className="text-blue-400" /> Ref & Coach Logs</h3>
              </div>
              <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-4 custom-scrollbar">
                
                {fightState?.impact && (
                  <div className="slide-in bg-red-500/10 border border-red-500/40 shadow-[0_0_15px_rgba(239,68,68,0.15)] rounded-xl p-4 flex gap-3">
                    <Flame size={18} className="text-red-500 mt-0.5 flex-shrink-0 animate-pulse" />
                    <div><p className="text-xs font-display font-bold text-red-400 tracking-wide">IMPACT DETECTED</p><p className="text-xs text-red-200/70 mt-1">Foot contacted opponent torso/head</p></div>
                  </div>
                )}

                {fightState?.falling && (
                  <div className="slide-in bg-yellow-500/10 border border-yellow-500/40 shadow-[0_0_15px_rgba(234,179,8,0.15)] rounded-xl p-4 flex gap-3">
                    <AlertOctagon size={18} className="text-yellow-500 mt-0.5 flex-shrink-0 animate-pulse" />
                    <div>
                      <p className="text-xs font-display font-bold text-yellow-500 uppercase tracking-wide">{fightState.falling} PENALTY (GAM-JEOM)</p>
                      <p className="text-xs text-yellow-200/70 mt-1">Falling (Hips below knees)</p>
                    </div>
                  </div>
                )}

                {fightState?.passive && (
                  <div className="bg-gray-800/50 border border-gray-600 rounded-lg p-3 flex gap-3">
                    <Timer size={16} className="text-gray-400 mt-0.5 flex-shrink-0" />
                    <div>
                      <p className="text-xs font-bold text-gray-300">Passive Play Warning</p>
                      <p className="text-xs text-gray-500 mt-1">Fighters separated for &gt; 5 seconds.</p>
                    </div>
                  </div>
                )}

                <div className="mt-8">
                  <h4 className={`text-xs font-bold uppercase tracking-widest mb-3 flex items-center gap-2 ${myCorner === 'red' ? 'text-red-400' : 'text-blue-400'}`}>
                    <MessageSquare size={14} /> {myCorner} Corner Advice
                  </h4>
                  <div className={`border rounded-xl p-4 relative overflow-hidden ${myCorner === 'red' ? 'bg-red-900/10 border-red-500/30' : 'bg-blue-900/10 border-blue-500/30'}`} style={{ minHeight: 120 }}>
                    <div className={`absolute -top-10 -right-10 w-24 h-24 rounded-full blur-2xl ${myCorner === 'red' ? 'bg-red-500/10' : 'bg-blue-500/10'}`} />
                    {cornerStatus === 'thinking' && (
                      <div className="flex flex-col gap-2"><Loader2 size={16} className={`animate-spin ${myCorner === 'red' ? 'text-red-400' : 'text-blue-400'}`} /><p className={`text-xs ${myCorner === 'red' ? 'text-red-300/70' : 'text-blue-300/70'}`}>Analyzing opponent's weakness...</p></div>
                    )}
                    {cornerStatus === 'error' && (
                      <p className="text-xs text-red-400">Failed to fetch corner advice.</p>
                    )}
                    {cornerStatus === 'ready' && cornerAdvice && (
                      <p className={`text-sm leading-relaxed italic ${myCorner === 'red' ? 'text-red-100' : 'text-blue-100'}`}>"{cornerAdvice}"</p>
                    )}
                    {cornerStatus === 'idle' && (
                      <p className="text-xs text-gray-500 text-center mt-3">Tactical advice will appear here every 10 seconds during the match.</p>
                    )}
                  </div>
                </div>

              </div>
            </div>
          </div>
        </main>
      )}

    </div>
  );
};

export default App;
