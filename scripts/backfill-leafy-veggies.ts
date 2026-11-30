import { createClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY!

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false },
})

const VEGGIE_BASELINES: Record<
  string,
  { 'DI Yogyakarta': number; 'DKI Jakarta': number; pattern: number[] }
> = {
  'Timun Baby': {
    'DI Yogyakarta': 9500,
    'DKI Jakarta': 13000,
    pattern: [1.12, 1.15, 1.2, 1.08, 0.95, 0.9, 0.88, 0.9, 0.95, 1.0, 1.08, 1.15],
  },
  Sawi: {
    'DI Yogyakarta': 7500,
    'DKI Jakarta': 11000,
    pattern: [1.15, 1.12, 1.15, 1.05, 0.92, 0.88, 0.85, 0.88, 0.94, 1.0, 1.1, 1.18],
  },
  Pakcoy: {
    'DI Yogyakarta': 11000,
    'DKI Jakarta': 15500,
    pattern: [1.12, 1.1, 1.15, 1.05, 0.95, 0.9, 0.88, 0.9, 0.95, 1.02, 1.08, 1.15],
  },
  'Labu Siam': {
    'DI Yogyakarta': 7000,
    'DKI Jakarta': 10000,
    pattern: [1.08, 1.1, 1.15, 1.08, 0.95, 0.9, 0.88, 0.9, 0.94, 0.98, 1.05, 1.1],
  },
  Terong: {
    'DI Yogyakarta': 8500,
    'DKI Jakarta': 12000,
    pattern: [1.12, 1.1, 1.18, 1.06, 0.92, 0.88, 0.85, 0.88, 0.94, 1.0, 1.08, 1.15],
  },
  'Kacang Panjang': {
    'DI Yogyakarta': 10000,
    'DKI Jakarta': 14000,
    pattern: [1.15, 1.12, 1.2, 1.08, 0.92, 0.86, 0.84, 0.88, 0.95, 1.02, 1.1, 1.18],
  },
  'Daun Bawang': {
    'DI Yogyakarta': 16000,
    'DKI Jakarta': 22000,
    pattern: [1.18, 1.15, 1.22, 1.1, 0.92, 0.88, 0.85, 0.88, 0.94, 1.02, 1.12, 1.2],
  },
  Buncis: {
    'DI Yogyakarta': 12500,
    'DKI Jakarta': 16500,
    pattern: [1.15, 1.12, 1.18, 1.08, 0.94, 0.88, 0.85, 0.88, 0.94, 1.0, 1.08, 1.16],
  },
  Bayam: {
    'DI Yogyakarta': 7000,
    'DKI Jakarta': 10500,
    pattern: [1.15, 1.15, 1.15, 1.05, 0.92, 0.88, 0.86, 0.88, 0.94, 1.0, 1.1, 1.18],
  },
  Kangkung: {
    'DI Yogyakarta': 6500,
    'DKI Jakarta': 9500,
    pattern: [1.15, 1.15, 1.15, 1.05, 0.92, 0.88, 0.86, 0.88, 0.94, 1.0, 1.1, 1.18],
  },
  Kemangi: {
    'DI Yogyakarta': 14000,
    'DKI Jakarta': 19000,
    pattern: [1.1, 1.12, 1.18, 1.08, 0.95, 0.9, 0.88, 0.9, 0.95, 1.0, 1.06, 1.12],
  },
  Kenikir: {
    'DI Yogyakarta': 9000,
    'DKI Jakarta': 13500,
    pattern: [1.1, 1.1, 1.15, 1.06, 0.95, 0.9, 0.88, 0.9, 0.95, 1.0, 1.06, 1.12],
  },
}

function generateWeeklyDates(): string[] {
  const dates: string[] = []
  const now = new Date()
  const todayStr = now.toISOString().split('T')[0]

  for (let m = 11; m >= 0; m--) {
    const d = new Date(now.getFullYear(), now.getMonth() - m, 1)
    const y = d.getFullYear()
    const mo = String(d.getMonth() + 1).padStart(2, '0')
    for (const day of ['01', '08', '15', '22']) {
      const candidate = `${y}-${mo}-${day}`
      if (candidate <= todayStr) dates.push(candidate)
    }
  }
  return dates
}

async function main() {
  const weeklyDates = generateWeeklyDates()
  const currentMonthIdx = new Date().getMonth()
  const records: any[] = []

  for (const region of ['DI Yogyakarta', 'DKI Jakarta'] as const) {
    for (const [commodity, cfg] of Object.entries(VEGGIE_BASELINES)) {
      const anchorPrice = cfg[region]
      const currentFactor = cfg.pattern[currentMonthIdx] || 1
      const normalizedBase = anchorPrice / currentFactor
      let prevPrice: number | null = null

      weeklyDates.forEach((dateStr, idx) => {
        const monthIdx = Number(dateStr.slice(5, 7)) - 1
        const seasonFactor = cfg.pattern[monthIdx] || 1
        const jitter = 1 + Math.sin(idx * 1.9 + region.length) * 0.03
        const roundedPrice = Math.round((normalizedBase * seasonFactor * jitter) / 500) * 500

        records.push({
          commodity_name: commodity,
          region,
          market_level: 'eceran',
          price_per_kg: roundedPrice,
          prev_price_per_kg: prevPrice,
          price_date: dateStr,
          source: 'Referensi Sayuran Agro Mulya',
          updated_at: new Date().toISOString(),
        })
        prevPrice = roundedPrice
      })
    }
  }

  const { error } = await supabase.from('market_prices').upsert(records, {
    onConflict: 'commodity_name,region,market_level,price_date',
  })

  if (error) {
    console.error('❌ Gagal:', error.message)
    process.exit(1)
  }

  console.log(`✅ Berhasil menginjeksikan ${records.length} titik data untuk 12 sayuran kebun!`)
}

main()