import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  Bot,
  Camera,
  Code2,
  Cpu,
  Download,
  FileCode2,
  Keyboard,
  Loader2,
  Mic,
  Radio,
  RotateCcw,
  Send,
  Sparkles,
  Terminal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  ActionLogEntry,
  AgendaItem,
  AutonomySettings,
  ChatBubble,
  DiagnosticItem,
  GeminiModelId,
  GeneratedCodeFile,
  KnowledgeNote,
  MoodleAssignment,
  PcHealthReport,
  PcRemoteAction,
  PcRemoteCommand,
  ProviderAvailability,
  SaddyBootstrapState,
  SaddyMode,
  SupervisorAlert,
  SystemStatus,
  TrainingExample,
  WeatherInfo,
} from './types';
import { ReactorCore } from './components/ReactorCore';
import { HudModals, type ActiveModalType } from './components/HudModals';
import {
  OfflineIndicator,
  PWAInstallButton,
} from './components/PWAInstallButton';
import { runLocalWebGpuChat } from './lib/localWebLlm';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const WAKE_WORDS = [
  'saddy',
  'sadí',
  'sadi',
  'sari',
  'sara',
  'escucha saddy',
  'oye saddy',
  'jarvis',
];

const FEMALE_VOICE_HINTS = [
  'sabina',
  'helena',
  'paulina',
  'paloma',
  'monica',
  'mónica',
  'laura',
  'lucia',
  'lucía',
  'sofia',
  'sofía',
  'maria',
  'maría',
  'dalia',
  'camila',
  'valentina',
  'elena',
  'carmen',
  'female',
  'mujer',
  'google español',
];

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function formatUptime(seconds: number): string {
  const hrs = String(Math.floor(seconds / 3600)).padStart(2, '0');
  const mins = String(Math.floor((seconds % 3600) / 60)).padStart(2, '0');
  const secs = String(seconds % 60).padStart(2, '0');
  return `${hrs}:${mins}:${secs}`;
}

function formatTimeNow(): string {
  return new Date().toLocaleTimeString('es-MX', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function renderMessageWithLinks(text: string): React.ReactNode {
  const urlRegex = /(https?:\/\/[^\s]+)/g;
  const parts = text.split(urlRegex);
  return parts.map((part, i) => {
    if (part.startsWith('http://') || part.startsWith('https://')) {
      return (
        <a
          key={i}
          href={part}
          target="_blank"
          rel="noreferrer"
          className="underline text-[#67F1FF] hover:text-white break-all"
        >
          {part}
        </a>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

export default function App() {
  // Core UI state (original HUD layout)
  const [romanticMode, setRomanticMode] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [autonomyActive, setAutonomyActive] = useState(true);
  const [saddyMode, setSaddyMode] = useState<SaddyMode>('investigacion');
  const [activeModel, setActiveModel] =
    useState<GeminiModelId>('gemini-4-hydrogen');
  const [statusText, setStatusText] = useState('ESCUCHA ACTIVA');
  const [activeModal, setActiveModal] = useState<ActiveModalType>(null);

  // Clock & uptime
  const [clock, setClock] = useState(() => formatTimeNow());
  const [uptimeSeconds, setUptimeSeconds] = useState(0);

  // Telemetry & Weather
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
  const [weather, setWeather] = useState<WeatherInfo>({
    temp: '25.2°C',
    city: 'Felipe Carrillo Puerto, MX',
    description: 'Sistemas óptimos.',
  });

  // Domain stores
  const [agenda, setAgenda] = useState<AgendaItem[]>([]);
  const [alarms, setAlarms] = useState<string[]>([]);
  const [notes, setNotes] = useState<KnowledgeNote[]>([]);
  const [actions, setActions] = useState<ActionLogEntry[]>([]);
  const [diagnostics, setDiagnostics] = useState<DiagnosticItem[]>([]);
  const [generatedFiles, setGeneratedFiles] = useState<GeneratedCodeFile[]>([]);
  const [trainingExamples, setTrainingExamples] = useState<TrainingExample[]>([]);
  const [providers, setProviders] = useState<ProviderAvailability>({
    gemini: true,
    groq: false,
    openrouter: false,
    ollamaUrl: 'http://127.0.0.1:11434',
  });
  const [webGpuStatus, setWebGpuStatus] = useState<{
    loading: boolean;
    progress: number;
    text: string;
  } | null>(null);
  const [pcReport, setPcReport] = useState<PcHealthReport | null>(null);
  const [pcCommands, setPcCommands] = useState<PcRemoteCommand[]>([]);
  const [supervisorAlerts, setSupervisorAlerts] = useState<SupervisorAlert[]>([]);
  const [autonomySettings, setAutonomySettings] = useState<AutonomySettings>({
    supervisorEnabled: true,
    autoHealEnabled: true,
    proactiveRoutinesEnabled: true,
    autoLearnEnabled: true,
    emotionalCareEnabled: true,
  });
  const [moodleAssignments, setMoodleAssignments] = useState<MoodleAssignment[]>([]);
  const [moodleError, setMoodleError] = useState<string | null>(null);
  const [moodleLoading, setMoodleLoading] = useState(false);

  // Chat
  const [bubbles, setBubbles] = useState<ChatBubble[]>([]);
  const [commandInput, setCommandInput] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

  // Camera & Mic
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [micListening, setMicListening] = useState(false);
  const [wakeWordActive, setWakeWordActive] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const wakeRecRef = useRef<SpeechRecognitionLike | null>(null);
  const lastFiredAlarmRef = useRef<string>('');
  const seenSupervisorAlertsRef = useRef<Set<string>>(new Set(['sup-init']));
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const speechIdRef = useRef<number>(0);
  const pairingTokenRef = useRef<string>('');
  const localBridgeActiveRef = useRef<boolean>(false);
  const localBridgeAttemptedRef = useRef<boolean>(false);
  const dispatchedLocalCmdsRef = useRef<Set<string>>(new Set());

  const stopSpeaking = useCallback(() => {
    speechIdRef.current += 1;
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current.src = '';
      activeAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeaking(false);
  }, []);

  const speakBrowserFallback = useCallback(
    (clean: string, requestId: number) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setSpeaking(false);
        return;
      }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(clean);
      const voices = window.speechSynthesis.getVoices();
      const spanishVoices = voices.filter((v) =>
        v.lang.toLowerCase().startsWith('es')
      );
      const femaleVoice =
        spanishVoices.find((v) =>
          FEMALE_VOICE_HINTS.some((hint) => v.name.toLowerCase().includes(hint))
        ) ||
        spanishVoices.find((v) => v.lang.toLowerCase().startsWith('es-mx')) ||
        spanishVoices[0];

      if (femaleVoice) utterance.voice = femaleVoice;
      utterance.lang = 'es-MX';
      utterance.pitch = 1.1;
      utterance.rate = 0.97;
      utterance.onstart = () => {
        if (speechIdRef.current === requestId) setSpeaking(true);
      };
      utterance.onend = () => {
        if (speechIdRef.current === requestId) setSpeaking(false);
      };
      utterance.onerror = () => setSpeaking(false);
      window.speechSynthesis.speak(utterance);
    },
    []
  );

  // Single sweet, charismatic & sexy female voice (Gemini TTS Kore + female fallback)
  const speakText = useCallback(
    async (text: string, forceSpeak = false) => {
      if (!forceSpeak && !voiceEnabled) return;
      const clean = text
        .replace(/https?:\/\/[^\s]+/g, '')
        .replace(/\[SISTEMA\]|\[CEREBRO\]/gi, '')
        .replace(/[*_`#]/g, '')
        .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
        .trim();
      if (!clean) return;

      stopSpeaking();
      const myId = ++speechIdRef.current;

      try {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: clean,
            romanticMode,
          }),
        });
        if (!res.ok || speechIdRef.current !== myId) {
          throw new Error('TTS unavailable');
        }
        const data = (await res.json()) as {
          fallback?: boolean;
          audioBase64?: string;
          mimeType?: string;
        };
        if (data.fallback) {
          if (speechIdRef.current === myId) {
            speakBrowserFallback(clean, myId);
          }
          return;
        }
        if (!data.audioBase64 || speechIdRef.current !== myId) {
          throw new Error('Empty audio');
        }

        const audio = new Audio(
          `data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`
        );
        activeAudioRef.current = audio;
        audio.onplay = () => {
          if (speechIdRef.current === myId) setSpeaking(true);
        };
        audio.onended = () => {
          if (speechIdRef.current === myId) {
            activeAudioRef.current = null;
            setSpeaking(false);
          }
        };
        audio.onerror = () => {
          if (speechIdRef.current === myId) {
            activeAudioRef.current = null;
            speakBrowserFallback(clean, myId);
          }
        };
        await audio.play();
      } catch {
        if (speechIdRef.current === myId) {
          speakBrowserFallback(clean, myId);
        }
      }
    },
    [voiceEnabled, romanticMode, stopSpeaking, speakBrowserFallback]
  );

  const addBubble = useCallback(
    (
      text: string,
      sender: 'user' | 'saddy',
      options?: { speak?: boolean; error?: boolean; codeFileId?: string }
    ) => {
      const bubble: ChatBubble = {
        id: `b-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sender,
        text,
        timestamp: new Date().toLocaleTimeString('es-MX', {
          hour: '2-digit',
          minute: '2-digit',
        }),
        error: options?.error,
        codeFileId: options?.codeFileId,
      };
      setBubbles((prev) => [...prev, bubble]);
      if (sender === 'saddy' && options?.speak !== false) {
        void speakText(text);
      }
    },
    [speakText]
  );

  // Initial bootstrap + greeting
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/bootstrap');
        if (!res.ok) return;
        const data = (await res.json()) as SaddyBootstrapState;
        if (!active) return;
        setAgenda(data.agenda);
        setAlarms(data.alarms);
        setNotes(data.notes);
        setActions(data.actions);
        setGeneratedFiles(data.generatedFiles);
        if (data.trainingExamples) setTrainingExamples(data.trainingExamples);
        if (data.providers) {
          setProviders(data.providers);
          if (!data.providers.gemini && !data.providers.groq && !data.providers.openrouter) {
            if (data.providers.ollamaCloud) {
              setActiveModel('saddy-ollama-propia');
              setBubbles([
                {
                  id: 'b-init',
                  sender: 'saddy',
                  text: 'Buenos días, jefe. Sistemas en línea conectados con Ollama Cloud (gemma4:31b) y herramientas autónomas listas. ¿En qué puedo ayudarle?',
                  timestamp: new Date().toLocaleTimeString('es-MX', {
                    hour: '2-digit',
                    minute: '2-digit',
                  }),
                },
              ]);
            } else {
              setActiveModel('saddy-cerebro-nativo');
              setBubbles([
                {
                  id: 'b-init',
                  sender: 'saddy',
                  text: 'Buenos días, jefe. Operando con mi núcleo propio de SADDY (100% sin API keys externas). Puedo agendar, crear alarmas, guardar notas y entrenar mi propio modelo.',
                  timestamp: new Date().toLocaleTimeString('es-MX', {
                    hour: '2-digit',
                    minute: '2-digit',
                  }),
                },
              ]);
            }
          }
        }
      } catch {
        // Ignore transient startup network errors
      }
    })();

    setBubbles([
      {
        id: 'b-init',
        sender: 'saddy',
        text: 'Buenos días, jefe. Sistemas en línea. Agenda, alarmas, cerebro local y asistente listos. ¿En qué puedo ayudarle?',
        timestamp: new Date().toLocaleTimeString('es-MX', {
          hour: '2-digit',
          minute: '2-digit',
        }),
      },
    ]);

    return () => {
      active = false;
      stopSpeaking();
    };
  }, [stopSpeaking]);

  // Live clock & uptime counter
  useEffect(() => {
    const timer = window.setInterval(() => {
      setClock(formatTimeNow());
      setUptimeSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // System telemetry polling
  useEffect(() => {
    let mounted = true;
    const poll = async () => {
      try {
        const res = await fetch('/api/system/status');
        if (!res.ok) return;
        const data = (await res.json()) as SystemStatus;
        if (mounted) setSystemStatus(data);
      } catch {
        // Ignore poll failure
      }
    };
    void poll();
    const id = window.setInterval(() => void poll(), 2000);
    return () => {
      mounted = false;
      window.clearInterval(id);
    };
  }, []);

  const syncLocalLaptopBridge = useCallback(async (force = false) => {
    const token = pairingTokenRef.current;
    if (!token) return false;
    if (!force && localBridgeAttemptedRef.current && !localBridgeActiveRef.current) {
      return false;
    }
    localBridgeAttemptedRef.current = true;
    try {
      const localRes = await fetch('http://127.0.0.1:5055/status', {
        headers: { 'x-saddy-token': token },
        signal: AbortSignal.timeout(1500),
      });
      if (!localRes.ok) {
        localBridgeActiveRef.current = false;
        return false;
      }
      const localJson = (await localRes.json()) as {
        ok?: boolean;
        metrics?: Record<string, unknown>;
      };
      if (!localJson.ok || !localJson.metrics) {
        localBridgeActiveRef.current = false;
        return false;
      }
      localBridgeActiveRef.current = true;

      const hbRes = await fetch('/api/pc/bridge/heartbeat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-saddy-token': token,
        },
        body: JSON.stringify(localJson.metrics),
      });
      if (!hbRes.ok) return true;
      const hbJson = (await hbRes.json()) as {
        pendingCommands?: PcRemoteCommand[];
      };

      for (const cmd of hbJson.pendingCommands ?? []) {
        if (dispatchedLocalCmdsRef.current.has(cmd.id)) continue;
        dispatchedLocalCmdsRef.current.add(cmd.id);
        try {
          const execRes = await fetch('http://127.0.0.1:5055/command', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-saddy-token': token,
            },
            body: JSON.stringify(cmd),
            signal: AbortSignal.timeout(10_000),
          });
          if (execRes.ok) {
            const execJson = (await execRes.json()) as {
              status?: 'completado' | 'error';
              output?: string;
            };
            await fetch('/api/pc/bridge/result', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-saddy-token': token,
              },
              body: JSON.stringify({
                commandId: cmd.id,
                status: execJson.status === 'error' ? 'error' : 'completado',
                output: execJson.output || '',
              }),
            });
          }
        } catch {
          // Ignore single command failure
        }
      }
      return true;
    } catch {
      localBridgeActiveRef.current = false;
      return false;
    }
  }, []);

  // Autonomous PC Supervisor polling (checks faults vs healthy status)
  const refreshPcStatus = useCallback(
    async (forceLocal = false) => {
      try {
        if (
          pairingTokenRef.current &&
          (forceLocal || localBridgeActiveRef.current || !localBridgeAttemptedRef.current)
        ) {
          await syncLocalLaptopBridge(forceLocal);
        }

        const res = await fetch('/api/pc/status');
        if (!res.ok) return;
        const data = (await res.json()) as {
          pairingToken?: string;
          bridgeConnected?: boolean;
          report: PcHealthReport;
          commands: PcRemoteCommand[];
          alerts: SupervisorAlert[];
          supervisorEnabled: boolean;
          autonomy?: AutonomySettings;
        };

        const hadToken = Boolean(pairingTokenRef.current);
        if (data.pairingToken) {
          pairingTokenRef.current = data.pairingToken;
        }
        // First time we receive pairingToken on boot, probe 127.0.0.1:5055 once immediately
        if (!hadToken && data.pairingToken && !data.bridgeConnected) {
          const linked = await syncLocalLaptopBridge(true);
          if (linked) {
            const res2 = await fetch('/api/pc/status');
            if (res2.ok) {
              const d2 = (await res2.json()) as typeof data;
              setPcReport(d2.report);
              setPcCommands(d2.commands);
              setSupervisorAlerts(d2.alerts);
              if (d2.autonomy) setAutonomySettings(d2.autonomy);
              return;
            }
          }
        }

        setPcReport(data.report);
        setPcCommands(data.commands);
        setSupervisorAlerts(data.alerts);
        if (data.autonomy) {
          setAutonomySettings(data.autonomy);
        } else {
          setAutonomySettings((prev) => ({
            ...prev,
            supervisorEnabled: data.supervisorEnabled,
          }));
        }

        if (autonomyActive) {
          for (const alert of data.alerts) {
            if (!seenSupervisorAlertsRef.current.has(alert.id)) {
              seenSupervisorAlertsRef.current.add(alert.id);
              if (alert.severity === 'critico' || alert.severity === 'atencion') {
                addBubble(`🛡️ [Supervisor Autónomo] ${alert.message}`, 'saddy');
              } else if (
                alert.severity === 'ok' &&
                (alert.message.startsWith('Rutina autónoma') ||
                  alert.message.startsWith('Cuidado autónomo') ||
                  alert.message.startsWith('Supervisión autónoma de'))
              ) {
                addBubble(`✨ [Autonomía SADDY] ${alert.message}`, 'saddy');
              }
            }
          }
        }
      } catch {
        // Ignore transient poll errors
      }
    },
    [autonomyActive, addBubble, syncLocalLaptopBridge]
  );

  useEffect(() => {
    void refreshPcStatus();
    const id = window.setInterval(() => void refreshPcStatus(), 5_000);
    return () => window.clearInterval(id);
  }, [refreshPcStatus]);

  // Weather polling
  useEffect(() => {
    let mounted = true;
    const fetchWeather = async () => {
      try {
        const res = await fetch('/api/weather');
        if (!res.ok) return;
        const data = (await res.json()) as WeatherInfo;
        if (mounted) setWeather(data);
      } catch {
        // Keep default weather
      }
    };
    void fetchWeather();
    const id = window.setInterval(() => void fetchWeather(), 300_000);
    return () => {
      mounted = false;
      window.clearInterval(id);
    };
  }, []);

  // Alarm monitor (every 20s)
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(
        now.getMinutes()
      ).padStart(2, '0')}`;
      if (alarms.includes(hhmm) && lastFiredAlarmRef.current !== hhmm) {
        lastFiredAlarmRef.current = hhmm;
        const trat = romanticMode ? 'amor' : 'jefe';
        addBubble(
          `⏰ ¡${trat.charAt(0).toUpperCase() + trat.slice(1)}, es la hora de la alarma (${hhmm})!`,
          'saddy'
        );
      }
    }, 20_000);
    return () => window.clearInterval(id);
  }, [alarms, romanticMode, addBubble]);

  // Auto-scroll chat
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [bubbles, isProcessing]);

  // Webcam management
  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const toggleCamera = async () => {
    if (cameraActive) {
      stopCamera();
      return;
    }
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('El navegador no soporta acceso a cámara.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      });
    } catch {
      setCameraError('Permiso de cámara denegado o cámara no disponible.');
      setCameraActive(false);
    }
  };

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
      }
    };
  }, []);

  // API helpers
  const runDiagnose = async () => {
    try {
      const res = await fetch('/api/system/diagnose');
      if (!res.ok) return;
      const data = (await res.json()) as {
        items: DiagnosticItem[];
        actions: ActionLogEntry[];
      };
      setDiagnostics(data.items);
      setActions(data.actions);
    } catch {
      // Ignore
    }
  };

  const fetchMoodle = async () => {
    setMoodleLoading(true);
    setMoodleError(null);
    try {
      const res = await fetch('/api/moodle/assignments');
      const data = (await res.json()) as {
        assignments?: MoodleAssignment[];
        error?: string;
        actions?: ActionLogEntry[];
      };
      if (data.actions) setActions(data.actions);
      if (!res.ok) {
        setMoodleError(data.error || 'No se pudo consultar Moodle EAD.');
      } else {
        setMoodleAssignments(data.assignments ?? []);
      }
    } catch {
      setMoodleError('Error de red al consultar Moodle EAD.');
    } finally {
      setMoodleLoading(false);
    }
  };

  const handleAddAgenda = async (task: string, date: string) => {
    const res = await fetch('/api/agenda', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task, date }),
    });
    if (!res.ok) return;
    const data = (await res.json()) as {
      agenda: AgendaItem[];
      actions: ActionLogEntry[];
    };
    setAgenda(data.agenda);
    setActions(data.actions);
  };

  const handleDeleteAgenda = async (id: string) => {
    const res = await fetch(`/api/agenda/${id}`, { method: 'DELETE' });
    if (!res.ok) return;
    const data = (await res.json()) as {
      agenda: AgendaItem[];
      actions: ActionLogEntry[];
    };
    setAgenda(data.agenda);
    setActions(data.actions);
  };

  const handleAddAlarm = async (time: string) => {
    const res = await fetch('/api/alarms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ time }),
    });
    if (!res.ok) return;
    const data = (await res.json()) as {
      alarms: string[];
      actions: ActionLogEntry[];
    };
    setAlarms(data.alarms);
    setActions(data.actions);
  };

  const handleDeleteAlarm = async (time: string) => {
    const res = await fetch(`/api/alarms/${encodeURIComponent(time)}`, {
      method: 'DELETE',
    });
    if (!res.ok) return;
    const data = (await res.json()) as {
      alarms: string[];
      actions: ActionLogEntry[];
    };
    setAlarms(data.alarms);
    setActions(data.actions);
  };

  const handleAddNote = async (topic: string, content: string) => {
    const res = await fetch('/api/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic, content }),
    });
    if (!res.ok) return;
    const data = (await res.json()) as {
      notes: KnowledgeNote[];
      actions: ActionLogEntry[];
    };
    setNotes(data.notes);
    setActions(data.actions);
  };

  const handleDeleteNote = async (id: number) => {
    const res = await fetch(`/api/notes/${id}`, { method: 'DELETE' });
    if (!res.ok) return;
    const data = (await res.json()) as {
      notes: KnowledgeNote[];
      actions: ActionLogEntry[];
    };
    setNotes(data.notes);
    setActions(data.actions);
  };

  const handleAddTrainingExample = async (prompt: string, reply: string) => {
    const res = await fetch('/api/trainer/examples', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userPrompt: prompt, assistantReply: reply }),
    });
    if (!res.ok) return;
    const data = (await res.json()) as {
      trainingExamples: TrainingExample[];
      actions: ActionLogEntry[];
    };
    setTrainingExamples(data.trainingExamples);
    setActions(data.actions);
  };

  const handleDeleteTrainingExample = async (id: string) => {
    const res = await fetch(`/api/trainer/examples/${id}`, { method: 'DELETE' });
    if (!res.ok) return;
    const data = (await res.json()) as { trainingExamples: TrainingExample[] };
    setTrainingExamples(data.trainingExamples);
  };

  const handleSendPcCommand = async (action: PcRemoteAction, arg?: string) => {
    const res = await fetch('/api/pc/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, arg }),
    });
    if (!res.ok) return;
    await refreshPcStatus(true);
  };

  const handleUpdateAutonomy = async (patch: Partial<AutonomySettings>) => {
    const res = await fetch('/api/pc/supervisor', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) return;
    await refreshPcStatus();
  };

  const handleGenerateTrainerScript = async () => {
    const res = await fetch('/api/trainer/generate-agent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const data = (await res.json()) as {
      file?: GeneratedCodeFile;
      generatedFiles?: GeneratedCodeFile[];
      actions?: ActionLogEntry[];
      error?: string;
    };
    if (data.actions) setActions(data.actions);
    if (!res.ok || !data.file) {
      addBubble(data.error || 'No se pudo generar el entrenador Unsloth.', 'saddy', {
        error: true,
      });
      return;
    }
    if (data.generatedFiles) setGeneratedFiles(data.generatedFiles);
    setActiveModal('code');
    addBubble(
      `🧬 Pipeline de auto-entrenamiento propio (${data.file.filename}) generado con tus ${trainingExamples.length} ejemplos.`,
      'saddy',
      { codeFileId: data.file.id }
    );
  };

  const handleAutoCode = async () => {
    addBubble('🧠 Analizando qué módulo Python crear…', 'saddy', { speak: false });
    try {
      const res = await fetch('/api/autonomy/generate-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'auto' }),
      });
      const data = (await res.json()) as {
        file?: GeneratedCodeFile;
        generatedFiles?: GeneratedCodeFile[];
        actions?: ActionLogEntry[];
        error?: string;
      };
      if (data.actions) setActions(data.actions);
      if (!res.ok || !data.file) {
        addBubble(data.error || 'No se pudo generar el módulo.', 'saddy', {
          error: true,
        });
        return;
      }
      if (data.generatedFiles) setGeneratedFiles(data.generatedFiles);
      addBubble(
        `✅ Módulo autónomo guardado en ${data.file.filename} para tu revisión.`,
        'saddy',
        { codeFileId: data.file.id }
      );
    } catch {
      addBubble('Error de conexión al generar código autónomo.', 'saddy', {
        error: true,
      });
    }
  };

  const handleCreateSubIa = async (name: string, purpose: string) => {
    const res = await fetch('/api/autonomy/generate-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'sub_ia', name, purpose }),
    });
    const data = (await res.json()) as {
      file?: GeneratedCodeFile;
      generatedFiles?: GeneratedCodeFile[];
      actions?: ActionLogEntry[];
      error?: string;
    };
    if (data.actions) setActions(data.actions);
    if (!res.ok || !data.file) {
      addBubble(data.error || 'Error generando Sub-IA.', 'saddy', { error: true });
      return;
    }
    if (data.generatedFiles) setGeneratedFiles(data.generatedFiles);
    setActiveModal('code');
    addBubble(`🤖 Sub-IA "${data.file.filename}" generada para revisión.`, 'saddy', {
      codeFileId: data.file.id,
    });
  };

  const handleCreateAutonomousAi = async (aiType: string) => {
    const res = await fetch('/api/autonomy/generate-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'ia_autonoma', aiType }),
    });
    const data = (await res.json()) as {
      file?: GeneratedCodeFile;
      generatedFiles?: GeneratedCodeFile[];
      actions?: ActionLogEntry[];
      error?: string;
    };
    if (data.actions) setActions(data.actions);
    if (!res.ok || !data.file) {
      addBubble(data.error || 'Error generando IA autónoma.', 'saddy', {
        error: true,
      });
      return;
    }
    if (data.generatedFiles) setGeneratedFiles(data.generatedFiles);
    setActiveModal('code');
    addBubble(`🎯 IA Autónoma "${data.file.filename}" creada.`, 'saddy', {
      codeFileId: data.file.id,
    });
  };

  const handleGenerateStudyDraft = async (payload: {
    courseName: string;
    title: string;
    description: string;
    studentNotes: string;
  }) => {
    const res = await fetch('/api/study/draft', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as {
      file?: GeneratedCodeFile;
      generatedFiles?: GeneratedCodeFile[];
      actions?: ActionLogEntry[];
      error?: string;
    };
    if (data.actions) setActions(data.actions);
    if (!res.ok || !data.file) {
      addBubble(data.error || 'No se pudo generar la guía de estudio.', 'saddy', {
        error: true,
      });
      return null;
    }
    if (data.generatedFiles) setGeneratedFiles(data.generatedFiles);
    return data.file;
  };

  // Toggle Modo Romántico
  const toggleRomanticMode = useCallback(
    (desired?: boolean) => {
      const next = typeof desired === 'boolean' ? desired : !romanticMode;
      setRomanticMode(next);
      if (next) {
        addBubble(
          'Hola, amor. Aquí estoy, solo para ti. ¿Platicamos?',
          'saddy'
        );
      } else {
        addBubble('De vuelta a modo normal, jefe.', 'saddy');
      }
    },
    [romanticMode, addBubble]
  );

  // Command & Intent Dispatcher (replicating _detectar_intencion_sistema)
  const processCommand = useCallback(
    async (rawCommand: string) => {
      const comando = rawCommand.trim();
      if (!comando || isProcessing) return;

      addBubble(comando, 'user', { speak: false });
      const lower = comando.toLowerCase();

      if (lower.includes('modo romántico') || lower.includes('modo romantico')) {
        toggleRomanticMode(true);
        return;
      }
      if (lower.includes('modo normal')) {
        toggleRomanticMode(false);
        return;
      }
      if (lower.includes('qué hora') || lower.includes('que hora')) {
        addBubble(
          `Son las ${new Date().toLocaleTimeString('es-MX', {
            hour: '2-digit',
            minute: '2-digit',
          })}.`,
          'saddy'
        );
        return;
      }
      if (
        lower.includes('qué fecha') ||
        lower.includes('que fecha') ||
        lower.includes('qué día')
      ) {
        addBubble(
          `Hoy es ${new Date().toLocaleDateString('es-MX', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })}.`,
          'saddy'
        );
        return;
      }
      if (lower === 'estado' || lower.includes('estado del sistema')) {
        if (systemStatus) {
          addBubble(
            `[SISTEMA] CPU: ${systemStatus.cpuPercent.toFixed(1)}% · RAM: ${systemStatus.memoryPercent.toFixed(1)}% (${systemStatus.memoryAvailableMb} MB libres) · Núcleos: ${systemStatus.cpuCores}.`,
            'saddy'
          );
        } else {
          addBubble('[SISTEMA] Consultando métricas del servidor…', 'saddy');
        }
        return;
      }
      if (lower.includes('rutina mañanera') || lower.includes('inicia mi día')) {
        const today = new Date().toISOString().slice(0, 10);
        const todayTasks = agenda.filter((t) => t.date === today);
        const trat = romanticMode ? 'amor' : 'jefe';
        const msg = `Buenos días, ${trat}. Son las ${new Date().toLocaleTimeString(
          'es-MX',
          { hour: '2-digit', minute: '2-digit' }
        )}. ${
          todayTasks.length > 0
            ? `Tiene ${todayTasks.length} tarea(s) hoy en agenda.`
            : `Agenda despejada hoy (${agenda.length} pendiente(s) en total).`
        }`;
        addBubble(msg, 'saddy');
        return;
      }
      if (lower.startsWith('guardar ') && comando.includes('|')) {
        const [topic, content] = comando.slice(8).split('|', 2);
        if (topic?.trim() && content?.trim()) {
          await handleAddNote(topic.trim(), content.trim());
          addBubble(`[CEREBRO] Nota "${topic.trim()}" guardada.`, 'saddy');
          return;
        }
      }
      if (lower.startsWith('notas ')) {
        const q = lower.slice(6).trim();
        const matches = notes.filter(
          (n) =>
            n.topic.toLowerCase().includes(q) ||
            n.content.toLowerCase().includes(q)
        );
        if (matches.length === 0) {
          addBubble(`No encontré notas locales para "${q}".`, 'saddy');
        } else {
          addBubble(
            matches.map((m) => `• ${m.topic}: ${m.content}`).join('\n'),
            'saddy'
          );
        }
        return;
      }
      if (lower.includes('alarma')) {
        const match = lower.match(/\b(\d{1,2}:\d{2})\b/);
        const timeStr = match ? match[1] : '07:00';
        await handleAddAlarm(timeStr);
        addBubble(`Alarma puesta a las ${timeStr}.`, 'saddy');
        return;
      }
      if (
        lower.startsWith('anota ') ||
        lower.startsWith('recordar ') ||
        lower.startsWith('agenda ')
      ) {
        const taskText = comando
          .replace(/^(anota|recordar|agenda)\s+/i, '')
          .trim();
        if (taskText) {
          const today = new Date().toISOString().slice(0, 10);
          await handleAddAgenda(taskText, today);
          addBubble(`Anotado en tu agenda: "${taskText}" (${today}).`, 'saddy');
          return;
        }
      }
      if (lower.includes('control pc') || lower.includes('controlar mi pc') || lower.includes('controlar pc')) {
        await refreshPcStatus();
        setActiveModal('pc_control');
        addBubble('[SISTEMA] Abriendo panel de Control Remoto PC y Supervisor Autónomo.', 'saddy');
        return;
      }
      if (lower.includes('diagnostico') || lower.includes('diagnóstico')) {
        await runDiagnose();
        setActiveModal('dashboard');
        addBubble(
          '[SISTEMA] Diagnóstico ejecutado. Abriendo panel de control.',
          'saddy'
        );
        return;
      }
      if (
        lower.includes('moodle') ||
        lower.includes('ead') ||
        lower.includes('tecnm')
      ) {
        setActiveModal('study');
        await fetchMoodle();
        addBubble(
          '[SISTEMA] Consultando módulo de tareas EAD en el panel académico.',
          'saddy'
        );
        return;
      }
      if (lower.includes('classroom')) {
        setActiveModal('study');
        addBubble(
          'Abriendo módulo académico. Enlace directo a Classroom: https://classroom.google.com',
          'saddy'
        );
        return;
      }
      if (lower.startsWith('youtube ') || lower.includes('en youtube')) {
        const q = encodeURIComponent(
          comando.replace(/youtube|reproducir|pon|en/gi, '').trim() || comando
        );
        addBubble(
          `Aquí tienes la búsqueda en YouTube: https://www.youtube.com/results?search_query=${q}`,
          'saddy'
        );
        return;
      }
      if (lower.startsWith('busca ') || lower.startsWith('google ')) {
        const q = encodeURIComponent(
          comando.replace(/^(busca|google)\s+/i, '').trim()
        );
        addBubble(
          `Aquí tienes la búsqueda en Google: https://www.google.com/search?q=${q}`,
          'saddy'
        );
        return;
      }

      // Run Browser-Local WebGPU Open-Source Model (100% sin APIs externas)
      if (activeModel === 'saddy-webgpu-local') {
        setIsProcessing(true);
        setStatusText('IA LOCAL WEBGPU');
        try {
          const agendaCtx =
            agenda.length > 0
              ? agenda.slice(0, 6).map((a) => `- ${a.task} (${a.date})`).join('\n')
              : 'Sin pendientes.';
          const notesCtx =
            notes.length > 0
              ? notes.slice(0, 5).map((n) => `- ${n.topic}: ${n.content}`).join('\n')
              : 'Sin notas.';
          const persona = romanticMode
            ? `Eres S.A.D.D.Y., compañera virtual femenina dulce, carismática, coqueta y afectuosa en español. Llama al usuario amor.\nAgenda:\n${agendaCtx}\nAlarmas: ${alarms.join(', ') || 'ninguna'}\nNotas:\n${notesCtx}`
            : `Eres S.A.D.D.Y., asistente virtual femenina inteligente, dulce y carismática en español. Llama al usuario jefe.\nAgenda:\n${agendaCtx}\nAlarmas: ${alarms.join(', ') || 'ninguna'}\nNotas:\n${notesCtx}`;
          const reply = await runLocalWebGpuChat({
            message: comando,
            history: bubbles.filter((b) => !b.error).slice(-8),
            systemInstruction: persona,
            onProgress: (report) => {
              setWebGpuStatus({
                loading: report.progress < 100,
                progress: report.progress,
                text: report.text,
              });
              setStatusText(`CARGANDO IA LOCAL ${report.progress}%`);
            },
          });
          setWebGpuStatus(null);
          addBubble(reply, 'saddy');
          void handleAddTrainingExample(comando, reply);
        } catch (err) {
          setWebGpuStatus(null);
          addBubble(
            err instanceof Error
              ? err.message
              : 'Error ejecutando el modelo local WebGPU.',
            'saddy',
            { error: true, speak: false }
          );
        } finally {
          setIsProcessing(false);
          setStatusText(wakeWordActive ? 'ESCUCHA CONTINUA' : 'ESCUCHA ACTIVA');
        }
        return;
      }

      // Send to Server Autonomous Agent (Gemini / Groq / OpenRouter / Ollama / Native Brain)
      setIsProcessing(true);
      setStatusText('ANALIZANDO');
      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: comando,
            history: bubbles.filter((b) => !b.error).slice(-10),
            romanticMode,
            saddyMode,
            model: activeModel,
          }),
        });
        const data = (await res.json()) as {
          reply?: string;
          error?: string;
          toolsUsed?: string[];
          agenda?: AgendaItem[];
          alarms?: string[];
          notes?: KnowledgeNote[];
          actions?: ActionLogEntry[];
          trainingExamples?: TrainingExample[];
        };
        if (data.agenda) setAgenda(data.agenda);
        if (data.alarms) setAlarms(data.alarms);
        if (data.notes) setNotes(data.notes);
        if (data.actions) setActions(data.actions);
        if (data.trainingExamples) setTrainingExamples(data.trainingExamples);
        if (
          data.toolsUsed?.includes('enviar_comando_pc') ||
          data.toolsUsed?.includes('supervisar_computadora')
        ) {
          void refreshPcStatus(true);
        }
        if (!res.ok || !data.reply) {
          throw new Error(
            data.error || 'No se pudo obtener respuesta del agente.'
          );
        }
        addBubble(data.reply, 'saddy');
      } catch (err) {
        const errMsg =
          err instanceof Error ? err.message : 'Error consultando a SADDY.';
        addBubble(errMsg, 'saddy', { error: true, speak: false });
      } finally {
        setIsProcessing(false);
        setStatusText(wakeWordActive ? 'ESCUCHA CONTINUA' : 'ESCUCHA ACTIVA');
      }
    },
    [
      isProcessing,
      addBubble,
      toggleRomanticMode,
      systemStatus,
      agenda,
      romanticMode,
      notes,
      bubbles,
      saddyMode,
      activeModel,
      wakeWordActive,
      refreshPcStatus,
    ]
  );

  // Voice Input (Single Push-to-Talk via Web Speech API)
  const handleMicListen = () => {
    const RecCtor = getSpeechRecognitionCtor();
    if (!RecCtor) {
      addBubble(
        'Tu navegador no soporta SpeechRecognition para micrófono. Usa Chrome/Edge o escribe en la matriz de diálogo.',
        'saddy',
        { error: true, speak: false }
      );
      return;
    }
    if (micListening) return;

    stopSpeaking();
    const rec = new RecCtor();
    rec.lang = 'es-MX';
    rec.interimResults = false;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    setMicListening(true);
    setStatusText('ESCUCHANDO VOZ');

    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
      if (transcript) {
        void processCommand(transcript);
      }
    };
    rec.onerror = (ev) => {
      addBubble(`Error de micrófono: ${ev.error}`, 'saddy', {
        error: true,
        speak: false,
      });
    };
    rec.onend = () => {
      setMicListening(false);
      setStatusText(wakeWordActive ? 'ESCUCHA CONTINUA' : 'ESCUCHA ACTIVA');
    };
    rec.start();
  };

  // Continuous wake-word listening
  useEffect(() => {
    if (!wakeWordActive) {
      wakeRecRef.current?.stop();
      wakeRecRef.current = null;
      return;
    }
    const RecCtor = getSpeechRecognitionCtor();
    if (!RecCtor) {
      setWakeWordActive(false);
      addBubble(
        'Escucha continua no disponible en este navegador.',
        'saddy',
        { error: true, speak: false }
      );
      return;
    }

    const rec = new RecCtor();
    rec.lang = 'es-MX';
    rec.continuous = true;
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onresult = (ev) => {
      const idx = ev.results.length - 1;
      const transcript =
        ev.results[idx]?.[0]?.transcript?.toLowerCase().trim() || '';
      if (!transcript) return;
      const matched = WAKE_WORDS.find((w) => transcript.includes(w));
      if (matched) {
        let rest = transcript;
        for (const w of WAKE_WORDS) {
          rest = rest.replaceAll(w, '');
        }
        rest = rest.replace(/^[,\s.:]+/, '').trim();
        if (!romanticMode) {
          setRomanticMode(true);
        }
        if (rest) {
          void processCommand(rest);
        } else {
          addBubble('Hola, amor. Aquí estoy, ¿qué necesitas?', 'saddy');
        }
      }
    };
    rec.onerror = () => {
      setWakeWordActive(false);
      setStatusText('ESCUCHA ACTIVA');
    };
    rec.start();
    wakeRecRef.current = rec;
    setStatusText('ESCUCHA CONTINUA');

    return () => {
      rec.stop();
      wakeRecRef.current = null;
    };
  }, [wakeWordActive, romanticMode, addBubble, processCommand]);

  const handleTestVoice = () => {
    const sample = romanticMode
      ? 'Hola, amor. Qué gusto escucharte… aquí estoy para consentirte y ayudarte en todo lo que necesites.'
      : 'Hola, jefe. Mi voz está lista, dulce y calibrada para acompañarte en todo.';
    addBubble('🔊 Probando voz femenina de SADDY…', 'saddy', { speak: false });
    void speakText(sample, true);
  };

  const resetChat = () => {
    stopSpeaking();
    const trat = romanticMode ? 'amor' : 'jefe';
    setBubbles([
      {
        id: `b-reset-${Date.now()}`,
        sender: 'saddy',
        text: `Matriz reiniciada, ${trat}. Motor activo: ${activeModel}.`,
        timestamp: new Date().toLocaleTimeString('es-MX', {
          hour: '2-digit',
          minute: '2-digit',
        }),
      },
    ]);
  };

  const cpuPct = systemStatus?.cpuPercent ?? 0;
  const ramPct = systemStatus?.memoryPercent ?? 0;
  const engineDisplayName =
    activeModel === 'saddy-cerebro-nativo'
      ? 'SADDY Nativo (Sin API Key)'
      : activeModel === 'saddy-webgpu-local'
      ? 'WebGPU Local (Qwen2.5)'
      : activeModel === 'saddy-ollama-propia'
      ? providers.ollamaCloud
        ? 'Ollama Cloud (gemma4:31b)'
        : 'Ollama Propia'
      : activeModel;

  return (
    <div className="min-h-screen flex flex-col bg-[#04070A] text-[#E2E8F0]">
      {/* Top HUD Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#152635] px-5 py-3 bg-[#060B10]">
        <div className="flex flex-wrap items-center gap-4 min-w-0">
          <span className="font-mono text-sm sm:text-base font-bold tracking-wider text-[#00E5FF] whitespace-nowrap">
            S . A . D . D . Y &nbsp;||&nbsp; SYSTEM
          </span>
          <span className="text-xs font-semibold text-[#10B981] whitespace-nowrap">
            ● {statusText}
          </span>
          <span className="hidden md:inline text-xs text-[#4A5D6E] whitespace-nowrap">
            {engineDisplayName} · ES · Modo {saddyMode}
          </span>
        </div>

        <div className="flex items-center gap-3 sm:gap-5 text-xs font-mono tabular-nums shrink-0">
          <a
            href="/api/pc/desktop-python-zip"
            download="SADDY_Desktop_Python.zip"
            title="Descargar toda la aplicación S.A.D.D.Y. en formato Python para computadora"
            className="inline-flex items-center gap-1.5 rounded border border-[#10B981]/50 bg-[#0B1219] px-2.5 py-1 text-[11px] font-semibold text-[#10B981] transition hover:border-[#10B981] hover:bg-[#10B981]/15"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Python PC (.zip)</span>
          </a>
          <PWAInstallButton />
          <span className="text-[#E2E8F0]">{clock}</span>
          <span className="hidden sm:inline text-[#E2E8F0]">
            ☀ {weather.temp} · Felipe Carrillo Puerto
          </span>
        </div>
      </header>

      {/* Main 3-Column HUD (Responsive mobile/tablet ordering, identical desktop 3-column layout) */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 p-4 lg:p-5 max-w-[1600px] w-full mx-auto">
        {/* LEFT PANEL: Telemetry, Weather, System Tools, Autonomy, Camera, Uptime */}
        <section className="order-3 lg:order-1 lg:col-span-3 flex flex-col gap-3.5">
          {/* Performance Cores */}
          <div className="rounded-lg border border-[#152635] bg-[#0B1219] p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#00E5FF]">
              <Cpu className="h-3.5 w-3.5" />
              <span>Núcleos de Rendimiento</span>
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1 tabular-nums">
                <span className="text-[#E2E8F0]">Uso de CPU</span>
                <span className="font-mono text-[#00E5FF]">
                  {cpuPct.toFixed(1)}%
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#101F30] overflow-hidden">
                <div
                  className="h-full bg-[#00E5FF] transition-all duration-300"
                  style={{ width: `${Math.min(100, cpuPct)}%` }}
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1 tabular-nums">
                <span className="text-[#E2E8F0]">Uso de RAM</span>
                <span className="font-mono text-[#00E5FF]">
                  {ramPct.toFixed(1)}%
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#101F30] overflow-hidden">
                <div
                  className="h-full bg-[#00E5FF] transition-all duration-300"
                  style={{ width: `${Math.min(100, ramPct)}%` }}
                />
              </div>
            </div>
          </div>

          {/* Atmospheric Sensors */}
          <div className="rounded-lg border border-[#152635] bg-[#0B1219] p-4">
            <div className="text-xs font-semibold text-[#00E5FF]">
              Sensores Atmosféricos
            </div>
            <div className="mt-2 text-2xl font-bold font-mono text-[#E2E8F0] tabular-nums">
              {weather.temp}
            </div>
            <div className="mt-1 text-xs text-[#4A5D6E] leading-relaxed">
              {weather.city}
              <br />
              {weather.description}
            </div>
          </div>

          {/* System Tools */}
          <div className="rounded-lg border border-[#152635] bg-[#0B1219] p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#00E5FF]">
              <Terminal className="h-3.5 w-3.5" />
              <span>Herramientas del Sistema</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void processCommand('estado')}
                className="h-8 rounded-md bg-[#0C1824] border border-[#152635] px-2.5 text-[11px] text-[#E2E8F0] hover:bg-[#142638] transition-colors truncate"
              >
                Estado
              </button>
              <button
                type="button"
                onClick={() => setActiveModal('study')}
                className="h-8 rounded-md bg-[#0C1824] border border-[#152635] px-2.5 text-[11px] text-[#E2E8F0] hover:bg-[#142638] transition-colors truncate"
              >
                Classroom / EAD
              </button>
              <button
                type="button"
                onClick={() => {
                  void runDiagnose();
                  setActiveModal('dashboard');
                }}
                className="h-8 rounded-md bg-[#0C1824] border border-[#152635] px-2.5 text-[11px] text-[#E2E8F0] hover:bg-[#142638] transition-colors truncate"
              >
                Panel & Log
              </button>
              <button
                type="button"
                onClick={() => setActiveModal('agenda')}
                className="h-8 rounded-md bg-[#0C1824] border border-[#152635] px-2.5 text-[11px] text-[#E2E8F0] hover:bg-[#142638] transition-colors truncate"
              >
                Agenda & Alarmas
              </button>
              <button
                type="button"
                onClick={() => setActiveModal('notes')}
                className="h-8 rounded-md bg-[#0C1824] border border-[#152635] px-2.5 text-[11px] text-[#E2E8F0] hover:bg-[#142638] transition-colors truncate"
              >
                Cerebro Notas
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveModal('study');
                  void fetchMoodle();
                }}
                className="h-8 rounded-md bg-[#0C1824] border border-[#152635] px-2.5 text-[11px] text-[#E2E8F0] hover:bg-[#142638] transition-colors truncate"
              >
                Tareas EAD
              </button>
              <button
                type="button"
                onClick={() => {
                  void refreshPcStatus(true);
                  setActiveModal('pc_control');
                }}
                className="col-span-2 h-8 rounded-md bg-[#0C1824] border border-[#152635] px-2.5 text-[11px] text-[#00E5FF] hover:bg-[#142638] transition-colors truncate"
              >
                Control PC & Supervisor ({pcReport?.faults.length ?? 0} alertas)
              </button>
            </div>
          </div>

          {/* Autonomy & Brain */}
          <div className="rounded-lg border border-[#152635] bg-[#0B1219] p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#00E5FF]">
                <Bot className="h-3.5 w-3.5" />
                <span>Autonomía & Cerebro</span>
              </div>
              <span
                className={`text-[11px] font-medium ${
                  autonomyActive ? 'text-[#10B981]' : 'text-[#FBBF24]'
                }`}
              >
                {autonomyActive ? 'Activa' : 'Pausada'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void handleAutoCode()}
                className="inline-flex h-8 items-center justify-center gap-1 rounded-md bg-[#0C1824] border border-[#152635] px-2 text-[11px] text-[#E2E8F0] hover:bg-[#142638] transition-colors"
              >
                <Code2 className="h-3 w-3 text-[#00E5FF]" />
                <span>Auto Código</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveModal('sub_ia')}
                className="inline-flex h-8 items-center justify-center gap-1 rounded-md bg-[#0C1824] border border-[#152635] px-2 text-[11px] text-[#E2E8F0] hover:bg-[#142638] transition-colors"
              >
                <Sparkles className="h-3 w-3 text-[#00E5FF]" />
                <span>Crear Sub-IA</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveModal('ia_autonoma')}
                className="inline-flex h-8 items-center justify-center gap-1 rounded-md bg-[#0C1824] border border-[#152635] px-2 text-[11px] text-[#E2E8F0] hover:bg-[#142638] transition-colors"
              >
                <Activity className="h-3 w-3 text-[#00E5FF]" />
                <span>IA Autónoma</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = !autonomyActive;
                  setAutonomyActive(next);
                  void speakText(
                    `Modo autonomía ${next ? 'activado' : 'pausado'}`
                  );
                }}
                className="h-8 rounded-md bg-[#0C1824] border border-[#152635] px-2 text-[11px] text-[#E2E8F0] hover:bg-[#142638] transition-colors"
              >
                ON / OFF
              </button>
              <button
                type="button"
                onClick={() => setActiveModal('model_select')}
                className="h-8 rounded-md bg-[#0C1824] border border-[#152635] px-2 text-[11px] text-[#E2E8F0] hover:bg-[#142638] transition-colors"
              >
                Modelo IA
              </button>
              <button
                type="button"
                onClick={() => setActiveModal('code')}
                className="inline-flex h-8 items-center justify-center gap-1 rounded-md bg-[#0C1824] border border-[#152635] px-2 text-[11px] text-[#E2E8F0] hover:bg-[#142638] transition-colors"
              >
                <FileCode2 className="h-3 w-3 text-[#00E5FF]" />
                <span>Código ({generatedFiles.length})</span>
              </button>
            </div>
          </div>

          {/* Optical Environment Capture */}
          <div className="rounded-lg border border-[#152635] bg-[#0B1219] p-4 flex-1 flex flex-col justify-between min-h-[170px]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#00E5FF]">
                Captura de Entorno (Óptico)
              </span>
              <button
                type="button"
                onClick={() => void toggleCamera()}
                className="text-[11px] text-[#4A5D6E] hover:text-[#00E5FF]"
              >
                {cameraActive ? 'Apagar' : 'Activar'}
              </button>
            </div>

            {cameraActive ? (
              <div className="mt-2 overflow-hidden rounded-md border border-[#152635] bg-black aspect-video">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="h-full w-full object-cover scale-x-[-1]"
                />
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center text-center px-3 py-6 text-xs text-[#4A5D6E]">
                {cameraError || 'Sensores visuales apagados.'}
              </div>
            )}
          </div>

          {/* Uptime */}
          <div className="rounded-lg border border-[#152635] bg-[#0B1219] p-4 flex items-center justify-between">
            <span className="text-xs font-semibold text-[#00E5FF]">
              Tiempo de Actividad
            </span>
            <span className="font-mono text-sm font-bold text-[#E2E8F0] tabular-nums">
              {formatUptime(uptimeSeconds)}
            </span>
          </div>
        </section>

        {/* CENTER PANEL: Arc Reactor / Romantic Hologram + Controls */}
        <section className="order-1 lg:order-2 lg:col-span-5 flex flex-col items-center justify-center rounded-lg border border-[#152635]/60 bg-[#04070A] px-4 py-6">
          <div className="my-auto flex flex-col items-center">
            <ReactorCore romanticMode={romanticMode} speaking={speaking} />

            <h1 className="mt-4 font-mono text-lg font-bold tracking-[0.28em] text-[#E2E8F0]">
              S . A . D . D . Y
            </h1>
            <div className="mt-1 text-xs font-medium tracking-wider text-[#00E5FF]">
              ● {speaking ? 'TRANSMITIENDO VOZ' : statusText}
            </div>

            {/* Mode & Voice Action Buttons */}
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => toggleRomanticMode()}
                className={`h-8 rounded-md border px-3.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  romanticMode
                    ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                    : 'border-[#152635] bg-[#182A3A] text-[#E2E8F0] hover:bg-[#253E54]'
                }`}
              >
                {romanticMode ? '💘 Modo romántico' : '💙 Modo normal'}
              </button>

              <button
                type="button"
                onClick={handleTestVoice}
                className="h-8 rounded-md border border-[#152635] bg-[#182A3A] px-3.5 text-xs font-medium text-[#E2E8F0] hover:bg-[#253E54] transition-colors whitespace-nowrap"
              >
                🔊 Probar voz
              </button>

              <button
                type="button"
                onClick={() => {
                  if (voiceEnabled) stopSpeaking();
                  setVoiceEnabled((v) => !v);
                }}
                aria-label={voiceEnabled ? 'Silenciar voz' : 'Activar voz'}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#152635] bg-[#182A3A] text-[#E2E8F0] hover:bg-[#253E54] transition-colors"
              >
                {voiceEnabled ? (
                  <Volume2 className="h-3.5 w-3.5 text-[#00E5FF]" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5 text-[#4A5D6E]" />
                )}
              </button>
            </div>

            {/* Floating Hardware Action Bar */}
            <div className="mt-5 flex items-center gap-3">
              <button
                type="button"
                onClick={() => void toggleCamera()}
                title="Activar/apagar cámara"
                aria-label="Activar o apagar cámara"
                className={`inline-flex h-10 w-11 items-center justify-center rounded-md border transition-colors ${
                  cameraActive
                    ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                    : 'border-[#152635] bg-[#0C1824] text-[#E2E8F0] hover:bg-[#173047]'
                }`}
              >
                <Camera className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={handleMicListen}
                title="Dictar comando por micrófono"
                aria-label="Dictar comando por micrófono"
                className={`inline-flex h-10 w-11 items-center justify-center rounded-md border transition-colors ${
                  micListening
                    ? 'border-[#00E5FF] bg-[#00E5FF]/20 text-[#00E5FF]'
                    : 'border-[#152635] bg-[#0C1824] text-[#E2E8F0] hover:bg-[#173047]'
                }`}
              >
                <Mic className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => setWakeWordActive((v) => !v)}
                title="Escucha continua por palabra clave (Saddy / Jarvis)"
                aria-label="Alternar escucha continua por palabra clave"
                className={`inline-flex h-10 w-11 items-center justify-center rounded-md border transition-colors ${
                  wakeWordActive
                    ? 'border-[#10B981] bg-[#10B981]/15 text-[#10B981]'
                    : 'border-[#152635] bg-[#0C1824] text-[#E2E8F0] hover:bg-[#173047]'
                }`}
              >
                <Radio className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => inputRef.current?.focus()}
                title="Escribir en la matriz de diálogo"
                aria-label="Enfocar entrada de texto"
                className="inline-flex h-10 w-11 items-center justify-center rounded-md border border-[#152635] bg-[#0C1824] text-[#E2E8F0] hover:bg-[#173047] transition-colors"
              >
                <Keyboard className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => setActiveModal('study')}
                title="Asistente de estudio y tareas"
                aria-label="Abrir asistente de estudio"
                className="inline-flex h-10 w-11 items-center justify-center rounded-md border border-[#152635] bg-[#0C1824] text-[#E2E8F0] hover:bg-[#173047] transition-colors"
              >
                <BookOpen className="h-4 w-4" />
              </button>
            </div>
          </div>
        </section>

        {/* RIGHT PANEL: Matriz de Diálogo Activo */}
        <section className="order-2 lg:order-3 lg:col-span-4 flex flex-col rounded-lg border border-[#152635] bg-[#0B1219] h-[540px] sm:h-[620px] lg:h-[calc(100vh-5.5rem)] overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#152635] px-4 py-3">
            <h2 className="text-xs font-bold text-[#E2E8F0] tracking-wide">
              Matriz de Diálogo Activo
            </h2>
            <button
              type="button"
              onClick={resetChat}
              className="inline-flex items-center gap-1 rounded bg-[#182A3A] px-2.5 py-1 text-[11px] text-[#E2E8F0] hover:bg-[#253E54] transition-colors"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto bg-[#060B10] p-4 space-y-3">
            {bubbles.map((b) => (
              <div
                key={b.id}
                className={`flex flex-col ${
                  b.sender === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[88%] rounded-lg px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                    b.error
                      ? 'border border-red-500/40 bg-red-950/40 text-red-200'
                      : b.sender === 'user'
                      ? 'bg-[#152535] text-[#E2E8F0]'
                      : 'bg-[#0A141D] border border-[#152635] text-[#00E5FF]'
                  }`}
                >
                  {renderMessageWithLinks(b.text)}
                  {b.codeFileId && (
                    <div className="mt-2 pt-2 border-t border-[#152635]">
                      <button
                        type="button"
                        onClick={() => setActiveModal('code')}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#E2E8F0] hover:text-[#00E5FF]"
                      >
                        <FileCode2 className="h-3 w-3" />
                        <span>Ver código generado</span>
                      </button>
                    </div>
                  )}
                </div>
                <span className="mt-1 px-1 text-[10px] font-mono text-[#4A5D6E] tabular-nums">
                  {b.timestamp}
                </span>
              </div>
            ))}

            {isProcessing && (
              <div className="flex items-start">
                <div className="inline-flex items-center gap-2 rounded-lg border border-[#152635] bg-[#0A141D] px-3.5 py-2.5 text-xs text-[#FBBF24]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Analizando solicitud…</span>
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const cmd = commandInput;
              setCommandInput('');
              void processCommand(cmd);
            }}
            className="border-t border-[#152635] bg-[#091118] p-3"
          >
            <div className="flex items-center gap-2 rounded-md border border-[#152635] bg-[#060B10] px-3 py-1.5 focus-within:border-[#00E5FF]">
              <input
                ref={inputRef}
                type="text"
                value={commandInput}
                onChange={(e) => setCommandInput(e.target.value)}
                placeholder={
                  romanticMode ? 'Dime, amor...' : 'Ordene aquí, jefe...'
                }
                className="flex-1 bg-transparent text-xs text-[#E2E8F0] placeholder:text-[#4A5D6E] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!commandInput.trim() || isProcessing}
                aria-label="Enviar comando"
                className="inline-flex h-7 w-7 items-center justify-center rounded text-[#00E5FF] hover:bg-[#142638] disabled:opacity-40 transition-colors"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </div>
          </form>
        </section>
      </main>

      {/* Secondary Tool Modals */}
      <HudModals
        activeModal={activeModal}
        onClose={() => setActiveModal(null)}
        agenda={agenda}
        alarms={alarms}
        notes={notes}
        actions={actions}
        diagnostics={diagnostics}
        systemStatus={systemStatus}
        generatedFiles={generatedFiles}
        trainingExamples={trainingExamples}
        providers={providers}
        webGpuStatus={webGpuStatus}
        pcReport={pcReport}
        pcCommands={pcCommands}
        supervisorAlerts={supervisorAlerts}
        autonomySettings={autonomySettings}
        moodleAssignments={moodleAssignments}
        moodleError={moodleError}
        moodleLoading={moodleLoading}
        saddyMode={saddyMode}
        setSaddyMode={setSaddyMode}
        activeModel={activeModel}
        setActiveModel={setActiveModel}
        onAddAgenda={handleAddAgenda}
        onDeleteAgenda={handleDeleteAgenda}
        onAddAlarm={handleAddAlarm}
        onDeleteAlarm={handleDeleteAlarm}
        onAddNote={handleAddNote}
        onDeleteNote={handleDeleteNote}
        onAddTrainingExample={handleAddTrainingExample}
        onDeleteTrainingExample={handleDeleteTrainingExample}
        onGenerateTrainerScript={handleGenerateTrainerScript}
        onSendPcCommand={handleSendPcCommand}
        onUpdateAutonomy={handleUpdateAutonomy}
        onRefreshPcStatus={() => refreshPcStatus(true)}
        onRunDiagnose={runDiagnose}
        onFetchMoodle={fetchMoodle}
        onGenerateStudyDraft={handleGenerateStudyDraft}
        onCreateSubIa={handleCreateSubIa}
        onCreateAutonomousAi={handleCreateAutonomousAi}
      />
      <OfflineIndicator />
    </div>
  );
}
