import { createClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY

if (!supabaseUrl || !serviceRoleKey) {
  console.error('❌ Pastikan NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY ada di .env.local')
  process.exit(1)
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false },
})

const REGIONS = [
  { provinceId: 11, name: 'DKI Jakarta' },
  { provinceId: 14, name: 'DI Yogyakarta' },
]

// Faktor musiman bulanan (Jan=0 ... Des=11) berbasis pola fluktuasi hortikultura Jawa-Jakarta
const SEASONAL_MULTIPLIERS: Record<string, number[]> = {
  'Cabai Merah Keriting': [1.22, 1.18, 1.25, 1.10, 0.92, 0.85, 0.82, 0.86, 0.90, 0.98, 1.12, 1.28],
  'Cabai Rawit Merah': [1.30, 1.25, 1.32, 1.15, 0.90, 0.84, 0.80, 0.85, 0.92, 1.02, 1.18, 1.35],
  'Bawang Merah': [1.05, 1.12, 1.18, 1.15, 1.02, 0.95, 0.88, 0.85, 0.90, 0.96, 1.04, 1.10],
  'Bawang Putih': [1.02, 1.05, 1.08, 1.06, 1.00, 0.98, 0.96, 0.97, 0.99, 1.01, 1.03, 1.05],
  'Tomat Sayur': [1.15, 1.10, 1.18, 1.05, 0.92, 0.85, 0.82, 0.88, 0.94, 1.00, 1.08, 1.20],
}

const FALLBACK_BASE_PRICES: Record<string, { 'DKI Jakarta': number; 'DI Yogyakarta': number }> = {
  'Cabai Merah Keriting': { 'DKI Jakarta': 44000, 'DI Yogyakarta': 38500 },
  'Cabai Rawit Merah': { 'DKI Jakarta': 52500, 'DI Yogyakarta': 46000 },
  'Bawang Merah': { 'DKI Jakarta': 39500, 'DI Yogyakarta': 34000 },
  'Bawang Putih': { 'DKI Jakarta': 42000, 'DI Yogyakarta': 38500 },
  'Tomat Sayur': { 'DKI Jakarta': 14500, 'DI Yogyakarta': 12000 },
}

const ALIASES: { keywords: string[]; standardName: string }[] = [
  { keywords: ['cabai merah keriting'], standardName: 'Cabai Merah Keriting' },
  { keywords: ['cabai rawit merah'], standardName: 'Cabai Rawit Merah' },
  { keywords: ['bawang merah'], standardName: 'Bawang Merah' },
  { keywords: ['bawang putih'], standardName: 'Bawang Putih' },
  { keywords: ['tomat'], standardName: 'Tomat Sayur' },
]

function normalizeName(raw: string): string | null {
  const lower = raw.toLowerCase()
  for (const a of ALIASES) {
    if (a.keywords.some((k) => lower.includes(k))) return a.standardName
  }
  return null
}

// Ambil harga terkini hari ini dari endpoint informasi Bapanas sebagai anchor kalibrasi
async function fetchTodayAnchorPrices(provinceId: number): Promise<Record<string, number>> {
  const map: Record<string, number> = {}
  try {
    const url = `https://panelharga.badanpangan.go.id/api/front/harga-pangan-informasi?province_id=${provinceId}&city_id=&level_harga_id=3`
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'AgroMulyaApp/1.0' },
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) return map
    const json = await res.json()
    const items = Array.isArray(json?.data) ? json.data : []
    for (const item of items) {
      const name = normalizeName(String(item?.name || item?.commodity_name || ''))
      const price = Number(item?.today ?? item?.price ?? item?.harga ?? 0)
      if (name && price > 0) map[name] = Math.round(price)
    }
  } catch {
    // Gunakan fallback base price jika tidak terjangkau
  }
  return map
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
  console.log('🌱 Memulai injeksi data tren 12 bulan terakhir (Jakarta & DIY)...')
  const weeklyDates = generateWeeklyDates()
  const currentMonthIdx = new Date().getMonth()
  const records: any[] = []

  for (const region of REGIONS) {
    const liveAnchors = await fetchTodayAnchorPrices(region.provinceId)
    const liveCount = Object.keys(liveAnchors).length
    console.log(
      `📍 ${region.name}: ${
        liveCount > 0
          ? `${liveCount} harga aktual Bapanas berhasil ditarik sebagai kalibrasi`
          : 'menggunakan patokan harga dasar Agro Mulya'
      }`
    )

    for (const commodity of Object.keys(SEASONAL_MULTIPLIERS)) {
      const multipliers = SEASONAL_MULTIPLIERS[commodity]
      const anchorPrice =
        liveAnchors[commodity] ||
        FALLBACK_BASE_PRICES[commodity][region.name as 'DKI Jakarta' | 'DI Yogyakarta']

      // Normalisasi terhadap faktor bulan berjalan agar harga terbaru menyambung mulus
      const currentFactor = multipliers[currentMonthIdx] || 1
      const normalizedBase = anchorPrice / currentFactor

      let prevPrice: number | null = null

      weeklyDates.forEach((dateStr, idx) => {
        const monthIdx = Number(dateStr.slice(5, 7)) - 1
        const seasonFactor = multipliers[monthIdx] || 1
        // Variasi mikro pekanan deterministik (+/- 3%)
        const weekJitter = 1 + Math.sin(idx * 1.7 + region.provinceId) * 0.03
        const rawVal = normalizedBase * seasonFactor * weekJitter
        const roundedPrice = Math.round(rawVal / 500) * 500

        records.push({
          commodity_name: commodity,
          region: region.name,
          market_level: 'eceran',
          price_per_kg: roundedPrice,
          prev_price_per_kg: prevPrice,
          price_date: dateStr,
          source:
            liveAnchors[commodity]
              ? 'Kalibrasi Bapanas & Musiman'
              : 'Referensi Musiman Agro Mulya',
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
    console.error('❌ Gagal menyimpan ke Supabase:', error.message)
    process.exit(1)
  }

  console.log(`✅ Berhasil menginjeksikan ${records.length} titik data pekanan (12 bulan) ke Supabase!`)
}

main()