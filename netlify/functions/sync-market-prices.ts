import type { Config } from '@netlify/functions'

export default async () => {
  const baseUrl = (process.env.URL || 'https://sekolahtaniorganik.netlify.app').replace(/\/$/, '')
  const cronSecret = process.env.CRON_SECRET
  const targetEndpoint = `${baseUrl}/api/sync-prices`

  console.log(`[Cron Sync] Memulai sinkronisasi harga ke: ${targetEndpoint}`)

  try {
    const res = await fetch(targetEndpoint, {
      method: 'GET',
      headers: {
        ...(cronSecret ? { Authorization: `Bearer ${cronSecret}` } : {}),
        'x-cron-source': 'netlify-scheduled-function',
      },
      signal: AbortSignal.timeout(25000),
    })

    const payload = await res.json().catch(() => ({}))
    console.log(`[Cron Sync] HTTP ${res.status}:`, JSON.stringify(payload))

    if (!res.ok) {
      return new Response(
        JSON.stringify({ ok: false, status: res.status, payload }),
        { status: res.status }
      )
    }

    return new Response(
      JSON.stringify({ ok: true, synced: payload }),
      { status: 200 }
    )
  } catch (error: any) {
    console.error('[Cron Sync] Gagal mengeksekusi fetch:', error?.message || error)
    return new Response(
      JSON.stringify({ ok: false, error: error?.message || 'Unknown error' }),
      { status: 500 }
    )
  }
}

export const config: Config = {
  // Setiap hari pukul 06:30 UTC = 13:30 WIB (setelah rilis harga harian Bapanas)
  schedule: '30 6 * * *',
}