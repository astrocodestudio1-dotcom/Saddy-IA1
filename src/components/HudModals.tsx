import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Loader2,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ActionLogEntry,
  AgendaItem,
  AutonomySettings,
  DiagnosticItem,
  GeminiModelId,
  GeneratedCodeFile,
  KnowledgeNote,
  MoodleAssignment,
  PcHealthReport,
  PcRemoteAction,
  PcRemoteCommand,
  ProviderAvailability,
  SaddyMode,
  SupervisorAlert,
  SystemStatus,
  TrainingExample,
} from '../types';

export type ActiveModalType =
  | null
  | 'agenda'
  | 'notes'
  | 'dashboard'
  | 'study'
  | 'code'
  | 'sub_ia'
  | 'ia_autonoma'
  | 'model_select'
  | 'pc_control';

interface HudModalsProps {
  activeModal: ActiveModalType;
  onClose: () => void;
  // Data
  agenda: AgendaItem[];
  alarms: string[];
  notes: KnowledgeNote[];
  actions: ActionLogEntry[];
  diagnostics: DiagnosticItem[];
  systemStatus: SystemStatus | null;
  generatedFiles: GeneratedCodeFile[];
  trainingExamples: TrainingExample[];
  providers: ProviderAvailability;
  webGpuStatus: { loading: boolean; progress: number; text: string } | null;
  pcReport: PcHealthReport | null;
  pcCommands: PcRemoteCommand[];
  supervisorAlerts: SupervisorAlert[];
  autonomySettings: AutonomySettings;
  moodleAssignments: MoodleAssignment[];
  moodleError: string | null;
  moodleLoading: boolean;
  saddyMode: SaddyMode;
  setSaddyMode: (mode: SaddyMode) => void;
  activeModel: GeminiModelId;
  setActiveModel: (model: GeminiModelId) => void;
  // Handlers
  onAddAgenda: (task: string, date: string) => Promise<void>;
  onDeleteAgenda: (id: string) => Promise<void>;
  onAddAlarm: (time: string) => Promise<void>;
  onDeleteAlarm: (time: string) => Promise<void>;
  onAddNote: (topic: string, content: string) => Promise<void>;
  onDeleteNote: (id: number) => Promise<void>;
  onAddTrainingExample: (prompt: string, reply: string) => Promise<void>;
  onDeleteTrainingExample: (id: string) => Promise<void>;
  onGenerateTrainerScript: () => Promise<void>;
  onSendPcCommand: (action: PcRemoteAction, arg?: string) => Promise<void>;
  onUpdateAutonomy: (patch: Partial<AutonomySettings>) => Promise<void>;
  onRefreshPcStatus: () => Promise<void>;
  onRunDiagnose: () => Promise<void>;
  onFetchMoodle: () => Promise<void>;
  onGenerateStudyDraft: (payload: {
    courseName: string;
    title: string;
    description: string;
    studentNotes: string;
  }) => Promise<GeneratedCodeFile | null>;
  onCreateSubIa: (name: string, purpose: string) => Promise<void>;
  onCreateAutonomousAi: (aiType: string) => Promise<void>;
}

const MODE_LABELS: Record<SaddyMode, { label: string; desc: string }> = {
  investigacion: {
    label: 'investigacion',
    desc: 'Consulta y síntesis asistida; no ejecuta acciones.',
  },
  automatizacion: {
    label: 'automatizacion',
    desc: 'Flujos locales limitados e iniciados por el usuario.',
  },
  seguridad: {
    label: 'seguridad',
    desc: 'Diagnóstico defensivo local de solo lectura.',
  },
  'auditoria-etica': {
    label: 'auditoria-etica',
    desc: 'Auditoría defensiva local de solo lectura; sin sondeos externos.',
  },
};

export function HudModals({
  activeModal,
  onClose,
  agenda,
  alarms,
  notes,
  actions,
  diagnostics,
  systemStatus,
  generatedFiles,
  trainingExamples,
  providers,
  webGpuStatus,
  pcReport,
  pcCommands,
  supervisorAlerts,
  autonomySettings,
  moodleAssignments,
  moodleError,
  moodleLoading,
  saddyMode,
  setSaddyMode,
  activeModel,
  setActiveModel,
  onAddAgenda,
  onDeleteAgenda,
  onAddAlarm,
  onDeleteAlarm,
  onAddNote,
  onDeleteNote,
  onAddTrainingExample,
  onDeleteTrainingExample,
  onGenerateTrainerScript,
  onSendPcCommand,
  onUpdateAutonomy,
  onRefreshPcStatus,
  onRunDiagnose,
  onFetchMoodle,
  onGenerateStudyDraft,
  onCreateSubIa,
  onCreateAutonomousAi,
}: HudModalsProps) {
  // Agenda & Alarm local inputs
  const [newTask, setNewTask] = useState('');
  const [newTaskDate, setNewTaskDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [newAlarm, setNewAlarm] = useState('07:30');

  // Notes local inputs
  const [noteTopic, setNoteTopic] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [noteSearch, setNoteSearch] = useState('');

  // Study draft inputs
  const [studyCourse, setStudyCourse] = useState('');
  const [studyTitle, setStudyTitle] = useState('');
  const [studyDesc, setStudyDesc] = useState('');
  const [studyNotes, setStudyNotes] = useState('');
  const [draftGenerating, setDraftGenerating] = useState(false);
  const [latestDraft, setLatestDraft] = useState<GeneratedCodeFile | null>(null);

  // Sub-IA inputs
  const [subName, setSubName] = useState('');
  const [subPurpose, setSubPurpose] = useState('');
  const [subSubmitting, setSubSubmitting] = useState(false);

  // Autonomous IA type
  const [autoType, setAutoType] = useState('asistente');

  // Code viewer
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Self-Trainer inputs
  const [trainPrompt, setTrainPrompt] = useState('');
  const [trainReply, setTrainReply] = useState('');
  const [trainerBusy, setTrainerBusy] = useState(false);

  // PC Remote inputs
  const [remoteUrl, setRemoteUrl] = useState('https://');
  const [pcNotifyText, setPcNotifyText] = useState('');
  const [pcBusy, setPcBusy] = useState(false);

  if (!activeModal) return null;

  const selectedFile =
    generatedFiles.find((f) => f.id === selectedFileId) ?? generatedFiles[0] ?? null;

  function downloadFile(file: GeneratedCodeFile) {
    const blob = new Blob([file.code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function copyCode(file: GeneratedCodeFile) {
    await navigator.clipboard.writeText(file.code);
    setCopiedId(file.id);
    setTimeout(() => setCopiedId(null), 1800);
  }

  const modalTitleMap: Record<Exclude<ActiveModalType, null>, string> = {
    agenda: 'Agenda y Alarmas',
    notes: 'Cerebro Local — Notas de Conocimiento',
    dashboard: 'Panel de Control y Diagnóstico (dashboard.py)',
    study: 'Asistente Académico (Classroom / EAD / Guías)',
    code: 'Módulos Generados (generated_code/)',
    sub_ia: 'Crear Sub-IA Especializada',
    ia_autonoma: 'Generar IA Autónoma',
    model_select: 'Seleccionar Modelo de IA',
    pc_control: 'Control de Computadora & Supervisor Autónomo',
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-3xl max-h-[86vh] flex flex-col rounded-lg border border-[#152635] bg-[#0B1219] text-[#E2E8F0] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#152635] px-5 py-3.5 bg-[#080E14]">
          <h2 className="text-sm font-semibold text-[#00E5FF] tracking-wide">
            {modalTitleMap[activeModal]}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar panel"
            className="text-[#4A5D6E] hover:text-[#E2E8F0] transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {activeModal === 'agenda' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Agenda */}
              <div className="space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#00E5FF]">
                  Agenda (saddy_agenda)
                </h3>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!newTask.trim()) return;
                    await onAddAgenda(newTask.trim(), newTaskDate);
                    setNewTask('');
                  }}
                  className="space-y-2"
                >
                  <input
                    type="text"
                    value={newTask}
                    onChange={(e) => setNewTask(e.target.value)}
                    placeholder="Nueva tarea o recordatorio…"
                    className="w-full rounded-md border border-[#152635] bg-[#060B10] px-3 py-2 text-xs text-[#E2E8F0] placeholder:text-[#4A5D6E] focus:border-[#00E5FF] focus:outline-none"
                  />
                  <div className="flex gap-2">
                    <input
                      type="date"
                      value={newTaskDate}
                      onChange={(e) => setNewTaskDate(e.target.value)}
                      className="flex-1 rounded-md border border-[#152635] bg-[#060B10] px-3 py-1.5 text-xs font-mono text-[#E2E8F0] focus:border-[#00E5FF] focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 rounded-md bg-[#00E5FF] px-3 py-1.5 text-xs font-semibold text-[#04070A] hover:bg-[#33ECFF] transition-colors whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Agregar</span>
                    </button>
                  </div>
                </form>

                <div className="divide-y divide-[#152635] border border-[#152635] rounded-md bg-[#060B10]">
                  {agenda.length === 0 ? (
                    <div className="p-4 text-xs text-[#4A5D6E]">Agenda despejada.</div>
                  ) : (
                    agenda.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="text-[#E2E8F0] truncate">{item.task}</div>
                          <div className="font-mono text-[#4A5D6E] text-[11px] tabular-nums">
                            {item.date}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void onDeleteAgenda(item.id)}
                          className="text-[#4A5D6E] hover:text-red-400 shrink-0"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Alarms */}
              <div className="space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#00E5FF]">
                  Alarmas (saddy_alarms)
                </h3>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!newAlarm) return;
                    await onAddAlarm(newAlarm);
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="time"
                    value={newAlarm}
                    onChange={(e) => setNewAlarm(e.target.value)}
                    className="flex-1 rounded-md border border-[#152635] bg-[#060B10] px-3 py-1.5 text-xs font-mono text-[#E2E8F0] focus:border-[#00E5FF] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-md bg-[#00E5FF] px-3 py-1.5 text-xs font-semibold text-[#04070A] hover:bg-[#33ECFF] transition-colors whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Crear alarma</span>
                  </button>
                </form>

                <div className="divide-y divide-[#152635] border border-[#152635] rounded-md bg-[#060B10]">
                  {alarms.length === 0 ? (
                    <div className="p-4 text-xs text-[#4A5D6E]">
                      No hay alarmas configuradas.
                    </div>
                  ) : (
                    alarms.map((t) => (
                      <div
                        key={t}
                        className="flex items-center justify-between px-3 py-2.5 text-xs"
                      >
                        <span className="font-mono text-sm text-[#E2E8F0] tabular-nums">
                          {t}
                        </span>
                        <button
                          type="button"
                          onClick={() => void onDeleteAlarm(t)}
                          className="text-[#4A5D6E] hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {activeModal === 'notes' && (
            <div className="space-y-4">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!noteTopic.trim() || !noteContent.trim()) return;
                  await onAddNote(noteTopic.trim(), noteContent.trim());
                  setNoteTopic('');
                  setNoteContent('');
                }}
                className="space-y-2.5 rounded-md border border-[#152635] bg-[#060B10] p-4"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={noteTopic}
                    onChange={(e) => setNoteTopic(e.target.value)}
                    placeholder="Tema / Nota…"
                    className="rounded-md border border-[#152635] bg-[#0B1219] px-3 py-2 text-xs text-[#E2E8F0] placeholder:text-[#4A5D6E] focus:border-[#00E5FF] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={noteContent}
                    onChange={(e) => setNoteContent(e.target.value)}
                    placeholder="Contenido a guardar en Cerebro…"
                    className="sm:col-span-2 rounded-md border border-[#152635] bg-[#0B1219] px-3 py-2 text-xs text-[#E2E8F0] placeholder:text-[#4A5D6E] focus:border-[#00E5FF] focus:outline-none"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#00E5FF] px-3.5 py-1.5 text-xs font-semibold text-[#04070A] hover:bg-[#33ECFF]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Guardar nota</span>
                  </button>
                </div>
              </form>

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#4A5D6E]" />
                <input
                  type="text"
                  value={noteSearch}
                  onChange={(e) => setNoteSearch(e.target.value)}
                  placeholder="Buscar en tus notas locales…"
                  className="w-full rounded-md border border-[#152635] bg-[#060B10] pl-8 pr-3 py-2 text-xs text-[#E2E8F0] placeholder:text-[#4A5D6E] focus:border-[#00E5FF] focus:outline-none"
                />
              </div>

              <div className="divide-y divide-[#152635] border border-[#152635] rounded-md bg-[#060B10]">
                {notes
                  .filter((n) => {
                    const q = noteSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      n.topic.toLowerCase().includes(q) ||
                      n.content.toLowerCase().includes(q)
                    );
                  })
                  .map((note) => (
                    <div
                      key={note.id}
                      className="flex items-start justify-between gap-3 p-3.5 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="font-semibold text-[#00E5FF]">
                          {note.topic}
                        </div>
                        <p className="text-[#E2E8F0] leading-relaxed whitespace-pre-wrap">
                          {note.content}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void onDeleteNote(note.id)}
                        className="text-[#4A5D6E] hover:text-red-400 shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {activeModal === 'dashboard' && (
            <div className="space-y-5">
              {/* Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-md border border-[#152635] bg-[#060B10] p-3">
                  <div className="text-[11px] text-[#4A5D6E]">CPU</div>
                  <div className="mt-1 text-lg font-mono font-semibold text-[#E2E8F0] tabular-nums">
                    {systemStatus ? `${systemStatus.cpuPercent.toFixed(1)}%` : '--'}
                  </div>
                </div>
                <div className="rounded-md border border-[#152635] bg-[#060B10] p-3">
                  <div className="text-[11px] text-[#4A5D6E]">MEMORIA</div>
                  <div className="mt-1 text-lg font-mono font-semibold text-[#E2E8F0] tabular-nums">
                    {systemStatus ? `${systemStatus.memoryPercent.toFixed(1)}%` : '--'}
                  </div>
                </div>
                <div className="rounded-md border border-[#152635] bg-[#060B10] p-3">
                  <div className="text-[11px] text-[#4A5D6E]">RAM DISPONIBLE</div>
                  <div className="mt-1 text-lg font-mono font-semibold text-[#E2E8F0] tabular-nums">
                    {systemStatus ? `${systemStatus.memoryAvailableMb} MB` : '--'}
                  </div>
                </div>
                <div className="rounded-md border border-[#152635] bg-[#060B10] p-3">
                  <div className="text-[11px] text-[#4A5D6E]">NÚCLEOS</div>
                  <div className="mt-1 text-lg font-mono font-semibold text-[#E2E8F0] tabular-nums">
                    {systemStatus ? systemStatus.cpuCores : '--'}
                  </div>
                </div>
              </div>

              {/* Operational Modes */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#00E5FF]">
                  Modo operativo de SADDY Core
                </div>
                <div className="flex flex-wrap gap-2">
                  {(Object.keys(MODE_LABELS) as SaddyMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setSaddyMode(m)}
                      className={`px-3 py-1.5 rounded-md border text-xs font-medium transition-colors ${
                        saddyMode === m
                          ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                          : 'border-[#152635] bg-[#060B10] text-[#E2E8F0] hover:border-[#243E57]'
                      }`}
                    >
                      {MODE_LABELS[m].label}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-[#4A5D6E]">
                  {MODE_LABELS[saddyMode].desc}
                </p>
              </div>

              {/* Diagnostics */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#00E5FF]">
                    Diagnóstico del sistema (solo lectura)
                  </span>
                  <button
                    type="button"
                    onClick={() => void onRunDiagnose()}
                    className="rounded-md border border-[#152635] bg-[#0C1824] px-3 py-1 text-xs text-[#E2E8F0] hover:bg-[#142638]"
                  >
                    Ejecutar diagnóstico
                  </button>
                </div>
                {diagnostics.length > 0 && (
                  <div className="divide-y divide-[#152635] rounded-md border border-[#152635] bg-[#060B10]">
                    {diagnostics.map((d) => (
                      <div
                        key={d.check}
                        className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <div className="font-medium text-[#E2E8F0]">{d.check}</div>
                          <div className="text-[#4A5D6E]">{d.detail}</div>
                        </div>
                        <span
                          className={`font-mono text-[11px] uppercase ${
                            d.status === 'ok'
                              ? 'text-[#10B981]'
                              : d.status === 'atencion'
                              ? 'text-[#FBBF24]'
                              : d.status === 'critico'
                              ? 'text-red-400'
                              : 'text-[#00E5FF]'
                          }`}
                        >
                          {d.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* ActionLog */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#00E5FF]">
                  Últimas acciones registradas (saddy_actions)
                </div>
                <div className="max-h-52 overflow-y-auto divide-y divide-[#152635] rounded-md border border-[#152635] bg-[#060B10]">
                  {actions
                    .slice()
                    .reverse()
                    .map((a, i) => (
                      <div
                        key={`${a.timestamp}-${i}`}
                        className="px-3.5 py-2 font-mono text-[11px] flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <span className={a.ok ? 'text-[#10B981]' : 'text-red-400'}>
                            {a.ok ? '✔' : '✘'}
                          </span>{' '}
                          <span className="text-[#E2E8F0] font-semibold">
                            {a.action}
                          </span>{' '}
                          <span className="text-[#4A5D6E]">— {a.detail}</span>
                        </div>
                        <span className="text-[#4A5D6E] shrink-0 tabular-nums">
                          {new Date(a.timestamp).toLocaleTimeString('es-MX')}
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          )}

          {activeModal === 'study' && (
            <div className="space-y-6">
              {/* Moodle EAD Read-Only */}
              <div className="space-y-3 rounded-md border border-[#152635] bg-[#060B10] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-[#00E5FF]">
                      Tareas EAD TecNM (solo lectura)
                    </h3>
                    <p className="text-[11px] text-[#4A5D6E]">
                      Consulta ead.carrillopuerto.tecnm.mx usando SADDY_MOODLE_TOKEN.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href="https://classroom.google.com"
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-md border border-[#152635] bg-[#0C1824] px-3 py-1.5 text-xs text-[#E2E8F0] hover:bg-[#142638]"
                    >
                      Abrir Classroom
                    </a>
                    <button
                      type="button"
                      disabled={moodleLoading}
                      onClick={() => void onFetchMoodle()}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#00E5FF] px-3 py-1.5 text-xs font-semibold text-[#04070A] hover:bg-[#33ECFF] disabled:opacity-50"
                    >
                      {moodleLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>Consultar Tareas EAD</span>
                    </button>
                  </div>
                </div>

                {moodleError && (
                  <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                    {moodleError}
                  </div>
                )}

                {moodleAssignments.length > 0 && (
                  <div className="divide-y divide-[#152635] border border-[#152635] rounded-md bg-[#0B1219]">
                    {moodleAssignments.map((item, idx) => (
                      <div
                        key={`${item.title}-${idx}`}
                        className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                      >
                        <div>
                          <div className="text-[#E2E8F0] font-medium">{item.title}</div>
                          <div className="text-[#4A5D6E]">{item.courseName}</div>
                        </div>
                        <span className="font-mono text-[11px] text-[#00E5FF] shrink-0">
                          {item.dueDate}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* StudyAssistant Draft Generator */}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!studyTitle.trim() || draftGenerating) return;
                  setDraftGenerating(true);
                  const created = await onGenerateStudyDraft({
                    courseName: studyCourse.trim(),
                    title: studyTitle.trim(),
                    description: studyDesc.trim(),
                    studentNotes: studyNotes.trim(),
                  });
                  if (created) setLatestDraft(created);
                  setDraftGenerating(false);
                }}
                className="space-y-3 rounded-md border border-[#152635] bg-[#060B10] p-4"
              >
                <div>
                  <h3 className="text-xs font-semibold text-[#00E5FF]">
                    Generador de Guía y Borrador de Estudio (StudyAssistant)
                  </h3>
                  <p className="text-[11px] text-[#4A5D6E]">
                    Genera una guía paso a paso y un borrador Markdown en borradores_tareas/. Saddy nunca entrega tareas automáticamente.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={studyCourse}
                    onChange={(e) => setStudyCourse(e.target.value)}
                    placeholder="Curso / Materia"
                    className="rounded-md border border-[#152635] bg-[#0B1219] px-3 py-2 text-xs text-[#E2E8F0] placeholder:text-[#4A5D6E] focus:border-[#00E5FF] focus:outline-none"
                  />
                  <input
                    type="text"
                    required
                    value={studyTitle}
                    onChange={(e) => setStudyTitle(e.target.value)}
                    placeholder="Título de la tarea *"
                    className="rounded-md border border-[#152635] bg-[#0B1219] px-3 py-2 text-xs text-[#E2E8F0] placeholder:text-[#4A5D6E] focus:border-[#00E5FF] focus:outline-none"
                  />
                </div>
                <textarea
                  rows={2}
                  value={studyDesc}
                  onChange={(e) => setStudyDesc(e.target.value)}
                  placeholder="Descripción o instrucciones de la tarea…"
                  className="w-full rounded-md border border-[#152635] bg-[#0B1219] px-3 py-2 text-xs text-[#E2E8F0] placeholder:text-[#4A5D6E] focus:border-[#00E5FF] focus:outline-none"
                />
                <input
                  type="text"
                  value={studyNotes}
                  onChange={(e) => setStudyNotes(e.target.value)}
                  placeholder="Tus notas previas (opcional)…"
                  className="w-full rounded-md border border-[#152635] bg-[#0B1219] px-3 py-2 text-xs text-[#E2E8F0] placeholder:text-[#4A5D6E] focus:border-[#00E5FF] focus:outline-none"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={draftGenerating || !studyTitle.trim()}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#00E5FF] px-4 py-1.5 text-xs font-semibold text-[#04070A] hover:bg-[#33ECFF] disabled:opacity-50"
                  >
                    {draftGenerating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>Generar guía de estudio</span>
                  </button>
                </div>

                {latestDraft && (
                  <div className="mt-3 rounded-md border border-[#152635] bg-[#0B1219] p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-[#00E5FF]">
                        {latestDraft.filename}
                      </span>
                      <button
                        type="button"
                        onClick={() => downloadFile(latestDraft)}
                        className="inline-flex items-center gap-1 text-[#E2E8F0] hover:text-[#00E5FF]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Descargar .md</span>
                      </button>
                    </div>
                    <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap text-xs text-[#E2E8F0] font-sans leading-relaxed">
                      {latestDraft.code}
                    </pre>
                  </div>
                )}
              </form>
            </div>
          )}

          {activeModal === 'code' && (
            <div className="space-y-4">
              {generatedFiles.length === 0 ? (
                <div className="rounded-md border border-[#152635] bg-[#060B10] p-6 text-center text-xs text-[#4A5D6E]">
                  Aún no hay módulos ni borradores generados. Usa &ldquo;Auto Código&rdquo;,
                  &ldquo;Crear Sub-IA&rdquo; o &ldquo;Guía Estudio&rdquo;.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-1.5 border border-[#152635] rounded-md bg-[#060B10] p-2">
                    {generatedFiles.map((file) => (
                      <button
                        key={file.id}
                        type="button"
                        onClick={() => setSelectedFileId(file.id)}
                        className={`w-full text-left rounded px-2.5 py-2 text-xs transition-colors ${
                          selectedFile?.id === file.id
                            ? 'bg-[#00E5FF]/15 text-[#00E5FF]'
                            : 'text-[#E2E8F0] hover:bg-[#0B1219]'
                        }`}
                      >
                        <div className="font-mono truncate">{file.filename}</div>
                        <div className="text-[10px] text-[#4A5D6E] truncate">
                          {file.title}
                        </div>
                      </button>
                    ))}
                  </div>

                  {selectedFile && (
                    <div className="md:col-span-2 flex flex-col border border-[#152635] rounded-md bg-[#060B10] overflow-hidden">
                      <div className="flex items-center justify-between border-b border-[#152635] px-3 py-2 text-xs">
                        <span className="font-mono text-[#00E5FF]">
                          {selectedFile.filename}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void copyCode(selectedFile)}
                            className="inline-flex items-center gap-1 rounded border border-[#152635] px-2 py-1 text-[11px] text-[#E2E8F0] hover:border-[#00E5FF]"
                          >
                            {copiedId === selectedFile.id ? (
                              <Check className="h-3 w-3 text-[#10B981]" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            <span>
                              {copiedId === selectedFile.id ? 'Copiado' : 'Copiar'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadFile(selectedFile)}
                            className="inline-flex items-center gap-1 rounded border border-[#152635] px-2 py-1 text-[11px] text-[#E2E8F0] hover:border-[#00E5FF]"
                          >
                            <Download className="h-3 w-3" />
                            <span>Descargar</span>
                          </button>
                        </div>
                      </div>
                      <pre className="max-h-80 overflow-auto p-3 font-mono text-[11px] text-[#E2E8F0] leading-relaxed whitespace-pre-wrap">
                        {selectedFile.code}
                      </pre>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {activeModal === 'sub_ia' && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!subName.trim() || !subPurpose.trim() || subSubmitting) return;
                setSubSubmitting(true);
                await onCreateSubIa(subName.trim(), subPurpose.trim());
                setSubSubmitting(false);
                setSubName('');
                setSubPurpose('');
              }}
              className="space-y-4"
            >
              <p className="text-xs text-[#4A5D6E]">
                Genera una clase Python independiente con memoria y razonamiento propio. Se guarda para revisión manual y nunca se ejecuta automáticamente.
              </p>
              <div>
                <label className="block text-xs text-[#E2E8F0] mb-1">
                  Nombre de la clase Sub-IA
                </label>
                <input
                  type="text"
                  required
                  value={subName}
                  onChange={(e) => setSubName(e.target.value)}
                  placeholder="Ej. SubIA_Tutor"
                  className="w-full rounded-md border border-[#152635] bg-[#060B10] px-3 py-2 text-xs text-[#E2E8F0] focus:border-[#00E5FF] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-[#E2E8F0] mb-1">
                  Propósito
                </label>
                <textarea
                  rows={3}
                  required
                  value={subPurpose}
                  onChange={(e) => setSubPurpose(e.target.value)}
                  placeholder="Ej. Organizar apuntes de sistemas distribuidos y generar tarjetas de repaso"
                  className="w-full rounded-md border border-[#152635] bg-[#060B10] px-3 py-2 text-xs text-[#E2E8F0] focus:border-[#00E5FF] focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-md border border-[#152635] px-4 py-1.5 text-xs text-[#E2E8F0]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={subSubmitting}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#00E5FF] px-4 py-1.5 text-xs font-semibold text-[#04070A] disabled:opacity-50"
                >
                  {subSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Generar Sub-IA</span>
                </button>
              </div>
            </form>
          )}

          {activeModal === 'ia_autonoma' && (
            <div className="space-y-4">
              <p className="text-xs text-[#4A5D6E]">
                Elige el rol especializado de la Sub-IA autónoma a generar en Python:
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {['asistente', 'analista', 'creativo', 'tutor', 'monitor', 'notas'].map(
                  (t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setAutoType(t)}
                      className={`rounded-md border px-3 py-2 text-xs font-medium capitalize transition-colors ${
                        autoType === t
                          ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                          : 'border-[#152635] bg-[#060B10] text-[#E2E8F0]'
                      }`}
                    >
                      {t}
                    </button>
                  )
                )}
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-md border border-[#152635] px-4 py-1.5 text-xs text-[#E2E8F0]"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => void onCreateAutonomousAi(autoType)}
                  className="rounded-md bg-[#00E5FF] px-4 py-1.5 text-xs font-semibold text-[#04070A]"
                >
                  Crear IA Autónoma
                </button>
              </div>
            </div>
          )}

          {activeModal === 'model_select' && (
            <div className="space-y-5">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[#10B981]">
                    IA Propia de SADDY (100% Gratis — Sin API Keys)
                  </div>
                  <span className="text-[11px] text-[#10B981]">
                    Listo para usar sin claves
                  </span>
                </div>
                {(
                  [
                    {
                      id: 'saddy-cerebro-nativo',
                      name: 'SADDY Cerebro Nativo — Instantáneo (Sin API Keys)',
                      desc: `Funciona de inmediato sin descargas ni claves externas: ejecuta agenda, alarmas, notas, cálculos y aprende de tus ${trainingExamples.length} ejemplos propios.`,
                    },
                    {
                      id: 'saddy-webgpu-local',
                      name: 'SADDY WebGPU Local (Qwen2.5 Open-Source en tu navegador)',
                      desc: 'IA generativa completa corriendo gratis en la GPU de tu navegador sin API keys ni servidores externos (primera carga cacheada).',
                    },
                    {
                      id: 'saddy-ollama-propia',
                      name: providers.ollamaCloud
                        ? 'SADDY Ollama Cloud (gemma4:31b — API Key Activa)'
                        : 'SADDY Ollama Propia / Cloud (Local o OLLAMA_API_KEY)',
                      desc: providers.ollamaCloud
                        ? 'OLLAMA_API_KEY detectada: conectado directo a Ollama Cloud (https://ollama.com) con soporte de herramientas.'
                        : `Conecta sin API keys con Ollama local (${providers.ollamaUrl}) o usando tu OLLAMA_API_KEY de ollama.com.`,
                    },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setActiveModel(m.id);
                      onClose();
                    }}
                    className={`w-full text-left rounded-md border p-3 transition-colors ${
                      activeModel === m.id
                        ? 'border-[#10B981] bg-[#10B981]/10'
                        : 'border-[#152635] bg-[#060B10] hover:border-[#243E57]'
                    }`}
                  >
                    <div className="text-xs font-semibold text-[#E2E8F0]">
                      {m.name}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#4A5D6E]">{m.desc}</div>
                  </button>
                ))}

                {webGpuStatus?.loading && (
                  <div className="rounded-md border border-[#00E5FF]/40 bg-[#00E5FF]/10 p-2.5 text-xs text-[#E2E8F0]">
                    Descargando modelo local WebGPU ({webGpuStatus.progress}%): {webGpuStatus.text}
                  </div>
                )}
              </div>

              <div className="space-y-2 pt-2 border-t border-[#152635]">
                <div className="text-xs font-semibold text-[#00E5FF]">
                  Motores Externos Opcionales (Solo si tienes tu propia API Key en Secrets)
                </div>
                {(
                  [
                    {
                      id: 'gemini-4-hydrogen',
                      name: 'Gemini 4 Hydrogen — Agente Autónomo',
                      desc: providers.gemini
                        ? 'GEMINI_API_KEY detectada y lista.'
                        : 'Sin clave detectada (si lo eliges, SADDY usará automáticamente su Cerebro Nativo).',
                    },
                    {
                      id: 'gemini-3.1-flash-lite',
                      name: 'Gemini 3.1 Flash Lite — Baja Latencia',
                      desc: providers.gemini
                        ? 'GEMINI_API_KEY detectada y lista.'
                        : 'Sin clave detectada (usa respaldo automático local si falta GEMINI_API_KEY).',
                    },
                    {
                      id: 'groq-llama-open',
                      name: 'Groq Open-Source (Llama 3.3 70B — Tier Gratuito)',
                      desc: providers.groq
                        ? 'GROQ_API_KEY detectada y lista.'
                        : 'Opcional: agrega tu GROQ_API_KEY gratuita en Secrets si deseas aceleración en la nube.',
                    },
                    {
                      id: 'openrouter-free',
                      name: 'OpenRouter Free (DeepSeek / Qwen / Llama :free)',
                      desc: providers.openrouter
                        ? 'OPENROUTER_API_KEY detectada y lista.'
                        : 'Opcional: agrega tu OPENROUTER_API_KEY gratuita en Secrets.',
                    },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setActiveModel(m.id);
                      onClose();
                    }}
                    className={`w-full text-left rounded-md border p-3 transition-colors ${
                      activeModel === m.id
                        ? 'border-[#00E5FF] bg-[#00E5FF]/10'
                        : 'border-[#152635] bg-[#060B10] hover:border-[#243E57]'
                    }`}
                  >
                    <div className="text-xs font-semibold text-[#E2E8F0]">
                      {m.name}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#4A5D6E]">{m.desc}</div>
                  </button>
                ))}
              </div>

              {/* Self-Training & Distillation Engine */}
              <div className="space-y-3 rounded-md border border-[#152635] bg-[#060B10] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-[#00E5FF]">
                      Auto-Entrenador de IA Propia ({trainingExamples.length} ejemplos)
                    </div>
                    <p className="text-[11px] text-[#4A5D6E]">
                      Cada conversación alimenta el dataset propio de SADDY para entrenar tus propios pesos con Unsloth + TRL + GGUF/Ollama.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href="/api/trainer/export"
                      className="inline-flex items-center gap-1 rounded-md border border-[#152635] bg-[#0B1219] px-2.5 py-1.5 text-[11px] text-[#E2E8F0] hover:border-[#00E5FF]"
                    >
                      <Download className="h-3 w-3" />
                      <span>Dataset .jsonl</span>
                    </a>
                    <button
                      type="button"
                      disabled={trainerBusy}
                      onClick={async () => {
                        setTrainerBusy(true);
                        await onGenerateTrainerScript();
                        setTrainerBusy(false);
                      }}
                      className="rounded-md bg-[#00E5FF] px-3 py-1.5 text-[11px] font-semibold text-[#04070A] hover:bg-[#33ECFF] disabled:opacity-50"
                    >
                      Generar Entrenador Unsloth/ART
                    </button>
                  </div>
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!trainPrompt.trim() || !trainReply.trim()) return;
                    await onAddTrainingExample(trainPrompt.trim(), trainReply.trim());
                    setTrainPrompt('');
                    setTrainReply('');
                  }}
                  className="grid grid-cols-1 sm:grid-cols-2 gap-2"
                >
                  <input
                    type="text"
                    value={trainPrompt}
                    onChange={(e) => setTrainPrompt(e.target.value)}
                    placeholder="Si te pregunto… (ej. ¿Cuál es mi meta?)"
                    className="rounded-md border border-[#152635] bg-[#0B1219] px-3 py-1.5 text-xs text-[#E2E8F0] placeholder:text-[#4A5D6E] focus:border-[#00E5FF] focus:outline-none"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={trainReply}
                      onChange={(e) => setTrainReply(e.target.value)}
                      placeholder="Responde así…"
                      className="flex-1 rounded-md border border-[#152635] bg-[#0B1219] px-3 py-1.5 text-xs text-[#E2E8F0] placeholder:text-[#4A5D6E] focus:border-[#00E5FF] focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="rounded-md border border-[#152635] bg-[#182A3A] px-3 py-1.5 text-xs text-[#E2E8F0] hover:bg-[#253E54] whitespace-nowrap"
                    >
                      Enseñar
                    </button>
                  </div>
                </form>

                {trainingExamples.length > 0 && (
                  <div className="max-h-36 overflow-y-auto divide-y divide-[#152635] rounded border border-[#152635] bg-[#0B1219]">
                    {trainingExamples.slice(0, 12).map((ex) => (
                      <div
                        key={ex.id}
                        className="flex items-start justify-between gap-2 px-3 py-2 text-[11px]"
                      >
                        <div className="min-w-0">
                          <div className="text-[#00E5FF] truncate">
                            U: {ex.userPrompt}
                          </div>
                          <div className="text-[#E2E8F0] truncate">
                            S: {ex.assistantReply}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void onDeleteTrainingExample(ex.id)}
                          aria-label="Eliminar ejemplo"
                          className="text-[#4A5D6E] hover:text-red-400 shrink-0"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeModal === 'pc_control' && (
            <div className="space-y-5">
              {/* Supervisor & Bridge Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#152635] bg-[#060B10] p-3.5">
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#E2E8F0]">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        pcReport?.connected ? 'bg-[#10B981]' : 'bg-[#FBBF24]'
                      }`}
                    />
                    <span>
                      {pcReport?.connected
                        ? `Laptop Conectada: ${pcReport.hostname} (${pcReport.os})`
                        : `Supervisión Local (${pcReport?.hostname || 'Sistema'}) — Laptop sin vincular`}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#4A5D6E]">
                    Paso 1: Descarga ambos archivos en la misma carpeta de tu laptop. Paso 2: Abre{' '}
                    <span className="text-[#00E5FF]">iniciar_saddy_pc.bat</span> (Windows) o{' '}
                    <span className="text-[#00E5FF]">saddy_pc_bridge.py</span>.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void onRefreshPcStatus()}
                    className="rounded-md border border-[#152635] bg-[#0B1219] px-2.5 py-1.5 text-[11px] text-[#E2E8F0] hover:border-[#00E5FF]"
                  >
                    Actualizar
                  </button>
                  <a
                    href="/api/pc/desktop-python-zip"
                    download="SADDY_Desktop_Python.zip"
                    className="inline-flex items-center gap-1 rounded-md bg-[#10B981] px-3 py-1.5 text-[11px] font-semibold text-[#04070A] hover:bg-[#34D399]"
                  >
                    <Download className="h-3 w-3" />
                    <span>App Python Completa (.zip)</span>
                  </a>
                  <a
                    href="/api/pc/bridge/script"
                    className="inline-flex items-center gap-1 rounded-md bg-[#00E5FF] px-3 py-1.5 text-[11px] font-semibold text-[#04070A] hover:bg-[#33ECFF]"
                  >
                    <Download className="h-3 w-3" />
                    <span>Agente Laptop (.py)</span>
                  </a>
                  <a
                    href="/api/pc/bridge/launcher-win"
                    className="inline-flex items-center gap-1 rounded-md border border-[#152635] bg-[#182A3A] px-2.5 py-1.5 text-[11px] font-medium text-[#E2E8F0] hover:border-[#00E5FF] hover:text-[#00E5FF]"
                  >
                    <Download className="h-3 w-3" />
                    <span>Lanzador Win (.bat)</span>
                  </a>
                </div>
              </div>

              {/* Multi-Aspect Autonomy Pillars */}
              <div className="space-y-2.5 rounded-md border border-[#152635] bg-[#060B10] p-3.5">
                <div className="text-xs font-semibold text-[#00E5FF]">
                  Autonomía Multiaspecto de S.A.D.D.Y.
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {(
                    [
                      {
                        key: 'supervisorEnabled',
                        label: 'Supervisor de Fallas',
                        desc: 'Vigila CPU, RAM, disco y batería.',
                      },
                      {
                        key: 'autoHealEnabled',
                        label: 'Auto-Curación PC',
                        desc: 'Limpia temporales si la carga sube.',
                      },
                      {
                        key: 'proactiveRoutinesEnabled',
                        label: 'Rutinas y Agenda',
                        desc: 'Revisa tus tareas sin que preguntes.',
                      },
                      {
                        key: 'autoLearnEnabled',
                        label: 'Auto-Aprendizaje',
                        desc: 'Guarda conocimiento útil para su IA.',
                      },
                      {
                        key: 'emotionalCareEnabled',
                        label: 'Cuidado y Bienestar',
                        desc: 'Recordatorios de descanso y salud.',
                      },
                    ] as const
                  ).map((pillar) => {
                    const active = autonomySettings[pillar.key];
                    return (
                      <button
                        key={pillar.key}
                        type="button"
                        onClick={() =>
                          void onUpdateAutonomy({ [pillar.key]: !active })
                        }
                        className={`rounded-md border p-2.5 text-left transition-colors ${
                          active
                            ? 'border-[#10B981]/60 bg-[#10B981]/10'
                            : 'border-[#152635] bg-[#0B1219] opacity-75 hover:opacity-100'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                          <span className="text-[#E2E8F0]">{pillar.label}</span>
                          <span
                            className={
                              active ? 'text-[#10B981]' : 'text-[#4A5D6E]'
                            }
                          >
                            {active ? 'ACTIVO' : 'PAUSADO'}
                          </span>
                        </div>
                        <div className="mt-1 text-[10px] text-[#4A5D6E]">
                          {pillar.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Faults vs Healthy Checks */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2 rounded-md border border-[#152635] bg-[#060B10] p-3.5">
                  <div className="text-xs font-semibold text-[#FBBF24]">
                    Fallas o Alertas Detectadas ({pcReport?.faults.length ?? 0})
                  </div>
                  {!pcReport || pcReport.faults.length === 0 ? (
                    <div className="text-xs text-[#10B981]">
                      ✅ Ninguna falla detectada en este momento.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {pcReport.faults.map((f) => (
                        <div
                          key={f.id}
                          className="rounded border border-amber-500/30 bg-amber-950/20 p-2.5 text-[11px]"
                        >
                          <div className="font-semibold text-[#E2E8F0]">
                            {f.severity === 'critico' ? '🔴 ' : '⚠️ '}
                            {f.component}
                          </div>
                          <div className="mt-0.5 text-[#E2E8F0]">{f.detail}</div>
                          <div className="mt-1 text-[#4A5D6E]">
                            Solución: {f.recommendation}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-2 rounded-md border border-[#152635] bg-[#060B10] p-3.5">
                  <div className="text-xs font-semibold text-[#10B981]">
                    Sin Fallas / Saludables ({pcReport?.healthyChecks.length ?? 0})
                  </div>
                  <div className="space-y-2">
                    {(pcReport?.healthyChecks ?? []).map((h, i) => (
                      <div
                        key={i}
                        className="rounded border border-[#10B981]/25 bg-[#10B981]/5 p-2.5 text-[11px]"
                      >
                        <div className="font-semibold text-[#E2E8F0]">
                          ✅ {h.component}
                        </div>
                        <div className="mt-0.5 text-[#4A5D6E]">{h.detail}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Mobile / Tablet Safe Remote Control Pad */}
              <div className="space-y-4 rounded-md border border-[#152635] bg-[#060B10] p-4">
                <div className="text-xs font-semibold text-[#00E5FF]">
                  Control Directo de Computadora (Acciones Seguras)
                </div>

                {/* System & Diagnostics */}
                <div>
                  <div className="mb-1.5 text-[10px] uppercase tracking-wider text-[#4A5D6E]">
                    Sistema, Diagnóstico y Energía
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(
                      [
                        { action: 'diagnostico_completo', label: 'Diagnóstico PC' },
                        { action: 'procesos_top', label: 'Procesos Top' },
                        { action: 'estado_discos', label: 'Estado Discos' },
                        { action: 'test_red', label: 'Test de Red' },
                        { action: 'optimizar_sistema', label: 'Optimizar PC' },
                        { action: 'limpiar_temporales', label: 'Limpiar Temp' },
                        { action: 'bloquear_pantalla', label: 'Bloquear Pantalla' },
                        { action: 'suspender_pc', label: 'Suspender PC' },
                      ] as const
                    ).map((btn) => (
                      <button
                        key={btn.action}
                        type="button"
                        disabled={pcBusy}
                        onClick={async () => {
                          setPcBusy(true);
                          await onSendPcCommand(btn.action);
                          setPcBusy(false);
                        }}
                        className={`rounded-md border px-2.5 py-2 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                          btn.action === 'suspender_pc'
                            ? 'border-amber-500/40 bg-[#0B1219] text-[#FBBF24] hover:border-amber-400 hover:bg-amber-950/30'
                            : 'border-[#152635] bg-[#0B1219] text-[#E2E8F0] hover:border-[#00E5FF] hover:bg-[#101F30]'
                        }`}
                      >
                        {btn.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Audio & Multimedia */}
                <div>
                  <div className="mb-1.5 text-[10px] uppercase tracking-wider text-[#4A5D6E]">
                    Audio y Multimedia
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                    {(
                      [
                        { action: 'anterior_pista', label: '⏮ Anterior' },
                        { action: 'pausar_musica', label: '⏯ Play/Pausa' },
                        { action: 'siguiente_pista', label: '⏭ Siguiente' },
                        { action: 'bajar_volumen', label: '🔉 Vol -' },
                        { action: 'subir_volumen', label: '🔊 Vol +' },
                        { action: 'silenciar', label: '🔇 Mute' },
                      ] as const
                    ).map((btn) => (
                      <button
                        key={btn.action}
                        type="button"
                        disabled={pcBusy}
                        onClick={async () => {
                          setPcBusy(true);
                          await onSendPcCommand(btn.action);
                          setPcBusy(false);
                        }}
                        className="rounded-md border border-[#152635] bg-[#0B1219] px-2 py-2 text-[11px] font-medium text-[#E2E8F0] hover:border-[#00E5FF] hover:bg-[#101F30] transition-colors disabled:opacity-50"
                      >
                        {btn.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Safe App Launcher */}
                <div>
                  <div className="mb-1.5 text-[10px] uppercase tracking-wider text-[#4A5D6E]">
                    Abrir Aplicaciones Seguras en tu PC
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { key: 'navegador', label: 'Navegador' },
                        { key: 'calculadora', label: 'Calculadora' },
                        { key: 'bloc_notas', label: 'Bloc de Notas' },
                        { key: 'explorador', label: 'Explorador' },
                        { key: 'terminal', label: 'Terminal' },
                        { key: 'vscode', label: 'VS Code' },
                        { key: 'spotify', label: 'Spotify' },
                      ] as const
                    ).map((appItem) => (
                      <button
                        key={appItem.key}
                        type="button"
                        disabled={pcBusy}
                        onClick={async () => {
                          setPcBusy(true);
                          await onSendPcCommand('abrir_app', appItem.key);
                          setPcBusy(false);
                        }}
                        className="rounded border border-[#152635] bg-[#0B1219] px-2.5 py-1.5 text-[11px] text-[#E2E8F0] hover:border-[#00E5FF] hover:text-[#00E5FF] transition-colors disabled:opacity-50"
                      >
                        Abrir {appItem.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Safe App Closer */}
                <div>
                  <div className="mb-1.5 text-[10px] uppercase tracking-wider text-[#4A5D6E]">
                    Cerrar Procesos Permitidos
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { key: 'chrome', label: 'Chrome' },
                        { key: 'msedge', label: 'Edge' },
                        { key: 'firefox', label: 'Firefox' },
                        { key: 'notepad', label: 'Notas' },
                        { key: 'spotify', label: 'Spotify' },
                        { key: 'discord', label: 'Discord' },
                        { key: 'vlc', label: 'VLC' },
                      ] as const
                    ).map((proc) => (
                      <button
                        key={proc.key}
                        type="button"
                        disabled={pcBusy}
                        onClick={async () => {
                          setPcBusy(true);
                          await onSendPcCommand('cerrar_app', proc.key);
                          setPcBusy(false);
                        }}
                        className="rounded border border-[#152635] bg-[#0B1219] px-2.5 py-1 text-[11px] text-[#4A5D6E] hover:border-red-500/50 hover:text-red-300 transition-colors disabled:opacity-50"
                      >
                        Cerrar {proc.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Remote URL & Desktop Notification */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!remoteUrl.trim() || pcBusy) return;
                      setPcBusy(true);
                      await onSendPcCommand('abrir_url', remoteUrl.trim());
                      setPcBusy(false);
                    }}
                    className="flex gap-2"
                  >
                    <input
                      type="url"
                      value={remoteUrl}
                      onChange={(e) => setRemoteUrl(e.target.value)}
                      placeholder="https://youtube.com"
                      className="flex-1 min-w-0 rounded-md border border-[#152635] bg-[#0B1219] px-3 py-1.5 text-xs text-[#E2E8F0] focus:border-[#00E5FF] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={pcBusy}
                      className="rounded-md bg-[#182A3A] border border-[#152635] px-3 py-1.5 text-xs text-[#E2E8F0] hover:bg-[#253E54] whitespace-nowrap"
                    >
                      Abrir URL
                    </button>
                  </form>

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!pcNotifyText.trim() || pcBusy) return;
                      setPcBusy(true);
                      await onSendPcCommand('notificacion_pc', pcNotifyText.trim());
                      setPcNotifyText('');
                      setPcBusy(false);
                    }}
                    className="flex gap-2"
                  >
                    <input
                      type="text"
                      value={pcNotifyText}
                      onChange={(e) => setPcNotifyText(e.target.value)}
                      placeholder="Aviso emergente en tu PC..."
                      className="flex-1 min-w-0 rounded-md border border-[#152635] bg-[#0B1219] px-3 py-1.5 text-xs text-[#E2E8F0] placeholder:text-[#4A5D6E] focus:border-[#00E5FF] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={pcBusy}
                      className="rounded-md bg-[#182A3A] border border-[#152635] px-3 py-1.5 text-xs text-[#E2E8F0] hover:bg-[#253E54] whitespace-nowrap"
                    >
                      Avisar PC
                    </button>
                  </form>
                </div>
              </div>

              {/* Alerts & Command Results */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#00E5FF]">
                    Bitácora del Supervisor Autónomo
                  </div>
                  <div className="max-h-36 overflow-y-auto divide-y divide-[#152635] rounded-md border border-[#152635] bg-[#060B10]">
                    {supervisorAlerts.map((a) => (
                      <div key={a.id} className="px-3 py-2 text-[11px]">
                        <span
                          className={
                            a.severity === 'critico'
                              ? 'text-red-400'
                              : a.severity === 'atencion'
                              ? 'text-[#FBBF24]'
                              : 'text-[#10B981]'
                          }
                        >
                          ● {a.message}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#00E5FF]">
                    Órdenes Remotas Recientes
                  </div>
                  <div className="max-h-36 overflow-y-auto divide-y divide-[#152635] rounded-md border border-[#152635] bg-[#060B10]">
                    {pcCommands.length === 0 ? (
                      <div className="p-3 text-[11px] text-[#4A5D6E]">
                        Sin órdenes enviadas aún.
                      </div>
                    ) : (
                      pcCommands.map((c) => (
                        <div key={c.id} className="px-3 py-2 text-[11px]">
                          <div className="flex justify-between">
                            <span className="font-mono text-[#00E5FF]">{c.action}</span>
                            <span
                              className={
                                c.status === 'completado'
                                  ? 'text-[#10B981]'
                                  : c.status === 'error'
                                  ? 'text-red-400'
                                  : 'text-[#FBBF24]'
                              }
                            >
                              {c.status}
                            </span>
                          </div>
                          {c.output && (
                            <div className="mt-0.5 text-[#E2E8F0]">{c.output}</div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
