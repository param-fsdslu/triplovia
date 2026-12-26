'use client'

/**
 * Legal tab of the admin hotel page: GST number, legal name, registered address and the room GST
 * percentage (updateHotelLegal, lib/actions/admin/hotel-legal.ts). The percentage is charged on new
 * bookings at this hotel instead of the price slabs; left empty, the slabs apply.
 */
import { useState, useTransition } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Loader2 } from '@/components/icons'
import { updateHotelLegal } from '@/lib/actions/admin/hotel-legal'
import { isValidPan } from '@/lib/utils/property-listing'
import { GST_COMPANY_ADDRESS_MAX, GST_COMPANY_NAME_MAX, HOTEL_GST_RATE_MAX, isValidGstin, normalizeGstin } from '@/lib/utils'

interface HotelLegalFormProps {
  hotelId: string
  gstNumber?: string | null
  legalName?: string | null
  legalAddress?: string | null
  gstRate?: number | null
  panNumber?: string | null
}

export function HotelLegalForm({ hotelId, gstNumber, legalName, legalAddress, gstRate, panNumber }: HotelLegalFormProps) {
  const [form, setForm] = useState({
    gstNumber: gstNumber ?? '',
    legalName: legalName ?? '',
    legalAddress: legalAddress ?? '',
    gstRate: gstRate == null ? '' : String(gstRate),
    panNumber: panNumber ?? '',
  })
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [saving, startSaving] = useTransition()

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setForm((f) => ({ ...f, [key]: e.target.value }))
    setMessage(null)
  }

  const gstinError = form.gstNumber.trim() && !isValidGstin(form.gstNumber) ? 'Enter a valid 15-character GSTIN' : null
  const panError = form.panNumber.trim() && !isValidPan(form.panNumber) ? 'Enter a valid 10-character PAN' : null
  const rate = Number(form.gstRate)
  const rateError =
    form.gstRate.trim() && (!Number.isFinite(rate) || rate < 0 || rate > HOTEL_GST_RATE_MAX)
      ? `Enter a percentage between 0 and ${HOTEL_GST_RATE_MAX}`
      : null

  const save = (e: React.FormEvent) => {
    e.preventDefault()
    if (gstinError || rateError || panError) return
    startSaving(async () => {
      const result = await updateHotelLegal(hotelId, form)
      setMessage(result.success ? { ok: true, text: 'Legal details saved' } : { ok: false, text: result.error || 'Could not save' })
      if (result.success) setForm((f) => ({ ...f, gstNumber: f.gstNumber ? normalizeGstin(f.gstNumber) : '' }))
    })
  }

  return (
    <form onSubmit={save} className="max-w-2xl space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="legal-gstin">GST number (GSTIN)</Label>
          <Input
            id="legal-gstin"
            value={form.gstNumber}
            onChange={set('gstNumber')}
            placeholder="29ABCDE1234F1Z5"
            maxLength={20}
            autoComplete="off"
            className="uppercase"
            aria-invalid={!!gstinError}
          />
          {gstinError && <p className="text-xs text-destructive">{gstinError}</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="legal-gst-rate">GST on rooms (%)</Label>
          <Input
            id="legal-gst-rate"
            type="number"
            inputMode="decimal"
            min={0}
            max={HOTEL_GST_RATE_MAX}
            step="0.01"
            value={form.gstRate}
            onChange={set('gstRate')}
            placeholder="e.g. 12"
            aria-invalid={!!rateError}
          />
          {rateError && <p className="text-xs text-destructive">{rateError}</p>}
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="legal-pan">PAN number</Label>
        <Input
          id="legal-pan"
          value={form.panNumber}
          onChange={set('panNumber')}
          placeholder="ABCDE1234F"
          maxLength={14}
          autoComplete="off"
          className="uppercase placeholder:normal-case"
          aria-invalid={!!panError}
        />
        {panError && <p className="text-xs text-destructive">{panError}</p>}
      </div>

      <div className="space-y-2">
        <Label htmlFor="legal-name">Legal name</Label>
        <Input
          id="legal-name"
          value={form.legalName}
          onChange={set('legalName')}
          placeholder="Registered business name"
          maxLength={GST_COMPANY_NAME_MAX}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="legal-address">Registered address</Label>
        <Textarea
          id="legal-address"
          value={form.legalAddress}
          onChange={set('legalAddress')}
          placeholder="Address as on the GST registration"
          maxLength={GST_COMPANY_ADDRESS_MAX}
          rows={3}
        />
      </div>

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={saving || !!gstinError || !!rateError || !!panError} className="gap-2">
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          {saving ? 'Saving…' : 'Save legal details'}
        </Button>
        {message && (
          <p className={message.ok ? 'text-sm text-primary' : 'text-sm text-destructive'}>{message.text}</p>
        )}
      </div>
    </form>
  )
}
