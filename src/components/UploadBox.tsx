import { useRef, useState } from 'react'

interface Props {
  label: string
  hint: string
  preview: string | null
  busy: boolean
  progress: number
  onFile: (f: File) => void
}

export function UploadBox({ label, hint, preview, busy, progress, onFile }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [drag, setDrag] = useState(false)

  const take = (files: FileList | null) => {
    const f = files?.[0]
    if (f && f.type.startsWith('image/')) onFile(f)
  }

  return (
    <div
      className={`upload${drag ? ' drag' : ''}${preview ? ' has' : ''}`}
      onDragOver={(e) => {
        e.preventDefault()
        setDrag(true)
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDrag(false)
        take(e.dataTransfer.files)
      }}
    >
      {preview && <img src={preview} alt="Your screenshot" className="thumb" />}
      <div className="upload-body">
        <strong>{label}</strong>
        <p>{hint}</p>
        <button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? 'Reading…' : preview ? 'Use another screenshot' : 'Choose screenshot'}
        </button>
        {busy && (
          <div className="bar" role="progressbar" aria-valuenow={Math.round(progress * 100)}>
            <i style={{ width: `${Math.max(6, progress * 100)}%` }} />
          </div>
        )}
        <input
          ref={input}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            take(e.target.files)
            e.target.value = ''
          }}
        />
      </div>
    </div>
  )
}
