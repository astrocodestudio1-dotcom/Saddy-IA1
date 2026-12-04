"""Política estricta de acciones permitidas para control local de la computadora."""

ALLOWED_ACTIONS = frozenset(
    {
        "system_snapshot",
        "listening_ports",
        "diagnostico_completo",
        "procesos_top",
        "estado_discos",
        "test_red",
        "subir_volumen",
        "bajar_volumen",
        "silenciar",
        "pausar_musica",
        "siguiente_pista",
        "anterior_pista",
        "abrir_app",
        "cerrar_app",
        "bloquear_pantalla",
        "suspender_pc",
        "abrir_url",
        "notificacion_pc",
        "limpiar_temporales",
        "optimizar_sistema",
    }
)

ALLOWED_OPEN_APPS = frozenset(
    {"navegador", "calculadora", "bloc_notas", "explorador", "terminal", "vscode", "spotify"}
)

ALLOWED_CLOSE_APPS = frozenset(
    {"chrome", "msedge", "firefox", "notepad", "calc", "spotify", "discord", "vlc"}
)


class SafePolicy:
    @staticmethod
    def require_action(action: str) -> None:
        if action not in ALLOWED_ACTIONS:
            raise PermissionError(f"Acción '{action}' no permitida por la política segura de SADDY.")
