"""Proveedores de IA de S.A.D.D.Y.: Cerebro Nativo (sin API), Ollama Local/Cloud, Groq, OpenRouter y Gemini."""

import json
import os
import unicodedata
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


class ProviderError(RuntimeError):
    pass


def _post_json(url: str, headers: dict, payload: dict, timeout: int = 45) -> dict:
    body = json.dumps(payload).encode("utf-8")
    request = Request(url, data=body, headers=headers, method="POST")
    try:
        with urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except HTTPError as exc:
        detail = ""
        try:
            detail = exc.read().decode("utf-8", errors="ignore")[:180]
        except Exception:
            pass
        raise ProviderError(f"HTTP {exc.code}: {detail or 'Error del proveedor'}") from exc
    except (URLError, TimeoutError) as exc:
        detail = exc.reason if isinstance(exc, URLError) else exc
        raise ProviderError(f"No se pudo conectar con el proveedor: {detail}") from exc
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ProviderError("El proveedor devolvió una respuesta inválida.") from exc


def _tokenize_es(text: str) -> list[str]:
    norm = unicodedata.normalize("NFD", (text or "").lower())
    clean = "".join(ch if ch.isalnum() or ch.isspace() else " " for ch in norm if unicodedata.category(ch) != "Mn")
    return [w for w in clean.split() if len(w) > 2]


class NativeBrain:
    """Cerebro local 100% sin API keys externas: busca en tu dataset + notas + agenda."""

    def chat(self, messages: list[dict], knowledge=None, system_tools=None, romantic: bool = False) -> str:
        user_msg = ""
        for m in reversed(messages):
            if m.get("role") == "user":
                user_msg = str(m.get("content", "")).strip()
                break
        trat = "amor" if romantic else "jefe"
        lower = user_msg.lower()

        if any(k in lower for k in ["hola", "buenos dias", "buenos días", "buenas tardes", "buenas noches"]):
            return (
                f"¡Hola, {trat}! Qué gusto escucharte. Estoy lista para ayudarte y cuidar tu computadora."
                if romantic
                else f"Hola, {trat}. Sistemas activos al 100% en tu computadora. ¿Qué hacemos?"
            )

        # Buscar coincidencia en dataset de auto-entrenamiento y notas locales
        q_tokens = set(_tokenize_es(user_msg))
        if knowledge and q_tokens:
            best_score = 0.0
            best_reply = ""
            for ex in knowledge.list_training_examples(limit=250):
                t = set(_tokenize_es(ex["user_prompt"]))
                if not t:
                    continue
                overlap = len(q_tokens & t)
                score = overlap / max(1, len(q_tokens | t))
                if score > best_score:
                    best_score = score
                    best_reply = ex["assistant_reply"]
            if best_score >= 0.32 and best_reply:
                return best_reply

            for note in knowledge.list_notes(limit=100):
                t = set(_tokenize_es(f"{note['topic']} {note['content']}"))
                overlap = len(q_tokens & t)
                if overlap >= 2:
                    return f"Según tus notas sobre {note['topic']}, {trat}: {note['content']}"

        if "agenda" in lower or "pendiente" in lower or "tarea" in lower:
            if system_tools:
                items = system_tools.agenda
                if items:
                    resumen = "; ".join(f"{a['task']} ({a['date']})" for a in items[:4])
                    return f"Tienes {len(items)} pendiente(s) en tu agenda, {trat}: {resumen}."
                return f"No tienes pendientes guardados en tu agenda por ahora, {trat}."

        return (
            f"Te escucho con cariño, {trat}. Recibí: «{user_msg}». "
            "Si quieres enseñarme una respuesta exacta para esta pregunta, agrégala en Entrenar IA o activa Ollama."
            if romantic
            else f"Entendido, {trat}. Recibí: «{user_msg}». "
            "Puedes darme órdenes directas para tu computadora (abrir apps, optimizar, supervisar fallas, agenda, alarmas) o enseñarme respuestas nuevas en Entrenar IA."
        )


class OllamaClient:
    """Conecta con Ollama Local (http://127.0.0.1:11434) o Ollama Cloud (https://ollama.com/v1)."""

    def __init__(self, base_url=None, model=None, api_key=None, timeout=60):
        self.api_key = (api_key or os.getenv("OLLAMA_API_KEY", "")).strip()
        if self.api_key and not (base_url or os.getenv("OLLAMA_BASE_URL")):
            self.base_url = "https://ollama.com/v1"
            self.model = (model or os.getenv("OLLAMA_MODEL") or "gemma4:31b").strip()
        else:
            raw_base = (base_url or os.getenv("OLLAMA_BASE_URL") or "http://127.0.0.1:11434").strip().rstrip("/")
            self.base_url = raw_base if raw_base.endswith("/v1") else f"{raw_base}/v1"
            self.model = (model or os.getenv("OLLAMA_MODEL") or "saddy-ia-propia").strip()
        self.timeout = timeout

    def chat(self, messages: list[dict], temperature: float = 0.7) -> str:
        headers = {"Content-Type": "application/json", "User-Agent": "saddy-desktop"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        result = _post_json(
            f"{self.base_url}/chat/completions",
            headers,
            {"model": self.model, "messages": messages, "temperature": temperature},
            self.timeout,
        )
        try:
            return result["choices"][0]["message"]["content"].strip()
        except (KeyError, IndexError, TypeError) as exc:
            raise ProviderError("Ollama no devolvió texto.") from exc


class OpenAICompatClient:
    """Cliente compatible con Groq (Llama 3.3 70B gratis) y OpenRouter (:free)."""

    def __init__(self, endpoint: str, api_key: str, model: str, timeout: int = 45):
        self.endpoint = endpoint
        self.api_key = (api_key or "").strip()
        self.model = model
        self.timeout = timeout

    def chat(self, messages: list[dict], temperature: float = 0.7) -> str:
        if not self.api_key:
            raise ProviderError("Falta configurar la API key de este proveedor en .env.")
        result = _post_json(
            self.endpoint,
            {"Content-Type": "application/json", "Authorization": f"Bearer {self.api_key}"},
            {"model": self.model, "messages": messages, "temperature": temperature, "max_tokens": 1600},
            self.timeout,
        )
        try:
            return result["choices"][0]["message"]["content"].strip()
        except (KeyError, IndexError, TypeError) as exc:
            raise ProviderError("El proveedor no devolvió texto.") from exc


class GeminiClient:
    ENDPOINT = (
        "https://generativelanguage.googleapis.com/v1beta/models/"
        "gemini-flash-latest:generateContent"
    )

    def __init__(self, api_key=None, timeout=40):
        self.api_key = (api_key or os.getenv("GEMINI_API_KEY", "")).strip()
        self.timeout = timeout

    def chat(self, messages, temperature=0.7):
        if not self.api_key:
            raise ProviderError("Configura GEMINI_API_KEY en tu archivo .env.")
        contents = []
        system_parts = []
        for message in messages:
            role = message.get("role")
            text = str(message.get("content", "")).strip()
            if not text:
                continue
            if role == "system":
                system_parts.append(text)
            else:
                contents.append(
                    {"role": "model" if role == "assistant" else "user", "parts": [{"text": text}]}
                )
        payload = {"contents": contents, "generationConfig": {"temperature": temperature}}
        if system_parts:
            payload["systemInstruction"] = {"parts": [{"text": "\n\n".join(system_parts)}]}
        result = _post_json(
            self.ENDPOINT,
            {"Content-Type": "application/json", "X-goog-api-key": self.api_key},
            payload,
            self.timeout,
        )
        try:
            parts = result["candidates"][0]["content"]["parts"]
            text = "".join(part["text"] for part in parts if "text" in part).strip()
            if not text:
                raise ProviderError("Gemini no devolvió texto.")
            return {"message": {"content": text}}
        except (KeyError, IndexError, TypeError) as exc:
            raise ProviderError("Gemini no devolvió texto.") from exc

    def generate(self, prompt, temperature=0.7):
        return self.chat([{"role": "user", "content": prompt}], temperature)["message"]["content"]


class OpenAIClient(OpenAICompatClient):
    def __init__(self, api_key=None, model=None, timeout=40):
        super().__init__(
            "https://api.openai.com/v1/chat/completions",
            api_key or os.getenv("OPENAI_API_KEY", ""),
            model or os.getenv("SADDY_OPENAI_MODEL", "gpt-4o-mini"),
            timeout,
        )

    def generate(self, prompt: str) -> str:
        return self.chat([{"role": "user", "content": prompt}])
