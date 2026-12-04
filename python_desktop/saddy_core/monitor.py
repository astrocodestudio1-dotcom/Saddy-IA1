"""Monitor autónomo de salud de hardware, procesos, discos, batería y fallas."""

import platform
import shutil
from dataclasses import asdict, dataclass

import psutil


@dataclass
class SystemSnapshot:
    hostname: str
    os: str
    cpu_percent: float
    ram_percent: float
    ram_available_mb: float
    ram_total_gb: float
    disk_percent: float
    disk_free_gb: float
    disk_total_gb: float
    battery_percent: float | None
    battery_charging: bool | None

    def to_dict(self) -> dict:
        return asdict(self)


def system_snapshot() -> SystemSnapshot:
    cpu = float(psutil.cpu_percent(interval=0.2))
    vm = psutil.virtual_memory()
    root_path = "C:\\" if platform.system() == "Windows" else "/"
    du = shutil.disk_usage(root_path)
    disk_pct = round((du.used / du.total) * 100, 1) if du.total else 0.0
    bat_pct = None
    bat_charging = None
    try:
        bat = psutil.sensors_battery()
        if bat:
            bat_pct = round(float(bat.percent), 1)
            bat_charging = bool(bat.power_plugged)
    except Exception:
        pass

    return SystemSnapshot(
        hostname=platform.node(),
        os=f"{platform.system()} {platform.release()}",
        cpu_percent=round(cpu, 1),
        ram_percent=round(float(vm.percent), 1),
        ram_available_mb=round(vm.available / (1024 * 1024), 1),
        ram_total_gb=round(vm.total / (1024**3), 1),
        disk_percent=disk_pct,
        disk_free_gb=round(du.free / (1024**3), 1),
        disk_total_gb=round(du.total / (1024**3), 1),
        battery_percent=bat_pct,
        battery_charging=bat_charging,
    )


def top_processes(limit: int = 5) -> list[dict]:
    procs = []
    for p in psutil.process_iter(["name", "cpu_percent", "memory_info"]):
        try:
            info = p.info
            mem_mb = round((info["memory_info"].rss if info["memory_info"] else 0) / (1024 * 1024), 1)
            procs.append(
                {
                    "name": info["name"] or "proceso",
                    "cpu": round(float(info["cpu_percent"] or 0), 1),
                    "memMb": mem_mb,
                }
            )
        except Exception:
            pass
    procs.sort(key=lambda x: x["memMb"], reverse=True)
    return procs[:limit]


def listening_ports(limit: int = 20) -> list[int]:
    ports: set[int] = set()
    try:
        for conn in psutil.net_connections(kind="inet"):
            if conn.status == "LISTEN" and conn.laddr:
                ports.add(int(conn.laddr.port))
    except Exception:
        pass
    return sorted(ports)[:limit]


def evaluate_pc_health() -> dict:
    snap = system_snapshot()
    procs = top_processes(5)
    faults: list[dict] = []
    healthy: list[dict] = []

    if snap.cpu_percent >= 88:
        faults.append(
            {
                "id": "cpu-high",
                "severity": "critico",
                "component": "Procesador (CPU)",
                "detail": f"Uso crítico de CPU en {snap.cpu_percent}%.",
                "recommendation": "Revisa los procesos top o cierra apps pesadas.",
            }
        )
    else:
        healthy.append(
            {
                "component": "Procesador (CPU)",
                "detail": f"Sin fallas — carga estable en {snap.cpu_percent}%.",
            }
        )

    if snap.ram_percent >= 90:
        faults.append(
            {
                "id": "ram-crit",
                "severity": "critico",
                "component": "Memoria RAM",
                "detail": f"RAM al {snap.ram_percent}% ({snap.ram_available_mb:.0f} MB libres).",
                "recommendation": "Ejecuta Optimizar PC o cierra pestañas innecesarias.",
            }
        )
    elif snap.ram_percent >= 80:
        faults.append(
            {
                "id": "ram-warn",
                "severity": "atencion",
                "component": "Memoria RAM",
                "detail": f"RAM elevada en {snap.ram_percent}%.",
                "recommendation": "Libera procesos en segundo plano.",
            }
        )
    else:
        healthy.append(
            {
                "component": "Memoria RAM",
                "detail": f"Sin fallas — {snap.ram_percent}% en uso ({snap.ram_available_mb:.0f} MB libres).",
            }
        )

    if snap.disk_percent >= 92:
        faults.append(
            {
                "id": "disk-crit",
                "severity": "critico",
                "component": "Almacenamiento",
                "detail": f"Disco casi lleno ({snap.disk_percent}% usado, {snap.disk_free_gb} GB libres).",
                "recommendation": "Ejecuta Limpiar Temp o borra archivos grandes.",
            }
        )
    elif snap.disk_percent >= 85:
        faults.append(
            {
                "id": "disk-warn",
                "severity": "atencion",
                "component": "Almacenamiento",
                "detail": f"Espacio en disco justo ({snap.disk_percent}% usado).",
                "recommendation": "Conviene limpiar temporales.",
            }
        )
    else:
        healthy.append(
            {
                "component": "Almacenamiento",
                "detail": f"Sin fallas — {snap.disk_free_gb} GB libres de {snap.disk_total_gb} GB ({snap.disk_percent}% usado).",
            }
        )

    if snap.battery_percent is not None:
        if snap.battery_percent <= 18 and not snap.battery_charging:
            faults.append(
                {
                    "id": "bat-low",
                    "severity": "atencion",
                    "component": "Batería",
                    "detail": f"Batería baja ({snap.battery_percent}%) y desconectada.",
                    "recommendation": "Conecta el cargador de tu laptop.",
                }
            )
        else:
            healthy.append(
                {
                    "component": "Batería",
                    "detail": f"Sin fallas — {snap.battery_percent}% ({'cargando' if snap.battery_charging else 'en batería'}).",
                }
            )

    return {
        "snapshot": snap.to_dict(),
        "top_processes": procs,
        "faults": faults,
        "healthy_checks": healthy,
    }
