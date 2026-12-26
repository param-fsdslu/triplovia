import { NextResponse } from 'next/server'
import { bunnyDocumentFiles, readHotelDocument } from '@/lib/db/hotel-documents'
import { createAdminClient } from '@/lib/db/server'
import { checkHotelAccess } from '@/lib/utils/admin'
import { documentExtension } from '@/lib/utils/listing-documents'
import { serverLog } from '@/lib/utils/server-log'

/** Opens a hotel's PAN card, GST certificate or licence: only for admins who manage that hotel */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; documentId: string }> }) {
  const { id, documentId } = await params
  const headers = { 'Cache-Control': 'private, no-store' }
  if (!(await checkHotelAccess(id))) {
    return NextResponse.json({ success: false, error: 'Not allowed' }, { status: 403, headers })
  }
  try {
    const found = await readHotelDocument(createAdminClient(), bunnyDocumentFiles(), id, documentId)
    if (!found) return NextResponse.json({ success: false, error: 'Document not found' }, { status: 404, headers })

    const { document, bytes } = found
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        ...headers,
        'Content-Type': document.content_type,
        // Our own name: the owner's file name is only shown as text
        'Content-Disposition': `inline; filename="${document.kind}.${documentExtension(document.content_type)}"`,
        'X-Content-Type-Options': 'nosniff',
        'X-Robots-Tag': 'noindex',
      },
    })
  } catch (error) {
    serverLog.error('Hotel document read failed:', error)
    return NextResponse.json({ success: false, error: 'Could not open the document' }, { status: 500, headers })
  }
}
