// Task T83 (UR53): «Локальная модель» — embeddings from the app's own llama.cpp
// server, extraction (and memory) from a provider that can write text.

import { describe, expect, it } from 'vitest'

import {
  dataKeyEnvVars,
  dataSectionProvider,
  embeddingChangeWarnings,
  embeddingProbeTarget,
  keepMeasuredWidth,
  memoryProvider,
  needsLocalEmbeddings,
  parseDataProviders,
  ragProvider,
  serializeDataProviders
} from './provider-presets-pure'

const gemini = { provider: 'gemini' }
const local = { baseUrl: 'http://127.0.0.1:47821/v1', model: 'bge-m3' }

const localChoice = (extra: Record<string, unknown> = {}): ReturnType<typeof parseDataProviders> =>
  parseDataProviders(JSON.stringify({ rag: { provider: 'local', ...extra } }))

describe('local embeddings in the provider choice (T83)', () => {
  it('survives the file round trip', () => {
    const choice = localChoice({ extraction_provider: 'gemini' })
    expect(choice.rag.provider).toBe('local')
    expect(serializeDataProviders(choice).rag).toEqual({
      provider: 'local',
      extraction_provider: 'gemini'
    })
  })

  // Stage 5 security review: the local server has a key now; the index names its variable.
  it('builds the index env: local vectors with the server key, extraction from its own provider', () => {
    const answer = ragProvider(gemini, localChoice({ extraction_provider: 'agent' }), local)
    expect(answer).toEqual({
      ok: true,
      env: {
        AEC_RAG_BASE_URL: 'http://127.0.0.1:47821/v1',
        AEC_RAG_KEY_ENV: 'AEC_LOCAL_EMBEDDINGS_KEY',
        AEC_RAG_EMBEDDING_MODEL: 'bge-m3',
        AEC_RAG_EXTRACTION_BASE_URL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
        AEC_RAG_EXTRACTION_KEY_ENV: 'GEMINI_API_KEY',
        AEC_RAG_EXTRACTION_MODEL: expect.any(String)
      }
    })
  })

  it('refuses in words while no model is downloaded, and never falls back to a cloud embedder', () => {
    const answer = ragProvider(gemini, localChoice({ extraction_provider: 'agent' }), null)
    expect(answer.ok).toBe(false)
    expect(answer.ok ? '' : answer.reason).toMatch(/Скачать|Download/)
  })

  it('asks for an extraction provider: the embedding server cannot write text', () => {
    const answer = ragProvider(gemini, localChoice(), local)
    expect(answer.ok).toBe(false)
    expect(answer.ok ? '' : answer.reason).toMatch(/разбора|extraction/)
  })

  it('memory «as RAG» follows the extraction provider, not the embedding server', () => {
    const resolved = dataSectionProvider(
      gemini,
      localChoice({ extraction_provider: 'agent' }),
      'memory'
    )
    expect(resolved).toMatchObject({ ok: true, id: 'gemini' })
  })

  it('needs no key variable of its own', () => {
    expect(dataKeyEnvVars(localChoice({ extraction_provider: 'agent' }))).toEqual([])
    expect(dataKeyEnvVars(localChoice({ extraction_provider: 'gemini' }))).toEqual([
      'GEMINI_API_KEY'
    ])
  })

  it('warns before the save that the index will be rebuilt with the local model', () => {
    const warnings = embeddingChangeWarnings({
      agent: gemini,
      saved: parseDataProviders(null),
      next: localChoice({ extraction_provider: 'agent' }),
      index: { builtWith: 'gemini-embedding-2', projectModel: null },
      local
    })
    expect(warnings.some((line) => line.includes('bge-m3'))).toBe(true)
  })

  it('has no model list to load: the one model is the downloaded file', () => {
    expect(dataSectionProvider(gemini, localChoice(), 'rag').ok).toBe(false)
  })
})

// Task T127 (UR70): memory's vectors by the same local model.
describe('local embeddings for memory (T127)', () => {
  const ready = { ...local, dims: 1024 }
  const ownMemory = (memory: Record<string, unknown>): ReturnType<typeof parseDataProviders> =>
    parseDataProviders(JSON.stringify({ rag: { provider: 'agent' }, memory }))

  it('«as the index» with a local index: the provider writes facts, the local model embeds', () => {
    const answer = memoryProvider(gemini, localChoice({ extraction_provider: 'agent' }), ready)
    expect(answer).toEqual({
      ok: true,
      settings: {
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/',
        keyEnvVar: 'GEMINI_API_KEY',
        llmModel: expect.any(String),
        embeddingModel: 'bge-m3',
        embeddingDims: 1024,
        embeddingBaseUrl: 'http://127.0.0.1:47821/v1',
        embeddingKeyEnvVar: 'AEC_LOCAL_EMBEDDINGS_KEY'
      }
    })
  })

  it('chosen for memory alone, and the file keeps the choice', () => {
    const choice = ownMemory({ provider: 'gemini', embedding_provider: 'local', embedding: 'x' })
    expect(serializeDataProviders(choice).memory).toEqual({
      provider: 'gemini',
      embedding_provider: 'local'
    })
    expect(needsLocalEmbeddings(choice)).toBe(true)
    expect(memoryProvider(gemini, choice, ready)).toMatchObject({
      ok: true,
      settings: { embeddingModel: 'bge-m3', embeddingKeyEnvVar: 'AEC_LOCAL_EMBEDDINGS_KEY' }
    })
  })

  it('its own provider without the mark keeps the provider embeddings beside a local index', () => {
    const choice = parseDataProviders(
      JSON.stringify({ rag: { provider: 'local' }, memory: { provider: 'gemini' } })
    )
    const answer = memoryProvider(gemini, choice, ready)
    expect(answer).toMatchObject({ ok: true, settings: { embeddingModel: 'gemini-embedding-2' } })
    expect(answer.ok && answer.settings.embeddingBaseUrl).toBeUndefined()
  })

  it('refuses in words, never with a cloud embedder, until the model is there and measured', () => {
    const choice = localChoice({ extraction_provider: 'agent' })
    expect(memoryProvider(gemini, choice, null).ok).toBe(false)
    expect(memoryProvider(gemini, choice, local).ok).toBe(false)
  })

  it('warns that the facts are re-embedded, and measures nothing at the save', () => {
    const saved = parseDataProviders(null)
    const next = ownMemory({ provider: 'gemini', embedding_provider: 'local' })
    const warnings = embeddingChangeWarnings({
      agent: gemini,
      saved,
      next,
      index: { builtWith: null, projectModel: null },
      local: ready
    })
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toMatch(/gemini-embedding-2.*bge-m3/)
    expect(embeddingProbeTarget(gemini, next)).toBeNull()
    expect(keepMeasuredWidth(gemini, saved, next).memory.embeddingDims).toBeUndefined()
  })
})
