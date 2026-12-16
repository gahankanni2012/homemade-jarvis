import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  Camera,
  CameraOff,
  CheckCircle2,
  Circle,
  Download,
  ExternalLink,
  Laptop,
  LogIn,
  LogOut,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  Music,
  Pause,
  Play,
  Power,
  SkipForward,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { C60Orb } from './components/C60Orb';
import {
  BRIDGE_BASE_URL,
  getOrCreateBridgeToken,
  WindowsBridgeModal,
} from './components/WindowsBridgeModal';
import { useOpenJarvisStore } from './hooks/useOpenJarvisStore';
import { signInWithGoogle, signOutUser } from './lib/firebase';
import { JarvisMusicEngine, type MusicGenre } from './lib/musicEngine';
import type { ClientAction, GeneratedThumbnail, WebCitation } from './types';

function float32ToBase64Pcm16(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64: string): Float32Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(new ArrayBuffer(int16.length * 4));
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768;
  }
  return float32;
}

interface CaptionLine {
  id: string;
  speaker: 'you' | 'jarvis';
  text: string;
}

export default function App() {
  const store = useOpenJarvisStore();

  const [connState, setConnState] = useState<
    'idle' | 'needs_gesture' | 'connecting' | 'connected' | 'standby' | 'error'
  >('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeVoiceLabel, setActiveVoiceLabel] = useState<string>('British AI');
  const [selectedVoice, setSelectedVoice] = useState<string>('auto');
  const [speechRate, setSpeechRate] = useState<number>(1.2);
  const [micMuted, setMicMuted] = useState(false);
  const [visionMode, setVisionMode] = useState<'off' | 'camera' | 'screen'>('off');
  const [captions, setCaptions] = useState<CaptionLine[]>([]);
  const [isJarvisSpeaking, setIsJarvisSpeaking] = useState(false);

  // Live tool outputs
  const [musicState, setMusicState] = useState<{
    playing: boolean;
    genre: MusicGenre;
    label: string;
  } | null>(null);
  const [thumbnail, setThumbnail] = useState<GeneratedThumbnail | null>(null);
  const [webCitations, setWebCitations] = useState<{
    query: string;
    citations: WebCitation[];
  } | null>(null);
  const [vaultOpen, setVaultOpen] = useState(false);
  const [vaultTab, setVaultTab] = useState<'memories' | 'tasks' | 'notes'>('memories');
  const [bridgeModalOpen, setBridgeModalOpen] = useState(false);
  const [bridgeConnected, setBridgeConnected] = useState(false);
  const [nativeWindowsOs, setNativeWindowsOs] = useState(false);

  const micMutedRef = useRef(false);
  micMutedRef.current = micMuted;

  const speechRateRef = useRef(1.2);
  speechRateRef.current = speechRate;

  const wsRef = useRef<WebSocket | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const inputAnalyserRef = useRef<AnalyserNode | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const musicEngineRef = useRef<JarvisMusicEngine | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoStreamRef = useRef<MediaStream | null>(null);
  const videoIntervalRef = useRef<number | null>(null);

  const storeRef = useRef(store);
  storeRef.current = store;

  const pushCaption = useCallback((speaker: 'you' | 'jarvis', chunk: string) => {
    const clean = chunk.trim();
    if (!clean) return;
    setCaptions((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.speaker === speaker) {
        const updated = [...prev];
        updated[updated.length - 1] = {
          ...last,
          text: `${last.text} ${clean}`.replace(/\s+/g, ' '),
        };
        return updated.slice(-4);
      }
      return [...prev.slice(-3), { id: `${Date.now()}_${Math.random()}`, speaker, text: clean }];
    });
  }, []);

  const stopVision = useCallback(() => {
    if (videoIntervalRef.current !== null) {
      window.clearInterval(videoIntervalRef.current);
      videoIntervalRef.current = null;
    }
    if (videoStreamRef.current) {
      videoStreamRef.current.getTracks().forEach((t) => t.stop());
      videoStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setVisionMode('off');
  }, []);

  const startVision = useCallback(
    async (mode: 'camera' | 'screen') => {
      if (visionMode === mode) {
        stopVision();
        return;
      }
      stopVision();
      try {
        const stream =
          mode === 'camera'
            ? await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 360 } })
            : await navigator.mediaDevices.getDisplayMedia({ video: true });
        videoStreamRef.current = stream;
        setVisionMode(mode);

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        const captureCanvas = document.createElement('canvas');
        const captureCtx = captureCanvas.getContext('2d');
        stream.getVideoTracks()[0]?.addEventListener('ended', () => stopVision());

        videoIntervalRef.current = window.setInterval(() => {
          const videoEl = videoRef.current;
          const ws = wsRef.current;
          if (!videoEl || !captureCtx || !ws || ws.readyState !== WebSocket.OPEN) return;
          if (videoEl.videoWidth === 0 || videoEl.videoHeight === 0) return;

          const targetW = 640;
          const targetH = Math.round((videoEl.videoHeight / videoEl.videoWidth) * targetW);
          captureCanvas.width = targetW;
          captureCanvas.height = targetH;
          captureCtx.drawImage(videoEl, 0, 0, targetW, targetH);
          const base64 = captureCanvas.toDataURL('image/jpeg', 0.65).split(',')[1];
          if (base64) {
            ws.send(JSON.stringify({ type: 'video', data: base64 }));
          }
        }, 1000);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Unable to start camera or screen sharing.'
        );
        stopVision();
      }
    },
    [stopVision, visionMode]
  );

  const stopPlaybackQueue = useCallback(() => {
    activeSourcesRef.current.forEach((src) => {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    });
    activeSourcesRef.current.clear();
    setIsJarvisSpeaking(false);
    musicEngineRef.current?.setDucked(false);
    if (outputAudioCtxRef.current) {
      nextStartTimeRef.current = outputAudioCtxRef.current.currentTime;
    }
  }, []);

  const teardownSession = useCallback(() => {
    stopVision();
    stopPlaybackQueue();

    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (inputAudioCtxRef.current) {
      inputAudioCtxRef.current.close().catch(() => {});
      inputAudioCtxRef.current = null;
    }
    if (outputAudioCtxRef.current) {
      outputAudioCtxRef.current.close().catch(() => {});
      outputAudioCtxRef.current = null;
    }
    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'stop' }));
        }
        wsRef.current.close();
      } catch {
        // ignore close
      }
      wsRef.current = null;
    }
  }, [stopPlaybackQueue, stopVision]);

  const handleClientAction = useCallback(
    async (action: ClientAction) => {
      if (action.type === 'play_music') {
        if (!musicEngineRef.current) {
          musicEngineRef.current = new JarvisMusicEngine();
        }
        const engine = musicEngineRef.current;
        const act = String(action.payload.action || 'play');
        const genre = (action.payload.genre as MusicGenre) || 'cinematic';

        if (act === 'pause' || act === 'stop') {
          engine.pauseOrStop();
          setMusicState(null);
        } else if (act === 'next') {
          const next = engine.nextGenre();
          setMusicState({ playing: true, genre: next.genre, label: next.label });
        } else {
          const label = engine.start(genre);
          setMusicState({ playing: true, genre, label });
        }
      } else if (action.type === 'thumbnail_generated') {
        const p = action.payload;
        setThumbnail({
          title: String(p.title || 'Video Thumbnail'),
          subtitle: String(p.subtitle || ''),
          topic: String(p.topic || ''),
          svg: String(p.svg || ''),
        });
      } else if (action.type === 'web_results') {
        setWebCitations({
          query: String(action.payload.query || ''),
          citations: (action.payload.citations as WebCitation[]) || [],
        });
      } else if (action.type === 'standby_jarvis') {
        setTimeout(() => {
          teardownSession();
          musicEngineRef.current?.stop();
          setMusicState(null);
          setConnState('standby');
        }, 2500);
      } else if (action.type === 'request_vision') {
        const mode = String(action.payload.mode || 'screen');
        if (mode === 'off') stopVision();
        else if (mode === 'camera' || mode === 'screen') startVision(mode);
      } else {
        await storeRef.current.applyClientAction(action);
      }
    },
    [startVision, stopVision, teardownSession]
  );

  const handleClientActionRef = useRef(handleClientAction);
  handleClientActionRef.current = handleClientAction;

  const connectJarvis = useCallback(
    async (voiceOverride?: string) => {
      teardownSession();
      setConnState('connecting');
      setErrorMsg(null);

      try {
        const micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        micStreamRef.current = micStream;

        const inputCtx = new AudioContext({ sampleRate: 16000 });
        const outputCtx = new AudioContext({ sampleRate: 24000 });
        inputAudioCtxRef.current = inputCtx;
        outputAudioCtxRef.current = outputCtx;

        if (inputCtx.state === 'suspended') {
          await inputCtx.resume().catch(() => {});
        }
        if (outputCtx.state === 'suspended') {
          await outputCtx.resume().catch(() => {});
        }

        // If browser blocked AudioContext autoplay on mount before user gesture
        if (outputCtx.state === 'suspended') {
          teardownSession();
          setConnState('needs_gesture');
          return;
        }

        nextStartTimeRef.current = outputCtx.currentTime;

        const inAnalyser = inputCtx.createAnalyser();
        inAnalyser.fftSize = 128;
        inputAnalyserRef.current = inAnalyser;

        const outAnalyser = outputCtx.createAnalyser();
        outAnalyser.fftSize = 128;
        outAnalyser.connect(outputCtx.destination);
        outputAnalyserRef.current = outAnalyser;

        const source = inputCtx.createMediaStreamSource(micStream);
        const processor = inputCtx.createScriptProcessor(2048, 1, 1);
        processorRef.current = processor;

        const silentGain = inputCtx.createGain();
        silentGain.gain.value = 0;

        source.connect(inAnalyser);
        inAnalyser.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(inputCtx.destination);

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${protocol}//${window.location.host}/ws/live`);
        wsRef.current = ws;

        ws.onopen = () => {
          const s = storeRef.current;
          ws.send(
            JSON.stringify({
              type: 'start',
              voice: voiceOverride ?? selectedVoice,
              autoGreet: true,
              currentTime: new Date().toLocaleString(),
              contextSnapshot: {
                memories: s.memories.slice(0, 25).map((m) => ({
                  id: m.id,
                  fact: m.fact,
                  category: m.category,
                })),
                tasks: s.tasks.slice(0, 20).map((t) => ({
                  id: t.id,
                  title: t.title,
                  priority: t.priority,
                  status: t.status,
                  dueDate: t.dueDate,
                })),
                notes: s.notes.slice(0, 15).map((n) => ({
                  id: n.id,
                  title: n.title,
                  topic: n.topic,
                })),
              },
            })
          );
        };

        processor.onaudioprocess = (event) => {
          if (micMutedRef.current) return;
          if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
          const pcm = float32ToBase64Pcm16(event.inputBuffer.getChannelData(0));
          wsRef.current.send(JSON.stringify({ type: 'audio', data: pcm }));
        };

        ws.onmessage = (event) => {
          const msg = JSON.parse(event.data);
          if (msg.type === 'connected') {
            setConnState('connected');
            setActiveVoiceLabel(msg.voice ? `British AI · ${msg.voice}` : 'British AI');
            if (typeof msg.nativeWindowsOs === 'boolean') {
              setNativeWindowsOs(msg.nativeWindowsOs);
            }
          } else if (msg.type === 'audio' && msg.data && outputAudioCtxRef.current) {
            const ctx = outputAudioCtxRef.current;
            if (ctx.state === 'suspended') {
              ctx.resume().catch(() => {});
            }
            setIsJarvisSpeaking(true);
            musicEngineRef.current?.setDucked(true);

            const samples = base64Pcm16ToFloat32(msg.data);
            const buffer = ctx.createBuffer(1, samples.length, 24000);
            buffer.copyToChannel(samples, 0);

            const src = ctx.createBufferSource();
            src.buffer = buffer;
            const rate = speechRateRef.current || 1.2;
            src.playbackRate.value = rate;
            src.connect(outputAnalyserRef.current || ctx.destination);

            const startAt =
              nextStartTimeRef.current > ctx.currentTime
                ? nextStartTimeRef.current
                : ctx.currentTime + 0.02;
            src.start(startAt);
            nextStartTimeRef.current = startAt + buffer.duration / rate;
            activeSourcesRef.current.add(src);
            src.onended = () => {
              activeSourcesRef.current.delete(src);
              if (activeSourcesRef.current.size === 0) {
                setIsJarvisSpeaking(false);
                musicEngineRef.current?.setDucked(false);
              }
            };
          } else if (msg.type === 'interrupted') {
            stopPlaybackQueue();
          } else if (msg.type === 'input_transcript' && msg.text) {
            pushCaption('you', msg.text);
          } else if (msg.type === 'output_transcript' && msg.text) {
            pushCaption('jarvis', msg.text);
          } else if (msg.type === 'client_action' && msg.action) {
            handleClientActionRef.current(msg.action as ClientAction).catch(console.error);
          } else if (msg.type === 'bridge_request' && msg.requestId) {
            (async () => {
              const token = getOrCreateBridgeToken();
              let result: Record<string, unknown>;
              try {
                const res = await fetch(`${BRIDGE_BASE_URL}/action`, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'X-Jarvis-Token': token,
                  },
                  body: JSON.stringify({
                    action: msg.action,
                    params: msg.params ?? {},
                  }),
                });
                const data = (await res.json()) as Record<string, unknown>;
                if (res.ok) {
                  setBridgeConnected(true);
                  result = data;
                } else {
                  setBridgeConnected(false);
                  result = {
                    ok: false,
                    bridgeOffline: false,
                    error: String(data.error || 'Windows Bridge rejected the request.'),
                  };
                }
              } catch {
                setBridgeConnected(false);
                result = {
                  ok: false,
                  bridgeOffline: true,
                  error: 'Windows Companion Bridge is not running on 127.0.0.1:4123.',
                };
              }
              if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                wsRef.current.send(
                  JSON.stringify({
                    type: 'bridge_response',
                    requestId: msg.requestId,
                    result,
                  })
                );
              }
            })();
          } else if (msg.type === 'error') {
            setConnState('error');
            setErrorMsg(msg.message || 'JARVIS voice connection error.');
          } else if (msg.type === 'disconnected') {
            setConnState((prev) => (prev === 'standby' ? 'standby' : 'idle'));
          }
        };

        ws.onerror = () => {
          setConnState('error');
          setErrorMsg('WebSocket connection lost.');
        };
      } catch (err) {
        teardownSession();
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('notallowed')) {
          setConnState('needs_gesture');
        } else {
          setConnState('needs_gesture');
          setErrorMsg(msg);
        }
      }
    },
    [pushCaption, selectedVoice, stopPlaybackQueue, teardownSession]
  );

  // Auto-boot JARVIS immediately when opened and check Windows OS / Bridge availability
  useEffect(() => {
    connectJarvis();
    fetch('/api/health')
      .then((res) => res.json())
      .then((data) => {
        if (typeof data?.nativeWindowsOs === 'boolean') {
          setNativeWindowsOs(data.nativeWindowsOs);
        }
      })
      .catch(() => {});
    fetch(`${BRIDGE_BASE_URL}/health`, { signal: AbortSignal.timeout(1200) })
      .then((res) => setBridgeConnected(res.ok))
      .catch(() => setBridgeConnected(false));
    return () => {
      teardownSession();
      musicEngineRef.current?.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleOrbClick = () => {
    if (connState === 'needs_gesture' || connState === 'standby' || connState === 'idle' || connState === 'error') {
      connectJarvis();
    } else {
      setMicMuted((m) => !m);
    }
  };

  const toggleStandby = () => {
    if (connState === 'standby') {
      connectJarvis();
    } else {
      teardownSession();
      musicEngineRef.current?.stop();
      setMusicState(null);
      setConnState('standby');
    }
  };

  const downloadThumbnailPng = () => {
    if (!thumbnail?.svg) return;
    const img = new Image();
    const svgBlob = new Blob([thumbnail.svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1280;
      canvas.height = 720;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, 1280, 720);
        const pngUrl = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = `${thumbnail.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'jarvis-thumbnail'}.png`;
        a.click();
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const statusText =
    connState === 'connected'
      ? isJarvisSpeaking
        ? 'Speaking'
        : micMuted
        ? 'Microphone Muted'
        : 'Listening'
      : connState === 'connecting'
      ? 'Initializing Core...'
      : connState === 'standby'
      ? 'Standby'
      : connState === 'error'
      ? 'Connection Interrupted'
      : 'Tap orb to wake JARVIS';

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#040812] text-slate-100 flex flex-col relative select-none">
      {/* Subtle Blue Atmospheric Radial Field */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_50%_46%,rgba(14,165,233,0.12)_0%,rgba(4,8,18,0)_58%)]"
      />

      {/* Minimal Top Bar */}
      <header className="relative z-10 h-14 px-6 flex items-center justify-between gap-4 border-b border-sky-500/10">
        <div className="flex items-center gap-3">
          <span className="font-display text-base font-bold tracking-[0.18em] text-sky-300 whitespace-nowrap">
            JARVIS
          </span>
          <span className="text-slate-700" aria-hidden="true">·</span>
          <span className="text-xs text-slate-400 font-mono whitespace-nowrap">
            {activeVoiceLabel}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <select
            value={speechRate}
            onChange={(e) => setSpeechRate(Number(e.target.value))}
            aria-label="Speech speed"
            className="bg-[#091224] border border-sky-500/20 rounded-lg px-2 py-1.5 text-xs font-mono text-slate-200 focus:outline-none focus:border-sky-400"
          >
            <option value={1}>1.0x</option>
            <option value={1.1}>1.1x</option>
            <option value={1.2}>1.2x</option>
            <option value={1.35}>1.35x</option>
          </select>

          <select
            value={selectedVoice}
            onChange={(e) => {
              const next = e.target.value;
              setSelectedVoice(next);
              if (connState === 'connected') connectJarvis(next);
            }}
            aria-label="Voice preset"
            className="bg-[#091224] border border-sky-500/20 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-sky-400"
          >
            <option value="auto">British Voice (Auto)</option>
            <option value="Charon">Charon</option>
            <option value="Fenrir">Fenrir</option>
            <option value="Puck">Puck</option>
            <option value="Kore">Kore</option>
          </select>

          <button
            type="button"
            onClick={() => setBridgeModalOpen(true)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border transition-colors whitespace-nowrap shrink-0 ${
              nativeWindowsOs || bridgeConnected
                ? 'text-emerald-200 bg-emerald-500/10 border-emerald-500/30 hover:border-emerald-400/60'
                : 'text-slate-300 bg-[#091224] border-sky-500/20 hover:border-sky-400/50'
            }`}
          >
            <Laptop
              className={`w-3.5 h-3.5 ${
                nativeWindowsOs || bridgeConnected ? 'text-emerald-400' : 'text-sky-400'
              }`}
            />
            <span>
              {nativeWindowsOs
                ? 'Windows OS · Active'
                : bridgeConnected
                ? 'Windows Bridge · On'
                : 'Windows Bridge'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setVaultOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-slate-300 bg-[#091224] border border-sky-500/20 hover:border-sky-400/50 transition-colors whitespace-nowrap shrink-0"
          >
            <Archive className="w-3.5 h-3.5 text-sky-400" />
            <span>Vault ({store.memories.length + store.tasks.length + store.notes.length})</span>
          </button>

          {store.user ? (
            <button
              type="button"
              onClick={() => signOutUser()}
              aria-label="Sign out"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-slate-300 bg-[#091224] border border-sky-500/20 hover:border-sky-400/50 transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => signInWithGoogle().catch(() => {})}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-sky-200 bg-sky-500/10 border border-sky-400/30 hover:bg-sky-500/20 transition-colors whitespace-nowrap shrink-0"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sync Cloud</span>
            </button>
          )}
        </div>
      </header>

      {/* Center Voice-Only Stage */}
      <main className="relative z-10 flex-1 min-h-0 flex flex-col items-center justify-center px-6 py-4">
        {errorMsg && (
          <div className="mb-4 px-4 py-2 rounded-lg bg-red-950/60 border border-red-800/70 text-xs text-red-200 max-w-md text-center">
            {errorMsg}
          </div>
        )}

        {/* Blue C60 Buckminsterfullerene Orb */}
        <C60Orb
          inputAnalyser={inputAnalyserRef.current}
          outputAnalyser={outputAnalyserRef.current}
          isConnected={connState === 'connected'}
          isStandby={connState === 'standby' || connState === 'needs_gesture'}
          isMuted={micMuted}
          onClick={handleOrbClick}
        />

        {/* Status Readout */}
        <div className="mt-1 text-center space-y-1.5">
          <div className="text-xs font-mono tracking-wider text-sky-300 uppercase">
            {statusText}
          </div>
          {(connState === 'needs_gesture' || connState === 'error') && (
            <button
              type="button"
              onClick={() => connectJarvis()}
              className="mt-2 px-5 py-2 rounded-lg text-xs font-medium bg-sky-500 text-slate-950 hover:bg-sky-400 transition-colors"
            >
              Wake JARVIS
            </button>
          )}
        </div>

        {/* Live Spoken Subtitles */}
        <div className="mt-5 w-full max-w-xl min-h-[56px] flex flex-col items-center justify-center text-center space-y-1.5 px-4">
          {captions.length === 0 ? (
            <p className="text-xs text-slate-500">
              Speak naturally — ask for music, a video thumbnail, live web answers, screen assistance, or tasks.
            </p>
          ) : (
            captions.slice(-2).map((line) => (
              <p
                key={line.id}
                className={`text-sm leading-relaxed ${
                  line.speaker === 'jarvis' ? 'text-sky-100' : 'text-slate-400'
                }`}
              >
                <span className="font-mono text-[11px] text-sky-400/80 mr-2">
                  {line.speaker === 'jarvis' ? 'JARVIS:' : 'YOU:'}
                </span>
                {line.text}
              </p>
            ))
          )}
        </div>

        {/* Voice Controls Strip */}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => setMicMuted((m) => !m)}
            disabled={connState !== 'connected'}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              micMuted
                ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                : 'bg-[#091224] text-slate-200 border border-sky-500/20 hover:border-sky-400/50 disabled:opacity-40'
            }`}
          >
            {micMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5 text-sky-400" />}
            <span>{micMuted ? 'Unmute' : 'Mute'}</span>
          </button>

          <button
            type="button"
            onClick={() => startVision('camera')}
            disabled={connState !== 'connected'}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              visionMode === 'camera'
                ? 'bg-sky-500/20 text-sky-200 border border-sky-400/50'
                : 'bg-[#091224] text-slate-200 border border-sky-500/20 hover:border-sky-400/50 disabled:opacity-40'
            }`}
          >
            {visionMode === 'camera' ? <CameraOff className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5 text-sky-400" />}
            <span>{visionMode === 'camera' ? 'Stop Camera' : 'Camera'}</span>
          </button>

          <button
            type="button"
            onClick={() => startVision('screen')}
            disabled={connState !== 'connected'}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              visionMode === 'screen'
                ? 'bg-sky-500/20 text-sky-200 border border-sky-400/50'
                : 'bg-[#091224] text-slate-200 border border-sky-500/20 hover:border-sky-400/50 disabled:opacity-40'
            }`}
          >
            {visionMode === 'screen' ? <MonitorOff className="w-3.5 h-3.5" /> : <Monitor className="w-3.5 h-3.5 text-sky-400" />}
            <span>{visionMode === 'screen' ? 'Stop Screen' : 'Share Screen'}</span>
          </button>

          <button
            type="button"
            onClick={toggleStandby}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              connState === 'standby'
                ? 'bg-sky-500 text-slate-950 hover:bg-sky-400'
                : 'bg-[#091224] text-slate-200 border border-sky-500/20 hover:border-sky-400/50'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            <span>{connState === 'standby' ? 'Wake' : 'Standby'}</span>
          </button>
        </div>

        {/* Active Music Player Bar */}
        {musicState && (
          <div className="mt-4 flex items-center gap-3 px-4 py-2 rounded-xl bg-[#091224]/90 border border-sky-500/25 text-xs">
            <Music className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="text-slate-200 font-medium">{musicState.label}</span>
            <button
              type="button"
              onClick={() => {
                if (!musicEngineRef.current) return;
                if (musicState.playing) {
                  musicEngineRef.current.pauseOrStop();
                  setMusicState({ ...musicState, playing: false });
                } else {
                  musicEngineRef.current.start(musicState.genre);
                  setMusicState({ ...musicState, playing: true });
                }
              }}
              aria-label={musicState.playing ? 'Pause music' : 'Resume music'}
              className="p-1 text-slate-300 hover:text-white"
            >
              {musicState.playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => {
                if (!musicEngineRef.current) return;
                const next = musicEngineRef.current.nextGenre();
                setMusicState({ playing: true, genre: next.genre, label: next.label });
              }}
              aria-label="Next genre"
              className="p-1 text-slate-300 hover:text-white"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                musicEngineRef.current?.stop();
                setMusicState(null);
              }}
              aria-label="Stop music"
              className="p-1 text-slate-400 hover:text-red-400"
            >
              <Square className="w-3 h-3" />
            </button>
          </div>
        )}

        {/* Hidden or Corner Vision Preview */}
        <video
          ref={videoRef}
          muted
          playsInline
          className={
            visionMode !== 'off'
              ? 'fixed bottom-5 right-5 w-44 h-28 rounded-xl object-cover border border-sky-500/30 shadow-lg bg-black z-20'
              : 'hidden'
          }
        />

        {/* Web Citations Floating Pill-Free Strip */}
        {webCitations && webCitations.citations.length > 0 && (
          <div className="fixed bottom-5 left-5 z-20 max-w-sm bg-[#091224]/95 border border-sky-500/25 rounded-xl p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-sky-300 truncate">
                Sources · {webCitations.query}
              </span>
              <button
                type="button"
                onClick={() => setWebCitations(null)}
                aria-label="Close sources"
                className="text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="space-y-1">
              {webCitations.citations.map((c) => (
                <a
                  key={c.url}
                  href={c.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 text-xs text-slate-300 hover:text-sky-300 truncate"
                >
                  <ExternalLink className="w-3 h-3 shrink-0 text-sky-400" />
                  <span className="truncate">{c.title || c.url}</span>
                </a>
              ))}
            </div>
          </div>
        )}
      </main>

      {/* Generated Thumbnail Studio Overlay */}
      {thumbnail && (
        <div className="fixed inset-0 z-30 bg-black/75 backdrop-blur-sm flex items-center justify-center p-6">
          <div className="bg-[#091224] border border-sky-500/30 rounded-2xl max-w-3xl w-full p-5 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  {thumbnail.title}
                </h2>
                <p className="text-xs text-slate-400">1280 × 720 Thumbnail Preview</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={downloadThumbnailPng}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-sky-500 text-slate-950 hover:bg-sky-400 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download PNG</span>
                </button>
                <button
                  type="button"
                  onClick={() => setThumbnail(null)}
                  aria-label="Close thumbnail preview"
                  className="p-2 text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div
              className="w-full aspect-video rounded-xl overflow-hidden border border-slate-800 bg-black [&>svg]:w-full [&>svg]:h-full"
              dangerouslySetInnerHTML={{ __html: thumbnail.svg }}
            />
          </div>
        </div>
      )}

      {/* Vault Drawer (Memories, Tasks, Notes persisted by Voice) */}
      {vaultOpen && (
        <div className="fixed inset-0 z-30 flex justify-end">
          <div className="fixed inset-0 bg-black/60" onClick={() => setVaultOpen(false)} />
          <aside className="relative z-10 w-full max-w-md h-full bg-[#091224] border-l border-sky-500/20 flex flex-col">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <span className="font-display text-sm font-semibold text-white">JARVIS Vault</span>
              <button
                type="button"
                onClick={() => setVaultOpen(false)}
                aria-label="Close vault"
                className="p-1.5 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex gap-1 p-2 mx-4 mt-3 rounded-lg bg-[#050B16] border border-slate-800">
              {(['memories', 'tasks', 'notes'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setVaultTab(tab)}
                  className={`flex-1 py-1.5 rounded-md text-xs capitalize transition-colors ${
                    vaultTab === tab
                      ? 'bg-[#122240] text-white font-medium'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {vaultTab === 'memories' &&
                (store.memories.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-8">
                    Tell JARVIS something to remember and it will appear here.
                  </p>
                ) : (
                  store.memories.map((mem) => (
                    <div
                      key={mem.id}
                      className="p-3 rounded-xl bg-[#0D182D] border border-slate-800/80 flex items-start justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <p className="text-xs text-slate-200 leading-relaxed">{mem.fact}</p>
                        <span className="text-[11px] text-slate-500 capitalize">
                          {mem.category}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => store.deleteMemory(mem.id)}
                        aria-label="Delete memory"
                        className="text-slate-500 hover:text-red-400 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                ))}

              {vaultTab === 'tasks' &&
                (store.tasks.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-8">
                    Ask JARVIS to create a task or reminder by voice.
                  </p>
                ) : (
                  store.tasks.map((task) => (
                    <div
                      key={task.id}
                      className="p-3 rounded-xl bg-[#0D182D] border border-slate-800/80 flex items-center justify-between gap-3"
                    >
                      <button
                        type="button"
                        onClick={() => store.toggleTaskStatus(task.id)}
                        className="flex items-center gap-2.5 text-left min-w-0 flex-1"
                      >
                        {task.status === 'completed' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        ) : (
                          <Circle className="w-4 h-4 text-slate-400 shrink-0" />
                        )}
                        <span
                          className={`text-xs truncate ${
                            task.status === 'completed'
                              ? 'line-through text-slate-500'
                              : 'text-slate-200'
                          }`}
                        >
                          {task.title}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => store.deleteTask(task.id)}
                        aria-label="Delete task"
                        className="text-slate-500 hover:text-red-400 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                ))}

              {vaultTab === 'notes' &&
                (store.notes.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-8">
                    Ask JARVIS to save a note or script by voice.
                  </p>
                ) : (
                  store.notes.map((note) => (
                    <div
                      key={note.id}
                      className="p-3 rounded-xl bg-[#0D182D] border border-slate-800/80 space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-medium text-white">{note.title}</span>
                        <button
                          type="button"
                          onClick={() => store.deleteNote(note.id)}
                          aria-label="Delete note"
                          className="text-slate-500 hover:text-red-400 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="text-xs text-slate-400 whitespace-pre-wrap leading-relaxed">
                        {note.content}
                      </p>
                    </div>
                  ))
                ))}
            </div>
          </aside>
        </div>
      )}

      {/* Windows Companion Bridge / Native OS Modal */}
      <WindowsBridgeModal
        isOpen={bridgeModalOpen}
        onClose={() => setBridgeModalOpen(false)}
        nativeWindowsOs={nativeWindowsOs}
        bridgeConnected={bridgeConnected}
        onBridgeStatusChange={setBridgeConnected}
      />
    </div>
  );
}
