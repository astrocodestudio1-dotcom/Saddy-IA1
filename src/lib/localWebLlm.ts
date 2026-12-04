import type { MLCEngineInterface, InitProgressReport } from '@mlc-ai/web-llm';

// Lightweight open-source multilingual instruction models (~1GB quantized for browser WebGPU, zero API keys)
export const DEFAULT_WEBGPU_MODEL = 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC';
export const FALLBACK_WEBGPU_MODEL = 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC';

let engineInstance: MLCEngineInterface | null = null;
let loadedModelId: string | null = null;

export function hasWebGpuSupport(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

export function isLocalModelLoaded(): boolean {
  return Boolean(engineInstance);
}

export async function ensureLocalWebGpuEngine(
  onProgress?: (report: { progress: number; text: string }) => void
): Promise<MLCEngineInterface> {
  if (engineInstance && loadedModelId) {
    return engineInstance;
  }
  if (!hasWebGpuSupport()) {
    throw new Error(
      'Tu navegador no tiene WebGPU activado. Usa Chrome/Edge moderno o mantén "SADDY Cerebro Nativo" (funciona sin API key).'
    );
  }

  const webllm = await import('@mlc-ai/web-llm');
  const progressHandler = (report: InitProgressReport) => {
    onProgress?.({
      progress: Math.round((report.progress || 0) * 100),
      text: report.text || 'Cargando pesos open-source en WebGPU…',
    });
  };

  try {
    engineInstance = await webllm.CreateMLCEngine(DEFAULT_WEBGPU_MODEL, {
      initProgressCallback: progressHandler,
    });
    loadedModelId = DEFAULT_WEBGPU_MODEL;
    return engineInstance;
  } catch {
    engineInstance = await webllm.CreateMLCEngine(FALLBACK_WEBGPU_MODEL, {
      initProgressCallback: progressHandler,
    });
    loadedModelId = FALLBACK_WEBGPU_MODEL;
    return engineInstance;
  }
}

export async function runLocalWebGpuChat(params: {
  message: string;
  history: Array<{ sender: 'user' | 'saddy'; text: string }>;
  systemInstruction: string;
  onProgress?: (report: { progress: number; text: string }) => void;
}): Promise<string> {
  const engine = await ensureLocalWebGpuEngine(params.onProgress);

  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: params.systemInstruction },
    ...params.history.slice(-8).map((h) => ({
      role: (h.sender === 'saddy' ? 'assistant' : 'user') as 'user' | 'assistant',
      content: h.text,
    })),
    { role: 'user', content: params.message },
  ];

  const completion = await engine.chat.completions.create({
    messages,
    temperature: 0.7,
    max_tokens: 450,
  });

  const text = completion.choices?.[0]?.message?.content?.trim();
  if (!text) {
    throw new Error('El modelo local WebGPU no devolvió texto.');
  }
  return text;
}
