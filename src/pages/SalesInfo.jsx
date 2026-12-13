import { useState, useEffect } from 'react'
import { getAllDailyLogs, getAllProducts, getSettings } from '../db/database'
import { isSchoolDay, formatDateShort, formatDateLong, todayStr } from '../utils/calendar'
import {
  salesChangeMessage, stockAlertMessage, topSellerMessage,
  holidayImpactMessage, profitMessage,
} from '../utils/templates'

// ─── Helpers ──────────────────────────────────────────────────────────────

function getRangeLabel(mode) {
  return mode === 'hari' ? 'Hari Ini vs Kemarin'
       : mode === 'minggu' ? 'Minggu Ini vs Minggu Lalu'
       : 'Bulan Ini vs Bulan Lalu'
}

function isoWeek(dateStr) {
  const d = new Date(dateStr + 'T00:00:00')
  const day = d.getDay() || 7
  d.setDate(d.getDate() + 4 - day)
  const year = d.getFullYear()
  const start = new Date(year, 0, 1)
  return Math.ceil((((d - start) / 86400000) + 1) / 7)
}

function getMonth(dateStr) { return dateStr.slice(0, 7) }

function computeStats(logs, products, exceptions) {
  // Hitung total terjual & keuntungan per tanggal, per produk
  const byDate = {}
  for (const log of logs) {
    if (!log.end_of_day_stock) continue
    let dayRevenue = 0, dayCost = 0
    const dayProducts = {}
    for (const e of log.end_of_day_stock) {
      if (!e.is_filled || e.sold_qty == null) continue
      dayRevenue += e.sold_qty * (e.sell_price ?? 0)
      dayCost    += e.sold_qty * (e.buy_price  ?? 0)
      dayProducts[e.product_id] = (dayProducts[e.product_id] || 0) + e.sold_qty
    }
    byDate[log.date] = {
      revenue: dayRevenue,
      cost:    dayCost,
      profit:  dayRevenue - dayCost,
      is_school_day: log.is_school_day,
      products: dayProducts,
    }
  }
  return byDate
}

// ─── Kartu ringkasan ──────────────────────────────────────────────────────
function StatCard({ label, value, sub, color = 'orange' }) {
  const colors = {
    orange: 'bg-orange-50 border-orange-200',
    green:  'bg-green-50  border-green-200',
    blue:   'bg-blue-50   border-blue-200',
    gray:   'bg-gray-50   border-gray-200',
  }
  return (
    <div className={`rounded-xl border p-4 ${colors[color]}`}>
      <p className="text-xs text-gray-500 font-medium mb-1">{label}</p>
      <p className="text-2xl font-bold text-gray-800">{value}</p>
      {sub && <p className="text-xs text-gray-500 mt-1">{sub}</p>}
    </div>
  )
}

// ─── Halaman utama ─────────────────────────────────────────────────────────
export default function SalesInfo() {
  const [mode, setMode]       = useState('minggu')   // 'hari'|'minggu'|'bulan'
  const [logs, setLogs]       = useState([])
  const [products, setProducts] = useState([])
  const [settings, setSettings] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    Promise.all([getAllDailyLogs(), getAllProducts(), getSettings()]).then(
      ([l, p, s]) => { setLogs(l); setProducts(p); setSettings(s); setLoading(false) }
    )
  }, [])

  if (loading) return <div className="text-gray-400 text-center py-16">Memuat…</div>

  const exceptions = settings?.school_calendar || []
  const today = todayStr()
  const productMap = Object.fromEntries(products.map(p => [p.id, p]))
  const stats = computeStats(logs, products, exceptions)

  // ── Tentukan rentang "sekarang" dan "sebelumnya" ───────────────────────
  const todayStats = stats[today]

  // Kelompokkan berdasarkan mode
  const getGroup = (dateStr) => {
    if (mode === 'hari')   return dateStr
    if (mode === 'minggu') return `${dateStr.slice(0, 4)}-W${String(isoWeek(dateStr)).padStart(2,'0')}`
    return getMonth(dateStr)
  }

  const currentGroup  = getGroup(today)
  const allGroups     = [...new Set(Object.keys(stats).map(getGroup))].sort().reverse()
  const prevGroup     = allGroups[1] || null

  const sumGroup = (group) =>
    Object.entries(stats)
      .filter(([d]) => getGroup(d) === group)
      .reduce((acc, [, v]) => ({
        revenue:    acc.revenue    + v.revenue,
        cost:       acc.cost       + v.cost,
        profit:     acc.profit     + v.profit,
        school_days: acc.school_days + (v.is_school_day ? 1 : 0),
      }), { revenue: 0, cost: 0, profit: 0, school_days: 0 })

  const curr = sumGroup(currentGroup)
  const prev = prevGroup ? sumGroup(prevGroup) : null

  const pctChange = prev && prev.revenue > 0
    ? ((curr.revenue - prev.revenue) / prev.revenue) * 100
    : null

  // Produk terlaris (periode ini)
  const salesByProduct = {}
  Object.entries(stats)
    .filter(([d]) => getGroup(d) === currentGroup)
    .forEach(([, v]) => {
      Object.entries(v.products).forEach(([pid, qty]) => {
        salesByProduct[pid] = (salesByProduct[pid] || 0) + qty
      })
    })
  const topEntries = Object.entries(salesByProduct).sort((a, b) => b[1] - a[1]).slice(0, 5)

  // Semua catatan periode ini (tabel harian)
  const periodLogs = logs
    .filter(l => getGroup(l.date) === currentGroup)
    .sort((a, b) => b.date.localeCompare(a.date))

  const rp = (n) => `Rp ${Math.round(n).toLocaleString('id-ID')}`

  return (
    <div className="max-w-5xl space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">📊 Info Penjualan</h1>
          <p className="text-gray-500 text-sm mt-0.5">{getRangeLabel(mode)}</p>
        </div>
        <div className="flex bg-gray-100 rounded-lg p-1 gap-1">
          {['hari','minggu','bulan'].map(m => (
            <button
              key={m}
              onClick={() => setMode(m)}
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors capitalize ${
                mode === m ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              {m === 'hari' ? 'Harian' : m === 'minggu' ? 'Mingguan' : 'Bulanan'}
            </button>
          ))}
        </div>
      </div>

      {logs.length === 0 ? (
        <div className="bg-white border border-dashed border-gray-300 rounded-xl p-12 text-center text-gray-400">
          <div className="text-4xl mb-3">📊</div>
          <p className="font-medium">Belum ada data penjualan.</p>
          <p className="text-sm mt-1">Mulai catat dari halaman Catat Harian.</p>
        </div>
      ) : (
        <>
          {/* ── Kartu statistik ──────────────────────────────────────── */}
          <div className="grid grid-cols-4 gap-4">
            <StatCard
              label="Total Penjualan"
              value={rp(curr.revenue)}
              sub={pctChange !== null ? salesChangeMessage(pctChange) : undefined}
              color="orange"
            />
            <StatCard
              label="Total Modal"
              value={rp(curr.cost)}
              color="gray"
            />
            <StatCard
              label="Keuntungan Bersih"
              value={rp(curr.profit)}
              color={curr.profit >= 0 ? 'green' : 'orange'}
            />
            <StatCard
              label="Hari Sekolah"
              value={curr.school_days}
              sub={mode === 'minggu' ? 'hari dicatat minggu ini' : undefined}
              color="blue"
            />
          </div>

          {/* ── Kalimat ringkasan ─────────────────────────────────────── */}
          {pctChange !== null && (
            <div className="bg-blue-50 border border-blue-200 rounded-xl px-5 py-3">
              <p className="text-blue-800 text-sm">
                💡 {salesChangeMessage(pctChange)}
                {prev && (
                  <span className="text-blue-500 ml-2">
                    (periode ini {rp(curr.revenue)} vs {rp(prev.revenue)} sebelumnya)
                  </span>
                )}
              </p>
            </div>
          )}

          {/* ── Produk terlaris ───────────────────────────────────────── */}
          {topEntries.length > 0 && (
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <div className="px-5 py-3 border-b border-gray-100 bg-gray-50">
                <h2 className="font-semibold text-gray-700 text-sm">🏆 Produk Terlaris Periode Ini</h2>
              </div>
              <div className="p-4 space-y-2">
                {topEntries.map(([pid, qty], i) => {
                  const prod   = productMap[pid]
                  const name   = prod?.name ?? pid
                  const profit = prod ? qty * (prod.sell_price - prod.buy_price) : null
                  const maxQty = topEntries[0][1]
                  return (
                    <div key={pid} className="flex items-center gap-3">
                      <span className="text-sm text-gray-400 w-4">{i + 1}</span>
                      <div className="flex-1">
                        <div className="flex items-center justify-between mb-0.5">
                          <span className="text-sm font-medium text-gray-800">{name}</span>
                          <div className="text-sm text-gray-600">
                            <span className="font-semibold">{qty}</span>
                            <span className="text-gray-400"> pcs</span>
                            {profit !== null && (
                              <span className="text-green-600 ml-2 text-xs">+{rp(profit)}</span>
                            )}
                          </div>
                        </div>
                        <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-orange-400 rounded-full"
                            style={{ width: `${(qty / maxQty) * 100}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* ── Tabel detail harian ───────────────────────────────────── */}
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <div className="px-5 py-3 border-b border-gray-100 bg-gray-50">
              <h2 className="font-semibold text-gray-700 text-sm">📅 Rincian per Hari</h2>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 text-left bg-gray-50">
                  <th className="px-4 py-2.5 font-medium text-gray-500">Tanggal</th>
                  <th className="px-4 py-2.5 font-medium text-gray-500 text-right">Penjualan</th>
                  <th className="px-4 py-2.5 font-medium text-gray-500 text-right">Modal</th>
                  <th className="px-4 py-2.5 font-medium text-gray-500 text-right">Keuntungan</th>
                  <th className="px-4 py-2.5 font-medium text-gray-500 text-right">Item Terjual</th>
                </tr>
              </thead>
              <tbody>
                {periodLogs.map(log => {
                  const d = stats[log.date]
                  if (!d) return null
                  const totalItems = Object.values(d.products).reduce((s, q) => s + q, 0)
                  return (
                    <tr key={log.date} className="border-b border-gray-50 hover:bg-gray-50">
                      <td className="px-4 py-2.5">
                        {formatDateShort(log.date)}
                        {!log.is_school_day && (
                          <span className="ml-2 text-xs text-blue-500">Libur</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">{rp(d.revenue)}</td>
                      <td className="px-4 py-2.5 text-right text-gray-400">{rp(d.cost)}</td>
                      <td className={`px-4 py-2.5 text-right font-semibold ${
                        d.profit >= 0 ? 'text-green-600' : 'text-red-500'
                      }`}>
                        {d.profit >= 0 ? '+' : ''}{rp(d.profit)}
                      </td>
                      <td className="px-4 py-2.5 text-right text-gray-600">{totalItems}</td>
                    </tr>
                  )
                })}
                {/* Baris total */}
                <tr className="border-t-2 border-gray-200 bg-gray-50 font-semibold">
                  <td className="px-4 py-3 text-gray-700">Total</td>
                  <td className="px-4 py-3 text-right">{rp(curr.revenue)}</td>
                  <td className="px-4 py-3 text-right text-gray-400">{rp(curr.cost)}</td>
                  <td className={`px-4 py-3 text-right ${curr.profit >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                    {curr.profit >= 0 ? '+' : ''}{rp(curr.profit)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {Object.values(salesByProduct).reduce((s, q) => s + q, 0)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
