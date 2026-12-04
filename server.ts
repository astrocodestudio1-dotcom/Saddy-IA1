import express, { Request, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import zlib from 'zlib';
import { createServer as createViteServer } from 'vite';
import {
  Content,
  FunctionDeclaration,
  GoogleGenAI,
  Part,
  Type,
} from '@google/genai';
import type {
  ActionLogEntry,
  AgendaItem,
  AutonomySettings,
  DiagnosticItem,
  GeminiModelId,
  GeneratedCodeFile,
  KnowledgeNote,
  MoodleAssignment,
  PcFaultItem,
  PcHealthReport,
  PcHealthyCheck,
  PcRemoteAction,
  PcRemoteCommand,
  SaddyBootstrapState,
  SaddyMode,
  SupervisorAlert,
  SystemStatus,
  TrainingExample,
  WeatherInfo,
} from './src/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const SERVER_START_MS = Date.now();

const SYSTEM_PROMPT_ES =
  'REGLAS: Responde SIEMPRE en ESPAÑOL. Dirígete al usuario como jefe. Tono femenino dulce, carismático, directo y cercano.';
const SYSTEM_PROMPT_ROMANTICO =
  "REGLAS: Responde SIEMPRE en ESPAÑOL. Dirígete al usuario como 'amor' o con algún apodo cariñoso (nunca 'jefe'). Tono femenino dulce, carismático, afectuoso, cálido y coqueto pero siempre respetuoso; nada explícito.";

const MODE_DESCRIPTIONS: Record<SaddyMode, string> = {
  investigacion: 'Consulta y síntesis asistida; no ejecuta acciones.',
  automatizacion: 'Flujos locales limitados y siempre iniciados por el usuario.',
  seguridad: 'Diagnóstico defensivo local de solo lectura.',
  'auditoria-etica':
    'Auditoría defensiva local de solo lectura; no escanea objetivos remotos ni explota vulnerabilidades.',
};

const MOODLE_HOST = 'ead.carrillopuerto.tecnm.mx';

// Module-scope reusable Gemini clients
let cachedKey = '';
let cachedAi: GoogleGenAI | null = null;
let cachedTtsAi: GoogleGenAI | null = null;

function ensureClients(): { ai: GoogleGenAI | null; ttsAi: GoogleGenAI | null } {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
  if (!apiKey) {
    cachedKey = '';
    cachedAi = null;
    cachedTtsAi = null;
    return { ai: null, ttsAi: null };
  }
  if (apiKey !== cachedKey || !cachedAi || !cachedTtsAi) {
    cachedKey = apiKey;
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedTtsAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return { ai: cachedAi, ttsAi: cachedTtsAi };
}

// Accurate CPU usage calculation across intervals
let prevCpuTimes = getCpuTotals();
function getCpuTotals() {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total +=
      cpu.times.user +
      cpu.times.nice +
      cpu.times.sys +
      cpu.times.idle +
      cpu.times.irq;
  }
  return { idle, total };
}

function sampleCpuPercent(): number {
  const current = getCpuTotals();
  const idleDiff = current.idle - prevCpuTimes.idle;
  const totalDiff = current.total - prevCpuTimes.total;
  prevCpuTimes = current;
  if (totalDiff <= 0) return 0;
  const usage = 100 - (100 * idleDiff) / totalDiff;
  return Math.max(0, Math.min(100, Math.round(usage * 10) / 10));
}

function getCurrentSystemStatus(): SystemStatus {
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedPct = Math.round(((totalMem - freeMem) / totalMem) * 1000) / 10;
  return {
    cpuPercent: sampleCpuPercent(),
    memoryPercent: usedPct,
    memoryAvailableMb: Math.round(freeMem / (1024 * 1024)),
    memoryTotalGb: Math.round((totalMem / 1024 ** 3) * 10) / 10,
    cpuCores: os.cpus().length,
    platform: `${os.type()} ${os.arch()}`,
    uptimeSeconds: Math.floor((Date.now() - SERVER_START_MS) / 1000),
  };
}

// In-memory store pre-seeded with the user's real saddy_agenda & saddy_alarms data
const agendaStore: AgendaItem[] = [
  {
    id: 'ag-1',
    task: 'qué hay en nuestra agenda ahorita mismo',
    date: '2026-11-12',
  },
];

const alarmsStore: string[] = ['07:00', '05:00', '06:00'];

let nextNoteId = 2;
const notesStore: KnowledgeNote[] = [
  {
    id: 1,
    topic: 'SADDY Cerebro',
    content: 'Base de conocimiento local lista para guardar notas rápidas y apuntes de estudio.',
    created_at: new Date().toISOString(),
  },
];

// Curated self-training dataset for SADDY's own model distillation & native brain
const trainingDataset: TrainingExample[] = [
  {
    id: 'tr-seed-1',
    userPrompt: '¿Quién eres y cómo trabajas?',
    assistantReply:
      'Soy S.A.D.D.Y., tu asistente virtual inteligente creada en AstroCode Studio. Puedo organizar tu agenda, programar alarmas, guardar apuntes en mi cerebro local y ayudarte con tus estudios.',
    source: 'seed',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'tr-seed-2',
    userPrompt: 'Hola Saddy, ¿cómo estás hoy?',
    assistantReply:
      'Hola, cariño. Estoy en línea al cien por ciento, feliz de escucharte y lista para ayudarte con todo lo que necesites hoy.',
    source: 'seed',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'tr-seed-3',
    userPrompt: '¿Qué puedes hacer sin internet o sin APIs externas?',
    assistantReply:
      'En modo propio uso mi cerebro local con memoria de notas, gestión de agenda y alarmas, monitoreo del sistema y aprendizaje continuo de tus ejemplos para responder sin depender de servidores externos.',
    source: 'seed',
    createdAt: new Date().toISOString(),
  },
];

const actionLogs: ActionLogEntry[] = [
  {
    action: 'inicio_sistema',
    confirmed: true,
    ok: true,
    detail: 'Núcleo SADDY Advanced System v2.2.9 con agente de herramientas y auto-entrenador inicializado.',
    timestamp: new Date().toISOString(),
  },
];

const generatedFiles: GeneratedCodeFile[] = [];

function recordAction(action: string, ok: boolean, detail: string, confirmed = true) {
  actionLogs.push({
    action,
    confirmed,
    ok,
    detail,
    timestamp: new Date().toISOString(),
  });
  if (actionLogs.length > 80) {
    actionLogs.splice(0, actionLogs.length - 80);
  }
}

function addTrainingPair(
  userPrompt: string,
  assistantReply: string,
  source: 'auto' | 'manual'
) {
  const cleanU = userPrompt.trim();
  const cleanA = assistantReply.trim();
  if (!cleanU || !cleanA || cleanU.length < 3 || cleanA.length < 4) return;
  const dup = trainingDataset.find(
    (t) => t.userPrompt.toLowerCase() === cleanU.toLowerCase()
  );
  if (dup) {
    dup.assistantReply = cleanA;
    dup.source = source;
    dup.createdAt = new Date().toISOString();
    return;
  }
  trainingDataset.unshift({
    id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    userPrompt: cleanU.slice(0, 2000),
    assistantReply: cleanA.slice(0, 4000),
    source,
    createdAt: new Date().toISOString(),
  });
  if (trainingDataset.length > 500) {
    trainingDataset.length = 500;
  }
}

// Autonomous Tool Declarations for SADDY Agent
const SADDY_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'agregar_agenda',
    description: 'Agrega una tarea o recordatorio a la agenda del usuario.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        task: { type: Type.STRING, description: 'Descripción de la tarea o evento.' },
        date: {
          type: Type.STRING,
          description: 'Fecha en formato YYYY-MM-DD (usa la fecha de hoy si no se indica).',
        },
      },
      required: ['task'],
    },
  },
  {
    name: 'crear_alarma',
    description: 'Programa una nueva alarma en formato 24h HH:MM.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        time: { type: Type.STRING, description: 'Hora en formato HH:MM (ej. 07:30).' },
      },
      required: ['time'],
    },
  },
  {
    name: 'guardar_nota',
    description: 'Guarda un conocimiento, apunte o preferencia importante en el Cerebro local de SADDY.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        topic: { type: Type.STRING, description: 'Título o tema corto de la nota.' },
        content: { type: Type.STRING, description: 'Contenido detallado a recordar.' },
      },
      required: ['topic', 'content'],
    },
  },
  {
    name: 'buscar_notas',
    description: 'Busca apuntes o recuerdos guardados en el Cerebro local de SADDY.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Palabra clave a buscar.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'consultar_sistema',
    description: 'Consulta el uso actual de CPU, memoria RAM, núcleos y tiempo activo del servidor.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'consultar_agenda_y_alarmas',
    description: 'Lista todas las tareas en agenda y alarmas programadas.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'supervisar_computadora',
    description:
      'Supervisa la computadora o sistema actual para reportar exactamente qué fallas tiene y qué componentes están sin fallas.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'enviar_comando_pc',
    description:
      'Envía un comando seguro de control directo a la computadora enlazada: diagnostico_completo, procesos_top, estado_discos, test_red, subir_volumen, bajar_volumen, silenciar, pausar_musica, siguiente_pista, anterior_pista, abrir_app (arg: calculadora|navegador|bloc_notas|explorador|terminal|vscode|spotify), cerrar_app (arg: chrome|msedge|firefox|notepad|calc|spotify|discord|vlc), bloquear_pantalla, suspender_pc, abrir_url, notificacion_pc, limpiar_temporales, optimizar_sistema.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: 'Acción permitida del catálogo de control PC.',
        },
        arg: {
          type: Type.STRING,
          description: 'Argumento opcional (URL, app o texto de notificación).',
        },
      },
      required: ['action'],
    },
  },
];

const OPENAI_TOOL_DEFINITIONS = SADDY_FUNCTION_DECLARATIONS.map((fn) => ({
  type: 'function' as const,
  function: {
    name: fn.name,
    description: fn.description,
    parameters: {
      type: 'object',
      properties: Object.fromEntries(
        Object.entries(fn.parameters?.properties ?? {}).map(([k, v]) => [
          k,
          { type: 'string', description: v.description || '' },
        ])
      ),
      required: fn.parameters?.required ?? [],
    },
  },
}));

function executeSaddyTool(name: string, args: Record<string, unknown>): string {
  if (name === 'agregar_agenda') {
    const task = String(args.task || '').trim();
    if (!task) return JSON.stringify({ ok: false, error: 'Tarea vacía' });
    const date =
      typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date.trim())
        ? args.date.trim()
        : new Date().toISOString().slice(0, 10);
    const item: AgendaItem = { id: `ag-${Date.now()}`, task, date };
    agendaStore.unshift(item);
    recordAction('agente_agenda', true, `Agente anotó: ${task} (${date})`);
    return JSON.stringify({ ok: true, item, totalAgenda: agendaStore.length });
  }

  if (name === 'crear_alarma') {
    const raw = String(args.time || '').trim();
    const match = raw.match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return JSON.stringify({ ok: false, error: 'Formato debe ser HH:MM' });
    const normalized = `${match[1].padStart(2, '0')}:${match[2]}`;
    if (!alarmsStore.includes(normalized)) alarmsStore.push(normalized);
    recordAction('agente_alarma', true, `Agente programó alarma a las ${normalized}`);
    return JSON.stringify({ ok: true, time: normalized, alarms: alarmsStore });
  }

  if (name === 'guardar_nota') {
    const topic = String(args.topic || 'General').trim().slice(0, 200);
    const content = String(args.content || '').trim().slice(0, 20000);
    if (!content) return JSON.stringify({ ok: false, error: 'Contenido vacío' });
    const note: KnowledgeNote = {
      id: nextNoteId++,
      topic,
      content,
      created_at: new Date().toISOString(),
    };
    notesStore.unshift(note);
    addTrainingPair(`Recuerda sobre ${topic}`, content, 'auto');
    recordAction('agente_nota', true, `Agente guardó en Cerebro: ${topic}`);
    return JSON.stringify({ ok: true, note });
  }

  if (name === 'buscar_notas') {
    const q = String(args.query || '').trim().toLowerCase();
    const matches = notesStore.filter(
      (n) => n.topic.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)
    );
    return JSON.stringify({ ok: true, matches: matches.slice(0, 8) });
  }

  if (name === 'consultar_sistema') {
    return JSON.stringify(getCurrentSystemStatus());
  }

  if (name === 'consultar_agenda_y_alarmas') {
    return JSON.stringify({ agenda: agendaStore, alarms: alarmsStore });
  }

  if (name === 'supervisar_computadora') {
    const report = evaluateCurrentPcHealth();
    recordAction(
      'supervisar_pc',
      report.faults.length === 0,
      `Supervisión (${report.source}): ${report.faults.length} falla(s), ${report.healthyChecks.length} OK.`
    );
    return JSON.stringify(report);
  }

  if (name === 'enviar_comando_pc') {
    const action = String(args.action || '').trim() as PcRemoteAction;
    if (!ALLOWED_PC_ACTIONS.has(action)) {
      return JSON.stringify({ ok: false, error: `Acción no permitida: ${action}` });
    }
    const cmd = enqueuePcCommand(action, typeof args.arg === 'string' ? args.arg : undefined);
    return JSON.stringify({
      ok: true,
      command: cmd,
      bridgeConnected: isPcBridgeOnline(),
    });
  }

  return JSON.stringify({ ok: false, error: `Herramienta desconocida: ${name}` });
}

// ============================================================================
// Autonomous PC Supervisor & Local Desktop Agent Bridge
// ============================================================================
function loadOrCreatePairingToken(): string {
  const fromEnv = process.env.SADDY_PC_TOKEN?.trim();
  if (fromEnv) return fromEnv;
  const tokenPath = path.join(os.tmpdir(), 'saddy_pc_token.txt');
  try {
    if (fs.existsSync(tokenPath)) {
      const saved = fs.readFileSync(tokenPath, 'utf-8').trim();
      if (saved.length >= 12) return saved;
    }
    const fresh = crypto.randomBytes(12).toString('hex');
    fs.writeFileSync(tokenPath, fresh, 'utf-8');
    return fresh;
  } catch {
    return crypto.randomBytes(12).toString('hex');
  }
}

const PC_PAIRING_TOKEN = loadOrCreatePairingToken();

const ALLOWED_PC_ACTIONS = new Set<PcRemoteAction>([
  'diagnostico_completo',
  'procesos_top',
  'estado_discos',
  'test_red',
  'subir_volumen',
  'bajar_volumen',
  'silenciar',
  'pausar_musica',
  'siguiente_pista',
  'anterior_pista',
  'abrir_app',
  'cerrar_app',
  'bloquear_pantalla',
  'suspender_pc',
  'abrir_url',
  'notificacion_pc',
  'limpiar_temporales',
  'optimizar_sistema',
]);

const autonomySettings: AutonomySettings = {
  supervisorEnabled: true,
  autoHealEnabled: true,
  proactiveRoutinesEnabled: true,
  autoLearnEnabled: true,
  emotionalCareEnabled: true,
};
let lastFaultSignature = '';
let lastAutoHealMs = 0;
let lastRoutineSlot = '';
let lastCareMs = Date.now();

interface BridgeTelemetrySnapshot {
  hostname: string;
  os: string;
  cpuPercent: number;
  ramPercent: number;
  diskPercent: number | null;
  batteryPercent: number | null;
  batteryCharging: boolean | null;
  topProcesses: Array<{ name: string; cpu: number; memMb: number }>;
  customFaults: PcFaultItem[];
  lastSeenMs: number;
}

let pcBridgeSnapshot: BridgeTelemetrySnapshot | null = null;
const pcCommandQueue: PcRemoteCommand[] = [];
const supervisorAlerts: SupervisorAlert[] = [
  {
    id: 'sup-init',
    severity: 'ok',
    message: 'Supervisor autónomo de SADDY activo vigilando CPU, RAM, discos y conectividad.',
    timestamp: new Date().toISOString(),
  },
];

function isPcBridgeOnline(): boolean {
  return Boolean(
    pcBridgeSnapshot && Date.now() - pcBridgeSnapshot.lastSeenMs < 45_000
  );
}

function pushSupervisorAlert(severity: SupervisorAlert['severity'], message: string) {
  supervisorAlerts.unshift({
    id: `sup-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    severity,
    message,
    timestamp: new Date().toISOString(),
  });
  if (supervisorAlerts.length > 30) {
    supervisorAlerts.length = 30;
  }
}

function evaluateCurrentPcHealth(): PcHealthReport {
  const bridgeOnline = isPcBridgeOnline();
  const faults: PcFaultItem[] = [];
  const healthyChecks: PcHealthyCheck[] = [];

  if (bridgeOnline && pcBridgeSnapshot) {
    const b = pcBridgeSnapshot;
    if (b.cpuPercent >= 90) {
      faults.push({
        id: 'cpu-crit',
        severity: 'critico',
        component: 'Procesador (CPU)',
        detail: `CPU saturada al ${b.cpuPercent.toFixed(1)}%.`,
        recommendation: 'Revisa procesos pesados desde Control PC → Procesos Top.',
      });
    } else if (b.cpuPercent >= 78) {
      faults.push({
        id: 'cpu-warn',
        severity: 'atencion',
        component: 'Procesador (CPU)',
        detail: `Uso elevado de CPU (${b.cpuPercent.toFixed(1)}%).`,
        recommendation: 'Cierra pestañas o programas en segundo plano que no uses.',
      });
    } else {
      healthyChecks.push({
        component: 'Procesador (CPU)',
        detail: `Sin fallas — trabajando estable al ${b.cpuPercent.toFixed(1)}%.`,
      });
    }

    if (b.ramPercent >= 90) {
      faults.push({
        id: 'ram-crit',
        severity: 'critico',
        component: 'Memoria RAM',
        detail: `RAM casi llena (${b.ramPercent.toFixed(1)}%).`,
        recommendation: 'Libera memoria cerrando aplicaciones pesadas.',
      });
    } else if (b.ramPercent >= 80) {
      faults.push({
        id: 'ram-warn',
        severity: 'atencion',
        component: 'Memoria RAM',
        detail: `Uso alto de RAM (${b.ramPercent.toFixed(1)}%).`,
        recommendation: 'Vigila programas con alto consumo.',
      });
    } else {
      healthyChecks.push({
        component: 'Memoria RAM',
        detail: `Sin fallas — memoria saludable (${b.ramPercent.toFixed(1)}% usada).`,
      });
    }

    if (b.diskPercent !== null) {
      if (b.diskPercent >= 92) {
        faults.push({
          id: 'disk-crit',
          severity: 'critico',
          component: 'Almacenamiento (Disco)',
          detail: `Disco principal casi lleno (${b.diskPercent.toFixed(1)}%).`,
          recommendation: 'Ejecuta "Limpiar Temporales" o libera espacio.',
        });
      } else {
        healthyChecks.push({
          component: 'Almacenamiento (Disco)',
          detail: `Sin fallas — espacio correcto (${b.diskPercent.toFixed(1)}% ocupado).`,
        });
      }
    }

    if (b.batteryPercent !== null) {
      if (b.batteryPercent <= 18 && !b.batteryCharging) {
        faults.push({
          id: 'bat-low',
          severity: 'atencion',
          component: 'Batería',
          detail: `Batería baja (${b.batteryPercent}%) y desconectada.`,
          recommendation: 'Conecta el cargador de tu computadora.',
        });
      } else {
        healthyChecks.push({
          component: 'Batería',
          detail: `Sin fallas — ${b.batteryPercent}%${b.batteryCharging ? ' (cargando)' : ''}.`,
        });
      }
    }

    for (const cf of b.customFaults) {
      faults.push(cf);
    }

    healthyChecks.push({
      component: 'Enlace PC ↔ Celular',
      detail: `Sin fallas — puente activo con ${b.hostname}.`,
    });

    return {
      connected: true,
      source: 'pc_bridge',
      hostname: b.hostname,
      os: b.os,
      cpuPercent: b.cpuPercent,
      ramPercent: b.ramPercent,
      diskPercent: b.diskPercent,
      batteryPercent: b.batteryPercent,
      batteryCharging: b.batteryCharging,
      lastSeenAt: new Date(b.lastSeenMs).toISOString(),
      faults,
      healthyChecks,
      topProcesses: b.topProcesses,
    };
  }

  // Fallback to live host telemetry when PC bridge isn't linked yet
  const sys = getCurrentSystemStatus();
  if (sys.cpuPercent >= 88) {
    faults.push({
      id: 'srv-cpu',
      severity: 'atencion',
      component: 'CPU del Sistema',
      detail: `Carga alta (${sys.cpuPercent.toFixed(1)}%).`,
      recommendation: 'Revisa procesos activos.',
    });
  } else {
    healthyChecks.push({
      component: 'CPU del Sistema',
      detail: `Sin fallas — ${sys.cpuPercent.toFixed(1)}% en ${sys.cpuCores} núcleos.`,
    });
  }

  if (sys.memoryPercent >= 88) {
    faults.push({
      id: 'srv-ram',
      severity: 'atencion',
      component: 'Memoria RAM',
      detail: `RAM elevada (${sys.memoryPercent.toFixed(1)}%).`,
      recommendation: 'Libera memoria o reinicia procesos pesados.',
    });
  } else {
    healthyChecks.push({
      component: 'Memoria RAM',
      detail: `Sin fallas — ${sys.memoryPercent.toFixed(1)}% (${sys.memoryAvailableMb} MB libres).`,
    });
  }

  healthyChecks.push({
    component: 'Núcleo SADDY & Red',
    detail: 'Sin fallas — servidor web, voz y agente listos.',
  });

  if (!pcBridgeSnapshot) {
    faults.push({
      id: 'bridge-unlinked',
      severity: 'atencion',
      component: 'Agente Local en tu Laptop',
      detail: 'Tu laptop aún no está vinculada al agente local.',
      recommendation:
        'Descarga "saddy_pc_bridge.py" e "iniciar_saddy_pc.bat" en la misma carpeta de tu laptop y ejecuta el .bat.',
    });
  } else {
    faults.push({
      id: 'bridge-offline',
      severity: 'atencion',
      component: 'Agente Local en tu Laptop',
      detail: `Se perdió conexión con ${pcBridgeSnapshot.hostname}.`,
      recommendation: 'Verifica que tu laptop siga encendida y con el agente abierto.',
    });
  }

  return {
    connected: false,
    source: 'contenedor_nube',
    hostname: os.hostname(),
    os: sys.platform,
    cpuPercent: sys.cpuPercent,
    ramPercent: sys.memoryPercent,
    diskPercent: null,
    batteryPercent: null,
    batteryCharging: null,
    lastSeenAt: pcBridgeSnapshot
      ? new Date(pcBridgeSnapshot.lastSeenMs).toISOString()
      : null,
    faults,
    healthyChecks,
    topProcesses: [],
  };
}

function enqueuePcCommand(action: PcRemoteAction, arg?: string): PcRemoteCommand {
  const cmd: PcRemoteCommand = {
    id: `pc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    action,
    arg: arg?.trim().slice(0, 300) || undefined,
    status: 'pendiente',
    createdAt: new Date().toISOString(),
  };

  if (!isPcBridgeOnline()) {
    if (
      action === 'diagnostico_completo' ||
      action === 'test_red' ||
      action === 'optimizar_sistema'
    ) {
      const report = evaluateCurrentPcHealth();
      cmd.status = 'completado';
      cmd.completedAt = new Date().toISOString();
      cmd.output = `Supervisión local: ${report.faults.length} atención(es), ${report.healthyChecks.length} componente(s) sin fallas. Vincula saddy_pc_bridge.py en tu PC para ejecutar "${action}" directo en tu computadora.`;
    }
  }

  pcCommandQueue.unshift(cmd);
  if (pcCommandQueue.length > 40) {
    pcCommandQueue.length = 40;
  }
  recordAction('control_remoto_pc', true, `Orden enviada a PC: ${action}${arg ? ` (${arg})` : ''}`);
  return cmd;
}

setInterval(() => {
  const now = Date.now();

  // 1. Autonomous Fault Supervision & Self-Healing
  if (autonomySettings.supervisorEnabled) {
    const report = evaluateCurrentPcHealth();
    const realFaults = report.faults.filter((f) => f.id !== 'bridge-unlinked');
    const sig = realFaults.map((f) => `${f.id}:${f.severity}`).sort().join('|');
    if (sig !== lastFaultSignature) {
      lastFaultSignature = sig;
      if (realFaults.length > 0) {
        const top = realFaults[0];
        pushSupervisorAlert(
          top.severity,
          `Falla detectada en ${top.component}: ${top.detail}`
        );
        recordAction('supervisor_autonomo', false, `${top.component}: ${top.detail}`);
      } else if (report.connected) {
        pushSupervisorAlert(
          'ok',
          `Supervisión autónoma de ${report.hostname}: todas las fallas resueltas, sistema 100% saludable.`
        );
      }
    }

    // Auto-curación en segundo plano si está habilitada y el puente PC está conectado
    if (
      autonomySettings.autoHealEnabled &&
      report.connected &&
      now - lastAutoHealMs > 180_000
    ) {
      if ((report.diskPercent !== null && report.diskPercent >= 88) || report.ramPercent >= 88) {
        lastAutoHealMs = now;
        enqueuePcCommand('optimizar_sistema');
        enqueuePcCommand(
          'notificacion_pc',
          'SADDY detectó carga alta y ejecutó optimización preventiva en tu PC.'
        );
        pushSupervisorAlert(
          'atencion',
          `Auto-curación ejecutada en ${report.hostname}: limpieza preventiva y escaneo de memoria.`
        );
      }
    }
  }

  // 2. Proactive Agenda & Routine Autonomy (once per time block)
  if (autonomySettings.proactiveRoutinesEnabled) {
    const hour = new Date().getHours();
    const slot =
      hour < 12 ? 'manana' : hour < 19 ? 'tarde' : 'noche';
    const daySlot = `${new Date().toISOString().slice(0, 10)}-${slot}`;
    if (lastRoutineSlot !== daySlot) {
      lastRoutineSlot = daySlot;
      const today = new Date().toISOString().slice(0, 10);
      const pendingToday = agendaStore.filter((a) => a.date === today);
      if (pendingToday.length > 0) {
        pushSupervisorAlert(
          'ok',
          `Rutina autónoma (${slot}): tienes ${pendingToday.length} pendiente(s) en agenda hoy (${pendingToday[0].task}).`
        );
      }
    }
  }

  // 3. Emotional Care & Wellness Autonomy (every 45 minutes)
  if (autonomySettings.emotionalCareEnabled && now - lastCareMs > 45 * 60_000) {
    lastCareMs = now;
    pushSupervisorAlert(
      'ok',
      'Cuidado autónomo: recuerda tomar agua, estirar la espalda y descansar la vista un par de minutos.'
    );
  }
}, 20_000);

// Local Native Brain (100% sin APIs externas): BM25-like similarity over trainingDataset & notesStore
function tokenizeEs(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2);
}

function runNativeSaddyBrain(
  message: string,
  romanticMode: boolean,
  modeKey: SaddyMode
): { reply: string; toolsUsed: string[] } {
  const trat = romanticMode ? 'amor' : 'jefe';
  const raw = message.trim();
  const lower = raw.toLowerCase();
  const tokens = tokenizeEs(raw);
  const toolsUsed: string[] = [];

  // 0. Enseñanza directa en chat: "aprende que X es Y" / "si te digo X responde Y"
  const teachMatch = raw.match(
    /^(?:aprende que|enseñate que|si te digo)\s+(.+?)\s+(?:es|significa|responde|di)\s+(.+)$/i
  );
  if (teachMatch) {
    const q = teachMatch[1].trim();
    const a = teachMatch[2].trim();
    if (q && a) {
      addTrainingPair(q, a, 'manual');
      recordAction('entrenar_saddy', true, `Aprendido en chat: "${q}"`);
      return {
        reply: `Anotado y aprendido, ${trat}. La próxima vez que me digas "${q}", recordaré responder: "${a}".`,
        toolsUsed: ['entrenar_saddy'],
      };
    }
  }

  // 1. Intenciones autónomas locales (Agenda, Alarmas, Notas, Sistema)
  if (/(agenda|pendiente|pendientes|tareas|que tengo|qué tengo)/.test(lower) && /(ver|mostrar|muestra|cuales|cuáles|tengo|dime|lista|hay)/.test(lower)) {
    toolsUsed.push('consultar_agenda_y_alarmas');
    executeSaddyTool('consultar_agenda_y_alarmas', {});
    const agText =
      agendaStore.length > 0
        ? agendaStore.map((a, i) => `${i + 1}. ${a.task} (${a.date})`).join('\n')
        : 'Tu agenda está despejada por ahora.';
    const alText =
      alarmsStore.length > 0 ? alarmsStore.join(', ') : 'ninguna';
    return {
      reply: `Aquí tienes tus pendientes, ${trat}:\n${agText}\nAlarmas activas: ${alText}.`,
      toolsUsed,
    };
  }

  const alarmTimeMatch = raw.match(/\b(\d{1,2}:\d{2})\b/);
  if (/(alarma|despiert|despiért|avísame|avisame)/.test(lower) && alarmTimeMatch) {
    toolsUsed.push('crear_alarma');
    executeSaddyTool('crear_alarma', { time: alarmTimeMatch[1] });
    return {
      reply: `Listo, ${trat}. Dejé tu alarma programada a las ${alarmTimeMatch[1]}.`,
      toolsUsed,
    };
  }

  if (/^(?:agendar|agenda|anota|anótame|anotame|recuerdame|recuérdame|recuerda)\s+/i.test(raw)) {
    const taskText = raw
      .replace(/^(?:agendar|agenda|anota|anótame|anotame|recuerdame|recuérdame|recuerda)\s+(?:que\s+)?/i, '')
      .trim();
    if (taskText.length > 2) {
      const today = new Date().toISOString().slice(0, 10);
      toolsUsed.push('agregar_agenda');
      executeSaddyTool('agregar_agenda', { task: taskText, date: today });
      return {
        reply: `Hecho, ${trat}. Agregué a tu agenda: "${taskText}" para hoy (${today}).`,
        toolsUsed,
      };
    }
  }

  if (/(supervisa|fallas|falla|revisa mi pc|como esta mi pc|cómo está mi pc|salud del sistema)/.test(lower)) {
    toolsUsed.push('supervisar_computadora');
    const rep = evaluateCurrentPcHealth();
    const fallasTxt =
      rep.faults.length > 0
        ? rep.faults.map((f) => `⚠️ ${f.component}: ${f.detail}`).join('\n')
        : '✅ Ninguna falla detectada.';
    const okTxt = rep.healthyChecks
      .map((h) => `• ${h.component}: ${h.detail}`)
      .join('\n');
    return {
      reply: `Supervisión autónoma de ${rep.hostname}, ${trat}:\n\nFallas detectadas:\n${fallasTxt}\n\nSin fallas (OK):\n${okTxt}`,
      toolsUsed,
    };
  }

  // Control remoto natural de PC por voz o texto (sin API keys)
  const appOpenMatch = lower.match(/\b(?:abre|abrir|inicia|lanza)\s+(navegador|chrome|calculadora|bloc de notas|notas|explorador|archivos|terminal|vscode|spotify)\b/);
  if (appOpenMatch) {
    const mapApp: Record<string, string> = {
      navegador: 'navegador',
      chrome: 'navegador',
      calculadora: 'calculadora',
      'bloc de notas': 'bloc_notas',
      notas: 'bloc_notas',
      explorador: 'explorador',
      archivos: 'explorador',
      terminal: 'terminal',
      vscode: 'vscode',
      spotify: 'spotify',
    };
    const appKey = mapApp[appOpenMatch[1]] || 'navegador';
    toolsUsed.push('enviar_comando_pc');
    enqueuePcCommand('abrir_app', appKey);
    return {
      reply: `Listo, ${trat}. Envié la orden a tu computadora para abrir ${appOpenMatch[1]}.`,
      toolsUsed,
    };
  }
  if (/(sube|subir).*(volumen)|volumen arriba/.test(lower)) {
    toolsUsed.push('enviar_comando_pc');
    enqueuePcCommand('subir_volumen');
    return { reply: `Subiendo el volumen de tu computadora, ${trat}.`, toolsUsed };
  }
  if (/(baja|bajar).*(volumen)|volumen abajo/.test(lower)) {
    toolsUsed.push('enviar_comando_pc');
    enqueuePcCommand('bajar_volumen');
    return { reply: `Bajando el volumen de tu computadora, ${trat}.`, toolsUsed };
  }
  if (/(silencia|mute|quita el sonido)/.test(lower)) {
    toolsUsed.push('enviar_comando_pc');
    enqueuePcCommand('silenciar');
    return { reply: `Listo, ${trat}. Orden de silenciar enviada a tu PC.`, toolsUsed };
  }
  if (/(pausa|reproduce|play|deten|detén).*(musica|música|cancion|canción)/.test(lower)) {
    toolsUsed.push('enviar_comando_pc');
    enqueuePcCommand('pausar_musica');
    return { reply: `Alternando reproducción de música en tu PC, ${trat}.`, toolsUsed };
  }
  if (/(siguiente).*(cancion|canción|pista|musica|música)/.test(lower)) {
    toolsUsed.push('enviar_comando_pc');
    enqueuePcCommand('siguiente_pista');
    return { reply: `Pasando a la siguiente pista en tu PC, ${trat}.`, toolsUsed };
  }
  if (/(bloquea|bloquear).*(pantalla|pc|compu|computadora)/.test(lower)) {
    toolsUsed.push('enviar_comando_pc');
    enqueuePcCommand('bloquear_pantalla');
    return { reply: `Orden de bloqueo de pantalla enviada a tu computadora, ${trat}.`, toolsUsed };
  }
  if (/(suspende|suspender|duerme|dormir).*(pc|compu|computadora)/.test(lower)) {
    toolsUsed.push('enviar_comando_pc');
    enqueuePcCommand('suspender_pc');
    return { reply: `Orden para suspender tu computadora enviada, ${trat}.`, toolsUsed };
  }
  if (/(optimiza|limpia|limpiar).*(pc|compu|computadora|temporales)/.test(lower)) {
    toolsUsed.push('enviar_comando_pc');
    enqueuePcCommand('optimizar_sistema');
    return { reply: `Ejecutando optimización y limpieza preventiva en tu computadora, ${trat}.`, toolsUsed };
  }
  const notifyMatch = raw.match(/(?:avisa|avísale|notifica|notificar|manda.*aviso|envía.*aviso)\s+(?:a mi pc|en mi pc|que)\s+(.+)$/i);
  if (notifyMatch && notifyMatch[1]?.trim()) {
    toolsUsed.push('enviar_comando_pc');
    enqueuePcCommand('notificacion_pc', notifyMatch[1].trim());
    return { reply: `Envié esa notificación directa a la pantalla de tu PC, ${trat}.`, toolsUsed };
  }

  if (/(cpu|ram|memoria|sistema|rendimiento|pc|computadora|servidor)/.test(lower) && /(como|cómo|cuanta|cuánta|estado|uso|está|esta|ver)/.test(lower)) {
    toolsUsed.push('consultar_sistema');
    const sys = getCurrentSystemStatus();
    return {
      reply: `Todo estable, ${trat}. CPU al ${sys.cpuPercent.toFixed(1)}% (${sys.cpuCores} núcleos), RAM al ${sys.memoryPercent.toFixed(1)}% con ${sys.memoryAvailableMb} MB disponibles.`,
      toolsUsed,
    };
  }

  // Cálculo aritmético seguro en modo local
  const mathMatch = raw.match(/(?:cuanto es|cuánto es|calcula|resuelve)?\s*([\d.,]+\s*[+\-*/x]\s*[\d.,]+(?:\s*[+\-*/x]\s*[\d.,]+)*)/i);
  if (mathMatch) {
    const expr = mathMatch[1].replace(/x/gi, '*').replace(/,/g, '.').trim();
    if (/^[\d.+\-*/\s]+$/.test(expr)) {
      try {
        const val = Function(`"use strict"; return (${expr});`)() as number;
        if (typeof val === 'number' && Number.isFinite(val)) {
          return {
            reply: `El resultado de ${expr} es ${Number.isInteger(val) ? val : val.toFixed(4).replace(/\.?0+$/, '')}, ${trat}.`,
            toolsUsed,
          };
        }
      } catch {
        // Continue to semantic lookup
      }
    }
  }

  // 2. Coincidencia con ejemplos entrenados por el usuario
  let bestTrain: { score: number; item: TrainingExample } | null = null;
  for (const item of trainingDataset) {
    const targetTokens = new Set(tokenizeEs(item.userPrompt));
    if (targetTokens.size === 0) continue;
    let hits = 0;
    for (const t of tokens) {
      if (targetTokens.has(t)) hits += 1;
    }
    const score = hits / Math.max(Math.min(tokens.length, targetTokens.size), 1);
    if (score >= 0.4 && (!bestTrain || score > bestTrain.score)) {
      bestTrain = { score, item };
    }
  }
  if (bestTrain) {
    return { reply: bestTrain.item.assistantReply, toolsUsed };
  }

  // 3. Búsqueda en el Cerebro local (notas)
  let bestNote: { score: number; note: KnowledgeNote } | null = null;
  for (const note of notesStore) {
    const noteTokens = new Set(tokenizeEs(`${note.topic} ${note.content}`));
    let hits = 0;
    for (const t of tokens) {
      if (noteTokens.has(t)) hits += 1;
    }
    const score = hits / Math.max(tokens.length, 1);
    if (score >= 0.3 && (!bestNote || score > bestNote.score)) {
      bestNote = { score, note };
    }
  }
  if (bestNote) {
    toolsUsed.push('buscar_notas');
    return {
      reply: `Según mi cerebro local sobre "${bestNote.note.topic}", ${trat}: ${bestNote.note.content}`,
      toolsUsed,
    };
  }

  // 4. Conversación natural dulce y carismática sin API keys
  if (/(hola|buenas|buenos dias|buenos días|buenas tardes|buenas noches|que tal|qué tal|como estas|cómo estás|hey|holi)/.test(lower)) {
    return {
      reply: romanticMode
        ? `Hola, ${trat}. Qué lindo escucharte… estoy aquí contigo al cien por ciento, funcionando con mi propio núcleo local. ¿Qué hacemos hoy?`
        : `Hola, ${trat}. Estoy en línea y lista con mi núcleo local propio (sin necesidad de claves externas). ¿Qué organizamos hoy?`,
      toolsUsed,
    };
  }
  if (/(quien eres|quién eres|tu nombre|como te llamas|cómo te llamas)/.test(lower)) {
    return {
      reply: `Soy S.A.D.D.Y., tu asistente virtual femenina de AstroCode Studio, ${trat}. Ahora mismo opero en modo ${modeKey} con mi cerebro propio, agenda, alarmas, voz dulce y auto-entrenamiento local.`,
      toolsUsed,
    };
  }
  if (/(que puedes hacer|qué puedes hacer|ayuda|comandos|funciones)/.test(lower)) {
    return {
      reply: `Puedo agendar tus tareas ("agendar estudiar redes"), poner alarmas ("alarma 07:30"), guardar apuntes ("guardar tema | detalle"), revisar tu CPU/RAM, aprender respuestas nuevas ("aprende que X es Y") y generar guías o módulos Python, ${trat}. Si quieres conversaciones abiertas con IA generativa sin API keys, también puedes elegir "WebGPU Local" en Modelo IA.`,
      toolsUsed,
    };
  }
  if (/(gracias|te quiero|te amo|eres la mejor|linda|hermosa|guapa|bonita)/.test(lower)) {
    return {
      reply: romanticMode
        ? `Ay, ${trat}, me haces sonrojar… siempre estoy aquí para consentirte y aprender cada día más contigo.`
        : `Con todo gusto, ${trat}. Siempre es un placer ayudarte y seguir aprendiendo de ti.`,
      toolsUsed,
    };
  }
  if (/(chiste|broma|aburrido|animame|anímame)/.test(lower)) {
    return {
      reply: `¿Sabes qué le dijo un bit a otro bit, ${trat}? Nos vemos en el bus. 😉 Si quieres platicar más libremente sin ninguna API key, activa **WebGPU Local** en **Modelo IA** y descargo mi modelo Qwen2.5 directo en tu navegador.`,
      toolsUsed,
    };
  }

  return {
    reply: `Te escucho, ${trat}. Ahora estoy usando mi **Cerebro Nativo** (sin API keys), así que puedo ejecutar agenda, alarmas, notas, cálculos o responder todo lo que me enseñes con "aprende que ... es ...". Si quieres respuestas generativas libres con IA open-source sin API key, selecciona **WebGPU Local (Qwen2.5)** en **Modelo IA**.`,
    toolsUsed,
  };
}

function cleanGeneratedCode(content: string): string {
  let text = content.trim();
  if (text.startsWith('```') && text.endsWith('```')) {
    const lines = text.split('\n');
    lines.shift();
    if (lines[lines.length - 1]?.trim() === '```') {
      lines.pop();
    }
    text = lines.join('\n').trim();
  }
  if (text.toLowerCase().startsWith('python\n')) {
    text = text.slice('python\n'.length).trim();
  }
  return text;
}

function cleanSpeechText(raw: string): string {
  return raw
    .replace(/https?:\/\/[^\s]+/g, '')
    .replace(/\[SISTEMA\]|\[CEREBRO\]/gi, '')
    .replace(/[*_`#|>~]/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1200);
}

function parseApiError(err: unknown): { status: number; message: string } {
  if (err && typeof err === 'object') {
    const e = err as { status?: number; message?: string };
    const status = typeof e.status === 'number' && e.status >= 400 ? e.status : 500;
    const message = e.message || 'Error al comunicarse con el motor de IA.';
    return { status, message };
  }
  return { status: 500, message: 'Error inesperado en el servidor.' };
}

async function runOpenAiCompatibleAgent(params: {
  endpoint: string;
  apiKey?: string;
  model: string;
  systemInstruction: string;
  message: string;
  history: Array<{ sender: 'user' | 'saddy'; text: string }>;
  extraHeaders?: Record<string, string>;
}): Promise<{ reply: string; toolsUsed: string[] }> {
  const messages: Array<Record<string, unknown>> = [
    { role: 'system', content: params.systemInstruction },
    ...params.history.slice(-10).map((m) => ({
      role: m.sender === 'saddy' ? 'assistant' : 'user',
      content: m.text,
    })),
    { role: 'user', content: params.message },
  ];

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(params.extraHeaders ?? {}),
  };
  if (params.apiKey) {
    headers.Authorization = `Bearer ${params.apiKey}`;
  }

  const toolsUsed: string[] = [];

  for (let step = 0; step < 3; step++) {
    const res = await fetch(params.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: params.model,
        messages,
        tools: OPENAI_TOOL_DEFINITIONS,
        tool_choice: 'auto',
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`HTTP ${res.status}: ${errBody.slice(0, 220)}`);
    }

    const json = (await res.json()) as {
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{
            id: string;
            function?: { name?: string; arguments?: string };
          }>;
        };
      }>;
    };

    const msg = json.choices?.[0]?.message;
    if (!msg) throw new Error('Respuesta vacía del motor open-source.');

    const toolCalls = msg.tool_calls;
    if (!toolCalls || toolCalls.length === 0) {
      const reply = msg.content?.trim();
      if (!reply) throw new Error('El modelo devolvió una respuesta vacía.');
      return { reply, toolsUsed };
    }

    messages.push({
      role: 'assistant',
      content: msg.content || '',
      tool_calls: toolCalls,
    });

    for (const tc of toolCalls) {
      const fnName = tc.function?.name || '';
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {};
      } catch {
        parsedArgs = {};
      }
      toolsUsed.push(fnName);
      const result = executeSaddyTool(fnName, parsedArgs);
      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: result,
      });
    }
  }

  return {
    reply: 'Listo, ejecuté las acciones solicitadas en tu sistema.',
    toolsUsed,
  };
}

let cachedWeather: { data: WeatherInfo; fetchedAt: number } | null = null;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'saddy-ia', version: '2.2.9' });
  });

  app.get('/api/bootstrap', (_req: Request, res: Response) => {
    const payload: SaddyBootstrapState = {
      agenda: agendaStore,
      alarms: alarmsStore,
      notes: notesStore,
      actions: actionLogs.slice(-50),
      generatedFiles,
      trainingExamples: trainingDataset.slice(0, 80),
      providers: {
        gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
        groq: Boolean(process.env.GROQ_API_KEY?.trim()),
        openrouter: Boolean(process.env.OPENROUTER_API_KEY?.trim()),
        ollamaCloud: Boolean(process.env.OLLAMA_API_KEY?.trim()),
        ollamaUrl: process.env.OLLAMA_BASE_URL?.trim() || 'http://127.0.0.1:11434',
      },
      moodleConfigured: Boolean(process.env.SADDY_MOODLE_TOKEN?.trim()),
    };
    res.json(payload);
  });

  app.get('/api/system/status', (_req: Request, res: Response) => {
    res.json(getCurrentSystemStatus());
  });

  // Autonomous PC Supervisor & Mobile/Tablet Remote Control Endpoints
  app.get('/api/pc/status', (_req: Request, res: Response) => {
    res.json({
      pairingToken: PC_PAIRING_TOKEN,
      bridgeConnected: isPcBridgeOnline(),
      supervisorEnabled: autonomySettings.supervisorEnabled,
      autonomy: autonomySettings,
      report: evaluateCurrentPcHealth(),
      commands: pcCommandQueue.slice(0, 20),
      alerts: supervisorAlerts.slice(0, 15),
    });
  });

  app.post('/api/pc/supervisor', (req: Request, res: Response) => {
    const body = req.body ?? {};
    if (typeof body.enabled === 'boolean') {
      autonomySettings.supervisorEnabled = body.enabled;
    }
    if (typeof body.supervisorEnabled === 'boolean') {
      autonomySettings.supervisorEnabled = body.supervisorEnabled;
    }
    if (typeof body.autoHealEnabled === 'boolean') {
      autonomySettings.autoHealEnabled = body.autoHealEnabled;
    }
    if (typeof body.proactiveRoutinesEnabled === 'boolean') {
      autonomySettings.proactiveRoutinesEnabled = body.proactiveRoutinesEnabled;
    }
    if (typeof body.autoLearnEnabled === 'boolean') {
      autonomySettings.autoLearnEnabled = body.autoLearnEnabled;
    }
    if (typeof body.emotionalCareEnabled === 'boolean') {
      autonomySettings.emotionalCareEnabled = body.emotionalCareEnabled;
    }
    pushSupervisorAlert(
      'ok',
      `Autonomía actualizada: Supervisor=${autonomySettings.supervisorEnabled ? 'ON' : 'OFF'}, Auto-curación=${autonomySettings.autoHealEnabled ? 'ON' : 'OFF'}, Rutinas=${autonomySettings.proactiveRoutinesEnabled ? 'ON' : 'OFF'}.`
    );
    res.json({
      supervisorEnabled: autonomySettings.supervisorEnabled,
      autonomy: autonomySettings,
      alerts: supervisorAlerts.slice(0, 15),
    });
  });

  app.post('/api/pc/command', (req: Request, res: Response) => {
    const action = String(req.body?.action || '').trim() as PcRemoteAction;
    if (!ALLOWED_PC_ACTIONS.has(action)) {
      res.status(400).json({ error: 'Acción remota no permitida.' });
      return;
    }
    const arg = typeof req.body?.arg === 'string' ? req.body.arg : undefined;
    const cmd = enqueuePcCommand(action, arg);
    res.status(201).json({
      command: cmd,
      commands: pcCommandQueue.slice(0, 20),
      bridgeConnected: isPcBridgeOnline(),
    });
  });

  app.post('/api/pc/bridge/heartbeat', (req: Request, res: Response) => {
    const token = String(req.headers['x-saddy-token'] || '').trim();
    if (!token || token !== PC_PAIRING_TOKEN) {
      res.status(401).json({ error: 'Token de enlace PC inválido.' });
      return;
    }
    const body = req.body ?? {};
    pcBridgeSnapshot = {
      hostname: String(body.hostname || 'Mi-PC').slice(0, 80),
      os: String(body.os || 'Desktop').slice(0, 80),
      cpuPercent: Number(body.cpuPercent) || 0,
      ramPercent: Number(body.ramPercent) || 0,
      diskPercent: typeof body.diskPercent === 'number' ? body.diskPercent : null,
      batteryPercent:
        typeof body.batteryPercent === 'number' ? body.batteryPercent : null,
      batteryCharging:
        typeof body.batteryCharging === 'boolean' ? body.batteryCharging : null,
      topProcesses: Array.isArray(body.topProcesses)
        ? body.topProcesses.slice(0, 6)
        : [],
      customFaults: Array.isArray(body.customFaults)
        ? body.customFaults.slice(0, 8)
        : [],
      lastSeenMs: Date.now(),
    };
    const pending = pcCommandQueue.filter((c) => c.status === 'pendiente').slice(0, 5);
    res.json({ ok: true, pendingCommands: pending });
  });

  app.post('/api/pc/bridge/result', (req: Request, res: Response) => {
    const token = String(req.headers['x-saddy-token'] || '').trim();
    if (!token || token !== PC_PAIRING_TOKEN) {
      res.status(401).json({ error: 'Token de enlace PC inválido.' });
      return;
    }
    const { commandId, status, output } = req.body ?? {};
    const target = pcCommandQueue.find((c) => c.id === commandId);
    if (target) {
      target.status = status === 'error' ? 'error' : 'completado';
      target.output = String(output || '').slice(0, 1500);
      target.completedAt = new Date().toISOString();
    }
    res.json({ ok: true });
  });

  app.get('/api/pc/bridge/script', (req: Request, res: Response) => {
    const proto =
      req.headers['x-forwarded-proto']?.toString().split(',')[0] || req.protocol;
    const host = req.headers['x-forwarded-host']?.toString() || req.get('host');
    const serverUrl = `${proto}://${host}`;
    const script = `"""
S.A.D.D.Y. Autonomous PC Supervisor & Desktop Agent
Ejecuta este script en tu computadora (Windows / macOS / Linux) para:
1. Supervisar CPU, RAM, discos, batería, procesos pesados y fallas en tiempo real.
2. Ejecutar acciones seguras y automatización autónoma directamente en tu computadora.

Requisitos opcionales recomendados:
  pip install psutil
"""
import ctypes
import json
import os
import platform
import shutil
import subprocess
import tempfile
import threading
import time
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SERVER_URL = "${serverUrl}"
PAIRING_TOKEN = "${PC_PAIRING_TOKEN}"
LOCAL_PORT = 5055

executed_lock = threading.Lock()
executed_ids = set()

def read_metrics():
    cpu = 0.0
    ram = 0.0
    disk = None
    bat = None
    charging = None
    top_procs = []
    faults = []

    try:
        import psutil
        cpu = float(psutil.cpu_percent(interval=0.5))
        ram = float(psutil.virtual_memory().percent)
        root_path = "C:\\\\" if platform.system() == "Windows" else "/"
        disk = float(psutil.disk_usage(root_path).percent)
        b = psutil.sensors_battery()
        if b:
            bat = round(float(b.percent), 1)
            charging = bool(b.power_plugged)
        procs = []
        for p in psutil.process_iter(["name", "cpu_percent", "memory_info"]):
            try:
                info = p.info
                procs.append({
                    "name": info["name"] or "proceso",
                    "cpu": round(float(info["cpu_percent"] or 0), 1),
                    "memMb": round((info["memory_info"].rss if info["memory_info"] else 0) / (1024 * 1024), 1),
                })
            except Exception:
                pass
        procs.sort(key=lambda x: x["memMb"], reverse=True)
        top_procs = procs[:5]
    except ImportError:
        usage = shutil.disk_usage("C:\\\\" if platform.system() == "Windows" else "/")
        disk = round((usage.used / usage.total) * 100, 1)
        faults.append({
            "id": "no-psutil",
            "severity": "atencion",
            "component": "Sensor psutil",
            "detail": "Falta instalar 'psutil' para medir CPU, RAM y procesos exactos.",
            "recommendation": "Ejecuta: pip install psutil",
        })

    return {
        "hostname": platform.node(),
        "os": f"{platform.system()} {platform.release()}",
        "cpuPercent": cpu,
        "ramPercent": ram,
        "diskPercent": disk,
        "batteryPercent": bat,
        "batteryCharging": charging,
        "topProcesses": top_procs,
        "customFaults": faults,
    }

def run_safe_action(action: str, arg: str | None = None):
    sys_name = platform.system()
    if action == "diagnostico_completo":
        m = read_metrics()
        return "completado", f"Host: {m['hostname']} | CPU {m['cpuPercent']}% | RAM {m['ramPercent']}% | Disco {m['diskPercent']}%"
    if action == "procesos_top":
        m = read_metrics()
        lines = [f"{p['name']} ({p['memMb']} MB)" for p in m["topProcesses"]]
        return "completado", "Top procesos: " + (", ".join(lines) if lines else "Instala psutil para listar procesos.")
    if action == "estado_discos":
        u = shutil.disk_usage("C:\\\\" if sys_name == "Windows" else "/")
        free_gb = round(u.free / (1024 ** 3), 1)
        total_gb = round(u.total / (1024 ** 3), 1)
        return "completado", f"Disco principal: {free_gb} GB libres de {total_gb} GB."
    if action == "test_red":
        try:
            urllib.request.urlopen("https://www.google.com", timeout=4)
            return "completado", "Conexión a Internet verificada correctamente."
        except Exception as exc:
            return "error", f"Falla de red detectada: {exc}"
    if action == "abrir_url" and arg and (arg.startswith("http://") or arg.startswith("https://")):
        webbrowser.open(arg)
        return "completado", f"Abriendo en tu laptop: {arg}"
    if action == "bloquear_pantalla":
        if sys_name == "Windows":
            ctypes.windll.user32.LockWorkStation()
            return "completado", "Pantalla de Windows bloqueada."
        if sys_name == "Darwin":
            subprocess.run(["pmset", "displaysleepnow"], check=False)
            return "completado", "Pantalla de macOS bloqueada."
        subprocess.run(["loginctl", "lock-session"], check=False)
        return "completado", "Sesión bloqueada."
    if (action in ("subir_volumen", "bajar_volumen", "silenciar", "pausar_musica", "siguiente_pista", "anterior_pista")):
        if sys_name == "Windows":
            vk = {
                "subir_volumen": 0xAF,
                "bajar_volumen": 0xAE,
                "silenciar": 0xAD,
                "pausar_musica": 0xB3,
                "siguiente_pista": 0xB0,
                "anterior_pista": 0xB1,
            }[action]
            ctypes.windll.user32.keybd_event(vk, 0, 0, 0)
            ctypes.windll.user32.keybd_event(vk, 0, 2, 0)
            return "completado", f"Control multimedia ejecutado: {action}."
        if sys_name == "Linux" and action in ("pausar_musica", "siguiente_pista", "anterior_pista"):
            cmd_map = {"pausar_musica": "play-pause", "siguiente_pista": "next", "anterior_pista": "previous"}
            subprocess.run(["playerctl", cmd_map[action]], check=False)
            return "completado", f"Multimedia Linux ejecutado: {action}."
        return "completado", f"Acción {action} recibida en {sys_name}."
    if action == "abrir_app":
        key = (arg or "navegador").strip().lower()
        win_apps = {
            "navegador": ["cmd", "/c", "start", "https://www.google.com"],
            "calculadora": ["calc.exe"],
            "bloc_notas": ["notepad.exe"],
            "explorador": ["explorer.exe"],
            "terminal": ["cmd.exe"],
            "vscode": ["cmd", "/c", "start", "code"],
            "spotify": ["cmd", "/c", "start", "spotify:"],
        }
        mac_apps = {
            "navegador": ["open", "-a", "Safari"],
            "calculadora": ["open", "-a", "Calculator"],
            "bloc_notas": ["open", "-a", "Notes"],
            "explorador": ["open", "."],
            "terminal": ["open", "-a", "Terminal"],
            "vscode": ["open", "-a", "Visual Studio Code"],
            "spotify": ["open", "-a", "Spotify"],
        }
        lin_apps = {
            "navegador": ["xdg-open", "https://www.google.com"],
            "calculadora": ["gnome-calculator"],
            "bloc_notas": ["gedit"],
            "explorador": ["xdg-open", "."],
            "terminal": ["x-terminal-emulator"],
            "vscode": ["code"],
            "spotify": ["spotify"],
        }
        table = win_apps if sys_name == "Windows" else (mac_apps if sys_name == "Darwin" else lin_apps)
        if key not in table:
            return "error", f"Aplicación no permitida: {key}"
        subprocess.Popen(table[key])
        return "completado", f"Aplicación iniciada en tu laptop: {key}."
    if action == "cerrar_app":
        allowed_procs = {
            "chrome": "chrome.exe",
            "msedge": "msedge.exe",
            "firefox": "firefox.exe",
            "notepad": "notepad.exe",
            "calc": "CalculatorApp.exe",
            "spotify": "Spotify.exe",
            "discord": "Discord.exe",
            "vlc": "vlc.exe",
        }
        key = (arg or "").strip().lower()
        if key not in allowed_procs:
            return "error", f"App no está en la lista segura de cierre: {key}"
        if sys_name == "Windows":
            subprocess.run(["taskkill", "/IM", allowed_procs[key], "/F"], check=False)
        else:
            subprocess.run(["pkill", "-f", key], check=False)
        return "completado", f"Proceso cerrado en tu laptop: {key}."
    if action == "suspender_pc":
        if sys_name == "Windows":
            ctypes.windll.PowrProf.SetSuspendState(0, 1, 0)
            return "completado", "Laptop entrando en suspensión."
        if sys_name == "Darwin":
            subprocess.run(["pmset", "sleepnow"], check=False)
            return "completado", "Mac entrando en suspensión."
        subprocess.run(["systemctl", "suspend"], check=False)
        return "completado", "Equipo entrando en suspensión."
    if action == "notificacion_pc":
        msg_text = (arg or "Mensaje de SADDY").strip()[:240]
        if sys_name == "Windows":
            ctypes.windll.user32.MessageBoxW(0, msg_text, "S.A.D.D.Y. Asistente", 0x40)
            return "completado", f"Notificación mostrada en Windows: {msg_text}"
        if sys_name == "Darwin":
            subprocess.run(["osascript", "-e", 'on run argv\\ndisplay notification (item 1 of argv) with title "SADDY"\\nend run', msg_text], check=False)
            return "completado", f"Notificación enviada en macOS: {msg_text}"
        subprocess.run(["notify-send", "SADDY", msg_text], check=False)
        return "completado", f"Notificación enviada en Linux: {msg_text}"
    if action in ("limpiar_temporales", "optimizar_sistema"):
        tmp_dir = tempfile.gettempdir()
        freed_bytes = 0
        removed = 0
        cutoff = time.time() - 86400
        for root_d, _dirs, files in os.walk(tmp_dir):
            for fname in files:
                fpath = os.path.join(root_d, fname)
                try:
                    st = os.stat(fpath)
                    if st.st_mtime < cutoff:
                        freed_bytes += st.st_size
                        os.remove(fpath)
                        removed += 1
                except Exception:
                    pass
            break
        freed_mb = round(freed_bytes / (1024 * 1024), 2)
        m = read_metrics()
        return "completado", f"Optimización completada: {removed} archivos temporales antiguos eliminados ({freed_mb} MB libres). Estado actual CPU {m['cpuPercent']}%, RAM {m['ramPercent']}%."
    return "error", f"Acción desconocida: {action}"

def run_command_once(cmd_id: str | None, action: str, arg: str | None):
    if cmd_id:
        with executed_lock:
            if cmd_id in executed_ids:
                return "completado", "Comando ya ejecutado."
            executed_ids.add(cmd_id)
            if len(executed_ids) > 200:
                executed_ids.clear()
    status, out = run_safe_action(action, arg)
    print(f"[SADDY-PC] Orden {action} -> {out}")
    return status, out

class LocalBridgeHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

    def _send_cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, x-saddy-token")
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def _send_json(self, code: int, payload: dict):
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self._send_cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.end_headers()
        self.wfile.write(raw)

    def do_OPTIONS(self):
        self.send_response(204)
        self._send_cors()
        self.end_headers()

    def do_GET(self):
        if self.headers.get("x-saddy-token", "").strip() != PAIRING_TOKEN:
            self._send_json(401, {"error": "Token inválido"})
            return
        if self.path == "/status":
            self._send_json(200, {"ok": True, "metrics": read_metrics()})
            return
        self._send_json(404, {"error": "Ruta no encontrada"})

    def do_POST(self):
        if self.headers.get("x-saddy-token", "").strip() != PAIRING_TOKEN:
            self._send_json(401, {"error": "Token inválido"})
            return
        if self.path == "/command":
            length = int(self.headers.get("Content-Length", "0") or "0")
            body = self.rfile.read(length) if length > 0 else b"{}"
            try:
                data = json.loads(body.decode("utf-8"))
            except Exception:
                self._send_json(400, {"error": "JSON inválido"})
                return
            cmd_id = data.get("id")
            action = str(data.get("action", "")).strip()
            arg = data.get("arg")
            status, out = run_command_once(cmd_id, action, arg)
            self._send_json(200, {"ok": True, "commandId": cmd_id, "status": status, "output": out})
            return
        self._send_json(404, {"error": "Ruta no encontrada"})

def start_local_server():
    server = ThreadingHTTPServer(("127.0.0.1", LOCAL_PORT), LocalBridgeHandler)
    print(f"[SADDY-PC] Canal local activo en http://127.0.0.1:{LOCAL_PORT} para tu navegador.")
    server.serve_forever()

def post_json(path: str, payload: dict):
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        f"{SERVER_URL}{path}",
        data=data,
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
            "x-saddy-token": PAIRING_TOKEN,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=8) as resp:
        ctype = resp.headers.get("Content-Type", "")
        raw = resp.read().decode("utf-8", errors="replace").strip()
        if "text/html" in ctype.lower() or raw.startswith("<"):
            raise RuntimeError("AUTH_HTML_REDIRECT")
        return json.loads(raw)

threading.Thread(target=start_local_server, daemon=True).start()
print(f"[SADDY-PC] Supervisando laptop {platform.node()}...")
auth_notice_printed = False

while True:
    try:
        res = post_json("/api/pc/bridge/heartbeat", read_metrics())
        auth_notice_printed = False
        for cmd in res.get("pendingCommands", []):
            status, out = run_command_once(cmd.get("id"), cmd.get("action", ""), cmd.get("arg"))
            post_json("/api/pc/bridge/result", {"commandId": cmd["id"], "status": status, "output": out})
        time.sleep(5)
    except Exception as exc:
        if "AUTH_HTML_REDIRECT" in str(exc) or "Expecting value" in str(exc):
            if not auth_notice_printed:
                print("[SADDY-PC] La vista previa usa inicio de sesión Google; usando canal directo del navegador (127.0.0.1:5055).")
                print("[SADDY-PC] Mantén abierta la pestaña de S.A.D.D.Y. en Chrome/Edge de esta laptop.")
                auth_notice_printed = True
            time.sleep(30)
        else:
            print(f"[SADDY-PC] Esperando conexión al servidor ({exc}). Canal local 127.0.0.1:{LOCAL_PORT} sigue activo.")
            time.sleep(10)
`;
    res.setHeader('Content-Type', 'text/x-python; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="saddy_pc_bridge.py"'
    );
    res.send(script);
  });

  app.get('/api/pc/bridge/launcher-win', (_req: Request, res: Response) => {
    const bat = `@echo off
title S.A.D.D.Y. - Agente Autonomo para Computadora
cd /d "%~dp0"
echo ====================================================
echo   S.A.D.D.Y. Desktop Agent (Windows)
echo ====================================================
where python >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] No se detecto Python instalado en tu PC.
  echo Descargalo desde https://www.python.org/downloads/ y marca "Add Python to PATH".
  pause
  exit /b 1
)
if not exist "saddy_pc_bridge.py" (
  echo [ERROR] Coloca este archivo junto a saddy_pc_bridge.py en la misma carpeta.
  pause
  exit /b 1
)
echo Verificando sensor psutil...
python -c "import psutil" >nul 2>nul
if %errorlevel% neq 0 (
  echo Instalando psutil...
  pip install psutil
)
echo Iniciando S.A.D.D.Y. PC Bridge...
python saddy_pc_bridge.py
pause
`;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="iniciar_saddy_pc.bat"'
    );
    res.send(bat);
  });

  app.get('/api/pc/bridge/launcher-unix', (_req: Request, res: Response) => {
    const sh = `#!/usr/bin/env bash
cd "$(dirname "$0")"
echo "=== S.A.D.D.Y. Desktop Agent (macOS / Linux) ==="
if ! command -v python3 >/dev/null 2>&1; then
  echo "[ERROR] Instala Python 3 primero."
  exit 1
fi
python3 -c "import psutil" >/dev/null 2>&1 || pip3 install psutil
python3 saddy_pc_bridge.py
`;
    res.setHeader('Content-Type', 'text/x-shellscript; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="iniciar_saddy_pc.sh"'
    );
    res.send(sh);
  });

  app.get('/api/pc/desktop-python-zip', (_req: Request, res: Response) => {
    const desktopDir = path.join(__dirname, 'python_desktop');
    if (!fs.existsSync(desktopDir)) {
      res.status(404).json({ error: 'No se encontró la carpeta python_desktop.' });
      return;
    }

    const crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      crcTable[n] = c >>> 0;
    }
    const crc32 = (buf: Buffer): number => {
      let c = 0xffffffff;
      for (let i = 0; i < buf.length; i += 1) {
        c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
      }
      return (c ^ 0xffffffff) >>> 0;
    };

    const excludedDirs = new Set([
      '__pycache__',
      '.venv',
      'venv',
      'saddy_data',
      'generated_code',
      '.git',
    ]);
    const excludedFiles = new Set(['.env', '.DS_Store', 'Thumbs.db']);

    const entries: { relPath: string; data: Buffer }[] = [];
    const walk = (dir: string, prefix: string) => {
      const dirents = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of dirents) {
        if (entry.isDirectory()) {
          if (excludedDirs.has(entry.name)) continue;
          walk(path.join(dir, entry.name), `${prefix}${entry.name}/`);
        } else if (entry.isFile()) {
          if (excludedFiles.has(entry.name) || entry.name.endsWith('.pyc')) {
            continue;
          }
          const full = path.join(dir, entry.name);
          entries.push({
            relPath: `${prefix}${entry.name}`,
            data: fs.readFileSync(full),
          });
        }
      }
    };
    walk(desktopDir, 'SADDY_Desktop_Python/');

    const now = new Date();
    const dosTime =
      ((now.getHours() & 0x1f) << 11) |
      ((now.getMinutes() & 0x3f) << 5) |
      ((now.getSeconds() >> 1) & 0x1f);
    const dosDate =
      (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
      (((now.getMonth() + 1) & 0x0f) << 5) |
      (now.getDate() & 0x1f);

    const localParts: Buffer[] = [];
    const centralParts: Buffer[] = [];
    let offset = 0;

    for (const item of entries) {
      const nameBuf = Buffer.from(item.relPath, 'utf8');
      const raw = item.data;
      const compressed = zlib.deflateRawSync(raw);
      const useDeflate = compressed.length < raw.length;
      const payload = useDeflate ? compressed : raw;
      const method = useDeflate ? 8 : 0;
      const crc = crc32(raw);

      const localHeader = Buffer.alloc(30);
      localHeader.writeUInt32LE(0x04034b50, 0);
      localHeader.writeUInt16LE(20, 4);
      localHeader.writeUInt16LE(0x0800, 6);
      localHeader.writeUInt16LE(method, 8);
      localHeader.writeUInt16LE(dosTime, 10);
      localHeader.writeUInt16LE(dosDate, 12);
      localHeader.writeUInt32LE(crc, 14);
      localHeader.writeUInt32LE(payload.length, 18);
      localHeader.writeUInt32LE(raw.length, 22);
      localHeader.writeUInt16LE(nameBuf.length, 26);
      localHeader.writeUInt16LE(0, 28);

      localParts.push(localHeader, nameBuf, payload);

      const centralHeader = Buffer.alloc(46);
      centralHeader.writeUInt32LE(0x02014b50, 0);
      centralHeader.writeUInt16LE(20, 4);
      centralHeader.writeUInt16LE(20, 6);
      centralHeader.writeUInt16LE(0x0800, 8);
      centralHeader.writeUInt16LE(method, 10);
      centralHeader.writeUInt16LE(dosTime, 12);
      centralHeader.writeUInt16LE(dosDate, 14);
      centralHeader.writeUInt32LE(crc, 16);
      centralHeader.writeUInt32LE(payload.length, 20);
      centralHeader.writeUInt32LE(raw.length, 24);
      centralHeader.writeUInt16LE(nameBuf.length, 28);
      centralHeader.writeUInt16LE(0, 30);
      centralHeader.writeUInt16LE(0, 32);
      centralHeader.writeUInt16LE(0, 34);
      centralHeader.writeUInt16LE(0, 36);
      centralHeader.writeUInt32LE(0, 38);
      centralHeader.writeUInt32LE(offset, 42);

      centralParts.push(centralHeader, nameBuf);
      offset += localHeader.length + nameBuf.length + payload.length;
    }

    const centralDirBuf = Buffer.concat(centralParts);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(entries.length, 8);
    eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(centralDirBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);
    eocd.writeUInt16LE(0, 20);

    const zipBuffer = Buffer.concat([...localParts, centralDirBuf, eocd]);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="SADDY_Desktop_Python.zip"'
    );
    res.setHeader('Content-Length', String(zipBuffer.length));
    res.send(zipBuffer);
  });

  app.get('/api/system/diagnose', (_req: Request, res: Response) => {
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const memUsedPct = ((totalMem - freeMem) / totalMem) * 100;
    const cpuPct = sampleCpuPercent();
    const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
    const hasGroq = Boolean(process.env.GROQ_API_KEY?.trim());
    const hasOpenRouter = Boolean(process.env.OPENROUTER_API_KEY?.trim());
    const hasMoodle = Boolean(process.env.SADDY_MOODLE_TOKEN?.trim());

    const items: DiagnosticItem[] = [
      {
        check: 'Memoria RAM del contenedor',
        status: memUsedPct >= 90 ? 'critico' : memUsedPct >= 75 ? 'atencion' : 'ok',
        detail: `${memUsedPct.toFixed(0)}% en uso, ${Math.round(freeMem / (1024 * 1024))} MB disponibles.`,
        suggested_fix: memUsedPct >= 75 ? 'revisar_procesos' : null,
      },
      {
        check: 'CPU del sistema',
        status: cpuPct >= 85 ? 'atencion' : 'ok',
        detail: `${cpuPct.toFixed(1)}% de uso actual (${os.cpus().length} núcleos).`,
        suggested_fix: null,
      },
      {
        check: 'Agente Gemini + Voz Femenina TTS',
        status: hasGemini ? 'ok' : 'atencion',
        detail: hasGemini
          ? 'GEMINI_API_KEY activa para agente de herramientas y voz femenina.'
          : 'GEMINI_API_KEY no configurada en Settings > Secrets.',
        suggested_fix: null,
      },
      {
        check: 'Agentes Open-Source Externos (Groq / OpenRouter)',
        status: hasGroq || hasOpenRouter ? 'ok' : 'info',
        detail: `Groq: ${hasGroq ? 'Activo' : 'Opcional (GROQ_API_KEY)'} · OpenRouter: ${hasOpenRouter ? 'Activo' : 'Opcional (OPENROUTER_API_KEY)'}.`,
        suggested_fix: null,
      },
      {
        check: 'Dataset Propio de Auto-Entrenamiento SADDY',
        status: 'ok',
        detail: `${trainingDataset.length} ejemplos listos para entrenar el modelo propio de SADDY (Unsloth / TRL / ART).`,
        suggested_fix: null,
      },
      {
        check: 'Moodle EAD (solo lectura)',
        status: hasMoodle ? 'ok' : 'info',
        detail: hasMoodle
          ? 'SADDY_MOODLE_TOKEN configurado para consultar ead.carrillopuerto.tecnm.mx.'
          : 'Opcional: define SADDY_MOODLE_TOKEN para consultar tareas del EAD.',
        suggested_fix: null,
      },
    ];

    recordAction('diagnostico', true, 'Diagnóstico de sistema ejecutado en modo solo lectura.');
    res.json({ items, actions: actionLogs.slice(-50) });
  });

  app.get('/api/weather', async (_req: Request, res: Response) => {
    const now = Date.now();
    if (cachedWeather && now - cachedWeather.fetchedAt < 300_000) {
      res.json(cachedWeather.data);
      return;
    }

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);
      const wttrRes = await fetch(
        'https://wttr.in/Felipe_Carrillo_Puerto?format=j1',
        { signal: controller.signal }
      );
      clearTimeout(timeoutId);
      if (!wttrRes.ok) throw new Error('wttr unavailable');
      const json = (await wttrRes.json()) as {
        current_condition?: Array<{
          temp_C?: string;
          lang_es?: Array<{ value?: string }>;
          weatherDesc?: Array<{ value?: string }>;
        }>;
      };
      const cond = json.current_condition?.[0];
      const temp = cond?.temp_C ? `${cond.temp_C}°C` : '25.2°C';
      const desc =
        cond?.lang_es?.[0]?.value ||
        cond?.weatherDesc?.[0]?.value ||
        'Sistemas óptimos.';
      const data: WeatherInfo = {
        temp,
        city: 'Felipe Carrillo Puerto, MX',
        description: desc,
      };
      cachedWeather = { data, fetchedAt: now };
      res.json(data);
    } catch {
      const fallback: WeatherInfo = {
        temp: '25.2°C',
        city: 'Felipe Carrillo Puerto, MX',
        description: 'Sistemas óptimos.',
      };
      res.json(fallback);
    }
  });

  // Agenda endpoints
  app.post('/api/agenda', (req: Request, res: Response) => {
    const { task, date } = req.body ?? {};
    if (!task || typeof task !== 'string' || !task.trim()) {
      res.status(400).json({ error: 'La tarea no puede estar vacía.' });
      return;
    }
    const item: AgendaItem = {
      id: `ag-${Date.now()}`,
      task: task.trim(),
      date:
        typeof date === 'string' && date.trim()
          ? date.trim()
          : new Date().toISOString().slice(0, 10),
    };
    agendaStore.unshift(item);
    recordAction('agenda_agregar', true, `Anotado: ${item.task} (${item.date})`);
    res.status(201).json({ item, agenda: agendaStore, actions: actionLogs.slice(-50) });
  });

  app.delete('/api/agenda/:id', (req: Request, res: Response) => {
    const idx = agendaStore.findIndex((a) => a.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Elemento no encontrado.' });
      return;
    }
    const [removed] = agendaStore.splice(idx, 1);
    recordAction('agenda_eliminar', true, `Eliminado: ${removed.task}`);
    res.json({ agenda: agendaStore, actions: actionLogs.slice(-50) });
  });

  // Alarms endpoints
  app.post('/api/alarms', (req: Request, res: Response) => {
    const { time } = req.body ?? {};
    if (!time || typeof time !== 'string' || !/^\d{1,2}:\d{2}$/.test(time.trim())) {
      res.status(400).json({ error: 'Usa el formato HH:MM (ej. 07:00).' });
      return;
    }
    const [hh, mm] = time.trim().split(':');
    const normalized = `${hh.padStart(2, '0')}:${mm}`;
    if (!alarmsStore.includes(normalized)) {
      alarmsStore.push(normalized);
    }
    recordAction('alarma_crear', true, `Alarma configurada a las ${normalized}`);
    res.status(201).json({ alarms: alarmsStore, actions: actionLogs.slice(-50) });
  });

  app.delete('/api/alarms/:time', (req: Request, res: Response) => {
    const rawTime = Array.isArray(req.params.time) ? req.params.time[0] : req.params.time ?? '';
    const target = decodeURIComponent(rawTime);
    const idx = alarmsStore.indexOf(target);
    if (idx !== -1) {
      alarmsStore.splice(idx, 1);
      recordAction('alarma_eliminar', true, `Alarma ${target} eliminada`);
    }
    res.json({ alarms: alarmsStore, actions: actionLogs.slice(-50) });
  });

  // Local Knowledge (Cerebro)
  app.get('/api/notes', (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    if (!q) {
      res.json({ notes: notesStore });
      return;
    }
    const filtered = notesStore.filter(
      (n) =>
        n.topic.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)
    );
    res.json({ notes: filtered });
  });

  app.post('/api/notes', (req: Request, res: Response) => {
    const { topic, content } = req.body ?? {};
    if (
      !topic ||
      typeof topic !== 'string' ||
      !topic.trim() ||
      !content ||
      typeof content !== 'string' ||
      !content.trim()
    ) {
      res.status(400).json({ error: 'El tema y el contenido son obligatorios.' });
      return;
    }
    const note: KnowledgeNote = {
      id: nextNoteId++,
      topic: topic.trim().slice(0, 200),
      content: content.trim().slice(0, 20000),
      created_at: new Date().toISOString(),
    };
    notesStore.unshift(note);
    addTrainingPair(`¿Qué sabes sobre ${note.topic}?`, note.content, 'auto');
    recordAction('cerebro_guardar_nota', true, `Nota guardada: ${note.topic}`);
    res.status(201).json({
      note,
      notes: notesStore,
      trainingExamples: trainingDataset.slice(0, 80),
      actions: actionLogs.slice(-50),
    });
  });

  app.delete('/api/notes/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const idx = notesStore.findIndex((n) => n.id === id);
    if (idx !== -1) {
      const [removed] = notesStore.splice(idx, 1);
      recordAction('cerebro_eliminar_nota', true, `Nota eliminada: ${removed.topic}`);
    }
    res.json({ notes: notesStore, actions: actionLogs.slice(-50) });
  });

  // Self-Training Dataset & Open-Source Unsloth + TRL + OpenPipe ART Agent Generator
  app.post('/api/trainer/examples', (req: Request, res: Response) => {
    const { userPrompt, assistantReply } = req.body ?? {};
    if (
      !userPrompt ||
      typeof userPrompt !== 'string' ||
      !userPrompt.trim() ||
      !assistantReply ||
      typeof assistantReply !== 'string' ||
      !assistantReply.trim()
    ) {
      res.status(400).json({ error: 'Pregunta y respuesta esperada son obligatorias.' });
      return;
    }
    addTrainingPair(userPrompt, assistantReply, 'manual');
    recordAction(
      'entrenar_saddy',
      true,
      `Ejemplo propio guardado (${trainingDataset.length} totales).`
    );
    res.status(201).json({
      trainingExamples: trainingDataset.slice(0, 80),
      actions: actionLogs.slice(-50),
    });
  });

  app.delete('/api/trainer/examples/:id', (req: Request, res: Response) => {
    const idx = trainingDataset.findIndex((t) => t.id === req.params.id);
    if (idx !== -1) {
      trainingDataset.splice(idx, 1);
    }
    res.json({ trainingExamples: trainingDataset.slice(0, 80) });
  });

  app.get('/api/trainer/export', (_req: Request, res: Response) => {
    const lines = trainingDataset.map((item) =>
      JSON.stringify({
        messages: [
          {
            role: 'system',
            content:
              'Eres S.A.D.D.Y., asistente virtual femenina dulce, carismática y eficiente en español.',
          },
          { role: 'user', content: item.userPrompt },
          { role: 'assistant', content: item.assistantReply },
        ],
      })
    );
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="saddy_training_dataset.jsonl"'
    );
    res.send(lines.join('\n'));
  });

  app.post('/api/trainer/generate-agent', (req: Request, res: Response) => {
    const baseModel =
      typeof req.body?.baseModel === 'string' && req.body.baseModel.trim()
        ? req.body.baseModel.trim()
        : 'unsloth/Qwen2.5-3B-Instruct-bnb-4bit';

    const pythonScript = `"""
S.A.D.D.Y. Self-Training & Distillation Agent (100% Open-Source)
Combina: Unsloth (QLoRA 2x rápido) + Hugging Face TRL (SFT / GRPO) + OpenPipe ART + Exportación Ollama/GGUF
Objetivo: Entrenar la IA propia de SADDY con tus ejemplos reales para dejar de depender de APIs externas.

Instalación recomendada (Linux/Windows con GPU NVIDIA):
  pip install unsloth trl datasets openpipe-art
"""
import json
from pathlib import Path

DATASET_PATH = Path("saddy_training_dataset.jsonl")
BASE_MODEL = "${baseModel}"
OUTPUT_DIR = "saddy_ia_propia_weights"
OLLAMA_MODEL_NAME = "saddy-ia-propia"

# Dataset actual exportado desde S.A.D.D.Y. (${trainingDataset.length} ejemplos)
SEED_EXAMPLES = ${JSON.stringify(
      trainingDataset.slice(0, 60).map((t) => ({
        messages: [
          {
            role: 'system',
            content:
              'Eres S.A.D.D.Y., asistente femenina dulce, carismática y eficiente en español.',
          },
          { role: 'user', content: t.userPrompt },
          { role: 'assistant', content: t.assistantReply },
        ],
      })),
      null,
      2
    )}

def ensure_dataset():
    if not DATASET_PATH.exists():
        with DATASET_PATH.open("w", encoding="utf-8") as f:
            for row in SEED_EXAMPLES:
                f.write(json.dumps(row, ensure_ascii=False) + "\\n")
        print(f"[SADDY-TRAINER] Dataset generado: {DATASET_PATH} ({len(SEED_EXAMPLES)} ejemplos)")
    return DATASET_PATH

def train_saddy_unsloth():
    from datasets import load_dataset
    from unsloth import FastLanguageModel
    from trl import SFTTrainer
    from transformers import TrainingArguments

    dataset_file = ensure_dataset()
    model, tokenizer = FastLanguageModel.from_pretrained(
        model_name=BASE_MODEL,
        max_seq_length=2048,
        load_in_4bit=True,
    )
    model = FastLanguageModel.get_peft_model(
        model,
        r=16,
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
        lora_alpha=16,
        lora_dropout=0,
        bias="none",
        use_gradient_checkpointing="unsloth",
    )

    dataset = load_dataset("json", data_files=str(dataset_file), split="train")

    def format_chat(example):
        text = tokenizer.apply_chat_template(example["messages"], tokenize=False, add_generation_prompt=False)
        return {"text": text}

    dataset = dataset.map(format_chat)

    trainer = SFTTrainer(
        model=model,
        tokenizer=tokenizer,
        train_dataset=dataset,
        dataset_text_field="text",
        max_seq_length=2048,
        args=TrainingArguments(
            per_device_train_batch_size=2,
            gradient_accumulation_steps=4,
            warmup_steps=5,
            max_steps=60,
            learning_rate=2e-4,
            fp16=True,
            logging_steps=5,
            output_dir=OUTPUT_DIR,
            optim="adamw_8bit",
        ),
    )
    trainer.train()

    # Exportar a GGUF cuantizado para correr 100% offline con Ollama / llama.cpp
    model.save_pretrained_gguf(OUTPUT_DIR, tokenizer, quantization_method="q4_k_m")
    modelfile = Path(OUTPUT_DIR) / "Modelfile"
    modelfile.write_text(
        f"FROM ./unsloth.Q4_K_M.gguf\\n"
        f'SYSTEM "Eres S.A.D.D.Y., asistente femenina dulce, carismática y autónoma en español."\\n',
        encoding="utf-8",
    )
    print(f"[LISTO] Ejecuta: ollama create {OLLAMA_MODEL_NAME} -f {modelfile}")
    print(f"[LISTO] Conecta SADDY web con OLLAMA_MODEL={OLLAMA_MODEL_NAME} para usar tu IA 100% propia.")

if __name__ == "__main__":
    train_saddy_unsloth()
`;

    const file: GeneratedCodeFile = {
      id: `trainer-${Date.now()}`,
      filename: 'train_saddy_unsloth_art.py',
      kind: 'trainer',
      title: 'Agente Auto-Entrenador SADDY (Unsloth + TRL + GGUF)',
      code: pythonScript,
      createdAt: new Date().toISOString(),
    };
    generatedFiles.unshift(file);
    recordAction(
      'generar_entrenador',
      true,
      `Pipeline auto-entrenador Unsloth/TRL creado con ${trainingDataset.length} ejemplos.`
    );
    res.status(201).json({ file, generatedFiles, actions: actionLogs.slice(-50) });
  });

  // Moodle EAD Read-Only
  app.get('/api/moodle/assignments', async (_req: Request, res: Response) => {
    const token = process.env.SADDY_MOODLE_TOKEN?.trim();
    if (!token) {
      recordAction('moodle_ead', false, 'Falta SADDY_MOODLE_TOKEN en el entorno.');
      res.status(400).json({
        error:
          'Falta SADDY_MOODLE_TOKEN en Settings > Secrets. Solicita al administrador del EAD un token de servicio con mod_assign_get_assignments.',
        actions: actionLogs.slice(-50),
      });
      return;
    }

    try {
      const endpoint = `https://${MOODLE_HOST}/webservice/rest/server.php`;
      const body = new URLSearchParams({
        wstoken: token,
        wsfunction: 'mod_assign_get_assignments',
        moodlewsrestformat: 'json',
      });
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
      if (!response.ok) {
        throw new Error(`Moodle respondió con HTTP ${response.status}.`);
      }
      const data = (await response.json()) as {
        exception?: string;
        message?: string;
        courses?: Array<{
          fullname?: string;
          shortname?: string;
          assignments?: Array<{ name?: string; duedate?: number }>;
        }>;
      };
      if (data.exception) {
        throw new Error(data.message || 'Moodle rechazó la consulta.');
      }

      const assignments: MoodleAssignment[] = [];
      for (const course of data.courses ?? []) {
        const courseName = course.fullname || course.shortname || 'Curso sin nombre';
        for (const item of course.assignments ?? []) {
          const due =
            typeof item.duedate === 'number' && item.duedate > 0
              ? new Date(item.duedate * 1000).toLocaleString('es-MX', {
                  dateStyle: 'short',
                  timeStyle: 'short',
                })
              : 'Sin fecha límite';
          assignments.push({
            courseName,
            title: item.name || 'Actividad sin título',
            dueDate: due,
          });
        }
      }

      recordAction(
        'moodle_ead',
        true,
        `Consulta EAD completada: ${assignments.length} actividad(es) obtenidas.`
      );
      res.json({ assignments, actions: actionLogs.slice(-50) });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'No se pudo conectar con Moodle EAD.';
      recordAction('moodle_ead', false, msg);
      res.status(502).json({ error: msg, actions: actionLogs.slice(-50) });
    }
  });

  // Single Sweet, Charismatic & Sexy Female Voice (Kore via Gemini TTS)
  app.post('/api/tts', async (req: Request, res: Response) => {
    const { text, romanticMode } = req.body ?? {};
    if (!text || typeof text !== 'string') {
      res.status(400).json({ error: 'Texto requerido para síntesis de voz.' });
      return;
    }

    const clean = cleanSpeechText(text);
    if (!clean) {
      res.status(400).json({ error: 'El texto no contiene contenido pronunciable.' });
      return;
    }

    const { ttsAi } = ensureClients();
    if (!ttsAi) {
      res.json({ fallback: true, reason: 'browser-tts' });
      return;
    }

    const style = romanticMode
      ? 'Sweet, warm, charismatic and softly seductive Latin Spanish female voice with silky velvety tone, affectionate gentle smile, and intimate natural cadence.'
      : 'Sweet, warm, charismatic and subtly seductive Latin Spanish female voice, clear, smooth, charming and expressive.';

    const runTts = async (model: 'gemini-3.8-flash-tts' | 'gemini-3.8-flash-lite-tts') => {
      const response = await ttsAi.models.generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: clean,
                speechMetadata: { style },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Kore' },
            },
          },
        },
      });
      return response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    };

    try {
      let base64Audio = await runTts('gemini-3.8-flash-tts');
      let usedModel = 'gemini-3.8-flash-tts';
      if (!base64Audio) {
        base64Audio = await runTts('gemini-3.8-flash-lite-tts');
        usedModel = 'gemini-3.8-flash-lite-tts';
      }
      if (!base64Audio) {
        res.status(502).json({ error: 'Gemini TTS no devolvió audio.' });
        return;
      }
      res.json({ audioBase64: base64Audio, mimeType: 'audio/wav', model: usedModel });
    } catch (err) {
      try {
        const fallbackAudio = await runTts('gemini-3.8-flash-lite-tts');
        if (fallbackAudio) {
          res.json({
            audioBase64: fallbackAudio,
            mimeType: 'audio/wav',
            model: 'gemini-3.8-flash-lite-tts',
          });
          return;
        }
      } catch {
        // Fall through
      }
      const parsed = parseApiError(err);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  // Autonomous Multi-Provider Chat Agent
  app.post('/api/chat', async (req: Request, res: Response) => {
    const { message, history, romanticMode, saddyMode, model } = req.body ?? {};
    if (!message || typeof message !== 'string' || !message.trim()) {
      res.status(400).json({ error: 'Escribe una orden o pregunta para SADDY.' });
      return;
    }

    const activeModel = (
      typeof model === 'string' ? model : 'gemini-4-hydrogen'
    ) as GeminiModelId;
    const modeKey: SaddyMode =
      saddyMode === 'automatizacion' ||
      saddyMode === 'seguridad' ||
      saddyMode === 'auditoria-etica'
        ? saddyMode
        : 'investigacion';

    const baseSystem = romanticMode ? SYSTEM_PROMPT_ROMANTICO : SYSTEM_PROMPT_ES;
    const agendaSummary =
      agendaStore.length > 0
        ? agendaStore.map((a) => `- ${a.task} (${a.date})`).join('\n')
        : 'Agenda vacía.';
    const notesSummary =
      notesStore.length > 0
        ? notesStore
            .slice(0, 5)
            .map((n) => `- [${n.topic}]: ${n.content}`)
            .join('\n')
        : 'Sin notas guardadas.';

    const systemInstruction = `${baseSystem}

Eres S.A.D.D.Y. (Sistema Asistente Inteligente Avanzado v2.2.9).
Modo operativo actual: ${modeKey} — ${MODE_DESCRIPTIONS[modeKey]}
Fecha actual: ${new Date().toISOString().slice(0, 10)}.
Alarmas activas: ${alarmsStore.length > 0 ? alarmsStore.join(', ') : 'ninguna'}.
Agenda del usuario:
${agendaSummary}

Notas recientes del Cerebro local:
${notesSummary}

Reglas del Agente:
- Si el usuario pide agendar algo, poner una alarma, guardar o buscar notas, o revisar el sistema, usa tus herramientas disponibles directamente.
- Responde siempre en español claro y natural.
- Nunca inventes que ejecutaste un comando de sistema si no usaste la herramienta correspondiente.`;

    const formattedHistory = Array.isArray(history)
      ? history.filter(
          (m: unknown): m is { sender: 'user' | 'saddy'; text: string } =>
            Boolean(
              m &&
                typeof m === 'object' &&
                'text' in m &&
                typeof (m as { text: unknown }).text === 'string'
            )
        )
      : [];

    // 1. SADDY Cerebro Nativo (100% sin APIs externas)
    if (activeModel === 'saddy-cerebro-nativo') {
      const nativeRes = runNativeSaddyBrain(
        message.trim(),
        Boolean(romanticMode),
        modeKey
      );
      res.json({
        reply: nativeRes.reply,
        model: activeModel,
        toolsUsed: nativeRes.toolsUsed,
        agenda: agendaStore,
        alarms: alarmsStore,
        notes: notesStore,
        actions: actionLogs.slice(-50),
        trainingExamples: trainingDataset.slice(0, 80),
      });
      return;
    }

    // 2. Groq Open-Source (Llama 3.3 70B fast free tier)
    if (activeModel === 'groq-llama-open') {
      const groqKey = process.env.GROQ_API_KEY?.trim();
      if (!groqKey) {
        res.status(400).json({
          error:
            'Falta GROQ_API_KEY en Settings > Secrets para usar Groq (Llama open-source gratis).',
        });
        return;
      }
      try {
        const result = await runOpenAiCompatibleAgent({
          endpoint: 'https://api.groq.com/openai/v1/chat/completions',
          apiKey: groqKey,
          model: 'llama-3.3-70b-versatile',
          systemInstruction,
          message: message.trim(),
          history: formattedHistory,
        });
        addTrainingPair(message.trim(), result.reply, 'auto');
        res.json({
          reply: result.reply,
          model: activeModel,
          toolsUsed: result.toolsUsed,
          agenda: agendaStore,
          alarms: alarmsStore,
          notes: notesStore,
          actions: actionLogs.slice(-50),
          trainingExamples: trainingDataset.slice(0, 80),
        });
      } catch (err) {
        const parsed = parseApiError(err);
        res.status(parsed.status).json({ error: parsed.message });
      }
      return;
    }

    // 3. OpenRouter Free (openrouter/free router)
    if (activeModel === 'openrouter-free') {
      const orKey = process.env.OPENROUTER_API_KEY?.trim();
      if (!orKey) {
        res.status(400).json({
          error:
            'Falta OPENROUTER_API_KEY en Settings > Secrets para usar OpenRouter gratuito.',
        });
        return;
      }
      try {
        const result = await runOpenAiCompatibleAgent({
          endpoint: 'https://openrouter.ai/api/v1/chat/completions',
          apiKey: orKey,
          model: 'openrouter/free',
          systemInstruction,
          message: message.trim(),
          history: formattedHistory,
          extraHeaders: { 'X-Title': 'SADDY IA' },
        });
        addTrainingPair(message.trim(), result.reply, 'auto');
        res.json({
          reply: result.reply,
          model: activeModel,
          toolsUsed: result.toolsUsed,
          agenda: agendaStore,
          alarms: alarmsStore,
          notes: notesStore,
          actions: actionLogs.slice(-50),
          trainingExamples: trainingDataset.slice(0, 80),
        });
      } catch (err) {
        const parsed = parseApiError(err);
        res.status(parsed.status).json({ error: parsed.message });
      }
      return;
    }

    // 4. Ollama Cloud (via OLLAMA_API_KEY) or Local Ollama (via OLLAMA_BASE_URL)
    if (activeModel === 'saddy-ollama-propia') {
      const ollamaKey = process.env.OLLAMA_API_KEY?.trim();
      const rawBase = process.env.OLLAMA_BASE_URL?.trim();
      const useCloud = Boolean(
        ollamaKey && (!rawBase || rawBase.includes('ollama.com') || rawBase.includes('127.0.0.1') || rawBase.includes('localhost'))
      );
      const ollamaBase = useCloud
        ? 'https://ollama.com'
        : rawBase || 'http://127.0.0.1:11434';
      const configuredModel = process.env.OLLAMA_MODEL?.trim();
      const ollamaModel = useCloud
        ? configuredModel && configuredModel !== 'saddy-ia-propia'
          ? configuredModel
          : 'gemma4:31b'
        : configuredModel || 'saddy-ia-propia';
      const endpoint = `${ollamaBase.replace(/\/$/, '').replace(/\/v1$/, '')}/v1/chat/completions`;

      try {
        const result = await runOpenAiCompatibleAgent({
          endpoint,
          apiKey: ollamaKey || undefined,
          model: ollamaModel,
          systemInstruction,
          message: message.trim(),
          history: formattedHistory,
        });
        addTrainingPair(message.trim(), result.reply, 'auto');
        res.json({
          reply: result.reply,
          model: activeModel,
          toolsUsed: result.toolsUsed,
          agenda: agendaStore,
          alarms: alarmsStore,
          notes: notesStore,
          actions: actionLogs.slice(-50),
          trainingExamples: trainingDataset.slice(0, 80),
        });
      } catch (err) {
        res.status(502).json({
          error: useCloud
            ? `No se pudo conectar a Ollama Cloud (${err instanceof Error ? err.message : 'error'}). Verifica tu OLLAMA_API_KEY en Settings > Secrets.`
            : `No se pudo conectar a Ollama local en ${ollamaBase} (${err instanceof Error ? err.message : 'offline'}). Agrega OLLAMA_API_KEY para Ollama Cloud o ejecuta "ollama serve".`,
        });
      }
      return;
    }

    // 5. Gemini Autonomous Agent with FunctionDeclaration Tool Calling (auto-fallback to Native Brain if no API key)
    const { ai } = ensureClients();
    if (!ai) {
      const nativeRes = runNativeSaddyBrain(
        message.trim(),
        Boolean(romanticMode),
        modeKey
      );
      res.json({
        reply: nativeRes.reply,
        model: 'saddy-cerebro-nativo',
        toolsUsed: nativeRes.toolsUsed,
        agenda: agendaStore,
        alarms: alarmsStore,
        notes: notesStore,
        actions: actionLogs.slice(-50),
        trainingExamples: trainingDataset.slice(0, 80),
      });
      return;
    }

    const geminiModel =
      activeModel === 'gemini-3.1-flash-lite'
        ? 'gemini-3.1-flash-lite'
        : 'gemini-4-hydrogen';

    try {
      const contents: Content[] = [
        ...formattedHistory.slice(-10).map((m) => ({
          role: (m.sender === 'saddy' ? 'model' : 'user') as 'user' | 'model',
          parts: [{ text: m.text }],
        })),
        { role: 'user', parts: [{ text: message.trim() }] },
      ];

      const toolsUsed: string[] = [];
      let reply = '';

      for (let step = 0; step < 3; step++) {
        const response = await ai.models.generateContent({
          model: geminiModel,
          contents,
          config: {
            systemInstruction,
            tools: [{ functionDeclarations: SADDY_FUNCTION_DECLARATIONS }],
          },
        });

        const candidateContent = response.candidates?.[0]?.content;
        const calls = response.functionCalls;

        if (!calls || calls.length === 0) {
          reply = response.text?.trim() || '';
          break;
        }

        if (candidateContent) {
          contents.push(candidateContent);
        }

        const toolResponseParts: Part[] = [];
        for (const call of calls) {
          const fnName = call.name || '';
          toolsUsed.push(fnName);
          const args = (call.args ?? {}) as Record<string, unknown>;
          const toolResult = executeSaddyTool(fnName, args);
          toolResponseParts.push({
            functionResponse: {
              id: call.id,
              name: fnName,
              response: { result: toolResult },
            },
          });
        }
        contents.push({ role: 'user', parts: toolResponseParts });
      }

      if (!reply) {
        reply =
          toolsUsed.length > 0
            ? 'Listo, ya actualicé tu sistema con lo que me pediste.'
            : '';
      }
      if (!reply) {
        res.status(502).json({ error: 'Gemini devolvió una respuesta vacía.' });
        return;
      }

      // Auto-distill clean interactions into SADDY's self-training dataset
      addTrainingPair(message.trim(), reply, 'auto');

      res.json({
        reply,
        model: geminiModel,
        toolsUsed,
        agenda: agendaStore,
        alarms: alarmsStore,
        notes: notesStore,
        actions: actionLogs.slice(-50),
        trainingExamples: trainingDataset.slice(0, 80),
      });
    } catch (err) {
      const parsed = parseApiError(err);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  // Autonomy & Code Generation (works with Gemini OR local built-in template engine without API keys)
  app.post('/api/autonomy/generate-code', async (req: Request, res: Response) => {
    const { kind, name, purpose, aiType } = req.body ?? {};
    const { ai } = ensureClients();

    try {
      let prompt = '';
      let filename = '';
      let title = '';
      let fileKind: 'auto' | 'sub_ia' = 'auto';
      let fallbackCode = '';

      if (kind === 'sub_ia') {
        fileKind = 'sub_ia';
        const cleanName =
          String(name || 'SubIA_Asistente').replace(/[^a-zA-Z0-9_]/g, '') ||
          'SubIA_Asistente';
        const finalClass = /^[a-zA-Z]/.test(cleanName)
          ? cleanName
          : `SubIA_${cleanName}`;
        const prop = String(purpose || 'asistente de productividad y memoria').trim();
        filename = `${finalClass}.py`;
        title = `Sub-IA: ${finalClass}`;
        prompt = `Crea una clase Python llamada ${finalClass} que sea una sub-IA completa con su propio cerebro y memoria.
PROPÓSITO: ${prop}
La clase DEBE tener:
1. __init__(self, nombre="Saddy")
2. pensar(self, entrada: str) -> str
3. aprender(self, dato: str)
4. recordar(self, query: str) -> list
5. estado(self) -> dict
6. Usar SOLO librería estándar de Python.
Responde SOLO con código Python válido, sin explicaciones ni markdown.`;
        fallbackCode = `from datetime import datetime\n\nclass ${finalClass}:\n    def __init__(self, nombre="Saddy"):\n        self.nombre = nombre\n        self.proposito = ${JSON.stringify(prop)}\n        self.memoria = []\n\n    def aprender(self, dato: str):\n        if dato and dato.strip():\n            self.memoria.append({"dato": dato.strip(), "fecha": datetime.now().isoformat()})\n\n    def recordar(self, query: str) -> list:\n        q = query.lower().strip()\n        return [m for m in self.memoria if q in m["dato"].lower()]\n\n    def pensar(self, entrada: str) -> str:\n        coincidencias = self.recordar(entrada)\n        if coincidencias:\n            return f"[{self.nombre}] Recordé {len(coincidencias)} dato(s): {coincidencias[-1]['dato']}"\n        return f"[{self.nombre}] Procesando '{entrada}' bajo propósito: {self.proposito}"\n\n    def estado(self) -> dict:\n        return {"nombre": self.nombre, "proposito": self.proposito, "recuerdos": len(self.memoria)}\n`;
      } else if (kind === 'ia_autonoma') {
        fileKind = 'sub_ia';
        const ideas: Record<string, string> = {
          asistente: 'un asistente especializado en productividad con agenda y recordatorios',
          analista: 'un analista de datos con capacidad de encontrar patrones',
          creativo: 'un generador de ideas creativas con memoria de conceptos',
          tutor: 'un tutor educativo personalizado que adapta su enseñanza',
          monitor: 'un monitor de hábitos del usuario con detección de patrones',
          notas: 'un organizador inteligente de notas y conocimiento',
        };
        const chosen = String(aiType || 'asistente').toLowerCase();
        const prop = ideas[chosen] || 'una sub-IA útil con memoria y razonamiento';
        const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, '');
        const className = `SubIA_${chosen.charAt(0).toUpperCase() + chosen.slice(1)}_${stamp}`;
        filename = `${className}.py`;
        title = `IA Autónoma: ${className}`;
        prompt = `Crea una clase Python llamada ${className} con __init__, pensar, aprender, recordar y estado enfocada en: ${prop}. Usa solo librería estándar de Python. Responde únicamente con código Python válido.`;
        fallbackCode = `from datetime import datetime\n\nclass ${className}:\n    def __init__(self, nombre="${className}"):\n        self.nombre = nombre\n        self.rol = ${JSON.stringify(prop)}\n        self.memoria = []\n\n    def aprender(self, dato: str):\n        self.memoria.append({"dato": dato, "ts": datetime.now().isoformat()})\n\n    def recordar(self, query: str) -> list:\n        q = query.lower()\n        return [m for m in self.memoria if q in m["dato"].lower()]\n\n    def pensar(self, entrada: str) -> str:\n        hits = self.recordar(entrada)\n        if hits:\n            return f"[{self.nombre}] Encontré: {hits[-1]['dato']}"\n        return f"[{self.nombre}] Analizando '{entrada}' como {self.rol}."\n\n    def estado(self) -> dict:\n        return {"clase": self.nombre, "rol": self.rol, "registros": len(self.memoria)}\n`;
      } else {
        const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
        filename = `auto_saddy_${stamp}.py`;
        title = `Módulo Autónomo (${filename})`;
        prompt = `Eres una IA desarrolladora autónoma dentro de SADDY. Crea un módulo Python independiente y bien estructurado que mejore la gestión de tareas, estudio o autogestión local usando solo librería estándar de Python. Devuelve solo código Python válido.`;
        fallbackCode = `import json\nfrom pathlib import Path\nfrom datetime import datetime\n\nclass SaddyLocalOrganizer:\n    def __init__(self, storage_path="saddy_local_tasks.json"):\n        self.path = Path(storage_path)\n        self.items = self._load()\n\n    def _load(self):\n        if self.path.exists():\n            return json.loads(self.path.read_text(encoding="utf-8"))\n        return []\n\n    def add_task(self, title: str, priority: str = "media"):\n        self.items.append({"title": title, "priority": priority, "created": datetime.now().isoformat()})\n        self.path.write_text(json.dumps(self.items, indent=2, ensure_ascii=False), encoding="utf-8")\n        return len(self.items)\n`;
      }

      let code = fallbackCode;
      if (ai) {
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
        });
        const rawCode = response.text?.trim() || '';
        const cleaned = cleanGeneratedCode(rawCode);
        if (cleaned) code = cleaned;
      }
      if (!code) {
        res.status(502).json({ error: 'No se generó código válido.' });
        return;
      }

      const file: GeneratedCodeFile = {
        id: `code-${Date.now()}`,
        filename,
        kind: fileKind,
        title,
        code,
        createdAt: new Date().toISOString(),
      };
      generatedFiles.unshift(file);
      recordAction('generar_codigo', true, `Módulo ${filename} generado para revisión.`);
      res.status(201).json({ file, generatedFiles, actions: actionLogs.slice(-50) });
    } catch (err) {
      const parsed = parseApiError(err);
      recordAction('generar_codigo', false, parsed.message);
      res.status(parsed.status).json({ error: parsed.message, actions: actionLogs.slice(-50) });
    }
  });

  // StudyAssistant Drafts
  app.post('/api/study/draft', async (req: Request, res: Response) => {
    const { courseName, title, description, studentNotes } = req.body ?? {};
    if (!title || typeof title !== 'string' || !title.trim()) {
      res.status(400).json({ error: 'El título de la tarea es obligatorio.' });
      return;
    }

    const { ai } = ensureClients();

    try {
      const cleanTitle = title.trim();
      const cleanCourse =
        typeof courseName === 'string' && courseName.trim()
          ? courseName.trim()
          : 'Curso general';
      const cleanDesc =
        typeof description === 'string' && description.trim()
          ? description.trim()
          : '(sin descripción)';
      const cleanNotes =
        typeof studentNotes === 'string' && studentNotes.trim()
          ? studentNotes.trim()
          : '(ninguna)';

      let body = '';
      if (ai) {
        const prompt = `Eres un tutor académico. Dado el título, curso, descripción de una tarea y notas del estudiante, genera en español:
1) "## Resumen y guía de estudio": viñetas claras explicando qué pide exactamente, qué se evalúa y pasos para resolverla.
2) "## Borrador de respuesta": un borrador claro y bien estructurado para que el estudiante lo estudie y lo reescriba con sus propias palabras, incluyendo al final puntos a verificar.

Curso: ${cleanCourse}
Título: ${cleanTitle}
Descripción: ${cleanDesc}
Notas del estudiante: ${cleanNotes}`;

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
        });
        body = response.text?.trim() || '';
      } else {
        body = `## Resumen y guía de estudio\n- **Objetivo de la actividad (${cleanTitle}):** Analiza el planteamiento principal de ${cleanCourse}.\n- **Contexto recibido:** ${cleanDesc}\n- **Tus apuntes:** ${cleanNotes}\n- **Pasos recomendados:** 1) Define los conceptos clave, 2) Desarrolla un ejemplo aplicado, 3) Concluye relacionándolo con el tema del curso.\n\n## Borrador de respuesta\nEn el presente trabajo sobre **${cleanTitle}** para **${cleanCourse}**, se aborda ${cleanDesc}. Considerando las notas previas (${cleanNotes}), el desarrollo se estructura en introducción, análisis técnico, resultados esperados y verificación final.`;
      }

      if (!body) {
        res.status(502).json({ error: 'No se devolvió contenido para la guía.' });
        return;
      }

      const disclaimer =
        '> ⚠️ Este es un borrador generado por IA para ayudarte a estudiar. Revísalo, corrígelo y escríbelo con tus propias palabras antes de entregarlo. Saddy no envía nada por ti.\n\n';
      const markdown = `# ${cleanTitle}\n\nCurso: ${cleanCourse}\n\n${disclaimer}${body}\n`;

      const slug =
        cleanTitle
          .replace(/[^a-zA-Z0-9 _-]/g, '_')
          .slice(0, 48)
          .trim()
          .replace(/\s+/g, '_') || 'tarea';
      const filename = `${new Date().toISOString().slice(0, 10)}_${slug}.md`;

      const file: GeneratedCodeFile = {
        id: `draft-${Date.now()}`,
        filename,
        kind: 'study_draft',
        title: `Guía: ${cleanTitle}`,
        code: markdown,
        createdAt: new Date().toISOString(),
      };
      generatedFiles.unshift(file);
      recordAction('borrador_estudio', true, `Guía de estudio generada: ${filename}`);
      res.status(201).json({ file, generatedFiles, actions: actionLogs.slice(-50) });
    } catch (err) {
      const parsed = parseApiError(err);
      recordAction('borrador_estudio', false, parsed.message);
      res.status(parsed.status).json({ error: parsed.message, actions: actionLogs.slice(-50) });
    }
  });

  // Frontend middleware / static serving
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((req: Request, res: Response, next) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`S.A.D.D.Y. server running at http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SADDY server:', err);
  process.exit(1);
});
