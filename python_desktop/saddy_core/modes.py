"""Modos operativos seguros de S.A.D.D.Y."""

from enum import Enum


class Mode(Enum):
    INVESTIGACION = "investigacion"
    AUTOMATIZACION = "automatizacion"
    SEGURIDAD = "seguridad"
    AUDITORIA_ETICA = "auditoria-etica"

    @property
    def description(self) -> str:
        descriptions = {
            Mode.INVESTIGACION: "Consulta, síntesis y estudio asistido; sin acciones destructivas.",
            Mode.AUTOMATIZACION: "Automatización local segura, rutinas y control del equipo.",
            Mode.SEGURIDAD: "Diagnóstico defensivo local de procesos, disco y red.",
            Mode.AUDITORIA_ETICA: "Auditoría defensiva local de solo lectura; sin sondeos externos.",
        }
        return descriptions[self]

    @classmethod
    def parse(cls, value: str) -> "Mode":
        normalized = (value or "").strip().lower()
        for item in cls:
            if item.value == normalized:
                return item
        valid = ", ".join(m.value for m in cls)
        raise ValueError(f"Modo no reconocido '{value}'. Opciones válidas: {valid}")
