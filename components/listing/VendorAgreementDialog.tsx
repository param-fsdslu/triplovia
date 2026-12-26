'use client'

/**
 * The Master Vendor Agreement, read and accepted at the end of the "List your property" form. The text is
 * built from the Word document by scripts/build-vendor-agreement.py and loaded when first opened.
 */
import { useEffect, useState } from 'react'
import { Loader2 } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

type Run = [string, number]
type Block = { k: 'h' | 'p' | 'li'; r: Run[]; c?: number } | { k: 't'; rows: Run[][][][] }

function Runs({ runs }: { runs: Run[] }) {
  return (
    <>
      {runs.map(([text, bold], i) =>
        bold ? (
          <strong key={i} className="font-semibold text-foreground">
            {text}
          </strong>
        ) : (
          <span key={i}>{text}</span>
        )
      )}
    </>
  )
}

/** "⇥4.1⇥Text" and "⇥(a)⇥Text": the number in its own column */
function splitNumber(runs: Run[]): { number: string | null; rest: Run[] } {
  const match = runs.map(([text]) => text).join('').match(/^\s*(\d+(?:\.\d+)?\.?|[A-Z]\.|\([a-z]\))\t/)
  if (!match) return { number: null, rest: runs }
  let skip = match[0].length
  const rest: Run[] = []
  for (const [text, bold] of runs) {
    const cut = Math.min(skip, text.length)
    skip -= cut
    if (text.length > cut) rest.push([text.slice(cut), bold])
  }
  return { number: match[1], rest }
}

function AgreementBlock({ block }: { block: Block }) {
  if (block.k === 't') {
    const columns = Math.max(...block.rows.map((row) => row.length))
    return (
      <div className="overflow-x-auto">
        <table className={cn('w-full border-collapse text-left', columns > 4 && 'min-w-[48rem]')}>
          <tbody>
            {block.rows.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j} colSpan={row.length === 1 ? columns : undefined} className="border border-border px-3 py-2 align-top">
                    {cell.map((runs, n) => (
                      <p key={n} className="whitespace-pre-wrap break-words">
                        <Runs runs={runs} />
                      </p>
                    ))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }
  const { number, rest } = splitNumber(block.r)
  if (block.k === 'h') {
    return (
      <h3 className="pt-5 text-base font-bold text-foreground">
        {number && `${number} `}
        <Runs runs={rest} />
      </h3>
    )
  }
  if (number) {
    return (
      <div className="flex gap-3">
        <span className="w-8 shrink-0 tabular-nums">{number}</span>
        <p className="min-w-0 flex-1 whitespace-pre-line break-words">
          <Runs runs={rest} />
        </p>
      </div>
    )
  }
  return (
    <p className={cn('whitespace-pre-line break-words', block.c && 'text-center', block.k === 'li' && 'relative pl-11 before:absolute before:left-5 before:content-["•"]')}>
      <Runs runs={block.r} />
    </p>
  )
}

export function VendorAgreementDialog({
  open,
  onOpenChange,
  onAgree,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onAgree: () => void
}) {
  const [blocks, setBlocks] = useState<Block[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!open || blocks) return
    setFailed(false)
    import('@/lib/data/vendor-agreement.json').then(
      (data) => setBlocks((data.default ?? data) as unknown as Block[]),
      () => setFailed(true)
    )
  }, [open, blocks])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[88dvh] flex-col gap-0 overflow-hidden rounded-2xl bg-card p-0 sm:max-w-3xl">
        <DialogHeader className="border-b border-border px-5 py-4 pr-12 text-left sm:px-8">
          <DialogTitle>Master Vendor Agreement</DialogTitle>
          <DialogDescription>
            Commission, payout and cancellation terms (Annexures A and B) are filled in with you before your property goes live.
          </DialogDescription>
        </DialogHeader>
        <div tabIndex={0} role="region" aria-label="Agreement text" className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-6 text-sm leading-relaxed text-muted-foreground outline-none sm:px-8">
          {blocks ? (
            blocks.map((block, i) => <AgreementBlock key={i} block={block} />)
          ) : failed ? (
            <p role="alert" className="text-destructive">The agreement could not be loaded. Close this and try again.</p>
          ) : (
            <Loader2 className="mx-auto mt-16 h-7 w-7 animate-spin text-primary" />
          )}
        </div>
        <div className="flex justify-end gap-3 border-t border-border px-5 py-4 sm:px-8">
          <Button type="button" variant="ghost" size="lg" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button type="button" size="lg" disabled={!blocks} onClick={onAgree}>
            I agree
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
