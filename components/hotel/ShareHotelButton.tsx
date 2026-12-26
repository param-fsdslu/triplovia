'use client'

/**
 * Share this hotel. Phones open their own share sheet (WhatsApp, Messages, Instagram…); computers get a
 * small menu (WhatsApp, Copy link). The link is the plain hotel page, without the visitor's dates and guests.
 */
import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Share2, Whatsapp } from '@/components/icons'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

/** Clipboard API, else the older way (it is missing on plain-http pages and in some in-app browsers) */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const box = document.createElement('textarea')
    box.value = text
    box.style.position = 'fixed'
    box.style.opacity = '0'
    // Inside the open menu: it keeps the focus to itself, and a box outside it could not be selected
    const menu = document.activeElement?.closest<HTMLElement>('[role="menu"]')
    const focused = document.activeElement as HTMLElement | null
    ;(menu ?? document.body).appendChild(box)
    box.select()
    const copied = document.activeElement === box && document.execCommand('copy')
    focused?.focus()
    box.remove()
    return copied
  }
}

export function ShareHotelButton({ name, city }: { name: string; city?: string | null }) {
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const link = () => window.location.origin + window.location.pathname
  const text = `${name}${city ? `, ${city}` : ''} on Triplovia`

  /** True when the phone's share sheet took over */
  const shareNatively = () => {
    if (!navigator.share || !window.matchMedia('(pointer: coarse)').matches) return false
    navigator.share({ title: name, text, url: link() }).catch((error) => {
      // Closing the sheet is not a failure; anything else falls back to the menu
      if (error?.name !== 'AbortError') setOpen(true)
    })
    return true
  }

  const copy = async () => {
    setStatus((await copyText(link())) ? 'copied' : 'failed')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setStatus('idle'), 2500)
  }

  const itemClass = 'cursor-pointer gap-2.5 px-3 py-2'

  return (
    // Not modal: a modal menu locks scrolling, and the vanishing scrollbar makes the fixed navbar jump
    <DropdownMenu
      modal={false}
      open={open}
      onOpenChange={(next) => {
        if (next && shareNatively()) return
        setOpen(next)
      }}
    >
      <DropdownMenuTrigger
        aria-label={`Share ${name}`}
        className="inline-flex shrink-0 items-center gap-2 rounded-full py-1 text-sm font-semibold text-foreground outline-none transition-colors hover:text-primary focus-visible:ring-[3px] focus-visible:ring-primary/25"
      >
        <Share2 className="h-4 w-4 text-primary" />
        Share
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-40">
        <DropdownMenuItem
          className={itemClass}
          onSelect={() =>
            window.open(`https://wa.me/?text=${encodeURIComponent(`${text}\n${link()}`)}`, '_blank', 'noopener,noreferrer')
          }
        >
          <Whatsapp className="h-4 w-4 text-primary" />
          WhatsApp
        </DropdownMenuItem>
        {/* Stays open, to show that it worked */}
        <DropdownMenuItem
          className={itemClass}
          onSelect={(e) => {
            e.preventDefault()
            copy()
          }}
        >
          {status === 'copied' ? <Check className="h-4 w-4 text-primary" /> : <Copy className="h-4 w-4 text-primary" />}
          <span role="status">
            {status === 'copied' ? 'Link copied' : status === 'failed' ? 'Could not copy' : 'Copy link'}
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
