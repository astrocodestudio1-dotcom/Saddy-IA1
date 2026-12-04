import json
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen


class AcademicIntegrationError(RuntimeError):
    pass


class ClassroomReadOnly:
    """Adaptador de consultas Classroom usando un servicio OAuth ya autorizado."""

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
    """Consulta funciones REST de Moodle expresamente permitidas, sin entregas."""

    HOST = "ead.carrillopuerto.tecnm.mx"
    READ_FUNCTIONS = frozenset(
        {"core_course_get_courses", "mod_assign_get_assignments"}
    )

    def __init__(self, base_url, token, timeout=20):
        parsed = urlsplit(base_url)
        if parsed.scheme != "https" or parsed.hostname != self.HOST:
            raise ValueError(f"Moodle debe usar HTTPS en {self.HOST}.")
        if not token or len(token) > 500:
            raise ValueError("Token de Moodle ausente o inválido.")
        self.endpoint = f"https://{self.HOST}/webservice/rest/server.php"
        self.token = token
        self.timeout = timeout

    def _call_readonly(self, function, **params):
        if function not in self.READ_FUNCTIONS:
            raise PermissionError("La función de Moodle no está permitida.")
        form = {
            "wstoken": self.token,
            "wsfunction": function,
            "moodlewsrestformat": "json",
            **params,
        }
        request = Request(
            self.endpoint,
            data=urlencode(form).encode("utf-8"),
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            method="POST",
        )
        try:
            with urlopen(request, timeout=self.timeout) as response:
                data = json.loads(response.read().decode("utf-8"))
        except HTTPError as exc:
            raise AcademicIntegrationError(f"Moodle respondió con HTTP {exc.code}.") from exc
        except (URLError, TimeoutError) as exc:
            raise AcademicIntegrationError("No se pudo conectar con Moodle.") from exc
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise AcademicIntegrationError("Moodle devolvió una respuesta inválida.") from exc
        if isinstance(data, dict) and data.get("exception"):
            raise AcademicIntegrationError("Moodle rechazó la consulta; revisa sus permisos.")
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
