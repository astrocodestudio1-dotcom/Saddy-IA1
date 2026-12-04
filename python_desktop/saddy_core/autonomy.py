"""Autonomía multiaspecto (5 pilares) y generador de entrenamiento Unsloth/ART para S.A.D.D.Y."""

import time
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

from saddy_core.monitor import evaluate_pc_health


@dataclass
class AutonomyConfig:
    supervisor_enabled: bool = True
    auto_heal_enabled: bool = True
    proactive_routines_enabled: bool = True
    auto_learn_enabled: bool = True
    emotional_care_enabled: bool = True


class AutonomyEngine:
    def __init__(self, system_tools, on_alert=None):
        self.system_tools = system_tools
        self.on_alert = on_alert
        self.config = AutonomyConfig()
        self.last_fault_sig = ""
        self.last_auto_heal = 0.0
        self.last_routine_slot = ""
        self.last_care_ts = time.time()

    def _emit(self, severity: str, message: str) -> None:
        if self.on_alert:
            self.on_alert(severity, message)

    def step(self) -> dict:
        report = evaluate_pc_health()
        now = time.time()

        # 1. Supervisión de fallas
        if self.config.supervisor_enabled:
            faults = report["faults"]
            sig = "|".join(sorted(f"{f['id']}:{f['severity']}" for f in faults))
            if sig != self.last_fault_sig:
                self.last_fault_sig = sig
                if faults:
                    top = faults[0]
                    self._emit(top["severity"], f"Falla detectada en {top['component']}: {top['detail']}")
                else:
                    self._emit("ok", "Supervisión autónoma: computadora 100% saludable, sin fallas.")

            # 2. Auto-curación preventiva
            snap = report["snapshot"]
            if (
                self.config.auto_heal_enabled
                and now - self.last_auto_heal > 180
                and (snap["disk_percent"] >= 88 or snap["ram_percent"] >= 88)
            ):
                self.last_auto_heal = now
                res = self.system_tools.execute_safe_pc_action("optimizar_sistema")
                self._emit("atencion", f"Auto-curación ejecutada: {res['message']}")

        # 3. Rutinas proactivas de agenda
        if self.config.proactive_routines_enabled:
            hour = datetime.now().hour
            slot = "mañana" if hour < 12 else ("tarde" if hour < 19 else "noche")
            day_slot = f"{datetime.now().strftime('%Y-%m-%d')}-{slot}"
            if self.last_routine_slot != day_slot:
                self.last_routine_slot = day_slot
                today = datetime.now().strftime("%Y-%m-%d")
                pending = [a for a in self.system_tools.agenda if a.get("date") == today]
                if pending:
                    self._emit(
                        "ok",
                        f"Rutina autónoma ({slot}): tienes {len(pending)} pendiente(s) hoy ({pending[0]['task']}).",
                    )

        # 4. Cuidado y bienestar (cada 45 minutos)
        if self.config.emotional_care_enabled and now - self.last_care_ts > 45 * 60:
            self.last_care_ts = now
            self._emit(
                "ok",
                "Cuidado autónomo: recuerda tomar agua, estirar la espalda y descansar la vista un par de minutos.",
            )

        return report


def generate_unsloth_trainer_files(output_dir: Path, dataset_path: Path) -> tuple[Path, Path]:
    output_dir.mkdir(parents=True, exist_ok=True)
    trainer_script = output_dir / "saddy_train_unsloth.py"
    modelfile = output_dir / "Modelfile"

    trainer_code = f'''"""
Entrenador Propio de S.A.D.D.Y. (Unsloth + QLoRA + Exportación a Ollama)
Requisitos en PC con GPU NVIDIA (o Google Colab gratis):
  pip install "unsloth[colab-new] @ git+https://github.com/unslothai/unsloth.git" trl datasets transformers
"""
from datasets import load_dataset
from trl import SFTTrainer
from transformers import TrainingArguments
from unsloth import FastLanguageModel

MODEL_NAME = "unsloth/Qwen2.5-3B-Instruct-bnb-4bit"
DATASET_FILE = r"{dataset_path.name}"

model, tokenizer = FastLanguageModel.from_pretrained(
    model_name=MODEL_NAME,
    max_seq_length=2048,
    load_in_4bit=True,
)
model = FastLanguageModel.get_peft_model(
    model,
    r=16,
    target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    lora_alpha=16,
    lora_dropout=0,
    bias="none",
)

dataset = load_dataset("json", data_files=DATASET_FILE, split="train")

def format_chat(examples):
    texts = [
        tokenizer.apply_chat_template(m, tokenize=False, add_generation_prompt=False)
        for m in examples["messages"]
    ]
    return {{"text": texts}}

dataset = dataset.map(format_chat, batched=True)

trainer = SFTTrainer(
    model=model,
    tokenizer=tokenizer,
    train_dataset=dataset,
    dataset_text_field="text",
    max_seq_length=2048,
    args=TrainingArguments(
        per_device_train_batch_size=2,
        gradient_accumulation_steps=4,
        max_steps=60,
        learning_rate=2e-4,
        fp16=True,
        logging_steps=10,
        output_dir="saddy_outputs",
    ),
)
trainer.train()
model.save_pretrained_gguf("saddy_ia_propia_weights", tokenizer, quantization_method="q4_k_m")
print("Listo. Ejecuta ahora: ollama create saddy-ia-propia -f Modelfile")
'''
    trainer_script.write_text(trainer_code, encoding="utf-8")

    modelfile_code = """FROM ./saddy_ia_propia_weights/unsloth.Q4_K_M.gguf
PARAMETER temperature 0.7
SYSTEM "Eres S.A.D.D.Y., asistente femenina inteligente, dulce y autónoma para computadora."
"""
    modelfile.write_text(modelfile_code, encoding="utf-8")
    return trainer_script, modelfile
