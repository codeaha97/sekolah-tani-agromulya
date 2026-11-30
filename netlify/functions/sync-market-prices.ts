import type { Config } from '@netlify/functions'

export default async () => {
  const baseUrl = process.env.URL || 'https://sekolahtaniorganik.netlify.app'
  const cronSecret = process.env.CRON_SECRET

  await fetch(`${baseUrl}/api/sync-prices`, {
    method: 'GET',
    headers: cronSecret ? { Authorization: `Bearer ${cronSecret}` } : {},
  })
}

export const config: Config = {
  // Setiap hari pukul 06:30 UTC = 13:30 WIB (setelah rilis harga harian Bapanas)
  schedule: '30 6 * * *',
}