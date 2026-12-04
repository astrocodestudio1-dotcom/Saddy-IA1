"""Herramientas completas de sistema, agenda, alarmas, Obsidian, Classroom/Moodle y control PC."""

import ctypes
import json
import os
import platform
import shutil
import subprocess
import tempfile
import time
import urllib.parse
import urllib.request
import webbrowser
from datetime import datetime
from pathlib import Path

import psutil

from saddy_core.academics import ClassroomReadOnly, MoodleReadOnly, save_study_draft_markdown
from saddy_core.autonomy import generate_unsloth_trainer_files
from saddy_core.knowledge import LocalKnowledge
from saddy_core.monitor import evaluate_pc_health, system_snapshot, top_processes
from saddy_core.policy import ALLOWED_CLOSE_APPS, ALLOWED_OPEN_APPS, SafePolicy

try:
    from google.auth.transport.requests import Request as GoogleRequest
    from google.oauth2.credentials import Credentials as OAuthCredentials
    from googleapiclient.discovery import build as google_build
    HAS_GOOGLE_API = True
except Exception:
    GoogleRequest = None
    OAuthCredentials = None
    google_build = None
    HAS_GOOGLE_API = False


class SystemTools:
    def __init__(self, base_dir: Path | None = None):
        self.project_root = Path(base_dir) if base_dir else Path(__file__).resolve().parent
        self.data_dir = self.project_root / "saddy_data"
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.generated_dir = self.project_root / "generated_code"
        self.generated_dir.mkdir(parents=True, exist_ok=True)

        self.agenda_file = self.data_dir / "saddy_agenda.json"
        self.alarms_file = self.data_dir / "saddy_alarms.json"
        self.vault_path = self.data_dir / "obsidian_notes"
        self.vault_path.mkdir(parents=True, exist_ok=True)

        self.knowledge = LocalKnowledge(
            self.data_dir / "knowledge.sqlite3",
            self.data_dir / "saddy_training.jsonl",
        )
        self.agenda: list[dict] = self._load_json(self.agenda_file, [])
        self.alarms: list[str] = self._load_json(self.alarms_file, [])
        self._fired_alarm_minute = ""
        self.classroom_token_path = self.project_root / "classroom_token.json"
        self.classroom_service = self._init_classroom_service()

    @staticmethod
    def _load_json(path: Path, default):
        try:
            if path.exists():
                return json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            pass
        return default

    @staticmethod
    def _save_json(path: Path, data) -> None:
        try:
            path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        except Exception:
            pass

    @staticmethod
    def _wrap(ok: bool, message: str, data=None) -> dict:
        return {"ok": ok, "message": message, "data": data or {}}

    def _init_classroom_service(self):
        if not HAS_GOOGLE_API or not self.classroom_token_path.exists():
            return None
        try:
            token_data = json.loads(self.classroom_token_path.read_text(encoding="utf-8"))
            creds = OAuthCredentials.from_authorized_user_info(token_data)
            if creds and creds.expired and creds.refresh_token:
                creds.refresh(GoogleRequest())
                token_data["token"] = creds.token
                self.classroom_token_path.write_text(
                    json.dumps(token_data, indent=2), encoding="utf-8"
                )
            return google_build("classroom", "v1", credentials=creds)
        except Exception:
            return None

    # ---------------- Agenda & Alarmas ----------------
    def add_agenda(self, task: str, date_str: str | None = None) -> dict:
        clean = (task or "").strip()
        if not clean:
            return self._wrap(False, "La tarea de agenda está vacía.")
        date_val = date_str or datetime.now().strftime("%Y-%m-%d")
        item = {"id": f"ag-{int(time.time() * 1000)}", "task": clean, "date": date_val}
        self.agenda.insert(0, item)
        self._save_json(self.agenda_file, self.agenda)
        return self._wrap(True, f"Anotado en tu agenda: {clean} ({date_val}).", item)

    def delete_agenda(self, item_id: str) -> dict:
        self.agenda = [a for a in self.agenda if a.get("id") != item_id]
        self._save_json(self.agenda_file, self.agenda)
        return self._wrap(True, "Pendiente eliminado de la agenda.")

    def set_alarm(self, time_str: str) -> dict:
        clean = (time_str or "").strip()
        parts = clean.split(":")
        if len(parts) != 2 or not parts[0].isdigit() or not parts[1].isdigit():
            return self._wrap(False, "Usa formato HH:MM, por ejemplo 07:30.")
        hh = int(parts[0])
        mm = int(parts[1])
        if not (0 <= hh <= 23 and 0 <= mm <= 59):
            return self._wrap(False, "Hora fuera de rango.")
        norm = f"{hh:02d}:{mm:02d}"
        if norm not in self.alarms:
            self.alarms.append(norm)
            self._save_json(self.alarms_file, self.alarms)
        return self._wrap(True, f"Alarma programada a las {norm}.", {"alarms": self.alarms})

    def delete_alarm(self, time_str: str) -> dict:
        self.alarms = [a for a in self.alarms if a != time_str]
        self._save_json(self.alarms_file, self.alarms)
        return self._wrap(True, f"Alarma {time_str} eliminada.")

    def check_alarms(self) -> str | None:
        now_hhmm = datetime.now().strftime("%H:%M")
        if now_hhmm in self.alarms and self._fired_alarm_minute != now_hhmm:
            self._fired_alarm_minute = now_hhmm
            return f"⏰ Alarma de SADDY: son las {now_hhmm}, jefe."
        return None

    # ---------------- Obsidian / Notas ----------------
    def obsidian_write(self, title: str, content: str) -> dict:
        safe_title = "".join(c if c.isalnum() or c in (" ", "-", "_") else "_" for c in title).strip() or "Nota"
        path = self.vault_path / f"{safe_title}.md"
        path.write_text(content, encoding="utf-8")
        self.knowledge.save(safe_title, content)
        return self._wrap(True, f"Nota guardada en Cerebro y Obsidian: {path.name}")

    def obsidian_read(self, title: str) -> dict:
        matches = self.knowledge.search(title)
        if matches:
            top = matches[0]
            return self._wrap(True, f"Nota [{top['topic']}]: {top['content']}")
        return self._wrap(False, f"No encontré notas sobre '{title}'.")

    # ---------------- Control Directo Seguro de Computadora ----------------
    def execute_safe_pc_action(self, action: str, arg: str | None = None) -> dict:
        SafePolicy.require_action(action)
        sys_name = platform.system()

        if action == "diagnostico_completo":
            rep = evaluate_pc_health()
            s = rep["snapshot"]
            msg = (
                f"Host {s['hostname']} ({s['os']}) | CPU {s['cpu_percent']}% | "
                f"RAM {s['ram_percent']}% | Disco {s['disk_percent']}% | "
                f"Fallas: {len(rep['faults'])}"
            )
            return self._wrap(True, msg, rep)

        if action == "procesos_top":
            procs = top_processes(5)
            txt = ", ".join(f"{p['name']} ({p['memMb']} MB)" for p in procs)
            return self._wrap(True, f"Top procesos: {txt or 'sin datos'}")

        if action == "estado_discos":
            s = system_snapshot()
            return self._wrap(True, f"Disco principal: {s.disk_free_gb} GB libres de {s.disk_total_gb} GB ({s.disk_percent}% usado).")

        if action == "test_red":
            try:
                urllib.request.urlopen("https://www.google.com", timeout=4)
                return self._wrap(True, "Conexión a Internet verificada correctamente.")
            except Exception as exc:
                return self._wrap(False, f"Falla de red detectada: {exc}")

        if action == "abrir_url":
            url = (arg or "").strip()
            if not (url.startswith("http://") or url.startswith("https://")):
                return self._wrap(False, "La URL debe empezar con http:// o https://.")
            webbrowser.open(url)
            return self._wrap(True, f"Abriendo en el navegador: {url}")

        if action == "bloquear_pantalla":
            if sys_name == "Windows":
                ctypes.windll.user32.LockWorkStation()
            elif sys_name == "Darwin":
                subprocess.run(["pmset", "displaysleepnow"], check=False)
            else:
                subprocess.run(["loginctl", "lock-session"], check=False)
            return self._wrap(True, "Pantalla de la computadora bloqueada.")

        if action in ("subir_volumen", "bajar_volumen", "silenciar", "pausar_musica", "siguiente_pista", "anterior_pista"):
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
                return self._wrap(True, f"Control multimedia ejecutado: {action}.")
            if sys_name == "Linux" and action in ("pausar_musica", "siguiente_pista", "anterior_pista"):
                cmd_map = {"pausar_musica": "play-pause", "siguiente_pista": "next", "anterior_pista": "previous"}
                subprocess.run(["playerctl", cmd_map[action]], check=False)
            return self._wrap(True, f"Acción multimedia {action} ejecutada.")

        if action == "abrir_app":
            key = (arg or "navegador").strip().lower()
            if key not in ALLOWED_OPEN_APPS:
                return self._wrap(False, f"App no permitida: {key}")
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
            subprocess.Popen(table[key])
            return self._wrap(True, f"Aplicación iniciada: {key}.")

        if action == "cerrar_app":
            key = (arg or "").strip().lower()
            if key not in ALLOWED_CLOSE_APPS:
                return self._wrap(False, f"Proceso fuera de lista segura: {key}")
            win_procs = {
                "chrome": "chrome.exe",
                "msedge": "msedge.exe",
                "firefox": "firefox.exe",
                "notepad": "notepad.exe",
                "calc": "CalculatorApp.exe",
                "spotify": "Spotify.exe",
                "discord": "Discord.exe",
                "vlc": "vlc.exe",
            }
            if sys_name == "Windows":
                subprocess.run(["taskkill", "/IM", win_procs[key], "/F"], check=False)
            else:
                subprocess.run(["pkill", "-f", key], check=False)
            return self._wrap(True, f"Proceso cerrado: {key}.")

        if action == "suspender_pc":
            if sys_name == "Windows":
                ctypes.windll.PowrProf.SetSuspendState(0, 1, 0)
            elif sys_name == "Darwin":
                subprocess.run(["pmset", "sleepnow"], check=False)
            else:
                subprocess.run(["systemctl", "suspend"], check=False)
            return self._wrap(True, "Equipo entrando en suspensión.")

        if action == "notificacion_pc":
            msg_text = (arg or "Mensaje de SADDY").strip()[:240]
            if sys_name == "Windows":
                ctypes.windll.user32.MessageBoxW(0, msg_text, "S.A.D.D.Y. Asistente", 0x40)
            elif sys_name == "Darwin":
                subprocess.run(
                    ["osascript", "-e", 'on run argv\ndisplay notification (item 1 of argv) with title "SADDY"\nend run', msg_text],
                    check=False,
                )
            else:
                subprocess.run(["notify-send", "SADDY", msg_text], check=False)
            return self._wrap(True, f"Notificación enviada: {msg_text}")

        if action in ("limpiar_temporales", "optimizar_sistema"):
            tmp_dir = tempfile.gettempdir()
            freed = 0
            removed = 0
            cutoff = time.time() - 86400
            for root_d, _dirs, files in os.walk(tmp_dir):
                for fname in files:
                    fpath = os.path.join(root_d, fname)
                    try:
                        st = os.stat(fpath)
                        if st.st_mtime < cutoff:
                            freed += st.st_size
                            os.remove(fpath)
                            removed += 1
                    except Exception:
                        pass
                break
            freed_mb = round(freed / (1024 * 1024), 2)
            s = system_snapshot()
            return self._wrap(
                True,
                f"Optimización lista: {removed} temporales antiguos eliminados ({freed_mb} MB libres). CPU {s.cpu_percent}%, RAM {s.ram_percent}%.",
            )

        return self._wrap(False, f"Acción no manejada: {action}")

    def show_desktop(self) -> dict:
        if platform.system() == "Windows":
            ctypes.windll.user32.keybd_event(0x5B, 0, 0, 0)
            ctypes.windll.user32.keybd_event(0x44, 0, 0, 0)
            ctypes.windll.user32.keybd_event(0x44, 0, 2, 0)
            ctypes.windll.user32.keybd_event(0x5B, 0, 2, 0)
            return self._wrap(True, "Mostrando escritorio.")
        return self._wrap(True, "Atajo de escritorio enviado.")

    def take_screenshot(self) -> dict:
        out_path = self.data_dir / f"captura_{datetime.now().strftime('%Y%m%d_%H%M%S')}.png"
        try:
            from PIL import ImageGrab
            img = ImageGrab.grab()
            img.save(out_path)
            return self._wrap(True, f"Captura guardada en {out_path.name}")
        except Exception as exc:
            return self._wrap(False, f"No se pudo tomar captura: {exc}")

    def play_youtube(self, query: str) -> dict:
        q = urllib.parse.quote_plus(query.replace("youtube", "").replace("reproducir", "").strip() or "música")
        url = f"https://www.youtube.com/results?search_query={q}"
        webbrowser.open(url)
        return self._wrap(True, f"Buscando en YouTube: {url}")

    def search_web(self, query: str) -> dict:
        q = urllib.parse.quote_plus(query.replace("busca", "").replace("google", "").strip())
        url = f"https://www.google.com/search?q={q}"
        webbrowser.open(url)
        return self._wrap(True, f"Búsqueda abierta en Google: {url}")

    # ---------------- Classroom / Moodle EAD ----------------
    def get_academic_assignments(self) -> dict:
        items: list[dict] = []
        # 1. Moodle EAD
        token = os.getenv("SADDY_MOODLE_TOKEN", "").strip()
        if token:
            try:
                moodle = MoodleReadOnly(token=token)
                res = moodle.list_assignments()
                for c in res.get("courses", []):
                    cname = c.get("fullname", "Curso EAD")
                    for a in c.get("assignments", []):
                        due_ts = a.get("duedate") or 0
                        due_str = datetime.fromtimestamp(due_ts).strftime("%Y-%m-%d %H:%M") if due_ts else "Sin fecha"
                        items.append({"course": cname, "title": a.get("name", "Tarea"), "due": due_str})
            except Exception:
                pass
        # 2. Google Classroom si hay token local
        if self.classroom_service:
            try:
                cr = ClassroomReadOnly(self.classroom_service)
                for c in cr.list_courses()[:8]:
                    cname = c.get("name", "Classroom")
                    for cw in cr.list_coursework(c["id"])[:5]:
                        items.append({"course": cname, "title": cw.get("title", "Actividad"), "due": "Classroom"})
            except Exception:
                pass
        if not items:
            return self._wrap(
                False,
                "Configura SADDY_MOODLE_TOKEN en .env o coloca classroom_token.json para leer tus tareas reales.",
                {"items": []},
            )
        return self._wrap(True, f"Se encontraron {len(items)} tareas académicas.", {"items": items})

    def create_study_draft(self, course_name: str, title: str, description: str, notes: str, ai_body: str) -> dict:
        path = save_study_draft_markdown(self.generated_dir, course_name, title, description, notes, ai_body)
        return self._wrap(True, f"Guía de estudio guardada en {path.name}", {"path": str(path)})

    # ---------------- Generación de Código, Sub-IA y Entrenador ----------------
    def generate_sub_ia(self, name: str, purpose: str) -> dict:
        slug = "".join(c if c.isalnum() or c == "_" else "_" for c in name.lower()).strip("_") or "sub_ia"
        path = self.generated_dir / f"sub_ia_{slug}.py"
        code = f'''"""Sub-IA Especializada: {name} — Propósito: {purpose}"""
import os
from saddy_core.providers import NativeBrain, OllamaClient

class {slug.title().replace("_", "")}Agent:
    def __init__(self):
        self.name = {name!r}
        self.purpose = {purpose!r}
        self.ollama = OllamaClient() if os.getenv("OLLAMA_API_KEY") or os.getenv("OLLAMA_BASE_URL") else None
        self.native = NativeBrain()

    def run(self, task: str) -> str:
        if self.ollama:
            try:
                return self.ollama.chat([
                    {{"role": "system", "content": f"Eres {{self.name}}, especialista en {{self.purpose}}."}},
                    {{"role": "user", "content": task}},
                ])
            except Exception:
                pass
        return self.native.chat([{{"role": "user", "content": f"{{self.purpose}}: {{task}}"}}])

if __name__ == "__main__":
    agent = {slug.title().replace("_", "")}Agent()
    print(agent.run("Diagnóstico inicial"))
'''
        path.write_text(code, encoding="utf-8")
        return self._wrap(True, f"Sub-IA generada en generated_code/{path.name}", {"path": str(path)})

    def generate_autonomous_ia(self, ai_type: str) -> dict:
        slug = "".join(c if c.isalnum() or c == "_" else "_" for c in ai_type.lower()).strip("_") or "asistente"
        path = self.generated_dir / f"ia_autonoma_{slug}.py"
        code = f'''"""IA Autónoma ({ai_type}) generada por S.A.D.D.Y."""
import time
from saddy_core.monitor import evaluate_pc_health

def run_cycle():
    rep = evaluate_pc_health()
    print(f"[{ai_type}] CPU={{rep['snapshot']['cpu_percent']}}% RAM={{rep['snapshot']['ram_percent']}}% Fallas={{len(rep['faults'])}}")

if __name__ == "__main__":
    while True:
        run_cycle()
        time.sleep(15)
'''
        path.write_text(code, encoding="utf-8")
        return self._wrap(True, f"IA Autónoma generada en generated_code/{path.name}", {"path": str(path)})

    def generate_trainer_bundle(self) -> dict:
        self.knowledge.export_jsonl()
        trainer_path, modelfile_path = generate_unsloth_trainer_files(
            self.generated_dir, self.knowledge.dataset_path
        )
        return self._wrap(
            True,
            f"Entrenador Unsloth generado en generated_code/{trainer_path.name} + {modelfile_path.name} (Dataset: {self.knowledge.dataset_path.name}).",
            {"trainer": str(trainer_path), "dataset": str(self.knowledge.dataset_path)},
        )
