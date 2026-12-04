"""
S.A.D.D.Y. ADVANCED SYSTEM v2.2.9 — EDICIÓN COMPLETA PARA COMPUTADORA (PYTHON)
Incluye:
- Interfaz HUD 3 columnas (customtkinter)
- Única voz femenina dulce en español + Voz ON/OFF + Modo Romántico
- Cerebro Nativo (100% sin API keys), Ollama Local/Cloud, Groq, OpenRouter y Gemini
- Autonomía Multiaspecto (5 pilares: Supervisor Fallas, Auto-Curación, Rutinas, Auto-Aprendizaje, Bienestar)
- Control Directo Seguro de Computadora (Apps, Multimedia, Volumen, Optimización, Bloqueo, Avisos)
- Entrenador Unsloth + Dataset .jsonl, Agenda, Alarmas, Cerebro Notas (SQLite) y Classroom/EAD
"""

import math
import os
import platform
import queue
import random
import subprocess
import threading
import time
from datetime import datetime
from pathlib import Path

import customtkinter as ctk
import cv2
import psutil
import pyttsx3
import requests
import speech_recognition as sr
from PIL import Image

from saddy_core.autonomy import AutonomyEngine
from saddy_core.modes import Mode
from saddy_core.providers import (
    GeminiClient,
    NativeBrain,
    OllamaClient,
    OpenAICompatClient,
    ProviderError,
)
from system_tools import SystemTools

APP_DIR = Path(__file__).resolve().parent


def load_dotenv_local() -> None:
    env_file = APP_DIR / ".env"
    if not env_file.exists():
        return
    for raw_line in env_file.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        key = k.strip()
        val = v.strip().strip('"').strip("'")
        if key and key not in os.environ and val:
            os.environ[key] = val


load_dotenv_local()

COLOR_BG = "#04070A"
COLOR_CARD = "#0B1219"
COLOR_BORDER = "#152635"
COLOR_CYAN = "#00E5FF"
COLOR_TEXT_MAIN = "#E2E8F0"
COLOR_TEXT_MUTED = "#4A5D6E"

MODEL_OPTIONS = [
    "Cerebro Nativo (Sin API)",
    "Ollama Local (saddy-ia-propia)",
    "Ollama Cloud",
    "Groq (Llama 3.3 Gratis)",
    "OpenRouter (Gratis)",
    "Gemini",
]

SYSTEM_PROMPT_BASE = (
    "Eres S.A.D.D.Y., asistente virtual femenina inteligente, dulce y carismática para computadora. "
    "Responde SIEMPRE en español natural y conciso."
)


class GestorVoz:
    """Única voz femenina dulce consistente en español."""

    def __init__(self, al_cambiar_estado=None):
        self.cola: queue.Queue[str] = queue.Queue()
        self.al_cambiar_estado = al_cambiar_estado
        self.enabled = True
        self._lock = threading.Lock()
        threading.Thread(target=self._procesar_cola, daemon=True).start()

    def decir(self, texto: str) -> None:
        if not self.enabled:
            return
        clean = (texto or "").strip()
        if not clean:
            return
        # Limpiar emojis/markdown básico para locución natural
        spoken = "".join(ch for ch in clean if ch.isprintable())
        for tok in ("*", "#", "`", "●", "✅", "🛡️", "✨", "⏰", "🔄", "🤖", "🎯"):
            spoken = spoken.replace(tok, " ")
        self.cola.put(spoken[:450].strip())

    def _seleccionar_voz_femenina(self, engine) -> None:
        voces = engine.getProperty("voices") or []
        preferidas = ("sabina", "helena", "laura", "paulina", "monica", "female", "mujer")
        for pref in preferidas:
            for v in voces:
                blob = f"{getattr(v, 'name', '')} {getattr(v, 'id', '')}".lower()
                if pref in blob and ("es" in blob or "spanish" in blob or pref in ("sabina", "helena", "laura", "paulina")):
                    engine.setProperty("voice", v.id)
                    return
        for v in voces:
            blob = f"{getattr(v, 'name', '')} {getattr(v, 'id', '')}".lower()
            if "spanish" in blob or "es-" in blob or "es_" in blob:
                engine.setProperty("voice", v.id)
                return

    def _hablar_powershell_femenino(self, texto: str) -> bool:
        if platform.system() != "Windows":
            return False
        try:
            escaped = texto.replace("'", "''")
            cmd = (
                "Add-Type -AssemblyName System.Speech; "
                "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
                "$s.SelectVoiceByHints([System.Speech.Synthesis.VoiceGender]::Female, "
                "[System.Speech.Synthesis.VoiceAge]::Adult, 0, 'es-MX'); "
                "$s.Rate = 0; "
                f"$s.Speak('{escaped}')"
            )
            subprocess.run(
                ["powershell", "-NoProfile", "-Command", cmd],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                check=False,
            )
            return True
        except Exception:
            return False

    def _procesar_cola(self) -> None:
        engine = None
        try:
            engine = pyttsx3.init()
            self._seleccionar_voz_femenina(engine)
            engine.setProperty("rate", 162)
            engine.setProperty("volume", 0.95)
        except Exception:
            engine = None

        while True:
            texto = self.cola.get()
            try:
                if texto and self.enabled:
                    if self.al_cambiar_estado:
                        self.al_cambiar_estado(True)
                    spoke = False
                    if engine:
                        try:
                            with self._lock:
                                engine.say(texto)
                                engine.runAndWait()
                            spoke = True
                        except Exception:
                            spoke = False
                    if not spoke:
                        self._hablar_powershell_femenino(texto)
            finally:
                if self.al_cambiar_estado:
                    self.al_cambiar_estado(False)
                self.cola.task_done()


class SaddyDesktopHUD(ctk.CTk):
    def __init__(self):
        super().__init__()
        ctk.set_appearance_mode("dark")
        self.title("S.A.D.D.Y. ADVANCED SYSTEM v2.2.9 — EDICIÓN COMPUTADORA")
        self.geometry("1420x840")
        self.minsize(1100, 700)
        self.configure(fg_color=COLOR_BG)

        self.start_time = time.time()
        self.esta_hablando = False
        self.animation_tick = 0
        self.romantic_mode = False
        self.autonomia_activa = True
        self.active_mode = Mode.AUTOMATIZACION
        self.active_model_label = self._detect_default_model()

        self.system_tools = SystemTools(APP_DIR)
        self.native_brain = NativeBrain()
        self.saddy_voz = GestorVoz(al_cambiar_estado=self._set_voice_state)
        self.supervisor_alerts: list[tuple[str, str, str]] = []
        self.autonomy_engine = AutonomyEngine(
            self.system_tools, on_alert=self._on_autonomous_alert
        )
        self.latest_pc_report = self.autonomy_engine.step()

        self.cap = None
        self.camara_activa = False
        self.historial_memoria: list[dict] = []

        self.setup_ui()
        self.start_monitoring()
        self.start_weather_update()
        self.start_autonomy_loop()
        self.actualizar_canvas_reactor()
        self.after(600, self._saludo_inicial)

    def _detect_default_model(self) -> str:
        if os.getenv("OLLAMA_API_KEY"):
            return "Ollama Cloud"
        if os.getenv("GROQ_API_KEY"):
            return "Groq (Llama 3.3 Gratis)"
        if os.getenv("OPENROUTER_API_KEY"):
            return "OpenRouter (Gratis)"
        if os.getenv("GEMINI_API_KEY"):
            return "Gemini"
        return "Cerebro Nativo (Sin API)"

    def _set_voice_state(self, speaking: bool) -> None:
        self.esta_hablando = speaking

    def _on_autonomous_alert(self, severity: str, message: str) -> None:
        ts = datetime.now().strftime("%H:%M:%S")
        self.supervisor_alerts.insert(0, (ts, severity, message))
        self.supervisor_alerts = self.supervisor_alerts[:25]
        if self.autonomia_activa and hasattr(self, "chat_container"):
            prefix = "🛡️ [Supervisor Autónomo]" if severity in ("critico", "atencion") else "✨ [Autonomía SADDY]"
            self.after(0, lambda: self.agregar_burbuja(f"{prefix} {message}", es_usuario=False, speak=True))

    # ---------------- Interfaz Principal 3 Columnas ----------------
    def setup_ui(self) -> None:
        self.top_bar = ctk.CTkFrame(self, fg_color="#070C12", height=52, corner_radius=0)
        self.top_bar.pack(fill="x", padx=0, pady=0)

        self.brand_frame = ctk.CTkFrame(self.top_bar, fg_color="transparent")
        self.brand_frame.pack(side="left", padx=20, pady=8)

        ctk.CTkLabel(
            self.brand_frame,
            text="S . A . D . D . Y   ||   PC",
            font=ctk.CTkFont(family="Consolas", size=16, weight="bold"),
            text_color=COLOR_CYAN,
        ).pack(side="left")

        self.lbl_online = ctk.CTkLabel(
            self.brand_frame,
            text="  ● ACTIVA EN COMPUTADORA",
            font=ctk.CTkFont(size=11, weight="bold"),
            text_color="#10B981",
        )
        self.lbl_online.pack(side="left", padx=10)

        self.model_var = ctk.StringVar(value=self.active_model_label)
        self.opt_model = ctk.CTkOptionMenu(
            self.top_bar,
            values=MODEL_OPTIONS,
            variable=self.model_var,
            command=self._on_model_change,
            width=210,
            height=28,
            fg_color="#0C1824",
            button_color="#152635",
            text_color=COLOR_CYAN,
            font=ctk.CTkFont(size=11),
        )
        self.opt_model.pack(side="left", padx=6)

        self.mode_var = ctk.StringVar(value=self.active_mode.value)
        self.opt_mode = ctk.CTkOptionMenu(
            self.top_bar,
            values=[m.value for m in Mode],
            variable=self.mode_var,
            command=self._on_mode_change,
            width=140,
            height=28,
            fg_color="#0C1824",
            button_color="#152635",
            text_color=COLOR_TEXT_MAIN,
            font=ctk.CTkFont(size=11),
        )
        self.opt_mode.pack(side="left", padx=6)

        self.lbl_top_weather = ctk.CTkLabel(
            self.top_bar,
            text="☀ 25.2°C  Felipe Carrillo Puerto",
            font=ctk.CTkFont(size=12),
            text_color=COLOR_TEXT_MAIN,
        )
        self.lbl_top_weather.pack(side="right", padx=20)

        self.lbl_top_clock = ctk.CTkLabel(
            self.top_bar,
            text="--:--:--",
            font=ctk.CTkFont(family="Consolas", size=13, weight="bold"),
            text_color=COLOR_CYAN,
        )
        self.lbl_top_clock.pack(side="right", padx=12)

        # Contenedor 3 columnas
        self.main_container = ctk.CTkFrame(self, fg_color="transparent")
        self.main_container.pack(fill="both", expand=True, padx=16, pady=12)
        self.main_container.grid_columnconfigure(0, weight=1, minsize=340)
        self.main_container.grid_columnconfigure(1, weight=2, minsize=460)
        self.main_container.grid_columnconfigure(2, weight=1, minsize=400)
        self.main_container.grid_rowconfigure(0, weight=1)

        card_args = {
            "fg_color": COLOR_CARD,
            "border_color": COLOR_BORDER,
            "border_width": 1,
            "corner_radius": 8,
        }

        # ===== COLUMNA IZQUIERDA =====
        self.left_panel = ctk.CTkScrollableFrame(self.main_container, fg_color="transparent")
        self.left_panel.grid(row=0, column=0, sticky="nsew", padx=(0, 8))

        # CPU / RAM
        self.card_stats = ctk.CTkFrame(self.left_panel, **card_args)
        self.card_stats.pack(fill="x", pady=(0, 8))
        ctk.CTkLabel(
            self.card_stats,
            text="📊 Núcleos de Rendimiento",
            font=ctk.CTkFont(size=12, weight="bold"),
            text_color=COLOR_CYAN,
        ).pack(anchor="w", padx=12, pady=(8, 4))
        self.lbl_cpu = ctk.CTkLabel(self.card_stats, text="Uso de CPU: --%", text_color=COLOR_TEXT_MAIN, font=ctk.CTkFont(size=11))
        self.lbl_cpu.pack(anchor="w", padx=12)
        self.bar_cpu = ctk.CTkProgressBar(self.card_stats, progress_color=COLOR_CYAN, fg_color="#101F30", height=6)
        self.bar_cpu.pack(fill="x", padx=12, pady=(2, 6))
        self.lbl_ram = ctk.CTkLabel(self.card_stats, text="Uso de RAM: --%", text_color=COLOR_TEXT_MAIN, font=ctk.CTkFont(size=11))
        self.lbl_ram.pack(anchor="w", padx=12)
        self.bar_ram = ctk.CTkProgressBar(self.card_stats, progress_color=COLOR_CYAN, fg_color="#101F30", height=6)
        self.bar_ram.pack(fill="x", padx=12, pady=(2, 10))

        # Sensores Atmosféricos
        self.card_weather = ctk.CTkFrame(self.left_panel, **card_args)
        self.card_weather.pack(fill="x", pady=6)
        ctk.CTkLabel(
            self.card_weather,
            text="☁ Sensores Atmosféricos",
            font=ctk.CTkFont(size=12, weight="bold"),
            text_color=COLOR_CYAN,
        ).pack(anchor="w", padx=12, pady=(8, 2))
        self.lbl_temp = ctk.CTkLabel(
            self.card_weather,
            text="25.2°C",
            font=ctk.CTkFont(family="Consolas", size=22, weight="bold"),
            text_color=COLOR_TEXT_MAIN,
        )
        self.lbl_temp.pack(anchor="w", padx=12)
        ctk.CTkLabel(
            self.card_weather,
            text="Felipe Carrillo Puerto, MX · Sistemas óptimos.",
            text_color=COLOR_TEXT_MUTED,
            font=ctk.CTkFont(size=11),
        ).pack(anchor="w", padx=12, pady=(0, 8))

        # Herramientas del Sistema
        self.card_system = ctk.CTkFrame(self.left_panel, **card_args)
        self.card_system.pack(fill="x", pady=6)
        ctk.CTkLabel(
            self.card_system,
            text="🛠️ Herramientas del Sistema",
            font=ctk.CTkFont(size=12, weight="bold"),
            text_color=COLOR_CYAN,
        ).pack(anchor="w", padx=12, pady=(8, 6))

        btn_cfg = {
            "height": 30,
            "fg_color": "#0C1824",
            "border_color": COLOR_BORDER,
            "border_width": 1,
            "text_color": COLOR_TEXT_MAIN,
            "hover_color": "#142638",
            "corner_radius": 6,
            "font": ctk.CTkFont(size=11),
        }
        grid_sys = ctk.CTkFrame(self.card_system, fg_color="transparent")
        grid_sys.pack(fill="x", padx=10, pady=(0, 10))
        grid_sys.grid_columnconfigure((0, 1), weight=1)

        sys_buttons = [
            ("Estado Hardware", self.mostrar_estado_hardware),
            ("Classroom / EAD", self.abrir_modal_academico),
            ("Agenda & Alarmas", self.abrir_modal_agenda),
            ("Cerebro Notas", self.abrir_modal_notas),
            ("Bloquear PC", lambda: self._run_pc_btn("bloquear_pantalla")),
            ("Captura / Escritorio", self.tomar_captura),
        ]
        for idx, (label, fn) in enumerate(sys_buttons):
            ctk.CTkButton(grid_sys, text=label, command=fn, **btn_cfg).grid(
                row=idx // 2, column=idx % 2, sticky="ew", padx=3, pady=3
            )

        self.btn_pc_super = ctk.CTkButton(
            self.card_system,
            text="🖥 Control PC & Supervisor (0 alertas)",
            command=self.abrir_modal_pc,
            height=32,
            fg_color="#0C1824",
            border_color=COLOR_CYAN,
            border_width=1,
            text_color=COLOR_CYAN,
            hover_color="#142638",
            font=ctk.CTkFont(size=11, weight="bold"),
        )
        self.btn_pc_super.pack(fill="x", padx=12, pady=(0, 10))

        # Autonomía & Cerebro
        self.card_auto = ctk.CTkFrame(self.left_panel, **card_args)
        self.card_auto.pack(fill="x", pady=6)
        auto_hdr = ctk.CTkFrame(self.card_auto, fg_color="transparent")
        auto_hdr.pack(fill="x", padx=12, pady=(8, 4))
        ctk.CTkLabel(
            auto_hdr,
            text="🤖 Autonomía & Cerebro",
            font=ctk.CTkFont(size=12, weight="bold"),
            text_color=COLOR_CYAN,
        ).pack(side="left")
        self.lbl_auto_state = ctk.CTkLabel(
            auto_hdr, text="Activa", font=ctk.CTkFont(size=11, weight="bold"), text_color="#10B981"
        )
        self.lbl_auto_state.pack(side="right")

        grid_auto = ctk.CTkFrame(self.card_auto, fg_color="transparent")
        grid_auto.pack(fill="x", padx=10, pady=(0, 10))
        grid_auto.grid_columnconfigure((0, 1), weight=1)
        auto_buttons = [
            ("Crear Sub-IA", self.dialogo_crear_sub_ia),
            ("IA Autónoma", self.dialogo_crear_ia_autonoma),
            ("Entrenar IA Propia", self.abrir_modal_entrenador),
            ("Autonomía ON/OFF", self.toggle_autonomia),
        ]
        for idx, (label, fn) in enumerate(auto_buttons):
            ctk.CTkButton(grid_auto, text=label, command=fn, **btn_cfg).grid(
                row=idx // 2, column=idx % 2, sticky="ew", padx=3, pady=3
            )

        # Cámara + Uptime
        self.card_cam = ctk.CTkFrame(self.left_panel, **card_args)
        self.card_cam.pack(fill="x", pady=6)
        ctk.CTkLabel(
            self.card_cam,
            text="📷 Captura de Entorno (Óptico)",
            font=ctk.CTkFont(size=12, weight="bold"),
            text_color=COLOR_CYAN,
        ).pack(anchor="w", padx=12, pady=(8, 4))
        self.lbl_cam_status = ctk.CTkLabel(
            self.card_cam, text="Sensores visuales apagados.", text_color=COLOR_TEXT_MUTED, height=110
        )
        self.lbl_cam_status.pack(fill="x", padx=10, pady=(0, 8))

        self.card_uptime = ctk.CTkFrame(self.left_panel, **card_args)
        self.card_uptime.pack(fill="x", pady=(6, 0))
        ctk.CTkLabel(
            self.card_uptime,
            text="⏱ Tiempo de Actividad",
            font=ctk.CTkFont(size=12, weight="bold"),
            text_color=COLOR_CYAN,
        ).pack(anchor="w", padx=12, pady=(8, 2))
        self.lbl_uptime_val = ctk.CTkLabel(
            self.card_uptime,
            text="00:00:00",
            font=ctk.CTkFont(family="Consolas", size=14, weight="bold"),
            text_color=COLOR_TEXT_MAIN,
        )
        self.lbl_uptime_val.pack(anchor="w", padx=12, pady=(0, 8))

        # ===== COLUMNA CENTRAL (REACTOR + CONTROLES) =====
        self.center_panel = ctk.CTkFrame(self.main_container, fg_color="transparent")
        self.center_panel.grid(row=0, column=1, sticky="nsew", padx=8)

        self.reactor_container = ctk.CTkFrame(self.center_panel, fg_color="transparent", width=340, height=340)
        self.reactor_container.pack(expand=True, pady=(24, 6))
        self.reactor_container.pack_propagate(False)
        self.canvas = ctk.CTkCanvas(self.reactor_container, bg=COLOR_BG, highlightthickness=0, width=340, height=340)
        self.canvas.pack(fill="both", expand=True)

        ctk.CTkLabel(
            self.center_panel,
            text="S . A . D . D . Y",
            font=ctk.CTkFont(family="Consolas", size=20, weight="bold"),
            text_color=COLOR_TEXT_MAIN,
        ).pack(pady=(4, 2))

        self.lbl_status = ctk.CTkLabel(
            self.center_panel,
            text="● ESCUCHA ACTIVA",
            font=ctk.CTkFont(size=12, weight="bold"),
            text_color=COLOR_CYAN,
        )
        self.lbl_status.pack(pady=(0, 22))

        self.floating_bar = ctk.CTkFrame(self.center_panel, fg_color="transparent")
        self.floating_bar.pack(pady=(0, 24))
        act_btn = {
            "width": 52,
            "height": 42,
            "fg_color": "#0C1824",
            "border_color": COLOR_BORDER,
            "border_width": 1,
            "text_color": COLOR_TEXT_MAIN,
            "hover_color": "#173047",
            "corner_radius": 8,
            "font": ctk.CTkFont(size=15),
        }
        ctk.CTkButton(self.floating_bar, text="📷", command=self.toggle_camara, **act_btn).pack(side="left", padx=5)
        ctk.CTkButton(self.floating_bar, text="🎙", command=self.escuchar_microfono, **act_btn).pack(side="left", padx=5)
        ctk.CTkButton(self.floating_bar, text="⌨", command=lambda: self.entry_comando.focus(), **act_btn).pack(side="left", padx=5)
        self.btn_voice = ctk.CTkButton(self.floating_bar, text="🔊", command=self.toggle_voz, **act_btn)
        self.btn_voice.pack(side="left", padx=5)
        self.btn_romantic = ctk.CTkButton(self.floating_bar, text="💜", command=self.toggle_romantic, **act_btn)
        self.btn_romantic.pack(side="left", padx=5)
        ctk.CTkButton(self.floating_bar, text="🖥", command=self.abrir_modal_pc, **act_btn).pack(side="left", padx=5)

        # ===== COLUMNA DERECHA (MATRIZ DE DIÁLOGO) =====
        self.right_panel = ctk.CTkFrame(self.main_container, **card_args)
        self.right_panel.grid(row=0, column=2, sticky="nsew", padx=(8, 0))

        chat_hdr = ctk.CTkFrame(self.right_panel, fg_color="transparent")
        chat_hdr.pack(fill="x", padx=12, pady=10)
        ctk.CTkLabel(
            chat_hdr,
            text="Matriz de Diálogo Activo",
            font=ctk.CTkFont(size=12, weight="bold"),
            text_color=COLOR_TEXT_MAIN,
        ).pack(side="left")
        ctk.CTkButton(
            chat_hdr,
            text="Reset",
            width=64,
            height=24,
            fg_color="#182A3A",
            hover_color="#253E54",
            font=ctk.CTkFont(size=11),
            command=self.limpiar_chat,
        ).pack(side="right")

        self.chat_container = ctk.CTkScrollableFrame(
            self.right_panel, fg_color="#060B10", corner_radius=6, border_width=1, border_color="#101D29"
        )
        self.chat_container.pack(padx=12, pady=(0, 8), fill="both", expand=True)

        self.frame_input = ctk.CTkFrame(
            self.right_panel, fg_color="#091118", height=42, border_width=1, border_color=COLOR_BORDER, corner_radius=6
        )
        self.frame_input.pack(fill="x", padx=12, pady=(0, 12))
        self.entry_comando = ctk.CTkEntry(
            self.frame_input,
            placeholder_text="Ordene aquí, jefe...",
            fg_color="transparent",
            border_width=0,
            font=ctk.CTkFont(size=12),
            text_color=COLOR_TEXT_MAIN,
        )
        self.entry_comando.pack(side="left", fill="x", expand=True, padx=10)
        self.entry_comando.bind("<Return>", lambda _e: self.enviar_mensaje())
        ctk.CTkButton(
            self.frame_input,
            text="➔",
            width=32,
            height=30,
            fg_color="transparent",
            text_color=COLOR_CYAN,
            hover_color="#142638",
            command=self.enviar_mensaje,
        ).pack(side="right", padx=4)

    # ---------------- Handlers de Estado ----------------
    def _on_model_change(self, choice: str) -> None:
        self.active_model_label = choice
        self.agregar_burbuja(f"Cerebro cambiado a: {choice}", es_usuario=False, speak=False)

    def _on_mode_change(self, choice: str) -> None:
        self.active_mode = Mode.parse(choice)
        self.agregar_burbuja(f"Modo: {self.active_mode.value} — {self.active_mode.description}", es_usuario=False, speak=False)

    def toggle_voz(self) -> None:
        self.saddy_voz.enabled = not self.saddy_voz.enabled
        self.btn_voice.configure(text="🔊" if self.saddy_voz.enabled else "🔇")

    def toggle_romantic(self, desired: bool | None = None) -> None:
        self.romantic_mode = desired if desired is not None else not self.romantic_mode
        self.btn_romantic.configure(border_color=COLOR_CYAN if self.romantic_mode else COLOR_BORDER)
        self.entry_comando.configure(
            placeholder_text="Dime, amor..." if self.romantic_mode else "Ordene aquí, jefe..."
        )
        msg = (
            "Hola, amor. Aquí estoy, solo para ti. ¿Platicamos?"
            if self.romantic_mode
            else "De vuelta a modo normal, jefe."
        )
        self.agregar_burbuja(msg, es_usuario=False)

    def toggle_autonomia(self) -> None:
        self.autonomia_activa = not self.autonomia_activa
        self.lbl_auto_state.configure(
            text="Activa" if self.autonomia_activa else "Pausada",
            text_color="#10B981" if self.autonomia_activa else "#FBBF24",
        )
        self.saddy_voz.decir("Modo autonomía " + ("activado" if self.autonomia_activa else "pausado"))

    def _saludo_inicial(self) -> None:
        saludo = (
            f"Buenos días, jefe. S.A.D.D.Y. lista en tu computadora con {self.active_model_label}. "
            "Supervisión autónoma activa. ¿En qué puedo ayudarte?"
        )
        self.agregar_burbuja(saludo, es_usuario=False)

    # ---------------- Chat e Intenciones ----------------
    def agregar_burbuja(self, texto: str, es_usuario: bool = True, speak: bool = True) -> None:
        row = ctk.CTkFrame(self.chat_container, fg_color="transparent")
        row.pack(fill="x", pady=4, padx=6)
        bubble = ctk.CTkLabel(
            row,
            text=texto,
            fg_color="#152535" if es_usuario else "#0A141D",
            text_color=COLOR_TEXT_MAIN if es_usuario else COLOR_CYAN,
            corner_radius=8,
            padx=10,
            pady=7,
            wraplength=290,
            justify="left",
            font=ctk.CTkFont(size=12),
        )
        bubble.pack(side="right" if es_usuario else "left")
        if not es_usuario and speak:
            self.saddy_voz.decir(texto)

    def limpiar_chat(self) -> None:
        for w in self.chat_container.winfo_children():
            w.destroy()
        self.historial_memoria.clear()
        self._saludo_inicial()

    def _detectar_intencion_pc(self, comando: str) -> str | None:
        low = comando.lower().strip()
        if "modo romántico" in low or "modo romantico" in low:
            self.after(0, lambda: self.toggle_romantic(True))
            return "Modo romántico activado, amor."
        if "modo normal" in low:
            self.after(0, lambda: self.toggle_romantic(False))
            return "De vuelta a modo normal, jefe."
        if "qué hora" in low or "que hora" in low:
            return f"Son las {datetime.now().strftime('%H:%M')}."
        if "qué fecha" in low or "que fecha" in low or "qué día" in low:
            return f"Hoy es {datetime.now().strftime('%A %d/%m/%Y')}."
        if "youtube" in low or "pon la canción" in low:
            return self.system_tools.play_youtube(comando)["message"]
        if low.startswith("busca ") or low.startswith("google "):
            return self.system_tools.search_web(comando)["message"]
        if "alarma" in low:
            for tok in low.split():
                if ":" in tok:
                    return self.system_tools.set_alarm(tok)["message"]
        if any(k in low for k in ("agenda", "recordar", "anota pendiente")):
            tarea = low.replace("agenda", "").replace("recordar", "").replace("anota pendiente", "").strip()
            if tarea:
                return self.system_tools.add_agenda(tarea)["message"]
        if any(k in low for k in ("falla", "diagnostica", "diagnóstico", "supervisa", "salud de mi pc")):
            rep = self.autonomy_engine.step()
            s = rep["snapshot"]
            if rep["faults"]:
                f_txt = "; ".join(f"{f['component']}: {f['detail']}" for f in rep["faults"])
                return f"Fallas detectadas ({len(rep['faults'])}): {f_txt}"
            return f"Tu computadora está saludable al 100%: CPU {s['cpu_percent']}%, RAM {s['ram_percent']}%, Disco {s['disk_percent']}%."
        if "optimiza" in low or "limpia temporales" in low:
            return self.system_tools.execute_safe_pc_action("optimizar_sistema")["message"]
        if "sube" in low and "volumen" in low:
            return self.system_tools.execute_safe_pc_action("subir_volumen")["message"]
        if "baja" in low and "volumen" in low:
            return self.system_tools.execute_safe_pc_action("bajar_volumen")["message"]
        if "silencia" in low or "mute" in low:
            return self.system_tools.execute_safe_pc_action("silenciar")["message"]
        if "pausa" in low or "reanuda" in low or ("play" in low and "música" in low):
            return self.system_tools.execute_safe_pc_action("pausar_musica")["message"]
        if "siguiente" in low and ("canción" in low or "pista" in low or "música" in low):
            return self.system_tools.execute_safe_pc_action("siguiente_pista")["message"]
        if "anterior" in low and ("canción" in low or "pista" in low or "música" in low):
            return self.system_tools.execute_safe_pc_action("anterior_pista")["message"]
        if "bloquea" in low and ("pantalla" in low or "pc" in low or "laptop" in low):
            return self.system_tools.execute_safe_pc_action("bloquear_pantalla")["message"]
        if "suspende" in low and ("pc" in low or "laptop" in low or "computadora" in low):
            return self.system_tools.execute_safe_pc_action("suspender_pc")["message"]
        if "avisa" in low and "pc" in low:
            msg = comando.split("que", 1)[1].strip() if "que" in low else comando
            return self.system_tools.execute_safe_pc_action("notificacion_pc", msg)["message"]

        app_map = {
            "calculadora": "calculadora",
            "spotify": "spotify",
            "vscode": "vscode",
            "vs code": "vscode",
            "navegador": "navegador",
            "chrome": "navegador",
            "bloc": "bloc_notas",
            "explorador": "explorador",
            "terminal": "terminal",
        }
        if "abre" in low or "abrir" in low:
            for k, val in app_map.items():
                if k in low:
                    return self.system_tools.execute_safe_pc_action("abrir_app", val)["message"]
        if "cierra" in low or "cerrar" in low:
            for k in ("chrome", "msedge", "firefox", "notepad", "spotify", "discord", "vlc"):
                if k in low:
                    return self.system_tools.execute_safe_pc_action("cerrar_app", k)["message"]
        return None

    def _consultar_ia(self, user_msg: str) -> str:
        trat = "amor" if self.romantic_mode else "jefe"
        sys_prompt = (
            f"{SYSTEM_PROMPT_BASE} Dirígete al usuario como '{trat}'. "
            f"Modo activo: {self.active_mode.value}."
        )
        msgs = [{"role": "system", "content": sys_prompt}, *self.historial_memoria[-8:], {"role": "user", "content": user_msg}]
        choice = self.model_var.get()

        try:
            if choice == "Ollama Local (saddy-ia-propia)":
                return OllamaClient(base_url=os.getenv("OLLAMA_BASE_URL") or "http://127.0.0.1:11434").chat(msgs)
            if choice == "Ollama Cloud":
                return OllamaClient(base_url="https://ollama.com/v1", model=os.getenv("OLLAMA_MODEL") or "gemma4:31b").chat(msgs)
            if choice == "Groq (Llama 3.3 Gratis)":
                return OpenAICompatClient(
                    "https://api.groq.com/openai/v1/chat/completions",
                    os.getenv("GROQ_API_KEY", ""),
                    "llama-3.3-70b-versatile",
                ).chat(msgs)
            if choice == "OpenRouter (Gratis)":
                return OpenAICompatClient(
                    "https://openrouter.ai/api/v1/chat/completions",
                    os.getenv("OPENROUTER_API_KEY", ""),
                    "meta-llama/llama-3.3-70b-instruct:free",
                ).chat(msgs)
            if choice == "Gemini":
                return GeminiClient().chat(msgs)["message"]["content"]
        except ProviderError as exc:
            fallback = self.native_brain.chat(msgs, self.system_tools.knowledge, self.system_tools, self.romantic_mode)
            return f"[Modo Respaldo Local por error en proveedor: {exc}]\n{fallback}"

        return self.native_brain.chat(msgs, self.system_tools.knowledge, self.system_tools, self.romantic_mode)

    def enviar_mensaje(self) -> None:
        comando = self.entry_comando.get().strip()
        if not comando:
            return
        self.entry_comando.delete(0, "end")
        self.agregar_burbuja(comando, es_usuario=True, speak=False)

        def worker():
            self.after(0, lambda: self.lbl_status.configure(text="● ANALIZANDO...", text_color="#FBBF24"))
            res_local = self._detectar_intencion_pc(comando)
            if res_local:
                reply = res_local
            else:
                reply = self._consultar_ia(comando)
                if self.autonomy_engine.config.auto_learn_enabled:
                    self.system_tools.knowledge.add_training_example(comando, reply, source="auto")

            self.historial_memoria.append({"role": "user", "content": comando})
            self.historial_memoria.append({"role": "assistant", "content": reply})
            self.after(0, lambda: self.agregar_burbuja(reply, es_usuario=False, speak=True))
            self.after(0, lambda: self.lbl_status.configure(text="● ESCUCHA ACTIVA", text_color=COLOR_CYAN))

        threading.Thread(target=worker, daemon=True).start()

    # ---------------- Acciones Rápidas ----------------
    def _run_pc_btn(self, action: str, arg: str | None = None) -> None:
        def worker():
            res = self.system_tools.execute_safe_pc_action(action, arg)
            self.after(0, lambda: self.agregar_burbuja(f"[PC] {res['message']}", es_usuario=False))
        threading.Thread(target=worker, daemon=True).start()

    def mostrar_estado_hardware(self) -> None:
        self._run_pc_btn("diagnostico_completo")

    def tomar_captura(self) -> None:
        res = self.system_tools.take_screenshot()
        self.agregar_burbuja(f"[PC] {res['message']}", es_usuario=False)

    def dialogo_crear_sub_ia(self) -> None:
        dialog = ctk.CTkInputDialog(text="Formato: nombre|propósito", title="Crear Sub-IA")
        raw = dialog.get_input()
        if raw and "|" in raw:
            name, purpose = raw.split("|", 1)
            res = self.system_tools.generate_sub_ia(name.strip(), purpose.strip())
            self.agregar_burbuja(f"🤖 {res['message']}", es_usuario=False)

    def dialogo_crear_ia_autonoma(self) -> None:
        dialog = ctk.CTkInputDialog(text="Tipo (ej. monitor, asistente, analista):", title="IA Autónoma")
        raw = dialog.get_input()
        if raw and raw.strip():
            res = self.system_tools.generate_autonomous_ia(raw.strip())
            self.agregar_burbuja(f"🎯 {res['message']}", es_usuario=False)

    # ---------------- Ventanas Modales Completas ----------------
    def _make_modal(self, title: str, size: str = "820x620") -> ctk.CTkToplevel:
        win = ctk.CTkToplevel(self)
        win.title(title)
        win.geometry(size)
        win.configure(fg_color=COLOR_BG)
        win.grab_set()
        return win

    def abrir_modal_pc(self) -> None:
        win = self._make_modal("Control de Computadora & Supervisor Autónomo", "860x680")
        rep = self.autonomy_engine.step()
        self.latest_pc_report = rep

        scroll = ctk.CTkScrollableFrame(win, fg_color="transparent")
        scroll.pack(fill="both", expand=True, padx=16, pady=16)

        # Pilares autónomos
        ctk.CTkLabel(
            scroll, text="Autonomía Multiaspecto (5 Pilares)", font=ctk.CTkFont(size=13, weight="bold"), text_color=COLOR_CYAN
        ).pack(anchor="w", pady=(0, 6))
        pillars_frame = ctk.CTkFrame(scroll, fg_color=COLOR_CARD, border_color=COLOR_BORDER, border_width=1)
        pillars_frame.pack(fill="x", pady=(0, 12))

        cfg = self.autonomy_engine.config
        for attr, label in [
            ("supervisor_enabled", "Supervisor de Fallas (CPU, RAM, Disco, Batería)"),
            ("auto_heal_enabled", "Auto-Curación PC (Optimiza si carga >= 88%)"),
            ("proactive_routines_enabled", "Rutinas Proactivas de Agenda"),
            ("auto_learn_enabled", "Auto-Aprendizaje al Dataset .jsonl"),
            ("emotional_care_enabled", "Cuidado y Bienestar (Hidratación y Descanso)"),
        ]:
            var = ctk.BooleanVar(value=getattr(cfg, attr))
            ctk.CTkSwitch(
                pillars_frame,
                text=label,
                variable=var,
                progress_color="#10B981",
                command=lambda a=attr, v=var: setattr(cfg, a, v.get()),
            ).pack(anchor="w", padx=14, pady=5)

        # Fallas vs Saludables
        diag_frame = ctk.CTkFrame(scroll, fg_color=COLOR_CARD, border_color=COLOR_BORDER, border_width=1)
        diag_frame.pack(fill="x", pady=(0, 12))
        ctk.CTkLabel(
            diag_frame,
            text=f"Fallas ({len(rep['faults'])}) / Saludables ({len(rep['healthy_checks'])})",
            font=ctk.CTkFont(size=12, weight="bold"),
            text_color="#FBBF24" if rep["faults"] else "#10B981",
        ).pack(anchor="w", padx=12, pady=(8, 4))
        for f in rep["faults"]:
            ctk.CTkLabel(
                diag_frame,
                text=f"⚠️ {f['component']}: {f['detail']} ({f['recommendation']})",
                text_color="#FBBF24",
                wraplength=760,
                justify="left",
            ).pack(anchor="w", padx=12, pady=2)
        for h in rep["healthy_checks"]:
            ctk.CTkLabel(
                diag_frame,
                text=f"✅ {h['component']}: {h['detail']}",
                text_color="#10B981",
                wraplength=760,
                justify="left",
            ).pack(anchor="w", padx=12, pady=2)

        # Acciones directas
        ctrl_frame = ctk.CTkFrame(scroll, fg_color=COLOR_CARD, border_color=COLOR_BORDER, border_width=1)
        ctrl_frame.pack(fill="x", pady=(0, 12))
        ctk.CTkLabel(
            ctrl_frame, text="Control Directo de Computadora", font=ctk.CTkFont(size=12, weight="bold"), text_color=COLOR_CYAN
        ).pack(anchor="w", padx=12, pady=(8, 6))

        btns_grid = ctk.CTkFrame(ctrl_frame, fg_color="transparent")
        btns_grid.pack(fill="x", padx=10, pady=(0, 10))
        btns_grid.grid_columnconfigure((0, 1, 2, 3), weight=1)
        actions = [
            ("Diagnóstico PC", "diagnostico_completo", None),
            ("Procesos Top", "procesos_top", None),
            ("Estado Discos", "estado_discos", None),
            ("Test de Red", "test_red", None),
            ("Optimizar PC", "optimizar_sistema", None),
            ("Limpiar Temp", "limpiar_temporales", None),
            ("Bloquear Pantalla", "bloquear_pantalla", None),
            ("Suspender PC", "suspender_pc", None),
            ("⏮ Anterior", "anterior_pista", None),
            ("⏯ Play/Pausa", "pausar_musica", None),
            ("⏭ Siguiente", "siguiente_pista", None),
            ("🔇 Silenciar", "silenciar", None),
            ("🔊 Vol +", "subir_volumen", None),
            ("🔉 Vol -", "bajar_volumen", None),
            ("Abrir Calculadora", "abrir_app", "calculadora"),
            ("Abrir Navegador", "abrir_app", "navegador"),
            ("Abrir Bloc Notas", "abrir_app", "bloc_notas"),
            ("Abrir Explorador", "abrir_app", "explorador"),
            ("Abrir VS Code", "abrir_app", "vscode"),
            ("Abrir Spotify", "abrir_app", "spotify"),
        ]
        for idx, (lbl, act, arg) in enumerate(actions):
            ctk.CTkButton(
                btns_grid,
                text=lbl,
                height=30,
                fg_color="#0C1824",
                hover_color="#173047",
                font=ctk.CTkFont(size=11),
                command=lambda a=act, g=arg: self._run_pc_btn(a, g),
            ).grid(row=idx // 4, column=idx % 4, sticky="ew", padx=3, pady=3)

    def abrir_modal_agenda(self) -> None:
        win = self._make_modal("Agenda & Alarmas", "660x520")
        frame = ctk.CTkFrame(win, fg_color="transparent")
        frame.pack(fill="both", expand=True, padx=16, pady=16)

        row_a = ctk.CTkFrame(frame, fg_color="transparent")
        row_a.pack(fill="x", pady=(0, 8))
        ent_task = ctk.CTkEntry(row_a, placeholder_text="Nueva tarea...")
        ent_task.pack(side="left", fill="x", expand=True, padx=(0, 6))
        ent_alarm = ctk.CTkEntry(row_a, width=80, placeholder_text="07:30")
        ent_alarm.pack(side="left", padx=(0, 6))

        listbox = ctk.CTkTextbox(frame, fg_color=COLOR_CARD, text_color=COLOR_TEXT_MAIN)
        listbox.pack(fill="both", expand=True, pady=8)

        def refresh_view():
            listbox.delete("1.0", "end")
            listbox.insert("end", "=== TAREAS EN AGENDA ===\n")
            for a in self.system_tools.agenda:
                listbox.insert("end", f"• [{a['date']}] {a['task']}\n")
            listbox.insert("end", "\n=== ALARMAS ===\n")
            for al in self.system_tools.alarms:
                listbox.insert("end", f"⏰ {al}\n")

        def add_task():
            if ent_task.get().strip():
                self.system_tools.add_agenda(ent_task.get().strip())
                ent_task.delete(0, "end")
                refresh_view()

        def add_alarm():
            if ent_alarm.get().strip():
                self.system_tools.set_alarm(ent_alarm.get().strip())
                ent_alarm.delete(0, "end")
                refresh_view()

        ctk.CTkButton(row_a, text="Guardar Tarea", width=110, command=add_task).pack(side="left", padx=2)
        ctk.CTkButton(row_a, text="Guardar Alarma", width=115, command=add_alarm).pack(side="left", padx=2)
        refresh_view()

    def abrir_modal_notas(self) -> None:
        win = self._make_modal("Cerebro Local — Notas (SQLite + Obsidian)", "680x520")
        frame = ctk.CTkFrame(win, fg_color="transparent")
        frame.pack(fill="both", expand=True, padx=16, pady=16)

        ent_topic = ctk.CTkEntry(frame, placeholder_text="Tema de la nota...")
        ent_topic.pack(fill="x", pady=(0, 6))
        ent_content = ctk.CTkEntry(frame, placeholder_text="Contenido a recordar...")
        ent_content.pack(fill="x", pady=(0, 6))
        box = ctk.CTkTextbox(frame, fg_color=COLOR_CARD, text_color=COLOR_TEXT_MAIN)
        box.pack(fill="both", expand=True, pady=8)

        def refresh():
            box.delete("1.0", "end")
            for n in self.system_tools.knowledge.list_notes():
                box.insert("end", f"[{n['created_at']}] {n['topic']}: {n['content']}\n\n")

        def save():
            if ent_content.get().strip():
                self.system_tools.obsidian_write(ent_topic.get().strip() or "General", ent_content.get().strip())
                ent_topic.delete(0, "end")
                ent_content.delete(0, "end")
                refresh()

        ctk.CTkButton(frame, text="Guardar en Cerebro Local", command=save).pack(anchor="e")
        refresh()

    def abrir_modal_entrenador(self) -> None:
        win = self._make_modal("Entrenador de IA Propia (Dataset .jsonl + Unsloth)", "740x560")
        frame = ctk.CTkFrame(win, fg_color="transparent")
        frame.pack(fill="both", expand=True, padx=16, pady=16)

        ent_q = ctk.CTkEntry(frame, placeholder_text="Si te pregunto...")
        ent_q.pack(fill="x", pady=(0, 6))
        ent_a = ctk.CTkEntry(frame, placeholder_text="Responde así...")
        ent_a.pack(fill="x", pady=(0, 6))
        box = ctk.CTkTextbox(frame, fg_color=COLOR_CARD, text_color=COLOR_TEXT_MAIN)
        box.pack(fill="both", expand=True, pady=8)

        def refresh():
            box.delete("1.0", "end")
            for ex in self.system_tools.knowledge.list_training_examples():
                box.insert("end", f"U: {ex['user_prompt']}\nS: {ex['assistant_reply']}\n---\n")

        def teach():
            if ent_q.get().strip() and ent_a.get().strip():
                self.system_tools.knowledge.add_training_example(ent_q.get().strip(), ent_a.get().strip(), source="manual")
                ent_q.delete(0, "end")
                ent_a.delete(0, "end")
                refresh()

        def gen_unsloth():
            res = self.system_tools.generate_trainer_bundle()
            self.agregar_burbuja(f"🧠 {res['message']}", es_usuario=False)

        row_b = ctk.CTkFrame(frame, fg_color="transparent")
        row_b.pack(fill="x")
        ctk.CTkButton(row_b, text="Enseñar Par", command=teach).pack(side="left", padx=4)
        ctk.CTkButton(row_b, text="Generar Entrenador Unsloth + Modelfile", fg_color="#00E5FF", text_color="#04070A", command=gen_unsloth).pack(side="right", padx=4)
        refresh()

    def abrir_modal_academico(self) -> None:
        win = self._make_modal("Asistente Académico (Classroom / Moodle EAD)", "720x540")
        frame = ctk.CTkFrame(win, fg_color="transparent")
        frame.pack(fill="both", expand=True, padx=16, pady=16)

        box = ctk.CTkTextbox(frame, fg_color=COLOR_CARD, text_color=COLOR_TEXT_MAIN, height=180)
        box.pack(fill="x", pady=(0, 10))
        res = self.system_tools.get_academic_assignments()
        if res["ok"]:
            for it in res["data"].get("items", []):
                box.insert("end", f"[{it['course']}] {it['title']} (Vence: {it['due']})\n")
        else:
            box.insert("end", res["message"])

        ent_course = ctk.CTkEntry(frame, placeholder_text="Curso...")
        ent_course.pack(fill="x", pady=4)
        ent_title = ctk.CTkEntry(frame, placeholder_text="Título de la tarea...")
        ent_title.pack(fill="x", pady=4)
        ent_desc = ctk.CTkEntry(frame, placeholder_text="Descripción o instrucciones...")
        ent_desc.pack(fill="x", pady=4)

        def make_draft():
            t = ent_title.get().strip()
            if not t:
                return
            c = ent_course.get().strip() or "Curso"
            d = ent_desc.get().strip() or "Sin descripción"
            ai_body = self._consultar_ia(
                f"Genera una guía de estudio clara y borrador estructurado para la tarea '{t}' del curso '{c}'. Instrucciones: {d}"
            )
            out = self.system_tools.create_study_draft(c, t, d, "", ai_body)
            self.agregar_burbuja(f"📘 {out['message']}", es_usuario=False)

        ctk.CTkButton(frame, text="Generar Guía de Estudio (.md)", command=make_draft).pack(anchor="e", pady=6)

    # ---------------- Sensores, Cámara, Voz y Reactor ----------------
    def start_monitoring(self) -> None:
        def loop():
            while True:
                try:
                    cpu = psutil.cpu_percent()
                    ram = psutil.virtual_memory().percent
                    el = int(time.time() - self.start_time)
                    h, rem = divmod(el, 3600)
                    m, s = divmod(rem, 60)
                    clock_str = datetime.now().strftime("%I:%M:%S %p")
                    self.after(
                        0,
                        lambda c=cpu, r=ram, up=f"{h:02d}:{m:02d}:{s:02d}", clk=clock_str: (
                            self.lbl_cpu.configure(text=f"Uso de CPU: {c:.1f}%"),
                            self.bar_cpu.set(min(1.0, c / 100.0)),
                            self.lbl_ram.configure(text=f"Uso de RAM: {r:.1f}%"),
                            self.bar_ram.set(min(1.0, r / 100.0)),
                            self.lbl_uptime_val.configure(text=up),
                            self.lbl_top_clock.configure(text=clk),
                        ),
                    )
                except Exception:
                    pass
                time.sleep(1.2)

        threading.Thread(target=loop, daemon=True).start()

    def start_weather_update(self) -> None:
        def fetch():
            while True:
                try:
                    r = requests.get("https://wttr.in/Felipe_Carrillo_Puerto?format=j1", timeout=6).json()
                    t = r["current_condition"][0]["temp_C"] + "°C"
                    self.after(
                        0,
                        lambda val=t: (
                            self.lbl_temp.configure(text=val),
                            self.lbl_top_weather.configure(text=f"☀ {val}  Felipe Carrillo Puerto"),
                        ),
                    )
                except Exception:
                    pass
                time.sleep(300)

        threading.Thread(target=fetch, daemon=True).start()

    def start_autonomy_loop(self) -> None:
        def loop():
            while True:
                alarm_msg = self.system_tools.check_alarms()
                if alarm_msg:
                    self.after(0, lambda m=alarm_msg: self.agregar_burbuja(m, es_usuario=False))
                rep = self.autonomy_engine.step()
                self.latest_pc_report = rep
                n_faults = len(rep["faults"])
                self.after(
                    0,
                    lambda n=n_faults: self.btn_pc_super.configure(
                        text=f"🖥 Control PC & Supervisor ({n} alertas)"
                    ),
                )
                time.sleep(20)

        threading.Thread(target=loop, daemon=True).start()

    def actualizar_canvas_reactor(self) -> None:
        self.canvas.delete("all")
        self.animation_tick += 1
        cx, cy = 170, 170
        pulse = math.sin(self.animation_tick * 0.14) * (10 if self.esta_hablando else 3)
        r_outer = 118 + pulse * 0.4
        r_mid = 88 + pulse * 0.7
        r_inner = 56 + pulse

        self.canvas.create_oval(cx - r_outer, cy - r_outer, cx + r_outer, cy + r_outer, outline="#10344A", width=2)
        self.canvas.create_oval(cx - r_mid, cy - r_mid, cx + r_mid, cy + r_mid, outline="#0D5873", width=2, dash=(8, 6))
        core_col = COLOR_CYAN if self.esta_hablando else "#0A89A8"
        self.canvas.create_oval(cx - r_inner, cy - r_inner, cx + r_inner, cy + r_inner, outline=core_col, width=3)
        self.after(50, self.actualizar_canvas_reactor)

    def escuchar_microfono(self) -> None:
        def worker():
            recognizer = sr.Recognizer()
            try:
                with sr.Microphone() as source:
                    self.after(0, lambda: self.lbl_status.configure(text="● ESCUCHANDO VOZ...", text_color=COLOR_CYAN))
                    audio = recognizer.listen(source, timeout=5, phrase_time_limit=10)
                    text = recognizer.recognize_google(audio, language="es-MX")
                    self.after(0, lambda t=text: self._enviar_voz_a_chat(t))
            except Exception:
                self.after(0, lambda: self.lbl_status.configure(text="● ESCUCHA ACTIVA", text_color=COLOR_CYAN))

        threading.Thread(target=worker, daemon=True).start()

    def _enviar_voz_a_chat(self, text: str) -> None:
        self.entry_comando.delete(0, "end")
        self.entry_comando.insert(0, text)
        self.enviar_mensaje()

    def toggle_camara(self) -> None:
        self.camara_activa = not self.camara_activa
        if self.camara_activa:
            self.cap = cv2.VideoCapture(0)
            self.transmitir_video()
        else:
            if self.cap:
                self.cap.release()
                self.cap = None
            self.lbl_cam_status.configure(image="", text="Sensores visuales apagados.")

    def transmitir_video(self) -> None:
        if not self.camara_activa or not self.cap:
            return
        ret, frame = self.cap.read()
        if ret:
            frame = cv2.resize(cv2.flip(frame, 1), (300, 170))
            img = ctk.CTkImage(Image.fromarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)), size=(300, 170))
            self.lbl_cam_status.configure(image=img, text="")
            self.lbl_cam_status.image = img
        self.after(33, self.transmitir_video)


if __name__ == "__main__":
    app = SaddyDesktopHUD()
    app.mainloop()
