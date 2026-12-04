"""Integración académica de solo lectura: Google Classroom y Moodle EAD."""

import json
import os
from datetime import datetime
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen


class AcademicIntegrationError(RuntimeError):
    pass


class ClassroomReadOnly:
    def __init__(self, service):
        self.service = service

    def list_courses(self):
        result = self.service.courses().list(pageSize=100).execute()
        return result.get("courses", [])

    def list_coursework(self, course_id):
        if not course_id or len(str(course_id)) > 200:
            raise ValueError("Identificador de curso inválido.")
        result = (
            self.service.courses()
            .courseWork()
            .list(courseId=str(course_id), pageSize=100)
            .execute()
        )
        return result.get("courseWork", [])


class MoodleReadOnly:
    HOST = "ead.carrillopuerto.tecnm.mx"
    READ_FUNCTIONS = frozenset(
        {"core_course_get_courses", "mod_assign_get_assignments"}
    )

    def __init__(self, base_url=None, token=None, timeout=20):
        raw_url = base_url or f"https://{self.HOST}"
        parsed = urlsplit(raw_url)
        if parsed.scheme != "https" or parsed.hostname != self.HOST:
            raise ValueError(f"Moodle debe usar HTTPS en {self.HOST}.")
        tok = (token or os.getenv("SADDY_MOODLE_TOKEN", "")).strip()
        if not tok or len(tok) > 500:
            raise ValueError("Configura SADDY_MOODLE_TOKEN en tu archivo .env.")
        self.endpoint = f"https://{self.HOST}/webservice/rest/server.php"
        self.token = tok
        self.timeout = timeout

    def _call_readonly(self, function, **params):
        if function not in self.READ_FUNCTIONS:
            raise PermissionError("Función de Moodle no permitida.")
        form = {
            "wstoken": self.token,
            "wsfunction": function,
            "moodlewsrestformat": "json",
            **params,
        }
        req = Request(
            self.endpoint,
            data=urlencode(form).encode("utf-8"),
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            method="POST",
        )
        try:
            with urlopen(req, timeout=self.timeout) as resp:
                data = json.loads(resp.read().decode("utf-8"))
        except HTTPError as exc:
            raise AcademicIntegrationError(f"Moodle respondió HTTP {exc.code}.") from exc
        except (URLError, TimeoutError) as exc:
            raise AcademicIntegrationError("No se pudo conectar con Moodle.") from exc
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise AcademicIntegrationError("Moodle devolvió una respuesta inválida.") from exc
        if isinstance(data, dict) and data.get("exception"):
            raise AcademicIntegrationError("Moodle rechazó la consulta; revisa permisos.")
        return data

    def list_courses(self):
        return self._call_readonly("core_course_get_courses")

    def list_assignments(self, course_id=None):
        params = {}
        if course_id is not None:
            if not str(course_id).isdigit() or len(str(course_id)) > 20:
                raise ValueError("Identificador de curso inválido.")
            params["courseids[0]"] = str(course_id)
        return self._call_readonly("mod_assign_get_assignments", **params)


def save_study_draft_markdown(
    output_dir: Path, course_name: str, title: str, description: str, notes: str, ai_body: str
) -> Path:
    output_dir.mkdir(parents=True, exist_ok=True)
    slug = "".join(c if c.isalnum() or c in ("-", "_") else "_" for c in title)[:48].strip("_") or "tarea"
    filename = f"{datetime.now().strftime('%Y-%m-%d')}_{slug}.md"
    disclaimer = (
        "> ⚠️ Borrador generado para ayudarte a estudiar. "
        "Revísalo, corrígelo y escríbelo con tus propias palabras antes de entregarlo.\n\n"
    )
    md = f"# {title}\n\nCurso: {course_name or 'General'}\n\n{disclaimer}{ai_body}\n"
    target = output_dir / filename
    target.write_text(md, encoding="utf-8")
    return target
