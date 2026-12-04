import datetime
import json
import os
import platform
import subprocess
import sys
import time
import urllib.parse
import webbrowser
from pathlib import Path

import psutil
from saddy_core.providers import GeminiClient, ProviderError

# Permitir que el intérprete del sistema encuentre paquetes instalados en el .venv local
_project_root = os.path.abspath(os.path.dirname(__file__))
_venv_site_packages = None
_venv_path = os.path.join(_project_root, '.venv')
if os.path.isdir(_venv_path):
    for root, dirs, _ in os.walk(_venv_path):
        if root.endswith(os.path.join('Lib', 'site-packages')) or root.endswith(os.path.join('lib', 'site-packages')):
            _venv_site_packages = root
            break
    if _venv_site_packages and _venv_site_packages not in sys.path:
        sys.path.insert(0, _venv_site_packages)

try:
    import pyautogui
    pyautogui.FAILSAFE = True
    HAS_PYAUTOGUI = True
except Exception:
    pyautogui = None
    HAS_PYAUTOGUI = False

try:
    import pywhatkit
    HAS_PYWHATKIT = True
except Exception:
    pywhatkit = None
    HAS_PYWHATKIT = False

try:
    import requests
    HAS_REQUESTS = True
except Exception:
    requests = None
    HAS_REQUESTS = False

try:
    import importlib
    credentials_module = importlib.import_module('google.oauth2.credentials')
    oauthlib_flow = importlib.import_module('google_auth_oauthlib.flow')
    transport_requests = importlib.import_module('google.auth.transport.requests')
    googleapiclient_discovery = importlib.import_module('googleapiclient.discovery')

    Credentials = credentials_module.Credentials
    InstalledAppFlow = oauthlib_flow.InstalledAppFlow
    GoogleRequest = transport_requests.Request
    build = googleapiclient_discovery.build
    HAS_GOOGLE_AUTH = True
except Exception:
    Credentials = None
    InstalledAppFlow = None
    GoogleRequest = None
    build = None
    HAS_GOOGLE_AUTH = False


class SystemTools:
    def __init__(self):
        project_root = os.path.abspath(os.path.dirname(__file__))
        home = os.path.expanduser('~')
        self.allowed_dirs = {
            os.path.abspath(project_root),
            os.path.abspath(os.path.join(home, 'Desktop')),
            os.path.abspath(os.path.join(home, 'Documents')),
            os.path.abspath(os.path.join(home, 'Downloads')),
        }
        self.config_path = os.path.join(project_root, 'saddy_system_config.json')
        self.classroom_api_key = None
        self.classroom_api_source = None
        self.env_classroom_api_key = os.environ.get('SADDY_CLASSROOM_API_KEY', '').strip() or None
        self.classroom_token_path = os.path.join(project_root, 'classroom_token.json')
        self.client_secrets_path = os.path.join(project_root, 'client_secret.json')
        self.classroom_client_id = os.environ.get('SADDY_CLASSROOM_CLIENT_ID', '').strip() or None
        self.classroom_client_secret = os.environ.get('SADDY_CLASSROOM_CLIENT_SECRET', '').strip() or None
        self.classroom_credentials = None
        self.classroom_oauth_client_source = None
        self.google_auth_import_error = None
        self.gemini_client = GeminiClient()
        self.python_executable = sys.executable
        self.venv_path = os.path.join(project_root, '.venv')
        self.venv_site_packages = self._find_venv_site_packages()
        self._load_config()
        self._load_classroom_credentials()

    def _load_config(self):
        try:
            if os.path.exists(self.config_path):
                with open(self.config_path, 'r', encoding='utf-8') as f:
                    data = json.load(f)
                self.classroom_api_key = data.get('classroom_api_key')
                if data.get('classroom_client_id'):
                    self.classroom_client_id = data.get('classroom_client_id')
                if data.get('classroom_client_secret'):
                    self.classroom_client_secret = data.get('classroom_client_secret')
                if data.get('classroom_client_id') or data.get('classroom_client_secret'):
                    self.classroom_oauth_client_source = 'config'
            if self.classroom_api_key:
                self.classroom_api_source = 'config'
            elif self.env_classroom_api_key:
                self.classroom_api_key = self.env_classroom_api_key
                self.classroom_api_source = 'env'
            if self.classroom_oauth_client_source is None and (self.classroom_client_id or self.classroom_client_secret):
                self.classroom_oauth_client_source = 'env'
        except Exception:
            self.classroom_api_key = None
            self.classroom_api_source = None

    def _find_venv_site_packages(self):
        if not os.path.isdir(self.venv_path):
            return None
        candidates = []
        for root, dirs, _ in os.walk(self.venv_path):
            if root.endswith(os.path.join('Lib', 'site-packages')) or root.endswith(os.path.join('lib', 'site-packages')):
                candidates.append(root)
        return candidates[0] if candidates else None

    def _save_config(self):
        try:
            data = {
                'classroom_api_key': self.classroom_api_key,
                'classroom_client_id': self.classroom_client_id,
                'classroom_client_secret': self.classroom_client_secret,
            }
            with open(self.config_path, 'w', encoding='utf-8') as f:
                json.dump(data, f, indent=2)
            return True
        except Exception:
            return False

    def _call_ai(self, prompt: str):
        try:
            response = self.gemini_client.chat(
                [
                    {'role': 'system', 'content': 'Eres un asistente experto en Python y sistemas. Generas o corriges código con precisión.'},
                    {'role': 'user', 'content': prompt},
                ],
                temperature=0.2,
            )
            return response['message']['content'], None
        except (ProviderError, ValueError) as exc:
            return None, str(exc)

    def generate_code(self, instruction: str, filename: str = None):
        prompt = (
            'Genera código Python completo basado en esta instrucción. ' 
            f'Instrucción: {instruction}. ' 
            'Devuelve solo el código válido, sin explicaciones adicionales.'
        )
        code, error = self._call_ai(prompt)
        if error:
            return self._wrap_response(False, f'Error AI: {error}', action='generate_code')
        if not code:
            return self._wrap_response(False, 'No se generó código.', action='generate_code')

        output_dir = os.path.join(os.path.abspath(os.path.dirname(__file__)), 'generated_code')
        os.makedirs(output_dir, exist_ok=True)
        filename = filename.strip() if filename and filename.strip() else 'generated_code.py'
        file_path = os.path.join(output_dir, filename)
        try:
            with open(file_path, 'w', encoding='utf-8') as f:
                f.write(code)
            return self._wrap_response(True, f'Código generado en {file_path}.', action='generate_code', data={'file_path': file_path, 'code': code})
        except Exception as exc:
            return self._wrap_response(False, f'No se pudo guardar el código: {exc}', action='generate_code')

    def fix_code(self, file_path: str, instructions: str = ''):
        path = self._normalize_path(file_path)
        if not os.path.isfile(path):
            return self._wrap_response(False, 'El archivo de código no existe.', action='fix_code')
        if not path.startswith(os.path.abspath(os.path.dirname(__file__))):
            return self._wrap_response(False, 'Solo se pueden corregir archivos dentro del proyecto.', action='fix_code')
        try:
            with open(path, 'r', encoding='utf-8', errors='ignore') as f:
                original_code = f.read()
        except Exception as exc:
            return self._wrap_response(False, f'No se pudo leer el archivo: {exc}', action='fix_code')

        prompt = (
            'Analiza este código Python y corrige errores, mejora la estructura y respeta la misma funcionalidad. ' 
            f'Instrucciones adicionales: {instructions}.\n\nCódigo:\n{original_code}'
        )
        fixed_code, error = self._call_ai(prompt)
        if error:
            return self._wrap_response(False, f'Error AI: {error}', action='fix_code')
        if not fixed_code:
            return self._wrap_response(False, 'No se generó código corregido.', action='fix_code')

        backup_path = f'{path}.bak'
        try:
            with open(backup_path, 'w', encoding='utf-8') as backup:
                backup.write(original_code)
            with open(path, 'w', encoding='utf-8') as f:
                f.write(fixed_code)
            return self._wrap_response(True, f'Código corregido y guardado. Backup en {backup_path}.', action='fix_code', data={'file_path': path, 'backup_path': backup_path, 'code': fixed_code})
        except Exception as exc:
            return self._wrap_response(False, f'No se pudo guardar el código corregido: {exc}', action='fix_code')

    def review_code(self, file_path: str):
        path = self._normalize_path(file_path)
        if not os.path.isfile(path):
            return self._wrap_response(False, 'El archivo no existe.', action='review_code')
        try:
            with open(path, 'r', encoding='utf-8', errors='ignore') as f:
                code = f.read()
        except Exception as exc:
            return self._wrap_response(False, f'No se pudo leer el archivo: {exc}', action='review_code')

        prompt = (
            'Revisa este código Python y sugiere mejoras breves para estructura, estilo o bugs. ' 
            'No modifiques el código, solo describe los cambios recomendados.\n\nCódigo:\n' + code
        )
        analysis, error = self._call_ai(prompt)
        if error:
            return self._wrap_response(False, f'Error AI: {error}', action='review_code')
        return self._wrap_response(True, 'Análisis de código generado.', action='review_code', data={'review': analysis})

    def _clean_generated_code(self, content: str) -> str:
        if not content:
            return content
        text = content.strip()
        if text.startswith('```') and text.endswith('```'):
            parts = text.split('```')
            if len(parts) >= 3:
                text = parts[1].strip()
        if text.lower().startswith('python\n'):
            text = text[len('python\n'):].strip()
        return text

    def get_project_overview(self):
        project_root = os.path.abspath(os.path.dirname(__file__))
        try:
            files = sorted(os.listdir(project_root))
            python_files = [f for f in files if f.lower().endswith('.py')]
            return 'Archivos de proyecto: ' + ', '.join(python_files[:15])
        except Exception:
            return 'No pude obtener el resumen del proyecto.'

    def generate_autonomous_code(self, context: str = None):
        prompt = (
            'Eres una IA desarrolladora autónoma dentro de un proyecto Python llamado SADDY. ' 
            'Sin pedir instrucciones adicionales, crea un módulo Python independiente que mejore la asistencia, '
            'la gestión de tareas, la interacción o la autogestión del sistema. Devuelve solo código Python válido, sin explicaciones, '
            'sin comentarios fuera de lugar y sin respuestas de texto adicionales. '
        )
        if context:
            prompt += f'\n\nContexto del proyecto: {context}'

        code, error = self._call_ai(prompt)
        if error:
            return self._wrap_response(False, f'Error AI: {error}', action='generate_autonomous_code')
        if not code:
            return self._wrap_response(False, 'No se generó código autónomo.', action='generate_autonomous_code')

        code = self._clean_generated_code(code)
        output_dir = os.path.join(os.path.abspath(os.path.dirname(__file__)), 'generated_code')
        os.makedirs(output_dir, exist_ok=True)
        filename = f'auto_saddy_{datetime.datetime.now().strftime("%Y%m%d_%H%M%S")}.py'
        file_path = os.path.join(output_dir, filename)
        try:
            with open(file_path, 'w', encoding='utf-8') as f:
                f.write(code)
            return self._wrap_response(True, f'Código autónomo generado en {file_path}.', action='generate_autonomous_code', data={'file_path': file_path, 'code': code})
        except Exception as exc:
            return self._wrap_response(False, f'No se pudo guardar el código autónomo: {exc}', action='generate_autonomous_code')

    # ============================================================
    # NUEVO: GENERACIÓN DE SUB-IA (Cerebro y memoria propios)
    # ============================================================
    
    def generar_sub_ia(self, nombre: str, proposito: str):
        """Genera y guarda una sub-IA para revisión manual; nunca la ejecuta."""
        nombre_clase = ''.join(c for c in nombre if c.isalnum() or c == '_')
        if not nombre_clase or not nombre_clase[0].isalpha():
            nombre_clase = 'SubIA_' + nombre_clase
        if not proposito.strip():
            return self._wrap_response(
                False,
                'El propósito de la sub-IA no puede estar vacío.',
                action='generar_sub_ia',
            )

        prompt = f"""Crea una clase Python llamada {nombre_clase} que sea una sub-IA completa con su propio cerebro y memoria.

PROPÓSITO: {proposito}

La clase DEBE tener:
1. __init__(self, nombre="Saddy") - inicializa estado, memoria interna (lista), conocimiento (dict)
2. pensar(self, entrada: str) -> str - procesa input usando su lógica interna y devuelve respuesta
3. aprender(self, dato: str) - guarda dato en self.memoria (lista) con timestamp
4. recordar(self, query: str) -> list - busca coincidencias en su memoria
5. estado(self) -> dict - devuelve estadísticas: total_memorias, nombre, etc.
6. Usar SOLO librerías estándar de Python
7. La lógica de 'pensar' debe ser específica al propósito: {proposito}

Responde SOLO con código Python válido. Sin explicaciones, sin markdown, sin ```
Empieza directamente con 'class {nombre_clase}:'"""

        try:
            codigo, error = self._call_ai(prompt)
            if error:
                return self._wrap_response(False, f'Error AI: {error}', action='generar_sub_ia')
            if not codigo:
                return self._wrap_response(
                    False,
                    'Gemini no generó código para la sub-IA.',
                    action='generar_sub_ia',
                )
            codigo = self._clean_generated_code(codigo)

            if 'class ' not in codigo or 'def __init__' not in codigo:
                return self._wrap_response(
                    False,
                    'No se generó código válido para la sub-IA.',
                    action='generar_sub_ia',
                )

            output_dir = os.path.join(os.path.abspath(os.path.dirname(__file__)), 'generated_code')
            os.makedirs(output_dir, exist_ok=True)
            filename = f'{nombre_clase}.py'
            file_path = os.path.join(output_dir, filename)

            with open(file_path, 'w', encoding='utf-8') as f:
                f.write(codigo)

            return self._wrap_response(
                True,
                f'Sub-IA "{nombre_clase}" guardada en {file_path}. Revísala antes de ejecutarla.',
                action='generar_sub_ia',
                data={'file_path': file_path, 'nombre': nombre_clase, 'cargado': False},
            )
        except Exception as exc:
            return self._wrap_response(False, f'Error generando sub-IA: {exc}', action='generar_sub_ia')

    def generar_codigo_ia_autonoma(self, tipo_ia: str = 'asistente'):
        """
        Saddy decide qué tipo de sub-IA crear y la genera.
        """
        ideas = {
            'asistente': 'un asistente especializado en productividad con agenda y recordatorios',
            'analista': 'un analista de datos con capacidad de encontrar patrones',
            'creativo': 'un generador de ideas creativas con memoria de conceptos',
            'tutor': 'un tutor educativo personalizado que adapta su enseñanza',
            'monitor': 'un monitor de hábitos del usuario con detección de patrones',
            'calculador': 'una calculadora inteligente con memoria de operaciones',
            'notas': 'un organizador inteligente de notas y conocimiento'
        }
        
        proposito = ideas.get(tipo_ia, 'una sub-IA útil con memoria y razonamiento')
        
        nombre_clase = f"SubIA_{tipo_ia.title()}_{datetime.datetime.now().strftime('%H%M%S')}"
        return self.generar_sub_ia(nombre_clase, proposito)

    def _detect_google_auth_packages(self):
        global Credentials, InstalledAppFlow, GoogleRequest, build, HAS_GOOGLE_AUTH
        if HAS_GOOGLE_AUTH:
            return True
        if self.venv_site_packages and self.venv_site_packages not in sys.path:
            sys.path.insert(0, self.venv_site_packages)
        try:
            import importlib
            credentials_module = importlib.import_module('google.oauth2.credentials')
            oauthlib_flow = importlib.import_module('google_auth_oauthlib.flow')
            transport_requests = importlib.import_module('google.auth.transport.requests')
            googleapiclient_discovery = importlib.import_module('googleapiclient.discovery')
            Credentials = credentials_module.Credentials
            InstalledAppFlow = oauthlib_flow.InstalledAppFlow
            GoogleRequest = transport_requests.Request
            build = googleapiclient_discovery.build
            HAS_GOOGLE_AUTH = True
            self.google_auth_import_error = None
            return True
        except Exception as exc:
            HAS_GOOGLE_AUTH = False
            self.google_auth_import_error = f'{type(exc).__name__}: {exc}'
            return False

    def _load_classroom_credentials(self):
        if not HAS_GOOGLE_AUTH:
            return
        if os.path.exists(self.classroom_token_path):
            try:
                with open(self.classroom_token_path, 'r', encoding='utf-8') as f:
                    data = json.load(f)
                self.classroom_credentials = Credentials.from_authorized_user_info(data, self._classroom_scopes())
            except Exception:
                self.classroom_credentials = None

    def _save_classroom_credentials(self):
        if not HAS_GOOGLE_AUTH or not self.classroom_credentials:
            return False
        try:
            with open(self.classroom_token_path, 'w', encoding='utf-8') as f:
                f.write(self.classroom_credentials.to_json())
            return True
        except Exception:
            return False

    def _classroom_scopes(self):
        return [
            'https://www.googleapis.com/auth/classroom.coursework.me',
            'https://www.googleapis.com/auth/classroom.coursework.students',
            'https://www.googleapis.com/auth/classroom.courses.readonly',
            'https://www.googleapis.com/auth/classroom.rosters.readonly',
            'https://www.googleapis.com/auth/classroom.student-submissions.me.readonly'
        ]

    def _get_client_config(self):
        if os.path.exists(self.client_secrets_path):
            return None
        if self.classroom_client_id and self.classroom_client_secret:
            return {
                'installed': {
                    'client_id': self.classroom_client_id,
                    'client_secret': self.classroom_client_secret,
                    'auth_uri': 'https://accounts.google.com/o/oauth2/auth',
                    'token_uri': 'https://oauth2.googleapis.com/token',
                    'redirect_uris': ['urn:ietf:wg:oauth:2.0:oob', 'http://localhost']
                }
            }
        return None

    def set_classroom_api_key(self, api_key: str):
        key = api_key.strip()
        if not key:
            return self._wrap_response(False, 'La clave de Classroom no puede estar vacía.', action='set_classroom_api_key')
        self.classroom_api_key = key
        self.classroom_api_source = 'config'
        if self._save_config():
            return self._wrap_response(True, 'Clave de Classroom configurada correctamente.', action='set_classroom_api_key')
        return self._wrap_response(False, 'No se pudo guardar la clave de Classroom.', action='set_classroom_api_key')

    def set_classroom_oauth_client(self, client_id: str, client_secret: str):
        cid = client_id.strip()
        csecret = client_secret.strip()
        if not cid or not csecret:
            missing = []
            if not cid:
                missing.append('client_id')
            if not csecret:
                missing.append('client_secret')
            return self._wrap_response(False, f'Faltan valores: {", ".join(missing)}.', action='set_classroom_oauth_client')
        self.classroom_client_id = cid
        self.classroom_client_secret = csecret
        self.classroom_oauth_client_source = 'config'
        if self._save_config():
            return self._wrap_response(True, 'Credenciales OAuth de Classroom guardadas correctamente.', action='set_classroom_oauth_client')
        return self._wrap_response(False, 'No se pudo guardar las credenciales OAuth.', action='set_classroom_oauth_client')

    def get_classroom_api_key(self):
        if not self.classroom_api_key:
            return self._wrap_response(False, 'Aún no tienes clave de Classroom configurada.', action='get_classroom_api_key')
        fuente = 'variable de entorno' if self.classroom_api_source == 'env' else 'configuración local'
        return self._wrap_response(
            True,
            f'Clave de Classroom configurada desde {fuente}.',
            action='get_classroom_api_key',
            data={'classroom_api_key': '*****', 'source': self.classroom_api_source}
        )

    def classroom_login(self):
        if not self._detect_google_auth_packages():
            msg = (
                f'No están instaladas las librerías de Google en este intérprete: {self.python_executable}. '
                'Instala google-auth-oauthlib y google-api-python-client allí.'
            )
            if self.google_auth_import_error:
                msg += f' ({self.google_auth_import_error})'
            return self._wrap_response(False, msg, action='classroom_login')

        if self.classroom_credentials and self.classroom_credentials.valid:
            return self._wrap_response(True, 'Ya has iniciado sesión en Classroom.', action='classroom_login')

        if self.classroom_credentials and self.classroom_credentials.expired and self.classroom_credentials.refresh_token:
            try:
                self.classroom_credentials.refresh(GoogleRequest())
                self._save_classroom_credentials()
                return self._wrap_response(True, 'Se actualizó la sesión de Classroom.', action='classroom_login')
            except Exception as exc:
                return self._wrap_response(False, f'Error actualizando credenciales: {exc}', action='classroom_login')

        client_config = self._get_client_config()
        try:
            if client_config is not None:
                flow = InstalledAppFlow.from_client_config(client_config, self._classroom_scopes())
            elif os.path.exists(self.client_secrets_path):
                flow = InstalledAppFlow.from_client_secrets_file(self.client_secrets_path, self._classroom_scopes())
            else:
                missing = []
                if not self.classroom_client_id:
                    missing.append('SADDY_CLASSROOM_CLIENT_ID')
                if not self.classroom_client_secret:
                    missing.append('SADDY_CLASSROOM_CLIENT_SECRET')
                if missing:
                    return self._wrap_response(
                        False,
                        'Faltan credenciales OAuth: ' + ', '.join(missing) + '. Define esas variables o usa un client_secret.json.',
                        action='classroom_login'
                    )
                return self._wrap_response(
                    False,
                    'No hay credenciales OAuth configuradas. Coloca un archivo client_secret.json o define SADDY_CLASSROOM_CLIENT_ID y SADDY_CLASSROOM_CLIENT_SECRET.',
                    action='classroom_login'
                )

            self.classroom_credentials = flow.run_local_server(port=0)
            self._save_classroom_credentials()
            return self._wrap_response(True, 'Inicio de sesión en Classroom completado. Ahora puedes ver tus tareas pendientes.', action='classroom_login')
        except Exception as exc:
            return self._wrap_response(False, f'Error en el flujo de login de Classroom: {exc}', action='classroom_login')

    def _get_classroom_service(self):
        if not HAS_GOOGLE_AUTH:
            return None, self._wrap_response(False, 'Faltan las librerías de Google.', action='get_classroom_service')
        if not self.classroom_credentials:
            return None, self._wrap_response(False, 'Debes iniciar sesión en Classroom primero.', action='get_classroom_service')
        try:
            if self.classroom_credentials.expired and self.classroom_credentials.refresh_token:
                self.classroom_credentials.refresh(GoogleRequest())
                self._save_classroom_credentials()
        except Exception:
            pass
        if not self.classroom_credentials.valid:
            return None, self._wrap_response(False, 'Las credenciales de Classroom no son válidas. Inicia sesión de nuevo.', action='get_classroom_service')
        try:
            service = build('classroom', 'v1', credentials=self.classroom_credentials, cache_discovery=False)
            return service, None
        except Exception as exc:
            return None, self._wrap_response(False, f'No se pudo crear el servicio de Classroom: {exc}', action='get_classroom_service')

    def get_classroom_tasks(self):
        if not self._detect_google_auth_packages():
            msg = (
                f'No están instaladas las librerías de Google en este intérprete: {self.python_executable}. '
                'Instala google-auth-oauthlib y google-api-python-client en ese entorno.'
            )
            if self.google_auth_import_error:
                msg += f' ({self.google_auth_import_error})'
            return self._wrap_response(False, msg, action='get_classroom_tasks')
        service, error = self._get_classroom_service()
        if error:
            return error

        try:
            courses_response = service.courses().list(pageSize=50).execute()
            courses = courses_response.get('courses', [])
            tareas = []
            for course in courses:
                course_id = course.get('id')
                course_name = course.get('name')
                coursework_response = service.courses().courseWork().list(courseId=course_id, pageSize=50).execute()
                coursework_list = coursework_response.get('courseWork', [])
                for work in coursework_list:
                    submissions_response = service.courses().courseWork().studentSubmissions().list(courseId=course_id, courseWorkId=work['id'], userId='me').execute()
                    submissions = submissions_response.get('studentSubmissions', [])
                    status = 'Pendiente'
                    if submissions:
                        submission = submissions[0]
                        state = submission.get('state', '').upper()
                        if state == 'TURNED_IN':
                            status = 'Entregado'
                        elif state == 'RETURNED':
                            status = 'Revisado'
                        elif state == 'RECLAIMED_BY_STUDENT':
                            status = 'Reclamado'
                        else:
                            status = state.title()
                    due_date = work.get('dueDate')
                    due_time = work.get('dueTime')
                    due_text = 'Sin fecha límite'
                    if due_date:
                        day = due_date.get('day', 0)
                        month = due_date.get('month', 0)
                        year = due_date.get('year', 0)
                        due_text = f'{year}-{month:02d}-{day:02d}'
                    tareas.append({
                        'title': work.get('title', 'Sin título'),
                        'due_date': due_text,
                        'status': status,
                        'course': course_name
                    })
            if not tareas:
                return self._wrap_response(True, 'No se encontraron tareas pendientes en Classroom.', action='get_classroom_tasks', data={'tasks': []})
            return self._wrap_response(True, 'Mostrando tareas pendientes reales de Classroom.', action='get_classroom_tasks', data={'tasks': tareas})
        except Exception as exc:
            return self._wrap_response(False, f'Error al obtener tareas de Classroom: {exc}', action='get_classroom_tasks')

    def _wrap_response(self, success: bool, message: str, action: str = None, data=None):
        return {
            'success': success,
            'message': message,
            'action': action,
            'data': data,
        }

    def _normalize_path(self, path: str) -> str:
        path = os.path.expanduser(path)
        return os.path.abspath(path)

    def _is_allowed_path(self, path: str) -> bool:
        path = self._normalize_path(path)
        return any(path.startswith(allowed) for allowed in self.allowed_dirs)

    def list_files(self, folder: str = None):
        folder = folder or os.getcwd()
        path = self._normalize_path(folder)
        if not self._is_allowed_path(path):
            return self._wrap_response(False, 'Ruta no permitida.', action='list_files')
        if not os.path.isdir(path):
            return self._wrap_response(False, 'La carpeta no existe.', action='list_files')

        entries = []
        for root, dirs, files in os.walk(path):
            for name in dirs + files:
                entries.append(os.path.relpath(os.path.join(root, name), path))
            break
        return self._wrap_response(True, f'Listando archivos en {path}.', action='list_files', data={'path': path, 'entries': entries})

    def read_text_file(self, filepath: str, max_chars: int = 5000):
        path = self._normalize_path(filepath)
        if not self._is_allowed_path(path):
            return self._wrap_response(False, 'Ruta no permitida.', action='read_text_file')
        if not os.path.isfile(path):
            return self._wrap_response(False, 'El archivo no existe.', action='read_text_file')

        allowed_ext = {'.txt', '.md', '.log', '.json', '.csv', '.py'}
        ext = os.path.splitext(path)[1].lower()
        if ext not in allowed_ext:
            return self._wrap_response(False, f'Extensión no segura: {ext}', action='read_text_file')

        try:
            with open(path, 'r', encoding='utf-8', errors='ignore') as f:
                content = f.read(max_chars)
            preview = content if len(content) <= max_chars else content[:max_chars] + '\n...'
            return self._wrap_response(True, f'Lectura exitosa de {os.path.basename(path)}.', action='read_text_file', data={'path': path, 'content': preview})
        except Exception as exc:
            return self._wrap_response(False, f'Error al leer el archivo: {exc}', action='read_text_file')

    def get_time(self):
        return self._wrap_response(True, datetime.datetime.now().strftime('%I:%M %p'), action='get_time')

    def get_date(self):
        return self._wrap_response(True, datetime.datetime.now().strftime('%A, %d de %B de %Y'), action='get_date')

    def get_hardware_status(self):
        try:
            cpu = psutil.cpu_percent(interval=1)
            ram = psutil.virtual_memory()
            disk = psutil.disk_usage('C:\\' if platform.system() == 'Windows' else '/')
            data = {
                'cpu_percent': cpu,
                'ram_percent': ram.percent,
                'ram_available_gb': round(ram.available / (1024 ** 3), 2),
                'disk_free_gb': round(disk.free / (1024 ** 3), 2),
            }
            message = (
                f'Uso de CPU: {cpu}%. Memoria RAM: {ram.percent}%. ' 
                f'Espacio libre en disco: {data["disk_free_gb"]} GB.'
            )
            return self._wrap_response(True, message, action='get_hardware_status', data=data)
        except Exception as exc:
            return self._wrap_response(False, f'Error al obtener estado de hardware: {exc}', action='get_hardware_status')

    def get_weather(self, city: str = 'auto'):
        if not HAS_REQUESTS:
            return self._wrap_response(False, 'La librería requests no está disponible.', action='get_weather')
        try:
            if city == 'auto':
                ip_res = requests.get('https://ipapi.co/json/', timeout=5).json()
                city = ip_res.get('city', 'Mexico')
            url = f'https://wttr.in/{urllib.parse.quote(city)}?format=%C+%t'
            res = requests.get(url, timeout=5)
            if res.status_code == 200:
                return self._wrap_response(True, f'El clima actual en {city} es {res.text.strip()}.', action='get_weather')
            return self._wrap_response(False, 'No pude obtener la información del clima.', action='get_weather')
        except Exception as exc:
            return self._wrap_response(False, f'Error al consultar el clima: {exc}', action='get_weather')

    def open_app(self, app_name: str):
        app_name = app_name.lower().strip()
        fast_apps = {
            'calculadora': 'calc.exe',
            'bloc de notas': 'notepad.exe',
            'cmd': 'cmd.exe',
            'terminal': 'wt.exe',
            'powershell': 'powershell.exe',
            'explorador': 'explorer.exe',
            'paint': 'mspaint.exe',
            'administrador de tareas': 'taskmgr.exe',
            'configuración': 'start ms-settings:',
            'chrome': 'chrome.exe',
            'edge': 'msedge.exe',
            'spotify': 'spotify.exe',
        }
        try:
            if app_name in fast_apps:
                subprocess.Popen(fast_apps[app_name], shell=True)
                return self._wrap_response(True, f'Abriendo {app_name}.', action='open_app', data={'app_name': app_name})

            subprocess.Popen(f'start {app_name}', shell=True)
            return self._wrap_response(True, f'Intentando abrir {app_name}.', action='open_app', data={'app_name': app_name})
        except Exception as exc:
            return self._wrap_response(False, f'Error al abrir {app_name}: {exc}', action='open_app')

    def close_app(self, app_name: str):
        app_name = app_name.lower().strip()
        closed = False
        for proc in psutil.process_iter(['pid', 'name']):
            try:
                if app_name in proc.info['name'].lower():
                    proc.kill()
                    closed = True
            except (psutil.NoSuchProcess, psutil.AccessDenied):
                pass
        if closed:
            return self._wrap_response(True, f'Aplicación {app_name} cerrada.', action='close_app', data={'app_name': app_name})
        return self._wrap_response(False, f'No encontré {app_name} en ejecución.', action='close_app')

    def search_web(self, query: str):
        url = f'https://www.google.com/search?q={urllib.parse.quote(query)}'
        webbrowser.open(url)
        return self._wrap_response(True, f'Buscando {query} en Google.', action='search_web', data={'query': query})

    def _activate_browser_window(self) -> bool:
        if platform.system() != 'Windows':
            return False
        browser_hints = ['chrome', 'edge', 'firefox', 'brave', 'opera']
        for hint in browser_hints:
            try:
                command = (
                    "$wshell = New-Object -ComObject Wscript.Shell; "
                    f"$wshell.AppActivate('{hint}')"
                )
                subprocess.run([
                    'powershell', '-NoProfile', '-Command', command
                ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                return True
            except Exception:
                continue
        return False

    def play_youtube(self, search_term: str):
        if not search_term.strip():
            return self._wrap_response(False, 'Dime qué deseas reproducir.', action='play_youtube')

        term = search_term.strip()
        try:
            if HAS_PYWHATKIT:
                pywhatkit.playonyt(term)
                return self._wrap_response(True, f'Reproduciendo {term} en YouTube.', action='play_youtube', data={'search_term': term})

            if 'youtube.com' in term or 'youtu.be' in term:
                url = term
            else:
                url = f'https://www.youtube.com/results?search_query={urllib.parse.quote(term)}'

            if HAS_PYAUTOGUI and self._activate_browser_window():
                time.sleep(0.4)
                try:
                    pyautogui.hotkey('ctrl', 'l')
                    time.sleep(0.15)
                    pyautogui.write(url)
                    pyautogui.press('enter')
                    return self._wrap_response(True, f'Reproduciendo {term} en YouTube en la misma pestaña.', action='play_youtube', data={'search_term': term})
                except Exception:
                    pass

            webbrowser.open(url, new=2, autoraise=True)
            return self._wrap_response(True, f'Reproduciendo {term} en YouTube.', action='play_youtube', data={'search_term': term})
        except Exception as exc:
            return self._wrap_response(False, f'Error al reproducir en YouTube: {exc}', action='play_youtube')

    def play_pause_media(self):
        if not HAS_PYAUTOGUI:
            return self._wrap_response(False, 'pyautogui no está disponible en este sistema.', action='play_pause_media')
        try:
            pyautogui.press('playpause')
            return self._wrap_response(True, 'Reproducción pausada o reanudada.', action='play_pause_media')
        except Exception as exc:
            return self._wrap_response(False, f'Error controlando reproducción: {exc}', action='play_pause_media')

    def next_track(self):
        if not HAS_PYAUTOGUI:
            return self._wrap_response(False, 'pyautogui no está disponible en este sistema.', action='next_track')
        try:
            pyautogui.press('nexttrack')
            return self._wrap_response(True, 'Siguiente pista o video.', action='next_track')
        except Exception as exc:
            return self._wrap_response(False, f'Error al cambiar la pista: {exc}', action='next_track')

    def prev_track(self):
        if not HAS_PYAUTOGUI:
            return self._wrap_response(False, 'pyautogui no está disponible en este sistema.', action='prev_track')
        try:
            pyautogui.press('prevtrack')
            return self._wrap_response(True, 'Pista anterior.', action='prev_track')
        except Exception as exc:
            return self._wrap_response(False, f'Error al retroceder la pista: {exc}', action='prev_track')

    def volume_up(self, steps: int = 2):
        if not HAS_PYAUTOGUI:
            return self._wrap_response(False, 'pyautogui no está disponible en este sistema.', action='volume_up')
        try:
            for _ in range(steps):
                pyautogui.press('volumeup')
                time.sleep(0.05)
            return self._wrap_response(True, 'Volumen subido.', action='volume_up')
        except Exception as exc:
            return self._wrap_response(False, f'Error subiendo volumen: {exc}', action='volume_up')

    def volume_down(self, steps: int = 2):
        if not HAS_PYAUTOGUI:
            return self._wrap_response(False, 'pyautogui no está disponible en este sistema.', action='volume_down')
        try:
            for _ in range(steps):
                pyautogui.press('volumedown')
                time.sleep(0.05)
            return self._wrap_response(True, 'Volumen bajado.', action='volume_down')
        except Exception as exc:
            return self._wrap_response(False, f'Error bajando volumen: {exc}', action='volume_down')

    def volume_mute(self):
        if not HAS_PYAUTOGUI:
            return self._wrap_response(False, 'pyautogui no está disponible en este sistema.', action='volume_mute')
        try:
            pyautogui.press('volumemute')
            return self._wrap_response(True, 'Audio silenciado o reactivado.', action='volume_mute')
        except Exception as exc:
            return self._wrap_response(False, f'Error cambiando estado de audio: {exc}', action='volume_mute')

    def open_classroom(self):
        mensaje = 'Abriendo Google Classroom.'
        if self.classroom_api_key:
            origen = 'entorno' if self.classroom_api_source == 'env' else 'configuración local'
            mensaje = f'Abriendo Google Classroom con clave configurada desde {origen}.'
        webbrowser.open('https://classroom.google.com/')
        return self._wrap_response(True, mensaje, action='open_classroom', data={'has_api_key': bool(self.classroom_api_key), 'source': self.classroom_api_source})

    def open_whatsapp_web(self):
        webbrowser.open('https://web.whatsapp.com/')
        return self._wrap_response(True, 'Abriendo WhatsApp Web.', action='open_whatsapp_web')

    def open_mail(self):
        webbrowser.open('https://mail.google.com/')
        return self._wrap_response(True, 'Abriendo correo electrónico.', action='open_mail')

    def open_camera_privacy_settings(self):
        if platform.system() != 'Windows':
            return self._wrap_response(False, 'La configuración de privacidad de la cámara solo está disponible en Windows.', action='open_camera_privacy_settings')
        try:
            subprocess.Popen('start ms-settings:privacy-webcam', shell=True)
            return self._wrap_response(True, 'Abriendo configuración de privacidad de la cámara.', action='open_camera_privacy_settings')
        except Exception as exc:
            return self._wrap_response(False, f'No se pudo abrir la configuración de cámara: {exc}', action='open_camera_privacy_settings')

    def show_desktop(self):
        if not HAS_PYAUTOGUI:
            return self._wrap_response(False, 'pyautogui no está disponible en este sistema.', action='show_desktop')
        pyautogui.hotkey('win', 'd')
        return self._wrap_response(True, 'Mostrando el escritorio.', action='show_desktop')

    def take_screenshot(self):
        if not HAS_PYAUTOGUI:
            return self._wrap_response(False, 'pyautogui no está disponible en este sistema.', action='take_screenshot')
        try:
            pictures_dir = os.path.join(os.path.expanduser('~'), 'Pictures')
            os.makedirs(pictures_dir, exist_ok=True)
            timestamp = datetime.datetime.now().strftime('%Y%m%d_%H%M%S')
            filepath = os.path.join(pictures_dir, f'captura_{timestamp}.png')
            screenshot = pyautogui.screenshot()
            screenshot.save(filepath)
            return self._wrap_response(True, f'Captura de pantalla guardada en: {filepath}', action='take_screenshot', data={'filepath': filepath})
        except Exception as exc:
            return self._wrap_response(False, f'Error al tomar la captura: {exc}', action='take_screenshot')

    def lock_pc(self):
        try:
            if platform.system() == 'Windows':
                os.system('Rundll32.exe user32.dll,LockWorkStation')
                return self._wrap_response(True, 'Bloqueando la pantalla.', action='lock_pc')
            return self._wrap_response(False, 'Bloqueo de PC solo disponible en Windows.', action='lock_pc')
        except Exception as exc:
            return self._wrap_response(False, f'No se pudo bloquear el equipo: {exc}', action='lock_pc')

    def empty_recycle_bin(self):
        try:
            subprocess.run(['powershell', '-Command', 'Clear-RecycleBin -Force'], check=True)
            return self._wrap_response(True, 'Papelera de reciclaje vaciada.', action='empty_recycle_bin')
        except Exception as exc:
            return self._wrap_response(False, f'No se pudo vaciar la papelera: {exc}', action='empty_recycle_bin')

    def list_processes(self, limit: int = 20):
        try:
            processes = []
            for proc in psutil.process_iter(['pid', 'name', 'cpu_percent', 'memory_percent']):
                processes.append({
                    'pid': proc.pid,
                    'name': proc.info.get('name', ''),
                    'cpu': proc.info.get('cpu_percent', 0.0),
                    'memory': round(proc.info.get('memory_percent', 0.0), 2),
                })
            processes = sorted(processes, key=lambda item: item['cpu'], reverse=True)[:limit]
            return self._wrap_response(True, 'Procesos listados.', action='list_processes', data=processes)
        except Exception as exc:
            return self._wrap_response(False, f'Error al listar procesos: {exc}', action='list_processes')

    def kill_process(self, pid: int):
        try:
            proc = psutil.Process(pid)
            proc.kill()
            return self._wrap_response(True, f'Proceso {pid} terminado.', action='kill_process', data={'pid': pid})
        except Exception as exc:
            return self._wrap_response(False, f'No se pudo terminar el proceso {pid}: {exc}', action='kill_process')

    def run_script(self, code: str, filename: str = 'temp_auto_script.py', allow_execution: bool = False):
        if not allow_execution:
            return self._wrap_response(False, 'Ejecución de código deshabilitada por seguridad.', action='run_script')
        try:
            safe_dir = os.path.join(os.getcwd(), 'temp_scripts')
            os.makedirs(safe_dir, exist_ok=True)
            script_path = os.path.join(safe_dir, filename)
            with open(script_path, 'w', encoding='utf-8') as f:
                f.write(code)
            result = subprocess.run([sys.executable, script_path], capture_output=True, text=True, timeout=20)
            if result.returncode == 0:
                return self._wrap_response(True, f'Tarea ejecutada con éxito. {result.stdout.strip()}', action='run_script', data={'stdout': result.stdout.strip()})
            return self._wrap_response(False, f'Error al ejecutar la tarea: {result.stderr.strip()}', action='run_script', data={'stderr': result.stderr.strip()})
        except Exception as exc:
            return self._wrap_response(False, f'Error en la ejecución del código: {exc}', action='run_script')
