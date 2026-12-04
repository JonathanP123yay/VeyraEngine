import { useEffect, useRef } from 'react'

type Props = {
  source: string
  previewDocument: string | null
  onChange: (source: string) => void
  onRun: () => void
  onStop: () => void
  onError: (message: string) => void
}

function isGameErrorMessage(value: unknown): value is { type: 'veyra-game-error'; message: string } {
  return typeof value === 'object' && value !== null &&
    'type' in value && value.type === 'veyra-game-error' &&
    'message' in value && typeof value.message === 'string'
}

export default function GameCodeWorkspace({ source, previewDocument, onChange, onRun, onStop, onError }: Props) {
  const frameRef = useRef<HTMLIFrameElement>(null)

  useEffect(() => {
    const handleMessage = (event: MessageEvent<unknown>) => {
      if (event.source !== frameRef.current?.contentWindow || !isGameErrorMessage(event.data)) return
      onError(event.data.message.slice(0, 500))
    }
    window.addEventListener('message', handleMessage)
    return () => window.removeEventListener('message', handleMessage)
  }, [onError])

  return (
    <div className="game-code-workspace">
      <section className="game-code-editor">
        <div className="game-code-heading">
          <strong>Game source</strong>
          <span>HTML / CSS / JavaScript</span>
          <button className="play-button" onClick={previewDocument ? onStop : onRun}>
            {previewDocument ? 'Stop preview' : 'Run preview'}
          </button>
        </div>
        <textarea
          aria-label="Full game source code"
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
      </section>
      <section className="game-code-preview">
        <div className="game-code-heading">
          <strong>Preview</strong>
          <span>{previewDocument ? 'Sandboxed local preview' : 'Run your code to preview it'}</span>
        </div>
        {previewDocument ? (
          <iframe
            title="Custom game preview"
            className="game-code-frame"
            sandbox="allow-scripts allow-pointer-lock"
            allow="fullscreen"
            srcDoc={previewDocument}
            ref={frameRef}
          />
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
