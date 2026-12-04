import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from saddy_core.knowledge import LocalKnowledge
from saddy_core.modes import Mode
from saddy_core.policy import SafePolicy
from saddy_core.academics import MoodleReadOnly
from saddy_core.providers import GeminiClient, ProviderError
from system_tools import SystemTools


class SafeCoreTests(unittest.TestCase):
    def test_mode_parsing(self):
        self.assertEqual(Mode.parse("investigacion"), Mode.RESEARCH)
        with self.assertRaises(ValueError):
            Mode.parse("modo-desconocido")

    def test_policy_rejects_shell_and_unknown_actions(self):
        SafePolicy.require_action("system_snapshot")
        with self.assertRaises(PermissionError):
            SafePolicy.require_action("run_shell")

    def test_workspace_path_cannot_escape(self):
        with tempfile.TemporaryDirectory() as root:
            self.assertEqual(
                SafePolicy.resolve_workspace_path("notes.txt", root),
                Path(root).resolve() / "notes.txt",
            )
            with self.assertRaises(PermissionError):
                SafePolicy.resolve_workspace_path("../outside.txt", root)

    def test_knowledge_requires_explicit_save_and_searches(self):
        with tempfile.TemporaryDirectory() as root:
            memory = LocalKnowledge(Path(root) / "memory.sqlite3")
            self.assertEqual(memory.search("sin notas"), [])
            memory.save("Clase", "Repasar redes")
            self.assertEqual(memory.search("redes")[0]["topic"], "Clase")
            with self.assertRaises(ValueError):
                memory.save("", "contenido")

    def test_provider_does_not_send_without_key(self):
        with patch.dict("os.environ", {}, clear=True):
            with self.assertRaises(ProviderError):
                GeminiClient().generate("consulta")

    def test_provider_reads_gemini_api_key_from_environment(self):
        with patch.dict("os.environ", {"GEMINI_API_KEY": "test-key"}, clear=True):
            self.assertEqual(GeminiClient().api_key, "test-key")

    def test_gemini_chat_translates_assistant_history(self):
        response = {
            "candidates": [{
                "content": {"parts": [{"text": "Respuesta de prueba"}]}
            }]
        }
        with patch("saddy_core.providers._post_json", return_value=response) as post:
            client = GeminiClient(api_key="test-key")
            result = client.chat([
                {"role": "system", "content": "Responde en español."},
                {"role": "user", "content": "Hola"},
                {"role": "assistant", "content": "Buenos días"},
                {"role": "user", "content": "¿Qué tal?"},
            ])

        self.assertEqual(result["message"]["content"], "Respuesta de prueba")
        args, kwargs = post.call_args
        self.assertEqual(args[0], GeminiClient.ENDPOINT)
        self.assertEqual(args[1]["X-goog-api-key"], "test-key")
        self.assertEqual(args[2]["contents"][1]["role"], "model")
        self.assertEqual(
            args[2]["systemInstruction"]["parts"][0]["text"],
            "Responde en español.",
        )

    def test_system_tools_code_generation_uses_gemini_client(self):
        tools = SystemTools.__new__(SystemTools)
        tools.gemini_client = Mock()
        tools.gemini_client.chat.return_value = {
            "message": {"content": "print('hola')"}
        }

        result = tools._call_ai("genera una función")

        self.assertEqual(result, ("print('hola')", None))
        tools.gemini_client.chat.assert_called_once()
        self.assertEqual(tools.gemini_client.chat.call_args.kwargs["temperature"], 0.2)

    def test_moodle_restricts_host_and_functions(self):
        with self.assertRaises(ValueError):
            MoodleReadOnly("https://example.com", "token")
        client = MoodleReadOnly(
            "https://ead.carrillopuerto.tecnm.mx/my/", "token"
        )
        with self.assertRaises(PermissionError):
            client._call_readonly("mod_assign_save_submission")


if __name__ == "__main__":
    unittest.main()
