import type { ChatCompletionMessageParam, InitProgressReport, WebWorkerMLCEngine } from '@mlc-ai/web-llm'

export const LOCAL_AI_MODEL_ID = 'SmolLM2-360M-Instruct-q4f32_1-MLC'
export const LOCAL_AI_MODEL_SIZE = 'about 205 MB'

type ProgressHandler = (report: InitProgressReport) => void

let engine: WebWorkerMLCEngine | null = null
let worker: Worker | null = null
let loadPromise: Promise<WebWorkerMLCEngine> | null = null

function getAppConfig(prebuiltAppConfig: typeof import('@mlc-ai/web-llm').prebuiltAppConfig) {
  return { ...prebuiltAppConfig, cacheBackend: 'cache' as const }
}

export function supportsLocalAi() {
  return typeof navigator !== 'undefined' && 'gpu' in navigator && window.isSecureContext
}

export function isLocalAiLoaded() {
  return engine !== null
}

export async function isLocalModelCached() {
  const webllm = await import('@mlc-ai/web-llm')
  return webllm.hasModelInCache(LOCAL_AI_MODEL_ID, getAppConfig(webllm.prebuiltAppConfig))
}

export async function loadLocalAi(onProgress: ProgressHandler) {
  if (engine) return engine
  if (loadPromise) return loadPromise

  loadPromise = (async () => {
    const webllm = await import('@mlc-ai/web-llm')
    const modelWorker = new Worker(new URL('./local-ai-worker.ts', import.meta.url), { type: 'module' })
    worker = modelWorker

    try {
      engine = await webllm.CreateWebWorkerMLCEngine(modelWorker, LOCAL_AI_MODEL_ID, {
        appConfig: getAppConfig(webllm.prebuiltAppConfig),
        initProgressCallback: onProgress,
      })
      return engine
    } catch (error) {
      modelWorker.terminate()
      worker = null
      throw error
    }
  })().finally(() => {
    loadPromise = null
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
  })

  for await (const chunk of chunks) {
    const text = chunk.choices[0]?.delta.content
    if (typeof text === 'string') onText(text)
  }
}

export async function unloadLocalAi() {
  const activeEngine = engine
  engine = null
  try {
    if (activeEngine) await activeEngine.unload()
  } finally {
    worker?.terminate()
    worker = null
  }
}

export async function clearLocalModelCache() {
  await unloadLocalAi()
  const webllm = await import('@mlc-ai/web-llm')
  await webllm.deleteModelAllInfoInCache(LOCAL_AI_MODEL_ID, getAppConfig(webllm.prebuiltAppConfig))
}
