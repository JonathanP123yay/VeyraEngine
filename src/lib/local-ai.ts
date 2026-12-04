import type { ChatCompletionMessageParam, InitProgressReport, WebWorkerMLCEngine } from '@mlc-ai/web-llm'

export const LOCAL_AI_MODELS = [
  {
    id: 'Qwen2.5-3B-Instruct-q4f16_1-MLC',
    name: 'Qwen2.5 Instruct',
    parameters: '3B',
    vram: 'about 2.5 GB',
  },
  {
    id: 'Qwen3-4B-q4f16_1-MLC',
    name: 'Qwen3',
    parameters: '4B',
    vram: 'about 3.4 GB',
  },
  {
    id: 'Qwen3-8B-q4f16_1-MLC',
    name: 'Qwen3',
    parameters: '8B',
    vram: 'about 5.7 GB',
  },
] as const

export type LocalAiModelId = typeof LOCAL_AI_MODELS[number]['id']
export const DEFAULT_LOCAL_AI_MODEL_ID: LocalAiModelId = LOCAL_AI_MODELS[0].id

export type LocalAiRecommendation = {
  modelId: LocalAiModelId
  description: string
}

type GpuAdapterInfo = {
  vendor?: string
  architecture?: string
  device?: string
  description?: string
}

type BrowserGpu = {
  requestAdapter(): Promise<{
    info?: GpuAdapterInfo
  } | null>
}

type BrowserNavigator = Navigator & {
  gpu?: BrowserGpu
  deviceMemory?: number
}

type ProgressHandler = (report: InitProgressReport) => void

let engine: WebWorkerMLCEngine | null = null
let engineModelId: LocalAiModelId | null = null
let worker: Worker | null = null
let loadPromise: Promise<WebWorkerMLCEngine> | null = null
let loadingModelId: LocalAiModelId | null = null

function getAppConfig(prebuiltAppConfig: typeof import('@mlc-ai/web-llm').prebuiltAppConfig) {
  return { ...prebuiltAppConfig, cacheBackend: 'cache' as const }
}

export function getLocalAiModel(modelId: string) {
  return LOCAL_AI_MODELS.find((model) => model.id === modelId)
}

export function supportsLocalAi() {
  return typeof navigator !== 'undefined' && 'gpu' in navigator && window.isSecureContext
}

export function getLoadedLocalAiModelId() {
  return engineModelId
}

export async function recommendLocalAiModel(): Promise<LocalAiRecommendation> {
  const browserNavigator = navigator as BrowserNavigator
  const safeDefault = (description: string): LocalAiRecommendation => ({
    modelId: DEFAULT_LOCAL_AI_MODEL_ID,
    description,
  })

  try {
    const adapter = await browserNavigator.gpu?.requestAdapter()
    if (!adapter) return safeDefault('GPU details are unavailable; selected 3B as the safe default.')

    const info = adapter.info
    const adapterName = [info?.vendor, info?.architecture, info?.device, info?.description]
      .filter((part): part is string => Boolean(part?.trim()))
      .join(' ')
    const normalizedName = adapterName.toLowerCase()
    const hasEightGigabyteClassGpu =
      /\b(?:blackwell|rtx\s?(?:3080|3090|4070|4080|4090|5070|5080|5090)|rx\s?(?:6800|6900|7800|7900)|arc\s?b580|m[2-4]\s?(?:max|ultra))\b/i.test(adapterName)
    const discreteGpu = /geforce|nvidia|radeon|amd|intel.*arc|\barc\b/i.test(normalizedName)
    const systemMemory = browserNavigator.deviceMemory

    if (hasEightGigabyteClassGpu && (systemMemory === undefined || systemMemory >= 8)) {
      return {
        modelId: LOCAL_AI_MODELS[2].id,
        description: `Detected ${adapterName}; recommending 8B. Exact GPU memory is not exposed by browsers.`,
      }
    }

    if (discreteGpu && (systemMemory === undefined || systemMemory >= 6)) {
      return {
        modelId: LOCAL_AI_MODELS[1].id,
        description: `Detected ${adapterName}; recommending 4B. Exact GPU memory is not exposed by browsers.`,
      }
    }

    return safeDefault(adapterName
      ? `Detected ${adapterName}; recommending 3B for broader GPU compatibility.`
      : 'GPU details are private or unavailable; selected 3B as the safe default.')
  } catch (error) {
    const details = error instanceof Error ? ` (${error.message})` : ''
    return safeDefault(`GPU capability check failed${details}; selected 3B as the safe default.`)
  }
}

export async function isLocalModelCached(modelId: LocalAiModelId) {
  const webllm = await import('@mlc-ai/web-llm')
  return webllm.hasModelInCache(modelId, getAppConfig(webllm.prebuiltAppConfig))
}

export async function loadLocalAi(modelId: LocalAiModelId, onProgress: ProgressHandler) {
  if (engine) {
    if (engineModelId === modelId) return engine
    throw new Error('Unload the current model before loading a different one')
  }
  if (loadPromise) {
    if (loadingModelId !== modelId) throw new Error('A different local model is already loading')
    return loadPromise
  }

  loadingModelId = modelId
  loadPromise = (async () => {
    const webllm = await import('@mlc-ai/web-llm')
    const modelWorker = new Worker(new URL('./local-ai-worker.ts', import.meta.url), { type: 'module' })
    worker = modelWorker

    try {
      engine = await webllm.CreateWebWorkerMLCEngine(modelWorker, modelId, {
        appConfig: getAppConfig(webllm.prebuiltAppConfig),
        initProgressCallback: onProgress,
      })
      engineModelId = modelId
      return engine
    } catch (error) {
      modelWorker.terminate()
      worker = null
      throw error
    }
  })().finally(() => {
    loadPromise = null
    loadingModelId = null
  })

  return loadPromise
}

export async function generateLocalResponse(
  messages: ChatCompletionMessageParam[],
  onText: (text: string) => void,
) {
  if (!engine) throw new Error('Load the local model before sending a prompt')

  const chunks = await engine.chat.completions.create({
    messages,
    stream: true,
    temperature: 0.2,
    top_p: 0.9,
    max_tokens: 700,
    ...(engineModelId?.startsWith('Qwen3-') ? { extra_body: { enable_thinking: false } } : {}),
  })

  for await (const chunk of chunks) {
    const text = chunk.choices[0]?.delta.content
    if (typeof text === 'string') onText(text)
  }
}

export async function unloadLocalAi() {
  const activeEngine = engine
  engine = null
  engineModelId = null
  try {
    if (activeEngine) await activeEngine.unload()
  } finally {
    worker?.terminate()
    worker = null
  }
}

export async function clearLocalModelCache(modelId: LocalAiModelId) {
  if (engineModelId === modelId) await unloadLocalAi()
  const webllm = await import('@mlc-ai/web-llm')
  await webllm.deleteModelAllInfoInCache(modelId, getAppConfig(webllm.prebuiltAppConfig))
}
