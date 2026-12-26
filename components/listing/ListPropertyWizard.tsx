'use client'

/**
 * The step-by-step "List your property" form: type → property → contact → business → review.
 * Fields and checks: lib/utils/property-listing.ts. Submitting saves a pending hotel
 * (lib/actions/property-listing.ts) that admins complete in the panel; the papers picked in the legal
 * step are sent one by one right after it, so a failed upload never loses the listing.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { LocationFields } from '@/components/admin/LocationFields'
import { PhoneNumberInput } from '@/components/auth/PhoneNumberInput'
import {
  ArrowLeft,
  ArrowRight,
  BedDouble,
  Building2,
  Check,
  CheckCircle2,
  Hotel,
  House,
  KeyRound,
  Loader2,
  Lock,
  Phone,
  Store,
  WavesLadder,
  TreePalm,
  type LucideIcon,
} from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Link } from '@/i18n/routing'
import { locateMapsLink } from '@/lib/actions/maps-location'
import { submitPropertyListing, uploadListingDocument } from '@/lib/actions/property-listing'
import { CONTACT } from '@/lib/config/contact'
import { cn, GST_COMPANY_ADDRESS_MAX, GST_COMPANY_NAME_MAX } from '@/lib/utils'
import { LISTING_DOCUMENTS, listingDocumentLabel, type ListingDocumentKind } from '@/lib/utils/listing-documents'
import { formatPhone } from '@/lib/utils/phone'
import {
  googleMapsLink,
  LISTING_PROPERTY_TYPES,
  listingTypeLabel,
  panOfGstin,
  propertyListingSchema,
  VENDOR_AGREEMENT_VERSION,
  type PropertyListing,
} from '@/lib/utils/property-listing'
import { DocumentUpload } from './DocumentUpload'
import { VendorAgreementDialog } from './VendorAgreementDialog'

type Field = keyof PropertyListing

const TYPE_ICONS: Record<string, LucideIcon> = {
  hotel: Hotel,
  homestay: House,
  resort: TreePalm,
  villa: WavesLadder,
  guesthouse: KeyRound,
  apartment: Building2,
  hostel: BedDouble,
}

const STEPS: Array<{ label: string; title: string; description: string; fields: Field[] }> = [
  {
    label: 'Property type',
    title: 'What are you listing?',
    description: 'Choose the type that fits your property best.',
    fields: ['propertyType'],
  },
  {
    label: 'Property details',
    title: 'Property details',
    description: 'The name and exact location guests will travel to.',
    fields: ['propertyName', 'mapsLink', 'address', 'state', 'district', 'city', 'postalCode', 'additionalDetails'],
  },
  {
    label: 'Contact details',
    title: 'Contact details',
    description: 'The person we should speak to about this property.',
    fields: ['contactName', 'contactPhone', 'contactEmail'],
  },
  {
    label: 'Legal & business',
    title: 'Legal & business details',
    description: 'Used by our team to verify the property and for billing.',
    fields: ['businessName', 'registeredAddress', 'gstin', 'pan'],
  },
  {
    label: 'Review',
    title: 'Review and submit',
    description: 'Check the details before you send them.',
    fields: [],
  },
]
const LAST = STEPS.length - 1

function FieldBox({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string
  label: string
  error?: string
  hint?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : (
        hint && <div className="text-xs leading-relaxed text-muted-foreground">{hint}</div>
      )}
    </div>
  )
}

/** A titled group of fields, with a hairline between groups */
function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="border-t border-border pt-8 first:border-t-0 first:pt-0">
      <h3 className="text-base font-bold text-foreground">{title}</h3>
      {note && <p className="mt-1 text-sm text-muted-foreground">{note}</p>}
      <div className="mt-5 space-y-5">{children}</div>
    </section>
  )
}

function ReviewSection({
  title,
  rows,
  onEdit,
  disabled,
}: {
  title: string
  rows: Array<[string, string]>
  onEdit: () => void
  disabled: boolean
}) {
  return (
    <section className="border-t border-border py-7 first:border-t-0 first:pt-0">
      <div className="flex items-center justify-between gap-4">
        <h3 className="text-base font-bold text-foreground">{title}</h3>
        <button
          type="button"
          onClick={onEdit}
          disabled={disabled}
          aria-label={`Edit ${title.toLowerCase()}`}
          className="text-sm font-semibold text-primary hover:underline"
        >
          Edit
        </button>
      </div>
      <dl className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[11rem_minmax(0,1fr)]">
        {rows.map(([label, value]) => (
          <div key={label} className="sm:contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className={cn('whitespace-pre-line break-words', value ? 'font-medium text-foreground' : 'text-muted-foreground')}>
              {value || 'Not provided'}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export function ListPropertyWizard() {
  const [step, setStep] = useState(0)
  const [confirmed, setConfirmed] = useState(false)
  const [agreementOpen, setAgreementOpen] = useState(false)
  /** Filling state, district, town and PIN from the pasted Maps link */
  const [locating, setLocating] = useState<'idle' | 'looking' | 'filled' | 'partial' | 'failed'>('idle')
  const locatedLink = useRef('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const [sentName, setSentName] = useState<string | null>(null)
  const [files, setFiles] = useState<Partial<Record<ListingDocumentKind, File>>>({})
  /** What the button says while sending */
  const [progress, setProgress] = useState('Submitting…')
  /** Papers that did not go through after the listing was saved */
  const [failedDocs, setFailedDocs] = useState<ListingDocumentKind[]>([])
  const submissionId = useRef('')
  const trapRef = useRef<HTMLInputElement>(null)
  const topRef = useRef<HTMLDivElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const moved = useRef(false)

  const {
    control,
    register,
    trigger,
    watch,
    getValues,
    setValue,
    formState: { errors },
  } = useForm<PropertyListing>({
    resolver: zodResolver(propertyListingSchema),
    mode: 'onTouched',
    defaultValues: {
      propertyType: '',
      propertyName: '',
      mapsLink: '',
      address: '',
      state: 'Karnataka',
      district: '',
      city: '',
      postalCode: '',
      additionalDetails: '',
      contactName: '',
      contactPhone: '',
      contactEmail: '',
      businessName: '',
      registeredAddress: '',
      gstin: '',
      pan: '',
    },
  })
  const values = watch()

  // Each new step starts at its top, with the heading read out
  useEffect(() => {
    if (!moved.current) return
    topRef.current?.scrollIntoView({ block: 'start' })
    headingRef.current?.focus({ preventScroll: true })
  }, [step, sentName])

  const goTo = (next: number) => {
    moved.current = true
    setSendError(null)
    setStep(next)
  }

  const setLocation = useCallback(
    (field: 'state' | 'district' | 'city', value: string) => setValue(field, value, { shouldValidate: value !== '' }),
    [setValue]
  )

  // A new Maps link fills in the place; the owner can still change it. Runs once per link, a moment after typing stops
  const mapsLink = googleMapsLink(values.mapsLink)
  useEffect(() => {
    if (!mapsLink || mapsLink === locatedLink.current) return
    let current = true
    const timer = setTimeout(async () => {
      setLocating('looking')
      const result = await locateMapsLink(mapsLink).catch(() => null)
      if (!current) return
      locatedLink.current = mapsLink
      const place = result?.place
      if (!place) {
        setLocating('failed')
        return
      }
      const fill = { shouldValidate: true, shouldDirty: true }
      // All four together, so nothing is left over from an earlier link
      setValue('state', place.state, fill)
      setValue('district', place.district, { ...fill, shouldValidate: !!place.district })
      setValue('city', place.city, { ...fill, shouldValidate: !!place.city })
      setValue('postalCode', place.postalCode, { ...fill, shouldValidate: !!place.postalCode })
      setLocating(place.district && place.city && place.postalCode ? 'filled' : 'partial')
    }, 500)
    return () => {
      current = false
      clearTimeout(timer)
      setLocating((s) => (s === 'looking' ? 'idle' : s))
    }
  }, [mapsLink, setValue])

  const fullAddress = () => {
    const v = getValues()
    return [v.address, v.city, v.district, `${v.state} ${v.postalCode}`.trim()].filter(Boolean).join(', ')
  }

  const setFile = (kind: ListingDocumentKind) => (file: File | undefined) => setFiles((all) => ({ ...all, [kind]: file }))

  /** Sends the papers of a saved listing; what fails can be tried again from the last screen */
  const sendDocuments = async (kinds: ListingDocumentKind[]) => {
    const failed: ListingDocumentKind[] = []
    for (const kind of kinds) {
      const file = files[kind]
      if (!file) continue
      setProgress(`Uploading ${listingDocumentLabel(kind)}…`)
      const body = new FormData()
      body.set('file', file)
      const result = await uploadListingDocument(submissionId.current, kind, body).catch(() => null)
      if (!result?.success) failed.push(kind)
    }
    setFailedDocs(failed)
  }

  const retryDocuments = async () => {
    setSending(true)
    await sendDocuments(failedDocs)
    setSending(false)
  }

  const submit = async () => {
    // Anything edited after its step was passed is checked again
    for (let i = 0; i < LAST; i++) {
      if (!(await trigger(STEPS[i].fields))) {
        goTo(i)
        return
      }
    }
    // Kept across retries, so a listing whose answer got lost isn't saved twice
    submissionId.current ||= crypto.randomUUID()
    setSending(true)
    setProgress('Submitting…')
    setSendError(null)
    try {
      const listing = getValues()
      const result = await submitPropertyListing(submissionId.current, listing, VENDOR_AGREEMENT_VERSION, trapRef.current?.value)
      if (result.success) {
        await sendDocuments(LISTING_DOCUMENTS.map((d) => d.kind))
        moved.current = true
        setSentName(listing.propertyName.trim())
      } else {
        setSendError(result.error || 'Could not send your property. Please try again.')
      }
    } catch {
      setSendError('Could not send your property. Check your connection and try again.')
    } finally {
      setSending(false)
    }
  }

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (sending) return
    if (step < LAST) {
      if (await trigger(STEPS[step].fields, { shouldFocus: true })) goTo(step + 1)
    } else if (confirmed) {
      await submit()
    }
  }

  /** aria + id props for a text field */
  const field = (name: Field) => ({
    id: name,
    'aria-invalid': !!errors[name],
    'aria-describedby': errors[name] ? `${name}-error` : undefined,
    ...register(name),
  })

  if (sentName) {
    return (
      <div ref={topRef} className="scroll-mt-28 px-2 py-14 text-center sm:py-20">
        <CheckCircle2 className="mx-auto h-14 w-14 text-primary" />
        <h2 ref={headingRef} tabIndex={-1} className="mt-6 text-2xl font-bold text-foreground outline-none sm:text-3xl">
          Thank you. We have received your property
        </h2>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted-foreground sm:text-base">
          The Triplovia team will contact you within <span className="font-semibold text-foreground">48 hours</span> about{' '}
          <span className="font-semibold text-foreground">{sentName}</span>, to confirm the details, rooms, prices and photos
          before it goes live.
        </p>
        {failedDocs.length > 0 && (
          <div role="alert" className="mx-auto mt-6 max-w-md rounded-2xl border border-destructive/30 p-4 text-sm leading-relaxed text-foreground">
            Your property is saved, but we could not upload:{' '}
            <span className="font-semibold">{failedDocs.map(listingDocumentLabel).join(', ')}</span>. Try again, or our
            team will ask you for it.
            <div className="mt-3">
              <Button type="button" variant="outline" onClick={retryDocuments} disabled={sending}>
                {sending && <Loader2 className="h-4 w-4 animate-spin" />}
                {sending ? progress : 'Try the upload again'}
              </Button>
            </div>
          </div>
        )}
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <Button asChild size="lg">
            <Link href="/">Back to home</Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <a href={`tel:${CONTACT.phone}`}>
              <Phone className="h-4 w-4" />
              Call {CONTACT.phoneDisplay}
            </a>
          </Button>
        </div>
      </div>
    )
  }

  const current = STEPS[step]
  const locationError = errors.state?.message || errors.district?.message || errors.city?.message

  return (
    <div ref={topRef} className="mt-6 grid scroll-mt-24 gap-5 sm:mt-8 lg:grid-cols-[208px_minmax(0,1fr)] lg:items-start lg:gap-12">
      {/* Phones and tablets: one line and a bar */}
      <div className="lg:hidden">
        <p className="text-sm text-muted-foreground">
          Step {step + 1} of {STEPS.length} · <span className="font-semibold text-foreground">{current.label}</span>
        </p>
        <div className="mt-3 flex gap-1.5" aria-hidden="true">
          {STEPS.map((s, i) => (
            <span key={s.label} className={cn('h-1 flex-1 rounded-full', i <= step ? 'bg-primary' : 'bg-border')} />
          ))}
        </div>
      </div>

      <aside className="hidden lg:sticky lg:top-28 lg:block">
        <nav aria-label="Listing steps">
          <ol className="border-l border-border">
            {STEPS.map((s, i) => (
              <li key={s.label}>
                <button
                  type="button"
                  onClick={() => goTo(i)}
                  disabled={i >= step || sending}
                  aria-current={i === step ? 'step' : undefined}
                  className={cn(
                    '-ml-px flex w-full items-center gap-3 border-l-2 py-3 pl-5 text-left text-sm outline-none transition-colors focus-visible:text-primary enabled:hover:text-primary',
                    i === step ? 'border-primary font-semibold text-foreground' : 'border-transparent text-muted-foreground'
                  )}
                >
                  <span className="flex w-4 shrink-0 justify-center tabular-nums">
                    {i < step ? <Check className="h-4 w-4 text-primary" /> : i + 1}
                  </span>
                  {s.label}
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <p className="mt-8 text-sm leading-relaxed text-muted-foreground">
          Need help?
          <br />
          <a href={`tel:${CONTACT.phone}`} className="font-semibold text-primary hover:underline">
            {CONTACT.phoneDisplay}
          </a>
        </p>
      </aside>

      <form onSubmit={onSubmit} noValidate className="min-w-0 max-w-3xl">
        <header>
          <h2 ref={headingRef} tabIndex={-1} className="text-xl font-bold text-foreground outline-none sm:text-2xl">
            {current.title}
          </h2>
          <p className="mt-1.5 text-sm text-muted-foreground">{current.description}</p>
        </header>

        {/* Bots fill this in; people never see it */}
        <div className="hidden" aria-hidden="true">
          <input ref={trapRef} type="text" name="listing_extra_note" tabIndex={-1} autoComplete="off" />
        </div>

        <div className="pb-8 pt-7">
          {step === 0 && (
            <fieldset>
              <legend className="sr-only">Property type</legend>
              <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-6 xl:grid-cols-4">
                {LISTING_PROPERTY_TYPES.map((type) => {
                  const Icon = TYPE_ICONS[type.value] ?? Store
                  return (
                    <label
                      key={type.value}
                      // A click or tap goes straight on. Arrow keys only move the choice (they click the input itself)
                      onClick={(e) => {
                        if (e.target instanceof HTMLInputElement) return
                        e.preventDefault()
                        setValue('propertyType', type.value, { shouldValidate: true })
                        goTo(1)
                      }}
                      className={cn(
                        'group relative flex cursor-pointer flex-col items-center rounded-2xl px-3 py-6 text-center transition-colors',
                        'hover:bg-mint has-checked:bg-mint',
                        'has-focus-visible:ring-[3px] has-focus-visible:ring-primary/25'
                      )}
                    >
                      <input type="radio" value={type.value} className="sr-only" {...register('propertyType')} />
                      <Icon className="h-14 w-14 text-primary" />
                      <span className="mt-4 font-heading text-base font-bold text-foreground">{type.label}</span>
                      <span className="mt-1 text-xs leading-relaxed text-muted-foreground">{type.hint}</span>
                      <CheckCircle2 className="absolute right-3 top-3 hidden h-5 w-5 text-primary group-has-checked:block" />
                    </label>
                  )
                })}
              </div>
              {errors.propertyType && (
                <p role="alert" className="mt-4 text-sm text-destructive">
                  {errors.propertyType.message}
                </p>
              )}
            </fieldset>
          )}

          {step === 1 && (
            <div className="space-y-6">
              <FieldBox id="propertyName" label="Property name *" error={errors.propertyName?.message}>
                <Input {...field('propertyName')} placeholder="e.g. Sea View Homestay" className="h-12 px-4" maxLength={120} />
              </FieldBox>
              <FieldBox
                id="mapsLink"
                label="Google Maps link *"
                error={errors.mapsLink?.message}
                hint={
                  <span role="status">
                    {locating === 'looking' ? (
                      <span className="inline-flex items-center gap-1.5">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                        Finding the location…
                      </span>
                    ) : locating === 'filled' ? (
                      'State, district, city and PIN code are filled in below from your link (map data © OpenStreetMap). Please check them.'
                    ) : locating === 'partial' ? (
                      'We filled in what we could from your link (map data © OpenStreetMap). Please complete the rest below.'
                    ) : locating === 'failed' ? (
                      'We could not read the location from this link. Please fill it in below.'
                    ) : (
                      'In Google Maps, open your property, tap Share, then copy the link and paste it here.'
                    )}
                  </span>
                }
              >
                <Input {...field('mapsLink')} inputMode="url" placeholder="https://maps.app.goo.gl/…" className="h-12 px-4" />
              </FieldBox>
              {/* State, district, city and PIN code two by two: LocationFields' own grid is flattened into this one */}
              <div className="grid gap-5 sm:grid-cols-2 [&>.grid]:contents! [&_[data-slot=input]]:h-12 [&_[data-slot=select-trigger]]:h-12! [&_[data-slot=select-trigger]]:px-4">
                <LocationFields
                  country="India"
                  state={values.state}
                  district={values.district}
                  city={values.city}
                  onChange={setLocation}
                />
                <FieldBox id="postalCode" label="PIN code *" error={errors.postalCode?.message}>
                  <Input {...field('postalCode')} inputMode="numeric" maxLength={6} placeholder="581334" className="px-4" />
                </FieldBox>
                {locationError && (
                  <p role="alert" className="text-xs text-destructive sm:col-span-2">
                    {locationError}
                  </p>
                )}
              </div>
              <FieldBox id="address" label="Complete property address *" error={errors.address?.message}>
                <Textarea
                  {...field('address')}
                  rows={2}
                  maxLength={300}
                  placeholder="Building name or number, street, area, landmark"
                  className="px-4"
                />
              </FieldBox>
              <FieldBox id="additionalDetails" label="Additional details (optional)" error={errors.additionalDetails?.message}>
                <Textarea
                  {...field('additionalDetails')}
                  rows={4}
                  maxLength={2000}
                  placeholder="Number of rooms, amenities, nearby places, anything else we should know"
                  className="px-4"
                />
              </FieldBox>
            </div>
          )}

          {step === 2 && (
            <div className="grid gap-5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <FieldBox id="contactName" label="Full name *" error={errors.contactName?.message}>
                    <Input {...field('contactName')} autoComplete="name" maxLength={100} placeholder="Owner or manager" className="h-12 px-4" />
                </FieldBox>
              </div>
              <FieldBox
                id="contactPhone"
                label="Contact number *"
                error={errors.contactPhone?.message}
                hint="We call this number to finish your listing."
              >
                <Controller
                  control={control}
                  name="contactPhone"
                  render={({ field: phone }) => (
                    <PhoneNumberInput
                      id="contactPhone"
                      defaultValue={phone.value}
                      onValueChange={(e164) => {
                        if ((e164 ?? '') !== phone.value) setValue('contactPhone', e164 ?? '', { shouldValidate: !!e164 })
                      }}
                    />
                  )}
                />
              </FieldBox>
              <FieldBox id="contactEmail" label="Email address *" error={errors.contactEmail?.message}>
                  <Input
                    {...field('contactEmail')}
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    className="h-12 px-4"
                  />
              </FieldBox>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-8">
              <Section title="Registered business">
                <FieldBox
                  id="businessName"
                  label="Registered company / business name *"
                  error={errors.businessName?.message}
                  hint="No registered business? Enter the owner's name as on the PAN card."
                >
                  <Input
                    {...field('businessName')}
                    autoComplete="organization"
                    maxLength={GST_COMPANY_NAME_MAX}
                    className="h-12 px-4"
                  />
                </FieldBox>
                <FieldBox
                  id="registeredAddress"
                  label="Registered address *"
                  error={errors.registeredAddress?.message}
                  hint={
                    <button
                      type="button"
                      className="font-semibold text-primary hover:underline"
                      onClick={() =>
                        setValue('registeredAddress', fullAddress().slice(0, GST_COMPANY_ADDRESS_MAX), { shouldValidate: true })
                      }
                    >
                      Use the property address
                    </button>
                  }
                >
                  <Textarea {...field('registeredAddress')} rows={3} maxLength={GST_COMPANY_ADDRESS_MAX} className="px-4" />
                </FieldBox>
              </Section>

              <Section title="PAN" note="The PAN of the business, or of the owner.">
                <div className="grid gap-5 xl:grid-cols-2">
                  <FieldBox id="pan" label="PAN number *" error={errors.pan?.message}>
                    <Input
                      {...field('pan')}
                      autoComplete="off"
                      maxLength={14}
                      placeholder="ABCDE1234F"
                      className="h-12 px-4 uppercase"
                    />
                  </FieldBox>
                  <DocumentUpload
                    id="panFile"
                    label="PAN card"
                    hint="Optional. Photo or PDF, up to 2.8 MB (bigger photos are resized)."
                    file={files.pan}
                    onChange={setFile('pan')}
                  />
                </div>
              </Section>

              <Section title="GST" note="Skip this if the business is not registered for GST.">
                <div className="grid gap-5 xl:grid-cols-2">
                  <FieldBox id="gstin" label="GSTIN (optional)" error={errors.gstin?.message}>
                    <Input
                      {...field('gstin')}
                      {...register('gstin', {
                        onBlur: () => {
                          const pan = panOfGstin(getValues('gstin'))
                          if (pan && !getValues('pan')) setValue('pan', pan, { shouldValidate: true })
                        },
                      })}
                      autoComplete="off"
                      maxLength={20}
                      placeholder="29ABCDE1234F1Z5"
                      className="h-12 px-4 uppercase"
                    />
                  </FieldBox>
                  <DocumentUpload
                    id="gstFile"
                    label="GST certificate"
                    hint="Optional. Photo or PDF, up to 2.8 MB (bigger photos are resized)."
                    file={files.gst}
                    onChange={setFile('gst')}
                  />
                </div>
              </Section>

              <Section title="Other licence" note="Optional: your trade licence or tourism department registration.">
                <DocumentUpload
                  id="licenceFile"
                  label="Trade or tourism licence"
                  hint="Photo or PDF, up to 2.8 MB (bigger photos are resized)."
                  file={files.licence}
                  onChange={setFile('licence')}
                />
              </Section>

              <p className="flex items-start gap-2.5 text-sm leading-relaxed text-muted-foreground">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                Your PAN, GSTIN and documents are kept private. Only the admins who manage your property can open them.
              </p>
            </div>
          )}

          {step === LAST && (
            <div>
              <ReviewSection
                title="Property details"
                onEdit={() => goTo(1)}
                disabled={sending}
                rows={[
                  ['Property name', values.propertyName],
                  ['Property type', listingTypeLabel(values.propertyType)],
                  ['Address', fullAddress()],
                  ['Google Maps link', values.mapsLink],
                  ['Additional details', values.additionalDetails],
                ]}
              />
              <ReviewSection
                title="Contact details"
                onEdit={() => goTo(2)}
                disabled={sending}
                rows={[
                  ['Full name', values.contactName],
                  ['Contact number', formatPhone(values.contactPhone)],
                  ['Email address', values.contactEmail],
                ]}
              />
              <ReviewSection
                title="Legal & business details"
                onEdit={() => goTo(3)}
                disabled={sending}
                rows={[
                  ['Business name', values.businessName],
                  ['Registered address', values.registeredAddress],
                  ['PAN number', values.pan.toUpperCase()],
                  ['GSTIN', values.gstin.toUpperCase()],
                  ...LISTING_DOCUMENTS.map(({ kind, label }): [string, string] => [label, files[kind]?.name ?? '']),
                ]}
              />
              {/* Ticking opens the agreement; "I agree" there ticks the box */}
              <div className="flex items-start gap-3 border-t border-border pt-6 text-sm leading-relaxed text-foreground">
                <Checkbox
                  id="agreement"
                  checked={confirmed}
                  onCheckedChange={(v) => (v === true ? setAgreementOpen(true) : setConfirmed(false))}
                  disabled={sending}
                  aria-labelledby="agreement-text"
                  className="mt-0.5 bg-card"
                />
                <p id="agreement-text">
                  These details are correct, I am authorised to list this property, and I have read and agree to the{' '}
                  <button
                    type="button"
                    onClick={() => setAgreementOpen(true)}
                    className="font-semibold text-primary underline underline-offset-2 hover:text-primary-hover"
                  >
                    Master Vendor Agreement
                  </button>
                  .
                </p>
              </div>
              <VendorAgreementDialog
                open={agreementOpen}
                onOpenChange={setAgreementOpen}
                onAgree={() => {
                  setConfirmed(true)
                  setAgreementOpen(false)
                }}
              />
            </div>
          )}

          {sendError && (
            <p role="alert" className="mt-5 text-sm font-medium text-destructive">
              {sendError}
            </p>
          )}
        </div>

        {/* The first step moves on by itself; its button is for coming back to it and for keyboards */}
        <div className={cn('flex items-center justify-between gap-3 border-t border-border pt-6', step === 0 && !values.propertyType && 'hidden')}>
          {step > 0 ? (
            <Button type="button" variant="ghost" size="lg" onClick={() => goTo(step - 1)} disabled={sending}>
              <ArrowLeft className="h-4 w-4" />
              Back
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" size="lg" className="h-12 px-7" disabled={sending || (step === LAST && !confirmed)}>
            {step < LAST ? (
              <>
                Continue
                <ArrowRight className="h-4 w-4" />
              </>
            ) : sending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {progress}
              </>
            ) : (
              'Submit property'
            )}
          </Button>
        </div>
      </form>
    </div>
  )
}
