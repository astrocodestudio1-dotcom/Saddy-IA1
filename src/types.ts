export type SaddyMode =
  | 'investigacion'
  | 'automatizacion'
  | 'seguridad'
  | 'auditoria-etica';

export type GeminiModelId =
  | 'gemini-4-hydrogen'
  | 'gemini-3.1-flash-lite'
  | 'groq-llama-open'
  | 'openrouter-free'
  | 'saddy-webgpu-local'
  | 'saddy-ollama-propia'
  | 'saddy-cerebro-nativo';

export interface AgendaItem {
  id: string;
  task: string;
  date: string;
}

export interface KnowledgeNote {
  id: number;
  topic: string;
  content: string;
  created_at: string;
}

export interface TrainingExample {
  id: string;
  userPrompt: string;
  assistantReply: string;
  source: 'auto' | 'manual' | 'seed';
  createdAt: string;
}

export interface ActionLogEntry {
  action: string;
  confirmed: boolean;
  ok: boolean;
  detail: string;
  timestamp: string;
}

export interface GeneratedCodeFile {
  id: string;
  filename: string;
  kind: 'auto' | 'sub_ia' | 'study_draft' | 'trainer' | 'pc_bridge';
  title: string;
  code: string;
  createdAt: string;
}

export interface PcFaultItem {
  id: string;
  severity: 'critico' | 'atencion';
  component: string;
  detail: string;
  recommendation: string;
}

export interface PcHealthyCheck {
  component: string;
  detail: string;
}

export interface PcHealthReport {
  connected: boolean;
  source: 'pc_bridge' | 'contenedor_nube';
  hostname: string;
  os: string;
  cpuPercent: number;
  ramPercent: number;
  diskPercent: number | null;
  batteryPercent: number | null;
  batteryCharging: boolean | null;
  lastSeenAt: string | null;
  faults: PcFaultItem[];
  healthyChecks: PcHealthyCheck[];
  topProcesses: Array<{ name: string; cpu: number; memMb: number }>;
}

export type PcRemoteAction =
  | 'diagnostico_completo'
  | 'procesos_top'
  | 'estado_discos'
  | 'test_red'
  | 'subir_volumen'
  | 'bajar_volumen'
  | 'silenciar'
  | 'pausar_musica'
  | 'siguiente_pista'
  | 'anterior_pista'
  | 'abrir_app'
  | 'cerrar_app'
  | 'bloquear_pantalla'
  | 'suspender_pc'
  | 'abrir_url'
  | 'notificacion_pc'
  | 'limpiar_temporales'
  | 'optimizar_sistema';

export interface AutonomySettings {
  supervisorEnabled: boolean;
  autoHealEnabled: boolean;
  proactiveRoutinesEnabled: boolean;
  autoLearnEnabled: boolean;
  emotionalCareEnabled: boolean;
}

export interface PcRemoteCommand {
  id: string;
  action: PcRemoteAction;
  arg?: string;
  status: 'pendiente' | 'completado' | 'error';
  output?: string;
  createdAt: string;
  completedAt?: string;
}

export interface SupervisorAlert {
  id: string;
  severity: 'ok' | 'atencion' | 'critico';
  message: string;
  timestamp: string;
}

export interface DiagnosticItem {
  check: string;
  status: 'ok' | 'atencion' | 'critico' | 'info';
  detail: string;
  suggested_fix: string | null;
}

export interface SystemStatus {
  cpuPercent: number;
  memoryPercent: number;
  memoryAvailableMb: number;
  memoryTotalGb: number;
  cpuCores: number;
  platform: string;
  uptimeSeconds: number;
}

export interface WeatherInfo {
  temp: string;
  city: string;
  description: string;
}

export interface MoodleAssignment {
  courseName: string;
  title: string;
  dueDate: string;
}

export interface ChatBubble {
  id: string;
  sender: 'user' | 'saddy';
  text: string;
  timestamp: string;
  error?: boolean;
  codeFileId?: string;
}

export interface ProviderAvailability {
  gemini: boolean;
  groq: boolean;
  openrouter: boolean;
  ollamaCloud?: boolean;
  ollamaUrl: string;
}

export interface SaddyBootstrapState {
  agenda: AgendaItem[];
  alarms: string[];
  notes: KnowledgeNote[];
  actions: ActionLogEntry[];
  generatedFiles: GeneratedCodeFile[];
  trainingExamples: TrainingExample[];
  providers: ProviderAvailability;
  moodleConfigured: boolean;
}
