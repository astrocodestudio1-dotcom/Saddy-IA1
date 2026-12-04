import json
import os
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


class ProviderError(RuntimeError):
    pass


def _post_json(url, headers, payload, timeout=30):
    body = json.dumps(payload).encode("utf-8")
    request = Request(url, data=body, headers=headers, method="POST")
    try:
        with urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except HTTPError as exc:
        raise ProviderError(f"El proveedor respondió con HTTP {exc.code}.") from exc
    except (URLError, TimeoutError) as exc:
        detail = exc.reason if isinstance(exc, URLError) else exc
        raise ProviderError(f"No se pudo conectar con el proveedor: {detail}") from exc
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ProviderError("El proveedor devolvió una respuesta inválida.") from exc


class GeminiClient:
    ENDPOINT = (
        "https://generativelanguage.googleapis.com/v1beta/models/"
        "gemini-flash-latest:generateContent"
    )

    def __init__(self, api_key=None, timeout=30):
        self.api_key = api_key or os.getenv("GEMINI_API_KEY")
        self.timeout = timeout

    def chat(self, messages, temperature=0.7):
        if not self.api_key:
            raise ProviderError("Configura GEMINI_API_KEY en el entorno.")
        if not isinstance(messages, list) or not messages:
            raise ValueError("El historial de conversación está vacío o no es válido.")

        contents = []
        system_parts = []
        total_chars = 0
        for message in messages:
            if not isinstance(message, dict):
                raise ValueError("El historial contiene un mensaje inválido.")
            role = message.get("role")
            text = message.get("content")
            if role not in {"system", "user", "assistant", "model"}:
                raise ValueError(f"Rol de mensaje no admitido: {role}")
            if not isinstance(text, str) or not text.strip():
                continue
            total_chars += len(text)
            if role == "system":
                system_parts.append(text)
            else:
                contents.append({
                    "role": "model" if role == "assistant" else role,
                    "parts": [{"text": text}],
                })

        if not contents or total_chars > 50_000:
            raise ValueError("La consulta debe contener texto y no superar 50 000 caracteres.")
        payload = {
            "contents": contents,
            "generationConfig": {"temperature": temperature},
        }
        if system_parts:
            payload["systemInstruction"] = {
                "parts": [{"text": "\n\n".join(system_parts)}]
            }
        result = _post_json(
            self.ENDPOINT,
            {"Content-Type": "application/json", "X-goog-api-key": self.api_key},
            payload,
            self.timeout,
        )
        try:
            parts = result["candidates"][0]["content"]["parts"]
            text = "".join(part["text"] for part in parts if "text" in part)
            if not text:
                raise ProviderError("Gemini no devolvió contenido de texto.")
            return {"message": {"content": text}}
        except ProviderError:
            raise
        except (KeyError, IndexError, TypeError) as exc:
            raise ProviderError("Gemini no devolvió contenido de texto.") from exc

    def generate(self, prompt, temperature=0.7):
        if not isinstance(prompt, str) or not prompt.strip():
            raise ValueError("La consulta no puede estar vacía.")
        return self.chat(
            [{"role": "user", "content": prompt}],
            temperature=temperature,
        )["message"]["content"]


class OpenAIClient:
    ENDPOINT = "https://api.openai.com/v1/chat/completions"

    def __init__(self, api_key=None, model=None, timeout=30):
        self.api_key = api_key or os.getenv("OPENAI_API_KEY")
        self.model = model or os.getenv("SADDY_OPENAI_MODEL", "gpt-4o-mini")
        self.timeout = timeout

    def generate(self, prompt):
        if not self.api_key:
            raise ProviderError("Configura OPENAI_API_KEY en el entorno.")
        if not prompt.strip() or len(prompt) > 50_000:
            raise ValueError("La consulta debe contener entre 1 y 50 000 caracteres.")
        result = _post_json(
            self.ENDPOINT,
            {
                "Content-Type": "application/json",
                "Authorization": f"Bearer {self.api_key}",
            },
            {
                "model": self.model,
                "messages": [{"role": "user", "content": prompt}],
                "max_tokens": 2_000,
            },
            self.timeout,
        )
        try:
            return result["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError) as exc:
            raise ProviderError("OpenAI no devolvió contenido de texto.") from exc
