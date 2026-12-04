"""Consola acotada para el núcleo seguro de Saddy."""

import argparse
import json
import os
import sqlite3
from pathlib import Path

from saddy_core.knowledge import LocalKnowledge
from saddy_core.modes import Mode
from saddy_core.monitor import listening_ports, system_snapshot
from saddy_core.policy import SafePolicy
from saddy_core.providers import GeminiClient, OpenAIClient, ProviderError


def _default_database():
    root = Path(os.getenv("LOCALAPPDATA", Path.home()))
    return root / "Saddy" / "knowledge.sqlite3"


def run(mode, provider):
    knowledge = LocalKnowledge(_default_database())
    print(f"Saddy · modo: {mode.value}")
    print(mode.description)
    print("Comandos: estado, puertos, modo <nombre>, preguntar <texto>, guardar <tema>|<nota>, notas <texto>, salir")
    while True:
        try:
            command = input("saddy> ").strip()
        except (EOFError, KeyboardInterrupt):
            print()
            return 0
        if command in {"salir", "exit", "quit"}:
            return 0
        if command == "estado":
            SafePolicy.require_action("system_snapshot")
            try:
                print(json.dumps(system_snapshot().to_dict(), ensure_ascii=False, indent=2))
            except (OSError, RuntimeError) as exc:
                print(f"Error al consultar el sistema: {exc}")
        elif command == "puertos":
            SafePolicy.require_action("listening_ports")
            try:
                print("Puertos locales en escucha:", listening_ports())
            except RuntimeError as exc:
                print(f"Error: {exc}")
        elif command.startswith("modo "):
            try:
                mode = Mode.parse(command[5:])
                print(f"Modo activo: {mode.value} — {mode.description}")
            except ValueError as exc:
                print(exc)
        elif command.startswith("preguntar "):
            prompt = command[len("preguntar "):]
            try:
                client = GeminiClient() if provider == "gemini" else OpenAIClient()
                print(client.generate(prompt))
            except (ProviderError, ValueError) as exc:
                print(f"Error: {exc}")
        elif command.startswith("guardar "):
            try:
                topic, content = command[len("guardar "):].split("|", 1)
                note_id = knowledge.save(topic, content)
                print(f"Nota local guardada (id {note_id}).")
            except (ValueError, sqlite3.Error) as exc:
                print(f"Error al guardar la nota: {exc}")
        elif command.startswith("notas "):
            results = knowledge.search(command[len("notas "):])
            if results:
                for note in results:
                    print(f"[{note['created_at']}] {note['topic']}: {note['content']}")
            else:
                print("No hay notas coincidentes.")
        else:
            print("Comando no reconocido. Escribe 'salir' para terminar.")


def main(argv=None):
    parser = argparse.ArgumentParser(description="Consola segura de Saddy")
    parser.add_argument("--mode", choices=[mode.value for mode in Mode], default=Mode.RESEARCH.value)
    parser.add_argument("--provider", choices=("gemini", "openai"), default="gemini")
    args = parser.parse_args(argv)
    return run(Mode.parse(args.mode), args.provider)


if __name__ == "__main__":
    raise SystemExit(main())
