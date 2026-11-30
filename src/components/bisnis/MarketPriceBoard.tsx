'use client'

import { useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { STANDARD_COMMODITIES } from '@/lib/constants/commodities'
import {
  TrendingUp,
  TrendingDown,
  Minus,
  RefreshCw,
  MapPin,
  CalendarRange,
  PlusCircle,
  CheckCircle2,
  AlertCircle,
  LineChart,
  Table2,
  Search,
  X,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  Sparkles,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'

const formatRp = (val: number) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(val)

const formatShortRp = (val: number) => {
  if (val >= 1000) return `${Math.round(val / 1000)}rb`
  return String(val)
}

const MONTH_NAMES = [
  '',
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
]

const COMMODITY_GROUPS: Record<string, readonly string[]> = {
  Semua: STANDARD_COMMODITIES,
  'Bumbu & Cabai': [
    'Cabai Merah Keriting',
    'Cabai Rawit Merah',
    'Bawang Merah',
    'Bawang Putih',
    'Daun Bawang',
  ],
  'Sayur Buah': ['Tomat Sayur', 'Timun Baby', 'Labu Siam', 'Terong', 'Kacang Panjang', 'Buncis'],
  'Sayur Daun & Lalapan': ['Sawi', 'Pakcoy', 'Bayam', 'Kangkung', 'Kemangi', 'Kenikir'],
}

export interface MarketPriceRow {
  id: string
  commodity_name: string
  region: 'DKI Jakarta' | 'DI Yogyakarta'
  market_level: 'eceran' | 'grosir' | 'organik_agromulya'
  price_per_kg: number
  prev_price_per_kg: number | null
  price_date: string
  source: string
}

export interface MonthlyTrendRow {
  commodity_name: string
  region: 'DKI Jakarta' | 'DI Yogyakarta'
  market_level: string
  month_key: string
  year_num: number
  month_num: number
  avg_price_per_kg: number
  min_price_per_kg: number
  max_price_per_kg: number
  sample_days: number
}

interface MarketPriceBoardProps {
  latestPrices: MarketPriceRow[]
  monthlyTrends: MonthlyTrendRow[]
  isAdmin: boolean
}

export function MarketPriceBoard({
  latestPrices,
  monthlyTrends,
  isAdmin,
}: MarketPriceBoardProps) {
  const router = useRouter()
  const supabase = createClient()
  const chartSectionRef = useRef<HTMLDivElement | null>(null)

  // Filter utama
  const [selectedRegion, setSelectedRegion] = useState<'DI Yogyakarta' | 'DKI Jakarta'>(
    'DI Yogyakarta'
  )
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedGroup, setSelectedGroup] = useState<string>('Semua')
  const [levelFilter, setLevelFilter] = useState<'all' | 'eceran' | 'organik_agromulya'>('all')
  const [sortBy, setSortBy] = useState<'name' | 'price_desc' | 'price_asc' | 'change_desc'>('name')
  const [showAllCards, setShowAllCards] = useState(false)

  // State grafik & tabel tren
  const [selectedChartCommodity, setSelectedChartCommodity] = useState<string>(
    'Cabai Merah Keriting'
  )
  const [compareBothRegions, setCompareBothRegions] = useState(true)
  const [activePointIdx, setActivePointIdx] = useState<number | null>(null)
  const [trendViewMode, setTrendViewMode] = useState<'chart' | 'table'>('chart')

  // State sinkronisasi & input manual
  const [syncing, setSyncing] = useState(false)
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [showManualForm, setShowManualForm] = useState(false)
  const [commodityName, setCommodityName] = useState<string>(STANDARD_COMMODITIES[0])
  const [marketLevel, setMarketLevel] = useState<'eceran' | 'organik_agromulya'>('eceran')
  const [manualPrice, setManualPrice] = useState('')
  const [savingManual, setSavingManual] = useState(false)

  const otherRegion = selectedRegion === 'DI Yogyakarta' ? 'DKI Jakarta' : 'DI Yogyakarta'

  // Ambil harga terbaru per (region + commodity_name + market_level)
  const latestMap = useMemo(() => {
    const map = new Map<string, MarketPriceRow>()
    for (const row of latestPrices) {
      const key = `${row.region}__${row.commodity_name}__${row.market_level}`
      const existing = map.get(key)
      if (!existing || row.price_date > existing.price_date) {
        map.set(key, row)
      }
    }
    return map
  }, [latestPrices])

  // Filter & urutkan daftar kartu harga wilayah terpilih
  const filteredRegionPrices = useMemo(() => {
    const groupAllowed = new Set(COMMODITY_GROUPS[selectedGroup] || STANDARD_COMMODITIES)
    const q = searchQuery.trim().toLowerCase()

    const items: (MarketPriceRow & { peerPrice: number | null; diffVal: number })[] = []

    latestMap.forEach((row) => {
      if (row.region !== selectedRegion) return
      if (levelFilter !== 'all' && row.market_level !== levelFilter) return
      if (selectedGroup !== 'Semua' && !groupAllowed.has(row.commodity_name)) return
      if (q && !row.commodity_name.toLowerCase().includes(q)) return

      const peer = latestMap.get(`${otherRegion}__${row.commodity_name}__${row.market_level}`)
      const current = Number(row.price_per_kg || 0)
      const prev = row.prev_price_per_kg !== null ? Number(row.prev_price_per_kg) : null
      const diffVal = prev !== null ? current - prev : 0

      items.push({
        ...row,
        peerPrice: peer ? Number(peer.price_per_kg) : null,
        diffVal,
      })
    })

    return items.sort((a, b) => {
      if (sortBy === 'price_desc') return Number(b.price_per_kg) - Number(a.price_per_kg)
      if (sortBy === 'price_asc') return Number(a.price_per_kg) - Number(b.price_per_kg)
      if (sortBy === 'change_desc') return b.diffVal - a.diffVal
      return a.commodity_name.localeCompare(b.commodity_name)
    })
  }, [latestMap, selectedRegion, otherRegion, levelFilter, selectedGroup, searchQuery, sortBy])

  const visibleCards =
    showAllCards || searchQuery.trim() !== '' || selectedGroup !== 'Semua'
      ? filteredRegionPrices
      : filteredRegionPrices.slice(0, 6)

  // Daftar komoditas yang tersedia di data tren
  const trendCommodities = useMemo(() => {
    const set = new Set<string>()
    monthlyTrends.forEach((t) => {
      if (t.market_level === 'eceran') {
        set.add(t.commodity_name)
      }
    })
    const available = Array.from(set)
    const standardList: readonly string[] = STANDARD_COMMODITIES
    const orderedStandard = standardList.filter((c) => available.includes(c))
    const extraCustom = available.filter((c) => !standardList.includes(c)).sort()
    return [...orderedStandard, ...extraCustom]
  }, [monthlyTrends])

  const activeCommodity = trendCommodities.includes(selectedChartCommodity)
    ? selectedChartCommodity
    : trendCommodities[0] || 'Cabai Merah Keriting'

  // Seri utama (wilayah aktif) & seri pembanding (wilayah lain)
  const primarySeries = useMemo(() => {
    return monthlyTrends
      .filter(
        (t) =>
          t.region === selectedRegion &&
          t.market_level === 'eceran' &&
          t.commodity_name === activeCommodity
      )
      .sort((a, b) => a.month_key.localeCompare(b.month_key))
  }, [monthlyTrends, selectedRegion, activeCommodity])

  const peerSeriesMap = useMemo(() => {
    const map = new Map<string, MonthlyTrendRow>()
    monthlyTrends
      .filter(
        (t) =>
          t.region === otherRegion &&
          t.market_level === 'eceran' &&
          t.commodity_name === activeCommodity
      )
      .forEach((t) => map.set(t.month_key, t))
    return map
  }, [monthlyTrends, otherRegion, activeCommodity])

  // Tabel tren wilayah terpilih (mengikuti filter pencarian & kelompok)
  const regionTrendsTable = useMemo(() => {
    const groupAllowed = new Set(COMMODITY_GROUPS[selectedGroup] || STANDARD_COMMODITIES)
    const q = searchQuery.trim().toLowerCase()

    return monthlyTrends
      .filter((t) => {
        if (t.region !== selectedRegion || t.market_level !== 'eceran') return false
        if (selectedGroup !== 'Semua' && !groupAllowed.has(t.commodity_name)) return false
        if (q && !t.commodity_name.toLowerCase().includes(q)) return false
        return true
      })
      .sort((a, b) => {
        const cmpMonth = b.month_key.localeCompare(a.month_key)
        if (cmpMonth !== 0) return cmpMonth
        return a.commodity_name.localeCompare(b.commodity_name)
      })
  }, [monthlyTrends, selectedRegion, selectedGroup, searchQuery])

  // Kalkulasi koordinat SVG grafik garis (mendukung overlay perbandingan 2 wilayah)
  const chartGeometry = useMemo(() => {
    if (primarySeries.length === 0) return null

    const width = 640
    const height = 228
    const padLeft = 48
    const padRight = 18
    const padTop = 20
    const padBottom = 34
    const plotW = width - padLeft - padRight
    const plotH = height - padTop - padBottom

    const primaryVals = primarySeries.map((d) => Number(d.avg_price_per_kg || 0))
    const peerVals = compareBothRegions
      ? primarySeries
          .map((d) => Number(peerSeriesMap.get(d.month_key)?.avg_price_per_kg || 0))
          .filter((v) => v > 0)
      : []

    const allVals = [...primaryVals, ...peerVals]
    const rawMin = Math.min(...allVals)
    const rawMax = Math.max(...allVals)
    const margin = Math.max(2000, Math.round((rawMax - rawMin) * 0.15))
    const minY = Math.max(0, Math.floor((rawMin - margin) / 1000) * 1000)
    const maxY = Math.ceil((rawMax + margin) / 1000) * 1000
    const rangeY = Math.max(1000, maxY - minY)

    const points = primarySeries.map((d, idx) => {
      const x =
        primarySeries.length === 1
          ? padLeft + plotW / 2
          : padLeft + (idx / (primarySeries.length - 1)) * plotW
      const val = Number(d.avg_price_per_kg || 0)
      const y = padTop + plotH - ((val - minY) / rangeY) * plotH

      const peerItem = peerSeriesMap.get(d.month_key) || null
      const peerVal = peerItem ? Number(peerItem.avg_price_per_kg || 0) : null
      const peerY =
        peerVal !== null ? padTop + plotH - ((peerVal - minY) / rangeY) * plotH : null

      return { x, y, val, item: d, peerVal, peerY, peerItem }
    })

    const polylinePoints = points.map((p) => `${p.x},${p.y}`).join(' ')
    const peerPolylinePoints = points
      .filter((p) => p.peerY !== null)
      .map((p) => `${p.x},${p.peerY}`)
      .join(' ')

    const areaPath = `M ${points[0].x},${padTop + plotH} L ${points
      .map((p) => `${p.x},${p.y}`)
      .join(' L ')} L ${points[points.length - 1].x},${padTop + plotH} Z`

    const yTicks = [0, 0.5, 1].map((ratio) => {
      const value = Math.round(minY + ratio * rangeY)
      const y = padTop + plotH - ratio * plotH
      return { value, y }
    })

    const peakPoint = points.reduce((best, cur) => (cur.val > best.val ? cur : best), points[0])
    const lowPoint = points.reduce((best, cur) => (cur.val < best.val ? cur : best), points[0])

    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      plotH,
      points,
      polylinePoints,
      peerPolylinePoints,
      areaPath,
      yTicks,
      peakPoint,
      lowPoint,
    }
  }, [primarySeries, peerSeriesMap, compareBothRegions])

  const inspectedPoint =
    chartGeometry && chartGeometry.points.length > 0
      ? chartGeometry.points[
          activePointIdx !== null && activePointIdx < chartGeometry.points.length
            ? activePointIdx
            : chartGeometry.points.length - 1
        ]
      : null

  const handleInspectCommodityTrend = (commName: string) => {
    setSelectedChartCommodity(commName)
    setActivePointIdx(null)
    setTrendViewMode('chart')
    chartSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }

  const handleSyncNow = async () => {
    setSyncing(true)
    setStatusMsg(null)
    try {
      const res = await fetch('/api/sync-prices', { method: 'POST' })
      const data = await res.json()
      if (!res.ok || !data.ok) {
        setStatusMsg({
          type: 'err',
          text: data.message || 'Gagal menyinkronkan harga pasar hari ini.',
        })
      } else {
        setStatusMsg({
          type: 'ok',
          text: `Berhasil memperbarui ${data.count} data harga komoditas (${data.syncedDate}).`,
        })
        router.refresh()
      }
    } catch {
      setStatusMsg({
        type: 'err',
        text: 'Terjadi gangguan jaringan saat menghubungi server sinkronisasi.',
      })
    } finally {
      setSyncing(false)
    }
  }

  const handleSaveManualPrice = async (e: React.FormEvent) => {
    e.preventDefault()
    const numericPrice = Number(manualPrice)
    if (!commodityName.trim() || !numericPrice || numericPrice <= 0) return

    setSavingManual(true)
    setStatusMsg(null)

    const todayWIB = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date())

    const existingBeforeToday = latestPrices
      .filter(
        (p) =>
          p.region === selectedRegion &&
          p.commodity_name.toLowerCase() === commodityName.trim().toLowerCase() &&
          p.market_level === marketLevel &&
          p.price_date < todayWIB
      )
      .sort((a, b) => b.price_date.localeCompare(a.price_date))[0]

    const { error } = await supabase.from('market_prices').upsert(
      {
        commodity_name: commodityName.trim(),
        region: selectedRegion,
        market_level: marketLevel,
        price_per_kg: numericPrice,
        prev_price_per_kg: existingBeforeToday
          ? Number(existingBeforeToday.price_per_kg)
          : null,
        price_date: todayWIB,
        source: 'Input Mentor Agro Mulya',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'commodity_name,region,market_level,price_date' }
    )

    setSavingManual(false)
    if (error) {
      setStatusMsg({ type: 'err', text: `Gagal menyimpan harga: ${error.message}` })
      return
    }

    setManualPrice('')
    setShowManualForm(false)
    setStatusMsg({
      type: 'ok',
      text: `Harga ${commodityName.trim()} (${selectedRegion}) berhasil disimpan.`,
    })
    router.refresh()
  }

  const hasActiveFilters =
    searchQuery.trim() !== '' || selectedGroup !== 'Semua' || levelFilter !== 'all'

  return (
    <div className="space-y-4">
      {/* Bar 1: Pemilih Wilayah Utama & Kontrol Admin */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex p-1 rounded-xl bg-stone-200/80">
            {(['DI Yogyakarta', 'DKI Jakarta'] as const).map((region) => (
              <button
                key={region}
                type="button"
                onClick={() => {
                  setSelectedRegion(region)
                  setActivePointIdx(null)
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  selectedRegion === region
                    ? 'bg-white text-emerald-900 shadow-2xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <MapPin className="w-3.5 h-3.5 text-emerald-700" />
                {region}
              </button>
            ))}
          </div>

          <span className="text-[11px] text-stone-500 hidden md:inline">
            Pembanding otomatis: <strong className="text-stone-700">{otherRegion}</strong>
          </span>
        </div>

        {isAdmin && (
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowManualForm((prev) => !prev)}
              className="h-9 rounded-lg text-xs font-semibold bg-white"
            >
              <PlusCircle className="w-3.5 h-3.5 mr-1.5 text-emerald-700" />
              Input Manual
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={syncing}
              onClick={handleSyncNow}
              className="h-9 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white"
            >
              <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Menarik Data...' : 'Sync Bapanas'}
            </Button>
          </div>
        )}
      </div>

      {/* Notifikasi Status Sync / Simpan */}
      {statusMsg && (
        <div
          className={`flex items-start gap-2 p-3 rounded-xl border text-xs ${
            statusMsg.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {statusMsg.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          )}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* Form Input Harga Manual (Khusus Admin/Mentor) */}
      {isAdmin && showManualForm && (
        <Card className="rounded-xl border-emerald-200 bg-emerald-50/40 shadow-2xs">
          <CardContent className="p-4">
            <form
              onSubmit={handleSaveManualPrice}
              className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
            >
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-stone-700">
                  Komoditas ({selectedRegion})
                </Label>
                <select
                  value={commodityName}
                  onChange={(e) => setCommodityName(e.target.value)}
                  className="w-full h-9 rounded-lg border border-stone-200 bg-white px-2.5 text-xs font-medium"
                >
                  {STANDARD_COMMODITIES.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-semibold text-stone-700">Kategori Acuan</Label>
                <select
                  value={marketLevel}
                  onChange={(e) =>
                    setMarketLevel(e.target.value as 'eceran' | 'organik_agromulya')
                  }
                  className="w-full h-9 rounded-lg border border-stone-200 bg-white px-2.5 text-xs font-medium"
                >
                  <option value="eceran">Pasar Tradisional (Eceran)</option>
                  <option value="organik_agromulya">Acuan Organik Agro Mulya</option>
                </select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-semibold text-stone-700">Harga / Kg (Rp)</Label>
                <Input
                  type="number"
                  min="500"
                  step="100"
                  value={manualPrice}
                  onChange={(e) => setManualPrice(e.target.value)}
                  placeholder="Contoh: 12000"
                  className="h-9 rounded-lg bg-white text-xs tabular-nums"
                  required
                />
              </div>

              <Button
                type="submit"
                disabled={savingManual}
                className="h-9 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-xs font-semibold"
              >
                {savingManual ? 'Menyimpan...' : 'Simpan Harga'}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Bar 2: Toolbar Pencarian, Filter Kelompok Sayur & Pengurutan */}
      <Card className="rounded-xl border-stone-200/90 shadow-2xs bg-white">
        <CardContent className="p-3 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            {/* Search Input */}
            <div className="relative sm:col-span-5">
              <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari komoditas (misal: pakcoy, cabai, kemangi)..."
                className="h-9 pl-8 pr-8 rounded-lg bg-stone-50 border-stone-200 text-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Hapus pencarian"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Filter Jenis Pasar */}
            <div className="sm:col-span-4">
              <select
                value={levelFilter}
                onChange={(e) =>
                  setLevelFilter(e.target.value as 'all' | 'eceran' | 'organik_agromulya')
                }
                aria-label="Filter jenis harga"
                className="w-full h-9 rounded-lg border border-stone-200 bg-stone-50 px-2.5 text-xs font-medium text-stone-700"
              >
                <option value="all">Semua Sumber Acuan</option>
                <option value="eceran">Pasar Tradisional (Eceran)</option>
                <option value="organik_agromulya">Acuan Organik Agro Mulya</option>
              </select>
            </div>

            {/* Urutan */}
            <div className="sm:col-span-3 relative">
              <ArrowUpDown className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={sortBy}
                onChange={(e) =>
                  setSortBy(
                    e.target.value as 'name' | 'price_desc' | 'price_asc' | 'change_desc'
                  )
                }
                aria-label="Urutkan komoditas"
                className="w-full h-9 rounded-lg border border-stone-200 bg-stone-50 pl-8 pr-2.5 text-xs font-medium text-stone-700"
              >
                <option value="name">Urut: Nama A–Z</option>
                <option value="price_desc">Harga Tertinggi</option>
                <option value="price_asc">Harga Terendah</option>
                <option value="change_desc">Kenaikan Tertinggi</option>
              </select>
            </div>
          </div>

          {/* Filter Pills Kelompok Komoditas */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {Object.keys(COMMODITY_GROUPS).map((group) => (
                <button
                  key={group}
                  type="button"
                  onClick={() => setSelectedGroup(group)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors shrink-0 ${
                    selectedGroup === group
                      ? 'bg-emerald-700 text-white'
                      : 'bg-stone-100 text-stone-600 hover:bg-stone-200/70'
                  }`}
                >
                  {group}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 text-[11px] text-stone-500">
              <span>
                Menampilkan <strong className="text-stone-800">{filteredRegionPrices.length}</strong>{' '}
                komoditas
              </span>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('')
                    setSelectedGroup('Semua')
                    setLevelFilter('all')
                  }}
                  className="text-emerald-700 font-semibold hover:underline"
                >
                  Reset
                </button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Grid Kartu Harga Komoditas Terkini */}
      {visibleCards.length > 0 ? (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {visibleCards.map((item) => {
              const current = Number(item.price_per_kg || 0)
              const prev = item.prev_price_per_kg ? Number(item.prev_price_per_kg) : null
              const diff = prev !== null ? current - prev : 0
              const estimatedFarmgate = Math.round((current * 0.65) / 500) * 500
              const isSelectedInChart = activeCommodity === item.commodity_name

              return (
                <Card
                  key={item.id}
                  onClick={() => handleInspectCommodityTrend(item.commodity_name)}
                  className={`rounded-xl shadow-2xs bg-white cursor-pointer transition-all hover:border-emerald-400 ${
                    isSelectedInChart
                      ? 'border-emerald-600 ring-1 ring-emerald-600/20'
                      : 'border-stone-200/90'
                  }`}
                >
                  <CardContent className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                          <Badge
                            variant="outline"
                            className={`rounded-md text-[10px] font-semibold ${
                              item.market_level === 'organik_agromulya'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-stone-50 text-stone-600 border-stone-200'
                            }`}
                          >
                            {item.market_level === 'organik_agromulya' ? (
                              <span className="inline-flex items-center gap-1">
                                <Sparkles className="w-2.5 h-2.5" /> Organik Agro Mulya
                              </span>
                            ) : (
                              'Eceran Pasar'
                            )}
                          </Badge>
                          {isSelectedInChart && (
                            <span className="text-[10px] font-semibold text-emerald-700">
                              • Aktif di Grafik
                            </span>
                          )}
                        </div>
                        <h3 className="font-bold text-sm text-stone-900 truncate">
                          {item.commodity_name}
                        </h3>
                      </div>

                      {prev !== null && diff !== 0 ? (
                        <span
                          className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums shrink-0 ${
                            diff > 0
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {diff > 0 ? (
                            <TrendingUp className="w-3 h-3" />
                          ) : (
                            <TrendingDown className="w-3 h-3" />
                          )}
                          {diff > 0 ? '+' : ''}
                          {formatRp(diff)}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md text-[11px] font-medium bg-stone-100 text-stone-500 shrink-0">
                          <Minus className="w-3 h-3" /> Stabil
                        </span>
                      )}
                    </div>

                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-xl font-extrabold text-stone-900 tabular-nums">
                        {formatRp(current)}
                        <span className="text-xs font-normal text-stone-400"> / kg</span>
                      </p>

                      {item.peerPrice !== null && (
                        <span className="text-[11px] text-stone-500 tabular-nums shrink-0">
                          {selectedRegion === 'DI Yogyakarta' ? 'DKI' : 'DIY'}:{' '}
                          <strong className="text-stone-700">{formatRp(item.peerPrice)}</strong>
                        </span>
                      )}
                    </div>

                    {item.market_level === 'eceran' && (
                      <p className="text-[11px] text-stone-500 tabular-nums">
                        Est. grosir/pengepul (~65%):{' '}
                        <strong className="text-stone-700">{formatRp(estimatedFarmgate)}/kg</strong>
                      </p>
                    )}

                    <div className="pt-2 border-t border-stone-100 flex items-center justify-between text-[10px] text-stone-400">
                      <span className="truncate max-w-[60%]">{item.source}</span>
                      <span className="tabular-nums shrink-0">{item.price_date}</span>
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>

          {/* Tombol Tampilkan Semua / Ringkas jika jumlah kartu > 6 */}
          {!hasActiveFilters && filteredRegionPrices.length > 6 && (
            <div className="flex justify-center pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowAllCards((prev) => !prev)}
                className="rounded-xl bg-white border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                {showAllCards ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5 mr-1.5" />
                    Ringkas Tampilan (6 Komoditas)
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3.5 h-3.5 mr-1.5" />
                    Tampilkan Semua ({filteredRegionPrices.length} Komoditas)
                  </>
                )}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white p-6 rounded-xl border border-dashed border-stone-300 text-center space-y-1.5">
          <p className="text-xs font-medium text-stone-700">
            Tidak ada komoditas yang cocok dengan filter di {selectedRegion}.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('')
                setSelectedGroup('Semua')
                setLevelFilter('all')
              }}
              className="text-xs font-semibold text-emerald-700 hover:underline"
            >
              Reset semua filter
            </button>
          )}
        </div>
      )}

      {/* Rekap Tren Bulanan Interaktif (Grafik & Tabel) */}
      <div ref={chartSectionRef}>
        <Card className="rounded-xl border-stone-200/90 shadow-2xs bg-white">
          <CardHeader className="pb-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm font-bold text-stone-900 flex items-center gap-2">
                <CalendarRange className="w-4 h-4 text-emerald-700" />
                Tren Harga Bulanan (12 Bulan) — {activeCommodity}
              </CardTitle>
              <p className="text-xs text-stone-500 mt-0.5">
                Klik kartu komoditas di atas atau pilih di bawah untuk membandingkan musim harga DIY &amp; Jakarta.
              </p>
            </div>

            {/* Toggle Mode Grafik vs Tabel & Overlay Wilayah */}
            <div className="flex items-center gap-2 flex-wrap shrink-0">
              {trendViewMode === 'chart' && (
                <button
                  type="button"
                  onClick={() => setCompareBothRegions((prev) => !prev)}
                  className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                    compareBothRegions
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : 'bg-white border-stone-200 text-stone-600'
                  }`}
                >
                  {compareBothRegions ? '✓ Bandingkan DIY & DKI' : '+ Bandingkan DIY & DKI'}
                </button>
              )}

              <div className="inline-flex p-1 rounded-lg bg-stone-100 border border-stone-200/80">
                <button
                  type="button"
                  onClick={() => setTrendViewMode('chart')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                    trendViewMode === 'chart'
                      ? 'bg-white text-emerald-800 shadow-2xs'
                      : 'text-stone-500 hover:text-stone-800'
                  }`}
                >
                  <LineChart className="w-3.5 h-3.5" /> Grafik
                </button>
                <button
                  type="button"
                  onClick={() => setTrendViewMode('table')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                    trendViewMode === 'table'
                      ? 'bg-white text-emerald-800 shadow-2xs'
                      : 'text-stone-500 hover:text-stone-800'
                  }`}
                >
                  <Table2 className="w-3.5 h-3.5" /> Tabel
                </button>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-3.5">
            {trendViewMode === 'chart' ? (
              chartGeometry && inspectedPoint ? (
                <>
                  {/* Selector Komoditas Grafik (Dropdown Mobile + Quick Pills) */}
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <select
                      value={activeCommodity}
                      onChange={(e) => {
                        setSelectedChartCommodity(e.target.value)
                        setActivePointIdx(null)
                      }}
                      aria-label="Pilih komoditas grafik"
                      className="h-9 rounded-lg border border-stone-200 bg-stone-50 px-3 text-xs font-bold text-stone-800 sm:w-64 shrink-0"
                    >
                      {trendCommodities.map((comm) => (
                        <option key={comm} value={comm}>
                          Grafik: {comm}
                        </option>
                      ))}
                    </select>

                    {/* Legenda Warna Garis */}
                    <div className="flex items-center gap-4 text-[11px] text-stone-600 px-1">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-800">
                        <span className="w-3 h-0.5 bg-emerald-700 inline-block rounded-full" />
                        {selectedRegion}
                      </span>
                      {compareBothRegions && chartGeometry.peerPolylinePoints && (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700">
                          <span className="w-3 h-0.5 border-t-2 border-dashed border-amber-500 inline-block" />
                          {otherRegion}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Panel Ringkasan Titik Aktif & Puncak Musiman */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3 rounded-xl bg-stone-50 border border-stone-200/80 text-xs">
                    <div>
                      <span className="text-[11px] text-stone-500 block">
                        Bulan Dipilih ({MONTH_NAMES[inspectedPoint.item.month_num]}{' '}
                        {inspectedPoint.item.year_num})
                      </span>
                      <span className="text-sm font-extrabold text-emerald-800 tabular-nums">
                        {formatRp(Number(inspectedPoint.item.avg_price_per_kg))}
                        <span className="text-[11px] font-normal text-stone-500"> /kg</span>
                      </span>
                      {compareBothRegions && inspectedPoint.peerVal !== null ? (
                        <span className="text-[10px] text-amber-800 font-medium block tabular-nums">
                          {otherRegion}: {formatRp(inspectedPoint.peerVal)}/kg
                        </span>
                      ) : (
                        <span className="text-[10px] text-stone-400 block tabular-nums">
                          Rentang: {formatRp(Number(inspectedPoint.item.min_price_per_kg))} –{' '}
                          {formatRp(Number(inspectedPoint.item.max_price_per_kg))}
                        </span>
                      )}
                    </div>

                    <div>
                      <span className="text-[11px] text-stone-500 block">
                        Puncak Harga ({selectedRegion})
                      </span>
                      <span className="font-bold text-stone-900 tabular-nums">
                        {MONTH_NAMES[chartGeometry.peakPoint.item.month_num]}{' '}
                        {chartGeometry.peakPoint.item.year_num} •{' '}
                        <span className="text-emerald-700">
                          {formatRp(chartGeometry.peakPoint.val)}
                        </span>
                      </span>
                      <span className="text-[10px] text-stone-400 block">
                        Target ideal waktu panen raya
                      </span>
                    </div>

                    <div>
                      <span className="text-[11px] text-stone-500 block">
                        Harga Terendah ({selectedRegion})
                      </span>
                      <span className="font-bold text-stone-900 tabular-nums">
                        {MONTH_NAMES[chartGeometry.lowPoint.item.month_num]}{' '}
                        {chartGeometry.lowPoint.item.year_num} •{' '}
                        <span className="text-amber-700">
                          {formatRp(chartGeometry.lowPoint.val)}
                        </span>
                      </span>
                      <span className="text-[10px] text-stone-400 block">
                        Perketat efisiensi modal (RAB)
                      </span>
                    </div>
                  </div>

                  {/* SVG Line Chart Interaktif */}
                  <div className="w-full overflow-x-auto">
                    <svg
                      viewBox={`0 0 ${chartGeometry.width} ${chartGeometry.height}`}
                      className="w-full min-w-[460px] h-auto select-none"
                      role="img"
                      aria-label={`Grafik tren harga ${activeCommodity} di ${selectedRegion}`}
                    >
                      <defs>
                        <linearGradient id="priceAreaGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#047857" stopOpacity="0.20" />
                          <stop offset="100%" stopColor="#047857" stopOpacity="0.01" />
                        </linearGradient>
                      </defs>

                      {/* Garis Grid Horizontal & Label Sumbu Y */}
                      {chartGeometry.yTicks.map((tick, idx) => (
                        <g key={idx}>
                          <line
                            x1={chartGeometry.padLeft}
                            y1={tick.y}
                            x2={chartGeometry.width - chartGeometry.padRight}
                            y2={tick.y}
                            stroke="#e7e5e4"
                            strokeDasharray="3 3"
                            strokeWidth="1"
                          />
                          <text
                            x={chartGeometry.padLeft - 8}
                            y={tick.y + 4}
                            textAnchor="end"
                            fontSize="10"
                            fill="#78716c"
                            className="tabular-nums"
                          >
                            {formatShortRp(tick.value)}
                          </text>
                        </g>
                      ))}

                      {/* Area Gradien Wilayah Utama */}
                      <path d={chartGeometry.areaPath} fill="url(#priceAreaGrad)" />

                      {/* Garis Pembanding Wilayah Kedua (Putus-putus Amber) */}
                      {compareBothRegions && chartGeometry.peerPolylinePoints && (
                        <polyline
                          fill="none"
                          stroke="#d97706"
                          strokeWidth="2"
                          strokeDasharray="4 3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          points={chartGeometry.peerPolylinePoints}
                        />
                      )}

                      {/* Garis Utama Wilayah Terpilih */}
                      <polyline
                        fill="none"
                        stroke="#047857"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={chartGeometry.polylinePoints}
                      />

                      {/* Garis Panduan Vertikal pada Titik yang Dipilih */}
                      <line
                        x1={inspectedPoint.x}
                        y1={chartGeometry.padTop}
                        x2={inspectedPoint.x}
                        y2={chartGeometry.padTop + chartGeometry.plotH}
                        stroke="#059669"
                        strokeWidth="1"
                        strokeDasharray="2 2"
                      />

                      {/* Titik Interaktif Bulanan & Label Sumbu X */}
                      {chartGeometry.points.map((pt, idx) => {
                        const isSelected = pt === inspectedPoint
                        return (
                          <g
                            key={pt.item.month_key}
                            onClick={() => setActivePointIdx(idx)}
                            onMouseEnter={() => setActivePointIdx(idx)}
                            className="cursor-pointer"
                          >
                            <circle cx={pt.x} cy={pt.y} r="16" fill="transparent" />

                            {compareBothRegions && pt.peerY !== null && (
                              <circle
                                cx={pt.x}
                                cy={pt.peerY}
                                r={isSelected ? '4' : '2.5'}
                                fill={isSelected ? '#d97706' : '#ffffff'}
                                stroke="#d97706"
                                strokeWidth="1.8"
                              />
                            )}

                            {isSelected && (
                              <circle
                                cx={pt.x}
                                cy={pt.y}
                                r="8"
                                fill="#10b981"
                                fillOpacity="0.25"
                              />
                            )}
                            <circle
                              cx={pt.x}
                              cy={pt.y}
                              r={isSelected ? '5' : '3.5'}
                              fill={isSelected ? '#047857' : '#ffffff'}
                              stroke="#047857"
                              strokeWidth="2.2"
                            />

                            <text
                              x={pt.x}
                              y={chartGeometry.height - 10}
                              textAnchor="middle"
                              fontSize="10"
                              fontWeight={isSelected ? '700' : '500'}
                              fill={isSelected ? '#065f46' : '#78716c'}
                            >
                              {MONTH_NAMES[pt.item.month_num]}
                            </text>
                          </g>
                        )
                      })}
                    </svg>
                  </div>
                </>
              ) : (
                <p className="text-center py-6 text-xs text-stone-400">
                  Data tren bulanan belum tersedia untuk wilayah ini.
                </p>
              )
            ) : regionTrendsTable.length > 0 ? (
              <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="sticky top-0 bg-stone-50 border-b border-stone-200 text-stone-500 uppercase text-[11px]">
                    <tr>
                      <th className="py-2 px-2.5">Bulan</th>
                      <th className="py-2 px-2.5">Komoditas</th>
                      <th className="py-2 px-2.5">Rata-rata / Kg</th>
                      <th className="py-2 px-2.5 hidden sm:table-cell">Rentang (Min – Maks)</th>
                      <th className="py-2 px-2.5 text-right">Sampel</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {regionTrendsTable.map((t) => (
                      <tr
                        key={`${t.month_key}-${t.commodity_name}`}
                        onClick={() => handleInspectCommodityTrend(t.commodity_name)}
                        className="hover:bg-emerald-50/50 cursor-pointer"
                      >
                        <td className="py-2.5 px-2.5 font-semibold text-stone-800 whitespace-nowrap">
                          {MONTH_NAMES[t.month_num]} {t.year_num}
                        </td>
                        <td className="py-2.5 px-2.5 font-medium text-stone-800">
                          {t.commodity_name}
                        </td>
                        <td className="py-2.5 px-2.5 font-bold text-emerald-700 tabular-nums">
                          {formatRp(Number(t.avg_price_per_kg))}
                        </td>
                        <td className="py-2.5 px-2.5 text-stone-500 tabular-nums hidden sm:table-cell">
                          {formatRp(Number(t.min_price_per_kg))} –{' '}
                          {formatRp(Number(t.max_price_per_kg))}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-stone-400 tabular-nums">
                          {t.sample_days} hr
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-center py-4 text-xs text-stone-400">
                Tidak ada data tabel yang cocok dengan filter saat ini.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}