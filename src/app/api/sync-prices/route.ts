import { NextResponse, type NextRequest } from 'next/server'
import { createClient as createSupabaseAdmin } from '@supabase/supabase-js'
import { createClient as createServerClient } from '@/lib/supabase/server'

const TARGET_REGIONS = [
  { provinceId: 11, regionName: 'DKI Jakarta' },
  { provinceId: 14, regionName: 'DI Yogyakarta' },
] as const

const COMMODITY_ALIASES: { keywords: string[]; standardName: string }[] = [
  { keywords: ['cabai merah keriting'], standardName: 'Cabai Merah Keriting' },
  { keywords: ['cabai rawit merah'], standardName: 'Cabai Rawit Merah' },
  { keywords: ['bawang merah'], standardName: 'Bawang Merah' },
  { keywords: ['bawang putih'], standardName: 'Bawang Putih' },
  { keywords: ['tomat'], standardName: 'Tomat Sayur' },
  { keywords: ['timun baby', 'ketimun baby'], standardName: 'Timun Baby' },
  { keywords: ['timun', 'ketimun'], standardName: 'Timun Baby' },
  { keywords: ['pakcoy', 'pokcoy'], standardName: 'Pakcoy' },
  { keywords: ['sawi'], standardName: 'Sawi' },
  { keywords: ['labu siam'], standardName: 'Labu Siam' },
  { keywords: ['terong'], standardName: 'Terong' },
  { keywords: ['kacang panjang'], standardName: 'Kacang Panjang' },
  { keywords: ['daun bawang'], standardName: 'Daun Bawang' },
  { keywords: ['buncis'], standardName: 'Buncis' },
  { keywords: ['bayam'], standardName: 'Bayam' },
  { keywords: ['kangkung'], standardName: 'Kangkung' },
  { keywords: ['kemangi'], standardName: 'Kemangi' },
  { keywords: ['kenikir'], standardName: 'Kenikir' },
  { keywords: ['jagung'], standardName: 'Jagung' },
]

const getTodayWIB = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())

function normalizeCommodityName(rawName: string): string | null {
  const lower = rawName.trim().toLowerCase()
  for (const item of COMMODITY_ALIASES) {
    if (item.keywords.some((kw) => lower.includes(kw))) {
      return item.standardName
    }
  }
  return null
}

async function safeFetchJson(url: string) {
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json, text/plain, */*',
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Referer: 'https://panelharga.badanpangan.go.id/',
      Origin: 'https://panelharga.badanpangan.go.id',
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
  })

  const rawText = await res.text()
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  if (rawText.trim().startsWith('<')) {
    throw new Error('Respons berupa HTML (kemungkinan blokir WAF/Cloudflare pada IP server)')
  }
  return JSON.parse(rawText)
}

function extractCommodityItems(json: any): any[] {
  if (Array.isArray(json)) return json
  if (Array.isArray(json?.data)) return json.data
  if (Array.isArray(json?.data?.data)) return json.data.data
  if (Array.isArray(json?.result)) return json.result
  return []
}

async function runPriceSync() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !serviceRoleKey) {
    return {
      ok: false,
      status: 500,
      message: 'Konfigurasi NEXT_PUBLIC_SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY belum lengkap.',
    }
  }

  const adminDb = createSupabaseAdmin(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  })

  const todayStr = getTodayWIB()

  const { data: latestExisting } = await adminDb
    .from('market_prices')
    .select('commodity_name, region, price_per_kg, price_date')
    .eq('market_level', 'eceran')
    .lt('price_date', todayStr)
    .order('price_date', { ascending: false })
    .limit(100)

  const prevPriceMap = new Map<string, number>()
  ;(latestExisting || []).forEach((row) => {
    const key = `${row.region}__${row.commodity_name}`
    if (!prevPriceMap.has(key)) {
      prevPriceMap.set(key, Number(row.price_per_kg))
    }
  })

  const rowsToUpsert: {
    commodity_name: string
    region: string
    market_level: 'eceran'
    price_per_kg: number
    prev_price_per_kg: number | null
    price_date: string
    source: string
    updated_at: string
  }[] = []

  const fetchErrors: string[] = []

  for (const target of TARGET_REGIONS) {
    try {
      const apiUrl = `https://api-panelhargav2.badanpangan.go.id/api/front/harga-pangan-informasi?province_id=${target.provinceId}&city_id=&level_harga_id=3`
      const json = await safeFetchJson(apiUrl)
      const items = extractCommodityItems(json)

      if (items.length === 0) {
        fetchErrors.push(`${target.regionName}: Array data kosong dari Bapanas`)
        continue
      }

      let matchedInRegion = 0

      for (const item of items) {
        const rawName = String(
          item?.name || item?.commodity_name || item?.komoditas || item?.nama_komoditas || ''
        )
        const standardName = normalizeCommodityName(rawName)
        if (!standardName) continue

        // Fallback ke harga kemarin/terakhir jika rilis siang hari ini belum masuk (masih 0)
        const todayVal = Number(item?.today ?? item?.harga_sekarang ?? 0)
        const yesterdayVal = Number(item?.yesterday ?? item?.harga_kemarin ?? 0)
        const fallbackVal = Number(item?.price ?? item?.harga ?? item?.rata_rata ?? 0)

        const rawPrice = todayVal > 0 ? todayVal : yesterdayVal > 0 ? yesterdayVal : fallbackVal
        if (!rawPrice || Number.isNaN(rawPrice) || rawPrice <= 0) continue

        matchedInRegion++
        const dbPrevPrice = prevPriceMap.get(`${target.regionName}__${standardName}`) ?? null
        const resolvedPrevPrice =
          todayVal > 0 && yesterdayVal > 0 ? yesterdayVal : dbPrevPrice

        rowsToUpsert.push({
          commodity_name: standardName,
          region: target.regionName,
          market_level: 'eceran',
          price_per_kg: Math.round(rawPrice),
          prev_price_per_kg: resolvedPrevPrice ? Math.round(resolvedPrevPrice) : null,
          price_date: todayStr,
          source: 'Panel Harga Bapanas',
          updated_at: new Date().toISOString(),
        })
      }

      if (matchedInRegion === 0) {
        const sampleKeys = Object.keys(items[0] || {}).slice(0, 6).join(', ')
        fetchErrors.push(
          `${target.regionName}: ${items.length} item diterima tapi harga masih 0 / key berbeda (${sampleKeys})`
        )
      }
    } catch (err: any) {
      fetchErrors.push(`${target.regionName}: ${err?.message || 'Gagal koneksi'}`)
    }
  }

  if (rowsToUpsert.length === 0) {
    const detailInfo = fetchErrors.length > 0 ? ` Detail: ${fetchErrors.join(' | ')}` : ''
    return {
      ok: false,
      status: 200,
      syncedDate: todayStr,
      count: 0,
      message: `Data harga Bapanas belum tersedia untuk ditarik.${detailInfo}`,
      details: fetchErrors,
    }
  }

  const { error: upsertError } = await adminDb
    .from('market_prices')
    .upsert(rowsToUpsert, {
      onConflict: 'commodity_name,region,market_level,price_date',
    })

  if (upsertError) {
    return {
      ok: false,
      status: 500,
      message: `Gagal menyimpan ke database: ${upsertError.message}`,
    }
  }

  return {
    ok: true,
    status: 200,
    syncedDate: todayStr,
    count: rowsToUpsert.length,
    warnings: fetchErrors,
  }
}

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  const authHeader = request.headers.get('authorization')

  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized cron request' }, { status: 401 })
  }

  const result = await runPriceSync()
  return NextResponse.json(result, { status: result.status })
}

export async function POST() {
  const supabase = await createServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()

  if (!['admin', 'mentor'].includes(profile?.role || '')) {
    return NextResponse.json({ error: 'Forbidden: Hanya Admin/Mentor' }, { status: 403 })
  }

  const result = await runPriceSync()
  return NextResponse.json(result, { status: result.status })
}