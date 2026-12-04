"""Almacenamiento local de conocimiento (SQLite) y dataset de auto-entrenamiento (.jsonl)."""

import json
import sqlite3
from datetime import datetime
from pathlib import Path


SEED_EXAMPLES = [
    (
        "¿Quién eres?",
        "Soy S.A.D.D.Y., tu asistente autónoma para computadora. Superviso la salud de tu equipo, ejecuto tareas locales seguras y aprendo de ti.",
        "seed",
    ),
    (
        "¿Qué puedes hacer en mi computadora?",
        "Puedo diagnosticar fallas en CPU, RAM, disco y batería, abrir o cerrar apps permitidas, controlar música y volumen, limpiar archivos temporales, gestionar agenda, alarmas, notas y entrenar mi propio modelo IA.",
        "seed",
    ),
]


class LocalKnowledge:
    def __init__(self, db_path: Path, dataset_path: Path | None = None):
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.dataset_path = (
            Path(dataset_path)
            if dataset_path
            else self.db_path.parent / "saddy_training.jsonl"
        )
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS notes (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    topic TEXT NOT NULL,
                    content TEXT NOT NULL,
                    created_at TEXT NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS training_examples (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_prompt TEXT NOT NULL,
                    assistant_reply TEXT NOT NULL,
                    source TEXT NOT NULL DEFAULT 'auto',
                    created_at TEXT NOT NULL
                )
                """
            )
            count = conn.execute("SELECT COUNT(*) FROM training_examples").fetchone()[0]
            if count == 0:
                now = datetime.now().isoformat(timespec="seconds")
                for prompt, reply, src in SEED_EXAMPLES:
                    conn.execute(
                        "INSERT INTO training_examples (user_prompt, assistant_reply, source, created_at) VALUES (?, ?, ?, ?)",
                        (prompt, reply, src, now),
                    )
            conn.commit()
        self.export_jsonl()

    def save(self, topic: str, content: str) -> int:
        clean_topic = (topic or "General").strip()[:200]
        clean_content = (content or "").strip()[:20000]
        if not clean_content:
            raise ValueError("El contenido de la nota no puede estar vacío.")
        now = datetime.now().isoformat(timespec="seconds")
        with self._connect() as conn:
            cur = conn.execute(
                "INSERT INTO notes (topic, content, created_at) VALUES (?, ?, ?)",
                (clean_topic, clean_content, now),
            )
            conn.commit()
            return int(cur.lastrowid)

    def list_notes(self, limit: int = 100) -> list[dict]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT id, topic, content, created_at FROM notes ORDER BY id DESC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]

    def search(self, query: str) -> list[dict]:
        q = f"%{(query or '').strip()}%"
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT id, topic, content, created_at FROM notes WHERE topic LIKE ? OR content LIKE ? ORDER BY id DESC LIMIT 20",
                (q, q),
            ).fetchall()
            return [dict(r) for r in rows]

    def delete_note(self, note_id: int) -> None:
        with self._connect() as conn:
            conn.execute("DELETE FROM notes WHERE id = ?", (note_id,))
            conn.commit()

    def add_training_example(
        self, user_prompt: str, assistant_reply: str, source: str = "auto"
    ) -> int | None:
        up = (user_prompt or "").strip()[:2000]
        ar = (assistant_reply or "").strip()[:4000]
        if not up or not ar:
            return None
        with self._connect() as conn:
            existing = conn.execute(
                "SELECT id FROM training_examples WHERE LOWER(user_prompt) = LOWER(?) LIMIT 1",
                (up,),
            ).fetchone()
            now = datetime.now().isoformat(timespec="seconds")
            if existing:
                conn.execute(
                    "UPDATE training_examples SET assistant_reply = ?, source = ?, created_at = ? WHERE id = ?",
                    (ar, source, now, existing["id"]),
                )
                conn.commit()
                row_id = int(existing["id"])
            else:
                cur = conn.execute(
                    "INSERT INTO training_examples (user_prompt, assistant_reply, source, created_at) VALUES (?, ?, ?, ?)",
                    (up, ar, source, now),
                )
                conn.commit()
                row_id = int(cur.lastrowid)
        self.export_jsonl()
        return row_id

    def list_training_examples(self, limit: int = 200) -> list[dict]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT id, user_prompt, assistant_reply, source, created_at FROM training_examples ORDER BY id DESC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]

    def delete_training_example(self, example_id: int) -> None:
        with self._connect() as conn:
            conn.execute("DELETE FROM training_examples WHERE id = ?", (example_id,))
            conn.commit()
        self.export_jsonl()

    def export_jsonl(self) -> Path:
        examples = self.list_training_examples(limit=500)
        lines = []
        for ex in reversed(examples):
            row = {
                "messages": [
                    {
                        "role": "system",
                        "content": "Eres S.A.D.D.Y., asistente femenina inteligente, dulce y autónoma para computadora.",
                    },
                    {"role": "user", "content": ex["user_prompt"]},
                    {"role": "assistant", "content": ex["assistant_reply"]},
                ]
            }
            lines.append(json.dumps(row, ensure_ascii=False))
        self.dataset_path.write_text("\n".join(lines) + ("\n" if lines else ""), encoding="utf-8")
        return self.dataset_path
