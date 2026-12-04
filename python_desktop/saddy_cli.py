"""Consola segura de S.A.D.D.Y. para computadora."""

import argparse
import json
from pathlib import Path

from saddy_core.modes import Mode
from saddy_core.monitor import evaluate_pc_health, listening_ports
from saddy_core.providers import GeminiClient, NativeBrain, OllamaClient, ProviderError
from system_tools import SystemTools


def main(argv=None):
    parser = argparse.ArgumentParser(description="Consola S.A.D.D.Y. para Computadora")
    parser.add_argument("--mode", choices=[m.value for m in Mode], default=Mode.AUTOMATIZACION.value)
    parser.add_argument("--provider", choices=("nativo", "ollama", "gemini"), default="nativo")
    args = parser.parse_args(argv)

    mode = Mode.parse(args.mode)
    tools = SystemTools(Path(__file__).resolve().parent)
    native = NativeBrain()

    print(f"S.A.D.D.Y. Desktop CLI · Modo: {mode.value} · Motor: {args.provider}")
    print("Comandos: estado, puertos, optimizar, abrir <app>, preguntar <texto>, guardar <tema>|<nota>, notas <texto>, salir")

    while True:
        try:
            cmd = input("saddy> ").strip()
        except (EOFError, KeyboardInterrupt):
            print()
            return 0
        if cmd in {"salir", "exit", "quit"}:
            return 0
        if cmd == "estado":
            print(json.dumps(evaluate_pc_health(), ensure_ascii=False, indent=2))
        elif cmd == "puertos":
            print("Puertos escuchando:", listening_ports())
        elif cmd == "optimizar":
            print(tools.execute_safe_pc_action("optimizar_sistema")["message"])
        elif cmd.startswith("abrir "):
            print(tools.execute_safe_pc_action("abrir_app", cmd[6:].strip())["message"])
        elif cmd.startswith("guardar "):
            try:
                topic, content = cmd[8:].split("|", 1)
                nid = tools.knowledge.save(topic, content)
                print(f"Nota guardada (id {nid}).")
            except ValueError:
                print("Usa: guardar tema|contenido")
        elif cmd.startswith("notas "):
            for n in tools.knowledge.search(cmd[6:]):
                print(f"[{n['created_at']}] {n['topic']}: {n['content']}")
        elif cmd.startswith("preguntar "):
            q = cmd[10:].strip()
            try:
                if args.provider == "ollama":
                    print(OllamaClient().chat([{"role": "user", "content": q}]))
                elif args.provider == "gemini":
                    print(GeminiClient().generate(q))
                else:
                    print(native.chat([{"role": "user", "content": q}], tools.knowledge, tools))
            except ProviderError as exc:
                print(f"Error: {exc}")
        else:
            print("Comando no reconocido.")


if __name__ == "__main__":
    raise SystemExit(main())
