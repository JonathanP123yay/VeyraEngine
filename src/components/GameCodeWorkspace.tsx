import { useEffect, useRef, useState } from 'react'
import type { GameBlock, GameBlockKind, GameSourceLanguage } from '../types'

type Props = {
  language: GameSourceLanguage
  source: string
  typescriptOutput: string
  compilerError: string
  blocks: GameBlock[]
  previewDocument: string | null
  onChange: (source: string) => void
  onLanguageChange: (language: GameSourceLanguage) => void
  onBlocksChange: (blocks: GameBlock[]) => void
  onRun: () => void
  onStop: () => void
  onError: (message: string) => void
}

function isGameErrorMessage(value: unknown): value is { type: 'veyra-game-error'; message: string } {
  return typeof value === 'object' && value !== null &&
    'type' in value && value.type === 'veyra-game-error' &&
    'message' in value && typeof value.message === 'string'
}

export default function GameCodeWorkspace({
  language,
  source,
  typescriptOutput,
  compilerError,
  blocks,
  previewDocument,
  onChange,
  onLanguageChange,
  onBlocksChange,
  onRun,
  onStop,
  onError,
}: Props) {
  const frameRef = useRef<HTMLIFrameElement>(null)
  const blockKindRef = useRef<HTMLSelectElement>(null)
  const [showGeneratedCode, setShowGeneratedCode] = useState(false)

  useEffect(() => {
    const handleMessage = (event: MessageEvent<unknown>) => {
      if (event.source !== frameRef.current?.contentWindow || !isGameErrorMessage(event.data)) return
      onError(event.data.message.slice(0, 500))
    }
    window.addEventListener('message', handleMessage)
    return () => window.removeEventListener('message', handleMessage)
  }, [onError])

  const isHtmlProject = language === 'JavaScript/HTML'
  const addBlock = (kind: GameBlockKind) => {
    const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `block-${Date.now()}`
    const block: GameBlock = {
      id, kind, x: 100, y: 120, width: 40, height: 40, radius: 24,
      color: kind === 'clear' ? '#10162a' : '#19d3f0',
      text: 'Hello game', key: 'ArrowRight',
    }
    onBlocksChange([...blocks, block])
  }

  const updateBlock = (id: string, patch: Partial<GameBlock>) => {
    onBlocksChange(blocks.map((block) => block.id === id ? { ...block, ...patch } : block))
  }

  return (
    <div className="game-code-workspace">
      <section className="game-code-editor">
        <div className="game-code-heading">
          <strong>{isHtmlProject ? 'Game source' : 'Source language'}</strong>
          <select
            className="language-select"
            aria-label="Programming language"
            value={language}
            onChange={(event) => onLanguageChange(event.target.value as GameSourceLanguage)}
          >
            <option value="JavaScript/HTML">JavaScript / HTML</option>
            <option value="Python">Python</option>
            <option value="C">C</option>
            <option value="C#">C#</option>
            <option value="C++">C++</option>
            <option value="Blocks">Block coding</option>
          </select>
          <span>{isHtmlProject ? 'HTML / CSS / JavaScript' : 'Translates to TypeScript'}</span>
          <button className="play-button" onClick={previewDocument ? onStop : onRun}>
            {previewDocument ? 'Stop preview' : isHtmlProject ? 'Run preview' : 'Translate & Run'}
          </button>
        </div>
        {language === 'Blocks' ? (
          <div className="blocks-editor">
            <div className="blocks-toolbar">
              <span>Build your update loop</span>
              <select aria-label="Block type to add" ref={blockKindRef}>
                <option value="clear">Clear screen</option>
                <option value="rectangle">Draw rectangle</option>
                <option value="circle">Draw circle</option>
                <option value="text">Draw text</option>
                <option value="keyRectangle">Draw when key pressed</option>
              </select>
              <button onClick={() => {
                const kind = blockKindRef.current?.value
                if (kind) addBlock(kind as GameBlockKind)
              }}>Add block</button>
            </div>
            {blocks.length ? blocks.map((block, index) => (
              <article className="code-block" key={block.id}>
                <div className="code-block-heading">
                  <strong>{index + 1}. {block.kind === 'clear' ? 'Clear screen' : block.kind === 'rectangle' ? 'Draw rectangle' : block.kind === 'circle' ? 'Draw circle' : block.kind === 'text' ? 'Draw text' : 'Draw when key pressed'}</strong>
                  <button onClick={() => onBlocksChange(blocks.filter((item) => item.id !== block.id))}>Remove</button>
                </div>
                {block.kind !== 'clear' && (
                  <div className="code-block-fields">
                    <label>X <input type="number" value={block.x} onChange={(event) => updateBlock(block.id, { x: Number(event.target.value) || 0 })} /></label>
                    <label>Y <input type="number" value={block.y} onChange={(event) => updateBlock(block.id, { y: Number(event.target.value) || 0 })} /></label>
                    {(block.kind === 'rectangle' || block.kind === 'keyRectangle') && <>
                      <label>Width <input type="number" min="1" value={block.width} onChange={(event) => updateBlock(block.id, { width: Math.max(1, Number(event.target.value) || 1) })} /></label>
                      <label>Height <input type="number" min="1" value={block.height} onChange={(event) => updateBlock(block.id, { height: Math.max(1, Number(event.target.value) || 1) })} /></label>
                    </>}
                    {block.kind === 'circle' && <label>Radius <input type="number" min="1" value={block.radius} onChange={(event) => updateBlock(block.id, { radius: Math.max(1, Number(event.target.value) || 1) })} /></label>}
                    {block.kind === 'text' && <label className="code-block-wide">Text <input value={block.text} onChange={(event) => updateBlock(block.id, { text: event.target.value })} /></label>}
                    {block.kind === 'keyRectangle' && <label>Key <select value={block.key} onChange={(event) => updateBlock(block.id, { key: event.target.value })}><option>ArrowRight</option><option>ArrowLeft</option><option>ArrowUp</option><option>ArrowDown</option><option>Space</option></select></label>}
                    <label>Color <input type="color" value={block.color} onChange={(event) => updateBlock(block.id, { color: event.target.value })} /></label>
                  </div>
                )}
              </article>
            )) : (
              <div className="blocks-empty">Add a block to generate a TypeScript game loop.</div>
            )}
          </div>
        ) : (
          <textarea
            aria-label={isHtmlProject ? 'Full game source code' : `${language} source code`}
            className="game-code-input"
            value={source}
            onChange={(event) => onChange(event.target.value)}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            wrap="off"
            onKeyDown={(event) => {
              if (event.key !== 'Tab') return
              event.preventDefault()
              const input = event.currentTarget
              const start = input.selectionStart
              const end = input.selectionEnd
              onChange(`${source.slice(0, start)}  ${source.slice(end)}`)
              requestAnimationFrame(() => input.setSelectionRange(start + 2, start + 2))
            }}
          />
        )}
      </section>
      <section className="game-code-preview">
        <div className="game-code-heading">
          <strong>{isHtmlProject || (previewDocument && !showGeneratedCode) ? 'Preview' : 'TypeScript output'}</strong>
          <span>
            {isHtmlProject
              ? previewDocument ? 'Sandboxed local preview' : 'Run your code to preview it'
              : previewDocument && !showGeneratedCode ? 'Sandboxed local preview' : 'Generated by Veyra'}
          </span>
          {!isHtmlProject && previewDocument && (
            <button className="code-output-toggle" onClick={() => setShowGeneratedCode((visible) => !visible)}>
              {showGeneratedCode ? 'Show preview' : 'Show TypeScript'}
            </button>
          )}
        </div>
        {previewDocument && (isHtmlProject || !showGeneratedCode) ? (
          <iframe
            title="Custom game preview"
            className="game-code-frame"
            sandbox="allow-scripts allow-pointer-lock"
            allow="fullscreen"
            srcDoc={previewDocument}
            ref={frameRef}
          />
        ) : !isHtmlProject ? (
          compilerError
            ? <pre className="compiler-error" role="alert">{compilerError}</pre>
            : <textarea className="game-code-input generated-typescript" aria-label="Generated TypeScript" value={typescriptOutput} readOnly spellCheck={false} />
        ) : (
          <div className="game-code-placeholder">
            <strong>Your game, your rules.</strong>
            <span>Write a complete HTML game and run it here. No collection goal or timer is imposed.</span>
          </div>
        )}
      </section>
    </div>
  )
}
