'use client'

/**
 * One optional paper on the "List your property" form (PAN card, GST certificate, licence): a drop area
 * that turns into the chosen file with Replace / Remove. The file stays in the browser until the form is
 * sent; big photos are shrunk here first (lib/utils/photo-upload.ts), a PDF must fit as it is.
 */
import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, FileText, Loader2, Upload } from '@/components/icons'
import { cn } from '@/lib/utils'
import {
  DOCUMENT_ACCEPT,
  DOCUMENT_MAX_BYTES,
  DOCUMENT_PHOTO_MAX_BYTES,
  formatFileSize,
  sniffDocumentType,
} from '@/lib/utils/listing-documents'
import { fitPhotoForUpload } from '@/lib/utils/photo-upload'

async function prepare(file: File): Promise<File> {
  const type = sniffDocumentType(new Uint8Array(await file.slice(0, 16).arrayBuffer()))
  if (!type) throw new Error('Use a JPG, PNG, WebP or PDF file.')
  if (type === 'application/pdf') {
    if (file.size > DOCUMENT_MAX_BYTES) throw new Error('This PDF is over 2.8 MB. Use a smaller one, or a photo of it.')
    return file
  }
  if (file.size > DOCUMENT_PHOTO_MAX_BYTES) throw new Error('This photo is over 15 MB. Please choose a smaller one.')
  return fitPhotoForUpload(file)
}

export function DocumentUpload({
  id,
  label,
  hint,
  file,
  onChange,
}: {
  id: string
  label: string
  hint: string
  file?: File
  onChange: (file: File | undefined) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [preview, setPreview] = useState<string | null>(null)

  useEffect(() => {
    if (!file?.type.startsWith('image/')) {
      setPreview(null)
      return
    }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const choose = async (picked?: File) => {
    if (!picked || busy) return
    setBusy(true)
    setError(null)
    try {
      onChange(await prepare(picked))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'This file could not be read.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={DOCUMENT_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          choose(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      {file ? (
        <div className="flex min-h-28 items-center gap-4 rounded-2xl border border-border p-4">
          <span className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-card">
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element -- a local preview, not a served image
              <img src={preview} alt="" className="h-full w-full object-cover" />
            ) : (
              <FileText className="h-10 w-10 text-primary" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />
              {label} added
            </p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {file.name} · {formatFileSize(file.size)}
            </p>
            <div className="mt-2 flex gap-4 text-sm font-semibold">
              <button type="button" disabled={busy} onClick={() => inputRef.current?.click()} aria-label={`Replace ${label}`} className="text-primary hover:underline">
                {busy ? 'Reading…' : 'Replace'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null)
                  onChange(undefined)
                }}
                aria-label={`Remove ${label}`}
                className="text-destructive hover:underline"
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            choose(e.dataTransfer.files?.[0])
          }}
          className={cn(
            'flex min-h-28 w-full items-center gap-4 rounded-2xl border border-dashed border-border p-4 text-left outline-none transition-colors',
            'hover:border-primary/50 focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-primary/25',
            dragging && 'border-primary bg-mint'
          )}
        >
          {busy ? <Loader2 className="h-7 w-7 shrink-0 animate-spin text-primary" /> : <Upload className="h-7 w-7 shrink-0 text-primary" />}
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-foreground">{busy ? 'Reading the file…' : `Upload ${label}`}</span>
            <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{hint}</span>
          </span>
        </button>
      )}
      {error && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
