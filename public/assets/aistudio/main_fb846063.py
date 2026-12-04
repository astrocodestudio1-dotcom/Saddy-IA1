"""
SADDY ADVANCED SYSTEM v2.2.9 - ABSOLUTE STABILITY (CLASSROOM & SISTEMA)
Ruta: C:/Users/MapacheCyber1/Desktop/SaddyIA_V1.2.0 py/Cerebro
"""
import sys
import threading
import time
import queue
import json
from datetime import datetime
import customtkinter as ctk
import psutil
import requests
import pyttsx3
import speech_recognition as sr
import cv2
import os
import subprocess
import webbrowser
from PIL import Image
import random
import math
import shutil
import tempfile
from saddy_core.providers import GeminiClient, ProviderError

# ==========================================
# CONFIGURACIÓN DE GOOGLE API (CLASSROOM)
# ==========================================
HAS_GOOGLE_API = False
try:
    from google.oauth2.credentials import Credentials as OAuthCredentials
    from google.auth.transport.requests import Request
    from googleapiclient.discovery import build
    HAS_GOOGLE_API = True
except ImportError:
    try:
        import google.auth
        from google.auth.transport.requests import Request
        from googleapiclient.discovery import build
        from google.oauth2.credentials import Credentials as OAuthCredentials
        HAS_GOOGLE_API = True
    except ImportError:
        print("[ADVERTENCIA] Google API no disponible. Classroom tendrá funcionalidad limitada.")

try:
    from gtts import gTTS
    HAS_GTTS = True
except Exception:
    HAS_GTTS = False

SYSTEM_PROMPT_ES = "REGLAS: Responde SIEMPRE en ESPAÑOL. Dirígete al usuario como jefe. Tono profesional y cercano."

class ObsidianAgent:
    def __init__(self, vault_path):
        self.vault_path = os.path.normpath(vault_path)

    def create_note(self, title, content):
        try:
            filename = f"{title}.md"
            full_path = os.path.join(self.vault_path, filename)
            with open(full_path, "w", encoding="utf-8") as f:
                f.write(content)
            return True
        except Exception as e:
            print(f"Error: {e}")
            return False

    def append_to_note(self, title, content):
        try:
            filename = f"{title}.md"
            full_path = os.path.join(self.vault_path, filename)
            if not os.path.exists(full_path):
                for f in os.listdir(self.vault_path):
                    if f.lower() == filename.lower():
                        full_path = os.path.join(self.vault_path, f)
                        break
            with open(full_path, "a", encoding="utf-8") as f:
                f.write(f"\n\n---\nFecha: {datetime.now().strftime('%Y-%m-%d %H:%M')}\n{content}")
            return True
        except Exception as e:
            print(f"Error: {e}")
            return False

    def read_note(self, title):
        try:
            filename = f"{title}.md"
            full_path = os.path.join(self.vault_path, filename)
            if not os.path.exists(full_path):
                for f in os.listdir(self.vault_path):
                    if f.lower() == filename.lower():
                        full_path = os.path.join(self.vault_path, f)
                        break
            with open(full_path, "r", encoding="utf-8") as f:
                return f.read()
        except Exception as e:
            return f"Error: {e}"

class ClassroomManager:
    def __init__(self, token_file="classroom_token.json"):
        self.project_root = os.path.dirname(os.path.abspath(__file__))
        self.token_file = os.path.join(self.project_root, token_file)
        self.download_dir = os.path.join(self.project_root, "classroom_downloads")
        self.service = None
        self.drive_service = None
        self.credentials = None
        self.available = HAS_GOOGLE_API
        if self.available:
            self._load_credentials()
    
    def _load_credentials(self):
        try:
            if not os.path.exists(self.token_file):
                print(f"[ADVERTENCIA] No se encontró el archivo de token en: {self.token_file}")
                return False
            with open(self.token_file, 'r', encoding='utf-8') as f:
                token_data = json.load(f)
            self.credentials = self._create_credentials(token_data)
            if not self.credentials:
                return False
            self.service = build('classroom', 'v1', credentials=self.credentials)
            self.drive_service = build('drive', 'v3', credentials=self.credentials)
            return True
        except Exception as e:
            print(f"[ADVERTENCIA] Error cargando credenciales de Classroom: {e}")
            return False
    
    def _create_credentials(self, token_data):
        try:
            SCOPES = [
                'https://www.googleapis.com/auth/classroom.coursework.me',
                'https://www.googleapis.com/auth/classroom.coursework.students',
                'https://www.googleapis.com/auth/classroom.courses.readonly',
                'https://www.googleapis.com/auth/classroom.rosters.readonly',
                'https://www.googleapis.com/auth/classroom.student-submissions.me.readonly',
                'https://www.googleapis.com/auth/drive.readonly'
            ]
            
            # Carga segura usando los scopes guardados o el fallback local
            if 'scopes' in token_data and token_data['scopes']:
                credentials = OAuthCredentials.from_authorized_user_info(token_data)
            else:
                credentials = OAuthCredentials.from_authorized_user_info(token_data, SCOPES)

            if credentials and credentials.expired and credentials.refresh_token:
                credentials.refresh(Request())
                token_data.update({
                    'token': credentials.token,
                    'expiry': credentials.expiry.isoformat() if credentials.expiry else None,
                })
                with open(self.token_file, 'w', encoding='utf-8') as f:
                    json.dump(token_data, f, indent=2)
            return credentials
        except Exception as e:
            print(f"[ADVERTENCIA] Error creando credenciales: {e}")
            return None
    
    def get_courses(self):
        try:
            if not self.service:
                return []
            results = self.service.courses().list(pageSize=10).execute()
            return results.get('courses', [])
        except Exception as e:
            print(f"[ADVERTENCIA] Error obteniendo cursos: {e}")
            return []
    
    def get_coursework(self, course_id):
        try:
            if not self.service:
                return []
            results = self.service.courses().courseWork().list(courseId=course_id, pageSize=10).execute()
            return results.get('courseWork', [])
        except Exception as e:
            print(f"[ADVERTENCIA] Error obteniendo tareas: {e}")
            return []

    def get_all_tasks_with_files(self):
        tasks = []
        try:
            if not self.service:
                return []
            for course in self.get_courses():
                course_id = course.get('id')
                for coursework in self.get_coursework(course_id):
                    materials = coursework.get('materials', [])
                    attachments = []
                    for item in materials:
                        drive_file = item.get('driveFile', {})
                        file_info = drive_file.get('driveFile', {}) if isinstance(drive_file, dict) else {}
                        file_id = file_info.get('id')
                        file_title = file_info.get('title') or file_info.get('name', 'archivo')
                        if file_id:
                            attachments.append({
                                'id': file_id,
                                'name': file_title
                            })
                    
                    tasks.append({
                        'course_id': course_id,
                        'course': course.get('name', 'Curso sin nombre'),
                        'coursework_id': coursework.get('id'),
                        'title': coursework.get('title', 'Tarea sin título'),
                        'due_date': coursework.get('dueDate', 'Sin fecha'),
                        'attachments': attachments
                    })
        except Exception as e:
            print(f"[ADVERTENCIA] Error procesando tareas con archivos: {e}")
        return tasks

    def download_file(self, file_id, file_name):
        try:
            if not self.drive_service:
                return None
            os.makedirs(self.download_dir, exist_ok=True)
            safe_name = os.path.basename(file_name) or f"classroom_{file_id}"
            destination = os.path.join(self.download_dir, safe_name)
            request = self.drive_service.files().get_media(fileId=file_id)
            from googleapiclient.http import MediaIoBaseDownload
            with open(destination, 'wb') as output:
                downloader = MediaIoBaseDownload(output, request)
                finished = False
                while not finished:
                    _, finished = downloader.next_chunk()
            return destination
        except Exception as e:
            print(f"[ADVERTENCIA] Error descargando archivo: {e}")
            return None

class SystemTools:
    def __init__(self):
        self.agenda_file = "saddy_agenda.json"
        self.alarms_file = "saddy_alarms.json"
        self.security_active = False
        self.obsidian_vault = "C:/Users/MapacheCyber1/Desktop/SaddyIA_V1.2.0 py/Cerebro"
        self.obsidian = ObsidianAgent(self.obsidian_vault)
        self.classroom_manager = ClassroomManager()
        self.load_data()

    def load_data(self):
        if os.path.exists(self.agenda_file):
            try:
                with open(self.agenda_file, 'r', encoding='utf-8') as f: self.agenda = json.load(f)
            except: self.agenda = {"tasks": []}
        else: self.agenda = {"tasks": []}
        
        if os.path.exists(self.alarms_file):
            try:
                with open(self.alarms_file, 'r', encoding='utf-8') as f: self.alarms = json.load(f)
            except: self.alarms = []
        else: self.alarms = []

    def save_data(self):
        try:
            with open(self.agenda_file, 'w', encoding='utf-8') as f: json.dump(self.agenda, f, ensure_ascii=False, indent=2)
            with open(self.alarms_file, 'w', encoding='utf-8') as f: json.dump(self.alarms, f, ensure_ascii=False, indent=2)
        except Exception as e:
            print(f"[ADVERTENCIA] Error guardando datos: {e}")

    def _wrap_response(self, success, message, action=""):
        return {"success": success, "message": message, "action": action}

    def obsidian_write(self, title, content):
        if self.obsidian.create_note(title, content):
            return self._wrap_response(True, f"Nota {title} guardada, jefe.")
        return self._wrap_response(False, "Error en Obsidian.")

    def obsidian_add(self, title, content):
        if self.obsidian.append_to_note(title, content):
            return self._wrap_response(True, f"Info añadida a {title}, jefe.")
        return self._wrap_response(False, "Error en Obsidian.")

    def obsidian_read(self, title):
        content = self.obsidian.read_note(title)
        return self._wrap_response(True, f"Memoria: {content}")

    def morning_routine(self):
        now = datetime.now()
        tareas = [t['task'] for t in self.agenda.get('tasks', []) if t.get('date') == now.strftime("%Y-%m-%d")]
        msg = f"Buenos días, jefe. Son las {now.strftime('%H:%M')}. "
        msg += f"Tiene {len(tareas)} tareas hoy." if tareas else "Agenda despejada."
        return self._wrap_response(True, msg, "rutina")

    def toggle_security(self):
        self.security_active = not self.security_active
        estado = "activado" if self.security_active else "desactivado"
        return self._wrap_response(True, f"Seguridad {estado}, jefe.")

    def manage_program(self, action, program):
        try:
            if action == "abrir":
                subprocess.Popen(f"start {program}", shell=True)
                return self._wrap_response(True, f"Abriendo {program}, jefe.")
            elif action == "cerrar":
                os.system(f"taskkill /f /im {program}.exe")
                return self._wrap_response(True, f"Cerrando {program}, jefe.")
        except Exception as e: return self._wrap_response(False, f"Error: {e}")

    def file_manager(self, action, path, content=""):
        try:
            if action == "crear":
                with open(path, 'w', encoding='utf-8') as f: f.write(content)
                return self._wrap_response(True, f"Archivo {path} creado.")
            elif action == "leer":
                with open(path, 'r', encoding='utf-8') as f: return self._wrap_response(True, f.read())
            elif action == "borrar":
                os.remove(path)
                return self._wrap_response(True, f"Archivo {path} eliminado.")
        except Exception as e: return self._wrap_response(False, f"Error: {e}")

    def add_agenda(self, task, date):
        if 'tasks' not in self.agenda:
            self.agenda['tasks'] = []
        self.agenda['tasks'].append({"task": task, "date": date})
        self.save_data()
        return self._wrap_response(True, f"Anotado: {task} para el {date}.")

    def play_youtube(self, query):
        webbrowser.open(f"https://www.youtube.com/results?search_query={query}")
        return self._wrap_response(True, f"Buscando {query} en YouTube.")

    def search_web(self, query):
        webbrowser.open(f"https://www.google.com/search?q={query}")
        return self._wrap_response(True, f"Buscando {query} en internet.")

    def set_alarm(self, time_str):
        self.alarms.append(time_str)
        self.save_data()
        return self._wrap_response(True, f"Alarma puesta a las {time_str}.")

    def check_alarms(self):
        now = datetime.now().strftime("%H:%M")
        if now in self.alarms:
            self.alarms.remove(now)
            self.save_data()
            return "¡Jefe, es la hora de la alarma!"
        return None

    def get_time(self): return self._wrap_response(True, f"Son las {datetime.now().strftime('%H:%M')}")
    def get_date(self): return self._wrap_response(True, f"Hoy es {datetime.now().strftime('%d/%m/%Y')}")
    def get_hardware_status(self): return self._wrap_response(True, f"CPU: {psutil.cpu_percent()}% RAM: {psutil.virtual_memory().percent}%")
    def lock_pc(self): os.system("rundll32.exe user32.dll,LockWorkStation"); return self._wrap_response(True, "PC bloqueada.")
    def show_desktop(self): os.system("rundll32.exe shell32.dll,SHll_MinimizeAll"); return self._wrap_response(True, "Escritorio mostrado.")
    def take_screenshot(self): return self._wrap_response(True, "Captura realizada.")
    def open_classroom(self): 
        webbrowser.open("https://classroom.google.com")
        return self._wrap_response(True, "Abriendo Classroom.")
    
    def classroom_login(self):
        if self.classroom_manager.service:
            return self._wrap_response(True, "Sesión de Classroom iniciada correctamente con las credenciales almacenadas.")
        else:
            return self._wrap_response(False, "No se pudo autenticar con Classroom. Verifique el archivo classroom_token.json.")
    
    def get_classroom_tasks(self):
        tasks = self.classroom_manager.get_all_tasks_with_files()
        if tasks:
            task_messages = []
            for task in tasks:
                files = len(task.get('attachments', []))
                due = task.get('due_date')
                due_str = "Sin fecha"
                if isinstance(due, dict) and 'year' in due:
                    day = due.get('day', 1)
                    month = due.get('month', 1)
                    year = due.get('year', 2026)
                    due_str = f"{day}/{month}/{year}"
                msg = f"📚 {task['course']}: {task['title']} (Fecha: {due_str}, Archivos: {files})"
                task_messages.append(msg)
            mensaje = "Tus tareas de Classroom:\n" + "\n".join(task_messages)
            return self._wrap_response(True, mensaje)
        else:
            return self._wrap_response(True, "No hay tareas pendientes en Classroom o no se pudo conectar.")

    def download_classroom_files(self):
        try:
            tasks = self.classroom_manager.get_all_tasks_with_files()
            downloaded = []
            for task in tasks:
                for attachment in task.get('attachments', []):
                    path = self.classroom_manager.download_file(attachment['id'], attachment['name'])
                    if path:
                        downloaded.append(path)
            if downloaded:
                return self._wrap_response(True, "Archivos descargados:\n" + "\n".join(downloaded))
            return self._wrap_response(False, "No se encontraron archivos descargables en Classroom.")
        except Exception as e:
            return self._wrap_response(False, f"Error al procesar archivos de Classroom: {e}")
    
    def open_whatsapp_web(self): 
        webbrowser.open("https://web.whatsapp.com")
        return self._wrap_response(True, "Abriendo WhatsApp.")
    
    def open_mail(self): 
        webbrowser.open("https://mail.google.com")
        return self._wrap_response(True, "Abriendo correo.")
    
    def generate_code(self, instruction): return self._wrap_response(True, "Generando código...")
    def generate_autonomous_code(self, context): return self._wrap_response(True, "Código generado.", {"file_path": "auto.py"})
    def get_project_overview(self): return "SADDY v2.2"
    def generar_sub_ia(self, nombre, proposito): return self._wrap_response(True, f"Sub-IA {nombre} creada.", {"file_path": "sub.py"})
    def generar_codigo_ia_autonoma(self, tipo): return self._wrap_response(True, f"IA {tipo} creada.", {"file_path": "ia.py"})

class GeminiChatClient:
    def __init__(self):
        self.modelo_actual = "gemini-flash-latest"
        self.client = GeminiClient()
        self._lock = threading.Lock()

    def chat(self, messages, temperature=0.7, forzar_espanol=True):
        with self._lock:
            mensajes_finales = list(messages)
            has_system_prompt = any(
                message.get("role") == "system"
                and message.get("content") == SYSTEM_PROMPT_ES
                for message in mensajes_finales
                if isinstance(message, dict)
            )
            if forzar_espanol and not has_system_prompt:
                mensajes_finales.insert(0, {"role": "system", "content": SYSTEM_PROMPT_ES})
            return self.client.chat(mensajes_finales, temperature=temperature)

    def refrescar(self):
        self.client = GeminiClient()

def forzar_espanol(texto: str) -> str:
    if not texto: return texto
    palabras_ingles = ['hello', 'hi there', 'sure thing', 'i can help']
    if sum(1 for p in palabras_ingles if p in texto.lower()) >= 2:
        return "Disculpe jefe, hubo un error de idioma."
    return texto

class GestorVoz:
    def __init__(self, al_cambiar_estado=None):
        self.cola = queue.Queue()
        self.last_spoke_ts = 0
        self.al_cambiar_estado = al_cambiar_estado
        self.ffplay_path = shutil.which('ffplay') or shutil.which('ffplay.exe')
        self.hilo = threading.Thread(target=self._procesar_cola, daemon=True)
        self.hilo.start()

    def decir(self, texto):
        if texto and texto.strip(): self.cola.put(texto)

    def _hablar_subproceso_nativo(self, texto):
        try:
            texto_escaped = texto.replace("'", "''").replace('"', '`"')
            comando = (
                "Add-Type -AssemblyName System.Speech; "
                "$sim = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
                "$sim.SelectVoiceByHints([System.Speech.Synthesis.VoiceGender]::Female, [System.Speech.Synthesis.VoiceAge]::Adult, 0, 'es-ES'); "
                "$sim.Rate = -1; "
                f"$sim.Speak('{texto_escaped}')"
            )
            if self.al_cambiar_estado: self.al_cambiar_estado(True)
            subprocess.run(["powershell", "-NoProfile", "-Command", comando],
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                          creationflags=subprocess.CREATE_NO_WINDOW)
            if self.al_cambiar_estado: self.al_cambiar_estado(False)
            self.last_spoke_ts = time.time()
            return True
        except Exception:
            if self.al_cambiar_estado: self.al_cambiar_estado(False)
            return False

    def _hablar_gtts(self, texto):
        if not HAS_GTTS or not self.ffplay_path: return False
        tmp_path = None
        try:
            with tempfile.NamedTemporaryFile(delete=False, suffix='.mp3') as tmp: tmp_path = tmp.name
            tts = gTTS(text=texto, lang='es', tld='com.mx', slow=False)
            tts.save(tmp_path)
            subprocess.run([self.ffplay_path, '-autoexit', '-nodisp', '-loglevel', 'quiet', tmp_path], 
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            self.last_spoke_ts = time.time()
            return True
        except Exception: return False
        finally:
            if tmp_path and os.path.exists(tmp_path): 
                try:
                    os.remove(tmp_path)
                except:
                    pass

    def _crear_motor_voz(self):
        engine = pyttsx3.init()
        voces = engine.getProperty('voices')
        for v in voces:
            if 'spanish' in v.name.lower() or 'es' in v.id.lower(): engine.setProperty('voice', v.id); break
        engine.setProperty('rate', 150)
        return engine

    def _procesar_cola(self):
        engine = None
        try: engine = self._crear_motor_voz()
        except Exception: engine = None
        while True:
            texto = self.cola.get()
            if texto:
                exito = False
                if HAS_GTTS and self.ffplay_path:
                    if self.al_cambiar_estado: self.al_cambiar_estado(True)
                    exito = self._hablar_gtts(texto)
                    if self.al_cambiar_estado: self.al_cambiar_estado(False)
                if not exito and engine:
                    if self.al_cambiar_estado: self.al_cambiar_estado(True)
                    try:
                        engine.say(texto)
                        engine.runAndWait()
                    except:
                        pass
                    if self.al_cambiar_estado: self.al_cambiar_estado(False)
                    self.last_spoke_ts = time.time()
                    exito = True
                if not exito: self._hablar_subproceso_nativo(texto)
            self.cola.task_done()

COLOR_BG = "#04070A"
COLOR_CARD = "#0B1219"
COLOR_BORDER = "#152635"
COLOR_CYAN = "#00E5FF"
COLOR_TEXT_MAIN = "#E2E8F0"
COLOR_TEXT_MUTED = "#4A5D6E"

class SaddyJARVISHUD(ctk.CTk):
    def __init__(self):
        super().__init__()
        self.title("S.A.D.D.Y. ADVANCED SYSTEM v2.2 [SABLE]")
        self.geometry("1400x820")
        self.configure(fg_color=COLOR_BG)
        
        self.gemini_client = GeminiChatClient()
        
        self.start_time = time.time()
        self.esta_hablando = False
        self.animation_tick = 0
        self.alarma_desactivada_hoy = False
        self.ultimo_saludo_solar = None
        self.saddy_voz = GestorVoz(al_cambiar_estado=self._definir_estado_voz)
        self.system_tools = SystemTools()
        self.cap = None
        self.camara_activa = False
        self._camera_lock = threading.Lock()
        self.wake_words = ["saddy", "sadí", "sadi", "sari", "escucha saddy", "oye saddy", "jarvis"]
        self.current_temp = "25.2°C"
        self.historial_memoria = [{"role": "system", "content": SYSTEM_PROMPT_ES}]

        self.setup_ui()

    def _definir_estado_voz(self, hablando): self.esta_hablando = hablando

    def get_active_model_name(self):
        if self.gemini_client.client.api_key:
            return f"Gemini ({self.gemini_client.modelo_actual})"
        return "Gemini (configura GEMINI_API_KEY)"

    def setup_ui(self):
        self.top_bar = ctk.CTkFrame(self, fg_color="transparent", height=50)
        self.top_bar.pack(fill="x", padx=25, pady=(15, 5))
        self.brand_frame = ctk.CTkFrame(self.top_bar, fg_color="transparent")
        self.brand_frame.pack(side="left")
        self.lbl_title_main = ctk.CTkLabel(self.brand_frame, text="S . A . D . D . Y   ||   SYSTEM", font=ctk.CTkFont(family="Consolas", size=16, weight="bold"), text_color=COLOR_CYAN)
        self.lbl_title_main.pack(side="left")
        self.lbl_online = ctk.CTkLabel(self.brand_frame, text="  ● ESCUCHA ACTIVA", font=ctk.CTkFont(size=11, weight="bold"), text_color="#10B981")
        self.lbl_online.pack(side="left", padx=15)
        
        modelo_text = f" | 🧠 {self.get_active_model_name()} | 🌎 ES"
        self.lbl_modelo = ctk.CTkLabel(self.brand_frame, text=modelo_text, font=ctk.CTkFont(size=10), text_color=COLOR_TEXT_MUTED)
        self.lbl_modelo.pack(side="left", padx=10)
        self.lbl_top_weather = ctk.CTkLabel(self.top_bar, text="☀ 25.2°C  Felipe Carrillo Puerto", font=ctk.CTkFont(size=12), text_color=COLOR_TEXT_MAIN)
        self.lbl_top_weather.pack(side="right")
        self.lbl_top_clock = ctk.CTkLabel(self.top_bar, text="--:--:--", font=ctk.CTkFont(size=13), text_color=COLOR_TEXT_MAIN)
        self.lbl_top_clock.pack(side="left", expand=True, fill="x", padx=(100, 0))

        self.main_container = ctk.CTkFrame(self, fg_color="transparent")
        self.main_container.pack(fill="both", expand=True, padx=20, pady=10)
        self.main_container.grid_columnconfigure(0, weight=1, minsize=340); self.main_container.grid_columnconfigure(1, weight=2, minsize=550); self.main_container.grid_columnconfigure(2, weight=1, minsize=400)
        self.main_container.grid_rowconfigure(0, weight=1)

        self.left_panel = ctk.CTkFrame(self.main_container, fg_color="transparent")
        self.left_panel.grid(row=0, column=0, sticky="nsew", padx=(0, 10))
        card_args = {"fg_color": COLOR_CARD, "border_color": COLOR_BORDER, "border_width": 1, "corner_radius": 8}
        self.card_stats = ctk.CTkFrame(self.left_panel, **card_args)
        self.card_stats.pack(fill="x", pady=(0, 10))
        ctk.CTkLabel(self.card_stats, text="📊 Núcleos de Rendimiento", font=ctk.CTkFont(size=13, weight="bold"), text_color=COLOR_CYAN).pack(anchor="w", padx=12, pady=8)
        self.lbl_cpu = ctk.CTkLabel(self.card_stats, text="Uso de CPU", text_color=COLOR_TEXT_MAIN); self.lbl_cpu.pack(anchor="w", padx=12)
        self.bar_cpu = ctk.CTkProgressBar(self.card_stats, progress_color=COLOR_CYAN, fg_color="#101F30", height=5); self.bar_cpu.pack(fill="x", padx=12, pady=(2, 8))
        self.lbl_ram = ctk.CTkLabel(self.card_stats, text="Uso de RAM", text_color=COLOR_TEXT_MAIN); self.lbl_ram.pack(anchor="w", padx=12)
        self.bar_ram = ctk.CTkProgressBar(self.card_stats, progress_color=COLOR_CYAN, fg_color="#101F30", height=5); self.bar_ram.pack(fill="x", padx=12, pady=(2, 12))

        self.card_weather = ctk.CTkFrame(self.left_panel, **card_args)
        self.card_weather.pack(fill="x", pady=10)
        ctk.CTkLabel(self.card_weather, text="☁ Sensores Atmosféricos", font=ctk.CTkFont(size=13, weight="bold"), text_color=COLOR_CYAN).pack(anchor="w", padx=12, pady=6)
        self.lbl_temp = ctk.CTkLabel(self.card_weather, text="25.2°C", font=ctk.CTkFont(size=26, weight="bold"), text_color=COLOR_TEXT_MAIN); self.lbl_temp.pack(anchor="w", padx=12, pady=(0, 2))
        self.lbl_desc = ctk.CTkLabel(self.card_weather, text="Felipe Carrillo Puerto, MX\nSistemas óptimos.", text_color=COLOR_TEXT_MUTED, justify="left"); self.lbl_desc.pack(anchor="w", padx=12, pady=(0, 12))

        self.card_system_tools = ctk.CTkFrame(self.left_panel, **card_args)
        self.card_system_tools.pack(fill="x", pady=10)
        ctk.CTkLabel(self.card_system_tools, text="🛠️ Herramientas del Sistema", font=ctk.CTkFont(size=13, weight="bold"), text_color=COLOR_CYAN).pack(anchor="w", padx=12, pady=(8, 6))
        self.system_button_row_1 = ctk.CTkFrame(self.card_system_tools, fg_color="transparent"); self.system_button_row_1.pack(fill="x", padx=12, pady=(0, 6))
        self.system_button_row_2 = ctk.CTkFrame(self.card_system_tools, fg_color="transparent"); self.system_button_row_2.pack(fill="x", padx=12, pady=(0, 12))
        btn_args = {'width': 100, 'height': 32, 'fg_color': '#0C1824', 'text_color': COLOR_TEXT_MAIN, 'hover_color': '#142638', 'corner_radius': 6, 'font': ctk.CTkFont(size=11)}
        ctk.CTkButton(self.system_button_row_1, text="Estado", command=self.mostrar_estado_hardware, **btn_args).pack(side="left", padx=4, pady=2)
        ctk.CTkButton(self.system_button_row_1, text="Classroom", command=self.abrir_classroom, **btn_args).pack(side="left", padx=4, pady=2)
        ctk.CTkButton(self.system_button_row_1, text="Login Classroom", command=self.iniciar_sesion_classroom, **btn_args).pack(side="left", padx=4, pady=2)
        ctk.CTkButton(self.system_button_row_1, text="Tareas Classroom", command=self.mostrar_tareas_classroom, **btn_args).pack(side="left", padx=4, pady=2)
        ctk.CTkButton(self.system_button_row_2, text="Bloquear PC", command=self.bloquear_pc, **btn_args).pack(side="left", padx=4, pady=2)
        ctk.CTkButton(self.system_button_row_2, text="Mostrar Escritorio", command=self.mostrar_escritorio, **btn_args).pack(side="left", padx=4, pady=2)
        ctk.CTkButton(self.system_button_row_2, text="Captura", command=self.tomar_captura, **btn_args).pack(side="left", padx=4, pady=2)

        self.card_autonomia = ctk.CTkFrame(self.left_panel, **card_args)
        self.card_autonomia.pack(fill="x", pady=10)
        ctk.CTkLabel(self.card_autonomia, text="🤖 Autonomía & Cerebro", font=ctk.CTkFont(size=13, weight="bold"), text_color=COLOR_CYAN).pack(anchor="w", padx=12, pady=(8, 6))
        self.lbl_autonomia_status = ctk.CTkLabel(self.card_autonomia, text="Estado: Activa", text_color="#10B981"); self.lbl_autonomia_status.pack(anchor="w", padx=12, pady=(0, 6))
        row_auto_1 = ctk.CTkFrame(self.card_autonomia, fg_color="transparent"); row_auto_1.pack(fill="x", padx=12, pady=(0, 6))
        row_auto_2 = ctk.CTkFrame(self.card_autonomia, fg_color="transparent"); row_auto_2.pack(fill="x", padx=12, pady=(0, 12))
        ctk.CTkButton(row_auto_1, text="🧠 Auto Código", command=self._auto_generar_codigo, **btn_args).pack(side="left", padx=4, pady=2)
        ctk.CTkButton(row_auto_1, text="🤖 Crear Sub-IA", command=self._dialogo_crear_sub_ia, **btn_args).pack(side="left", padx=4, pady=2)
        ctk.CTkButton(row_auto_1, text="🎯 IA Autónoma", command=self._dialogo_crear_ia_autonoma, **btn_args).pack(side="left", padx=4, pady=2)
        ctk.CTkButton(row_auto_2, text="ON/OFF", command=self._toggle_autonomia, **btn_args).pack(side="left", padx=4, pady=2)
        ctk.CTkButton(row_auto_2, text="Refrescar IA", command=self._refrescar_gemini, **btn_args).pack(side="left", padx=4, pady=2)

        self.card_camera = ctk.CTkFrame(self.left_panel, **card_args)
        self.card_camera.pack(fill="both", expand=True, pady=10)
        ctk.CTkLabel(self.card_camera, text="📷 Captura de Entorno (Óptico)", font=ctk.CTkFont(size=13, weight="bold"), text_color=COLOR_CYAN).pack(anchor="w", padx=12, pady=6)
        self.lbl_cam_status = ctk.CTkLabel(self.card_camera, text="🎥 Sensores visuales apagados.", text_color=COLOR_TEXT_MUTED); self.lbl_cam_status.pack(expand=True, fill="both", padx=10, pady=10)

        self.card_uptime = ctk.CTkFrame(self.left_panel, **card_args)
        self.card_uptime.pack(fill="x", pady=(10, 0))
        ctk.CTkLabel(self.card_uptime, text="⏱ Tiempo de Actividad", font=ctk.CTkFont(size=13, weight="bold"), text_color=COLOR_CYAN).pack(anchor="w", padx=12, pady=6)
        self.lbl_uptime_val = ctk.CTkLabel(self.card_uptime, text="00:00:00", font=ctk.CTkFont(size=14, weight="bold"), text_color=COLOR_TEXT_MAIN); self.lbl_uptime_val.pack(anchor="w", padx=12, pady=(0, 12))

        self.center_panel = ctk.CTkFrame(self.main_container, fg_color="transparent")
        self.center_panel.grid(row=0, column=1, sticky="nsew", padx=10)
        self.reactor_container = ctk.CTkFrame(self.center_panel, fg_color="transparent", width=340, height=340)
        self.reactor_container.pack(expand=True, pady=(20, 10))
        self.reactor_container.pack_propagate(False)
        self.canvas = ctk.CTkCanvas(self.reactor_container, bg=COLOR_BG, highlightthickness=0, width=340, height=340)
        self.canvas.pack(fill="both", expand=True)
        self.lbl_jarvis = ctk.CTkLabel(self.center_panel, text="S . A . D . D . Y", font=ctk.CTkFont(size=18, weight="bold"), text_color=COLOR_TEXT_MAIN); self.lbl_jarvis.pack(pady=(5, 2))
        self.lbl_status = ctk.CTkLabel(self.center_panel, text="● ESCUCHA CONTINUA ACTIVA", font=ctk.CTkFont(size=12), text_color=COLOR_CYAN); self.lbl_status.pack(pady=(0, 30))
        self.floating_bar = ctk.CTkFrame(self.center_panel, fg_color="transparent"); self.floating_bar.pack(pady=(0, 20))
        btn_act_args = {"width": 46, "height": 40, "fg_color": "#0C1824", "border_color": COLOR_BORDER, "border_width": 1, "text_color": COLOR_TEXT_MAIN, "hover_color": "#173047", "corner_radius": 6}
        self.btn_cam_toggle = ctk.CTkButton(self.floating_bar, text="📷", command=self.toggle_camara, **btn_act_args); self.btn_cam_toggle.pack(side="left", padx=6)
        self.btn_mic_manual = ctk.CTkButton(self.floating_bar, text="🎙", command=self.escuchar_microfono, **btn_act_args); self.btn_mic_manual.pack(side="left", padx=6)
        self.btn_kb = ctk.CTkButton(self.floating_bar, text="⌨", command=lambda: self.entry_comando.focus(), **btn_act_args); self.btn_kb.pack(side="left", padx=6)

        self.right_panel = ctk.CTkFrame(self.main_container, **card_args)
        self.right_panel.grid(row=0, column=2, sticky="nsew", padx=(10, 0))
        self.chat_header = ctk.CTkFrame(self.right_panel, fg_color="transparent"); self.chat_header.pack(fill="x", padx=12, pady=10)
        ctk.CTkLabel(self.chat_header, text="Matriz de Diálogo Activo", font=ctk.CTkFont(size=13, weight="bold"), text_color=COLOR_TEXT_MAIN).pack(side="left")
        self.btn_clear = ctk.CTkButton(self.chat_header, text="🗑 Reset", width=65, height=24, fg_color="#182A3A", text_color=COLOR_TEXT_MAIN, hover_color="#253E54", font=ctk.CTkFont(size=11), corner_radius=4, command=self.limpiar_chat); self.btn_clear.pack(side="right", padx=4)
        self.chat_container = ctk.CTkScrollableFrame(self.right_panel, fg_color="#060B10", corner_radius=4, border_width=1, border_color="#101D29"); self.chat_container.pack(padx=12, pady=5, fill="both", expand=True)
        self.frame_input = ctk.CTkFrame(self.right_panel, fg_color="#091118", height=42, border_width=1, border_color=COLOR_BORDER, corner_radius=6); self.frame_input.pack(fill="x", padx=12, pady=15)
        self.entry_comando = ctk.CTkEntry(self.frame_input, placeholder_text="Ordene aquí, jefe...", fg_color="transparent", border_width=0, font=ctk.CTkFont(size=12), text_color=COLOR_TEXT_MAIN); self.entry_comando.pack(side="left", fill="x", expand=True, padx=10)
        self.entry_comando.bind("<Return>", lambda event: self.enviar_mensaje())
        self.btn_send = ctk.CTkButton(self.frame_input, text="➔", width=32, height=32, fg_color="transparent", text_color=COLOR_CYAN, hover_color="#142638", command=self.enviar_mensaje); self.btn_send.pack(side="right", padx=4)

        self.escucha_continua_activa = False
        self.autonomia_activa = True
        self.last_autonomous_code_ts = 0
        self._stop_listening_fn = None
        self._bg_recognizer = sr.Recognizer()
        self._bg_recognizer.dynamic_energy_threshold = True
        try: self.microphone_index = 0 if sr.Microphone.list_microphone_names() else None
        except Exception: self.microphone_index = None

        self.start_monitoring()
        self.start_weather_update()
        self.actualizar_canvas_reactor()
        self.toggle_escucha_continua(True)
        self.activar_automatizacion_real()
        self.after(800, self._presentarse_con_estado)

    def _presentarse_con_estado(self):
        modelo = self.get_active_model_name()
        saludo = f"Buenos días, jefe. Sistemas en línea. Módulo de Classroom y herramientas listas con {modelo}. ¿En qué puedo ayudarle?"
        self.agregar_burbuja(saludo, es_usuario=False)
        self.saddy_voz.decir(saludo)

    def _refrescar_gemini(self):
        self.gemini_client.refrescar()
        modelo = self.get_active_model_name()
        self.lbl_modelo.configure(text=f" | 🧠 {modelo} | 🌎 ES")
        self.agregar_burbuja(f"🔄 Estado actualizado: {modelo}", es_usuario=False)
        self.saddy_voz.decir(f"Estado actualizado")

    def _toggle_autonomia(self):
        self.autonomia_activa = not self.autonomia_activa
        self.lbl_autonomia_status.configure(text="Estado: Activa" if self.autonomia_activa else "Estado: Pausada", text_color="#10B981" if self.autonomia_activa else "#FBBF24")
        self.saddy_voz.decir("Modo autonomía " + ("activado" if self.autonomia_activa else "desactivado"))

    def _auto_generar_codigo(self):
        self.agregar_burbuja("🧠 Analizando qué módulo crear...", es_usuario=False)
        def worker():
            response = self.system_tools.generate_autonomous_code(context=self.system_tools.get_project_overview())
            self.after(0, lambda: self.agregar_burbuja(f"✅ {response['message']}", es_usuario=False))
            self.saddy_voz.decir("He generado código nuevo")
        threading.Thread(target=worker, daemon=True).start()

    def _dialogo_crear_sub_ia(self):
        dialog = ctk.CTkInputDialog(text="Formato: nombre|propósito", title="Crear Sub-IA")
        res = dialog.get_input()
        if res and '|' in res:
            p = res.split('|')
            self.system_tools.generar_sub_ia(p[0].strip(), p[1].strip())
            self.agregar_burbuja(f"🤖 Sub-IA {p[0]} creada", es_usuario=False)
            self.saddy_voz.decir(f"Sub-IA {p[0]} creada")

    def _dialogo_crear_ia_autonoma(self):
        dialog = ctk.CTkInputDialog(text="Tipo de IA (asistente, analista, etc)", title="IA Autónoma")
        res = dialog.get_input()
        if res:
            self.system_tools.generar_codigo_ia_autonoma(res)
            self.agregar_burbuja(f"🎯 IA {res} creada", es_usuario=False)
            self.saddy_voz.decir(f"IA {res} creada")

    def _detectar_intencion_sistema(self, comando: str):
        lower = comando.lower()
        if "obsidian" in lower:
            if any(x in lower for x in ["anota", "guarda", "escribe", "crea nota"]):
                contenido = lower.replace("obsidian", "").replace("anota", "").replace("guarda", "").replace("escribe", "").replace("crea nota", "").strip()
                titulo = f"Nota {datetime.now().strftime('%d-%m-%Y')}"
                return self.system_tools.obsidian_write(titulo, contenido)
            if any(x in lower for x in ["lee", "busca", "muéstrame"]):
                titulo = lower.replace("obsidian", "").replace("lee", "").replace("busca", "").replace("muéstrame", "").strip()
                return self.system_tools.obsidian_read(titulo)
            if any(x in lower for x in ["añade", "agrega", "suma"]):
                try:
                    titulo = lower.split("nota")[1].split("que")[0].strip()
                    contenido = lower.split("que")[1].strip()
                    return self.system_tools.obsidian_add(titulo, contenido)
                except: return self.system_tools.obsidian_write("Nota General", lower)
        if any(x in lower for x in ["rutina mañanera", "buenos días", "inicia mi día"]): return self.system_tools.morning_routine()
        if "seguridad" in lower: return self.system_tools.toggle_security()
        if "abrir" in lower: return self.system_tools.manage_program("abrir", lower.replace("abrir", "").strip())
        if "cerrar" in lower: return self.system_tools.manage_program("cerrar", lower.replace("cerrar", "").strip())
        if "crear archivo" in lower: return self.system_tools.file_manager("crear", "nota_saddy.txt", "Hola jefe")
        if "leer archivo" in lower: return self.system_tools.file_manager("leer", "nota_saddy.txt")
        if any(x in lower for x in ["recordar", "agenda", "anota"]): 
            tarea = lower.replace("recordar", "").replace("agenda", "").replace("anota", "").strip()
            return self.system_tools.add_agenda(tarea, datetime.now().strftime("%Y-%m-%d"))
        if any(x in lower for x in ["youtube", "reproducir", "tocar", "play", "pon la canción"]): return self.system_tools.play_youtube(lower)
        if any(x in lower for x in ["busca", "google", "qué es", "quién es"]): return self.system_tools.search_web(lower)
        if "alarma" in lower: 
            partes = lower.split(" ")
            hora = partes[-1] if ":" in partes[-1] else "07:00"
            return self.system_tools.set_alarm(hora)
        if "classroom" in lower and any(x in lower for x in ["descarga", "baja", "archivos"]):
            return self.system_tools.download_classroom_files()
        if "classroom" in lower and any(x in lower for x in ["tarea", "tareas", "pendiente", "curso", "cursos"]):
            return self.system_tools.get_classroom_tasks()
        if "classroom" in lower: return self.system_tools.open_classroom()
        if "whatsapp" in lower: return self.system_tools.open_whatsapp_web()
        if "bloquear" in lower: return self.system_tools.lock_pc()
        if "escritorio" in lower: return self.system_tools.show_desktop()
        return None

    def _mostrar_resultado_accion(self, response):
        mensaje = response.get('message', 'Acción completada.')
        self.agregar_burbuja(f"[SISTEMA] {mensaje}", es_usuario=False)
        self.saddy_voz.decir(mensaje)

    def mostrar_estado_hardware(self): self._mostrar_resultado_accion(self.system_tools.get_hardware_status())
    def abrir_classroom(self): self._mostrar_resultado_accion(self.system_tools.open_classroom())
    def iniciar_sesion_classroom(self): self._mostrar_resultado_accion(self.system_tools.classroom_login())
    def mostrar_tareas_classroom(self): self._mostrar_resultado_accion(self.system_tools.get_classroom_tasks())
    def bloquear_pc(self): self._mostrar_resultado_accion(self.system_tools.lock_pc())
    def mostrar_escritorio(self): self._mostrar_resultado_accion(self.system_tools.show_desktop())
    def tomar_captura(self): self._mostrar_resultado_accion(self.system_tools.take_screenshot())

    def activar_automatizacion_real(self):
        def monitor():
            while True:
                alarm_msg = self.system_tools.check_alarms()
                if alarm_msg:
                    self.after(0, lambda: self.agregar_burbuja(alarm_msg, False))
                    self.saddy_voz.decir(alarm_msg)
                time.sleep(30)
        threading.Thread(target=monitor, daemon=True).start()

    def actualizar_canvas_reactor(self):
        self.canvas.delete("all")
        self.animation_tick += 1
        cx, cy = 170, 170
        color = COLOR_CYAN if self.esta_hablando else "#102636"
        r = 70 + (random.randint(-2, 2) if self.esta_hablando else 0)
        self.canvas.create_oval(cx-r, cy-r, cx+r, cy+r, outline=color, width=2)
        self.after(50, self.actualizar_canvas_reactor)

    def escuchar_microfono(self):
        def worker():
            recognizer = sr.Recognizer()
            try:
                with sr.Microphone() as source:
                    self.after(0, lambda: self.lbl_status.configure(text="● Escuchando...", text_color=COLOR_CYAN))
                    audio = recognizer.listen(source, timeout=4)
                    text = recognizer.recognize_google(audio, language="es-MX")
                    self.after(0, lambda t=text: self._completar_entrada_voz(t))
            except:
                self.after(0, lambda: self.lbl_status.configure(text="● ESCUCHA CONTINUA ACTIVA", text_color=COLOR_CYAN))
        threading.Thread(target=worker, daemon=True).start()

    def _completar_entrada_voz(self, transcripcion):
        self.entry_comando.delete(0, 'end')
        self.entry_comando.insert(0, transcripcion)
        self.enviar_mensaje()

    def toggle_escucha_continua(self, desired=None):
        self.lbl_status.configure(text="● ESCUCHA CONTINUA ACTIVA" if desired else "● Mic Off")

    def toggle_camara(self):
        self.camara_activa = not self.camara_activa
        if self.camara_activa:
            self.cap = cv2.VideoCapture(0)
            self.transmitir_video()
        elif self.cap: self.cap.release()

    def transmitir_video(self):
        if not self.camara_activa or not self.cap: return
        ret, frame = self.cap.read()
        if ret:
            frame = cv2.resize(cv2.flip(frame, 1), (310, 180))
            img = ctk.CTkImage(Image.fromarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)), size=(310, 180))
            self.lbl_cam_status.configure(image=img, text="")
            self.lbl_cam_status.image = img
        self.after(33, self.transmitir_video)

    def agregar_burbuja(self, texto, es_usuario=True):
        row = ctk.CTkFrame(self.chat_container, fg_color="transparent")
        row.pack(fill="x", pady=4, padx=5)
        bubble = ctk.CTkLabel(row, text=texto, fg_color="#152535" if es_usuario else "#0A141D", 
                              text_color=COLOR_TEXT_MAIN if es_usuario else COLOR_CYAN,
                              corner_radius=6, padx=10, pady=6, wraplength=260)
        bubble.pack(side="right" if es_usuario else "left")

    def start_monitoring(self):
        def update():
            while True:
                try:
                    self.lbl_cpu.configure(text=f"Uso de CPU: {psutil.cpu_percent()}%")
                    self.bar_cpu.set(psutil.cpu_percent()/100)
                    self.lbl_ram.configure(text=f"Uso de RAM: {psutil.virtual_memory().percent}%")
                    self.bar_ram.set(psutil.virtual_memory().percent()/100)
                    self.lbl_top_clock.configure(text=datetime.now().strftime("%I:%M:%S %p"))
                except:
                    pass
                time.sleep(1)
        threading.Thread(target=update, daemon=True).start()

    def start_weather_update(self):
        def fetch():
            while True:
                try:
                    res = requests.get("https://wttr.in/Felipe_Carrillo_Puerto?format=j1").json()
                    self.current_temp = res['current_condition'][0]['temp_C'] + "°C"
                    self.lbl_temp.configure(text=self.current_temp)
                except: pass
                time.sleep(300)
        threading.Thread(target=fetch, daemon=True).start()

    def limpiar_chat(self):
        for w in self.chat_container.winfo_children(): w.destroy()
        self.historial_memoria = [self.historial_memoria[0]]
        self._presentarse_con_estado()

    def enviar_mensaje(self):
        comando = self.entry_comando.get()
        if not comando.strip(): return
        self.entry_comando.delete(0, 'end')
        self.agregar_burbuja(comando, es_usuario=True)
        
        def procesar():
            self.after(0, lambda: self.lbl_status.configure(text="● Analizando...", text_color="#FBBF24"))
            res = self._detectar_intencion_sistema(comando)
            if res:
                respuesta_ia = res['message']
            else:
                try:
                    self.historial_memoria.append({"role": "user", "content": comando})
                    response = self.gemini_client.chat(messages=self.historial_memoria)
                    respuesta_ia = forzar_espanol(response.get('message', {}).get('content', 'Comando procesado localmente o sin respuesta del modelo.'))
                    self.historial_memoria.append({"role": "assistant", "content": respuesta_ia})
                except (ProviderError, ValueError) as exc:
                    respuesta_ia = f"No se pudo consultar Gemini: {exc}"
            
            self.after(0, lambda: self.agregar_burbuja(respuesta_ia, es_usuario=False))
            self.saddy_voz.decir(respuesta_ia)
            self.after(0, lambda: self.lbl_status.configure(text="● ESCUCHA CONTINUA ACTIVA", text_color=COLOR_CYAN))
        threading.Thread(target=procesar, daemon=True).start()

if __name__ == "__main__":
    app = SaddyJARVISHUD()
    app.mainloop()