import { useState, useEffect } from 'react'
import { getAllDailyLogs, getAllProducts, getSettings, getLiveStocks } from '../db/database'
import { calculateAllRestockRecommendations, RESTOCK_HORIZON } from '../ai/restock'
import { formatDateShort, todayStr } from '../utils/calendar'
import { restockUrgencyMessage, coldStartMessage } from '../utils/templates'

function UrgencyBadge({ rec }) {
  if (rec.phase === 'phase0') {
    return (
      <span className="bg-gray-100 text-gray-500 text-xs font-medium px-2.5 py-1 rounded-full">
        🆕 Data belum cukup
      </span>
    )
  }
  if (rec.restock_qty === 0) {
    return (
      <span className="bg-green-100 text-green-700 text-xs font-medium px-2.5 py-1 rounded-full">
        ✅ Stok cukup
      </span>
    )
  }
  const days = rec.days_until_stockout
  if (days === null) return null
  if (days <= 0)  return <span className="bg-red-100 text-red-700 text-xs font-bold px-2.5 py-1 rounded-full">🔴 Stok habis!</span>
  if (days <= 2)  return <span className="bg-red-100 text-red-600 text-xs font-bold px-2.5 py-1 rounded-full">🟠 Segera beli</span>
  if (days <= 5)  return <span className="bg-yellow-100 text-yellow-700 text-xs font-medium px-2.5 py-1 rounded-full">🟡 Perlu diisi</span>
  return <span className="bg-blue-100 text-blue-700 text-xs font-medium px-2.5 py-1 rounded-full">🔵 Rencanakan</span>
}

export default function Restock() {
  const [recs, setRecs]       = useState([])
  const [loading, setLoading] = useState(true)
  const [sortBy, setSortBy]   = useState('urgency') // 'urgency'|'name'|'qty'
  const [filterPhase, setFilter] = useState('semua') // 'semua'|'beli'|'cukup'|'baru'

  useEffect(() => {
    async function load() {
      const [logs, products, settings, liveStocks] = await Promise.all([
        getAllDailyLogs(),
        getAllProducts(),
        getSettings(),
        getLiveStocks(),
      ])
      const liveMap = liveStocks.missingTable ? null : liveStocks.map
      const result = calculateAllRestockRecommendations(products, logs, settings, liveMap)
      setRecs(result)
      setLoading(false)
    }
    load()
  }, [])

  if (loading) return <div className="text-gray-400 text-center py-16">Menghitung rekomendasi…</div>

  // ── Urgency score (untuk sort) ─────────────────────────────────────────
  const urgencyScore = (r) => {
    if (r.phase === 'phase0') return 999
    if (r.restock_qty === 0)  return 500
    const d = r.days_until_stockout ?? 100
    return d
  }

  // ── Filter ─────────────────────────────────────────────────────────────
  let visible = [...recs]
  if (filterPhase === 'beli')  visible = visible.filter(r => r.restock_qty > 0 && r.phase !== 'phase0')
  if (filterPhase === 'cukup') visible = visible.filter(r => r.restock_qty === 0)
  if (filterPhase === 'baru')  visible = visible.filter(r => r.phase === 'phase0')

  // ── Sort ───────────────────────────────────────────────────────────────
  if (sortBy === 'urgency') visible.sort((a, b) => urgencyScore(a) - urgencyScore(b))
  if (sortBy === 'name')    visible.sort((a, b) => a.product_name.localeCompare(b.product_name, 'id'))
  if (sortBy === 'qty')     visible.sort((a, b) => (b.restock_qty ?? 0) - (a.restock_qty ?? 0))

  const needBuy    = recs.filter(r => r.restock_qty > 0 && r.phase !== 'phase0').length
  const urgent     = recs.filter(r => (r.days_until_stockout ?? 99) <= 2 && r.phase !== 'phase0').length

  return (
    <div className="max-w-5xl space-y-5">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-gray-800">🛒 Rekomendasi Restock</h1>
        <p className="text-gray-500 text-sm mt-0.5">
          Daftar belanja untuk {RESTOCK_HORIZON} hari sekolah ke depan · {todayStr()}
        </p>
      </div>

      {/* Ringkasan */}
      {recs.length > 0 && (
        <div className="grid grid-cols-3 gap-4">
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-center">
            <div className="text-3xl font-bold text-red-600">{urgent}</div>
            <div className="text-xs text-red-500 mt-1">Produk mendesak (≤ 2 hari)</div>
          </div>
          <div className="bg-orange-50 border border-orange-200 rounded-xl p-4 text-center">
            <div className="text-3xl font-bold text-orange-600">{needBuy}</div>
            <div className="text-xs text-orange-500 mt-1">Produk perlu dibeli</div>
          </div>
          <div className="bg-green-50 border border-green-200 rounded-xl p-4 text-center">
            <div className="text-3xl font-bold text-green-600">
              {recs.filter(r => r.restock_qty === 0).length}
            </div>
            <div className="text-xs text-green-500 mt-1">Stok masih cukup</div>
          </div>
        </div>
      )}

      {/* Filter + sort */}
      <div className="flex gap-3 items-center">
        <div className="flex bg-gray-100 rounded-lg p-1 gap-1">
          {[
            { val: 'semua', label: 'Semua' },
            { val: 'beli',  label: '🛒 Perlu Beli' },
            { val: 'cukup', label: '✅ Cukup' },
            { val: 'baru',  label: '🆕 Produk Baru' },
          ].map(f => (
            <button
              key={f.val}
              onClick={() => setFilter(f.val)}
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                filterPhase === f.val
                  ? 'bg-white text-gray-800 shadow-sm'
                  : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2 text-sm text-gray-500">
          <span>Urut:</span>
          {[
            { val: 'urgency', label: 'Mendesak' },
            { val: 'name',    label: 'Nama' },
            { val: 'qty',     label: 'Jumlah beli' },
          ].map(s => (
            <button
              key={s.val}
              onClick={() => setSortBy(s.val)}
              className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors ${
                sortBy === s.val
                  ? 'bg-orange-500 text-white border-orange-500'
                  : 'border-gray-300 text-gray-600 hover:border-orange-300'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tabel daftar belanja */}
      {recs.length === 0 ? (
        <div className="bg-white border border-dashed border-gray-300 rounded-xl p-12 text-center text-gray-400">
          <div className="text-4xl mb-3">🛒</div>
          <p className="font-medium">Belum ada produk aktif.</p>
          <p className="text-sm mt-1">Tambahkan produk terlebih dahulu.</p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50 text-left">
                <th className="px-4 py-3 font-medium text-gray-500">Produk</th>
                <th className="px-4 py-3 font-medium text-gray-500 text-right">Stok Skrg</th>
                <th className="px-4 py-3 font-medium text-gray-500 text-right">Rata-rata/Hari</th>
                <th className="px-4 py-3 font-medium text-gray-500 text-right">Sisa (Hari)</th>
                <th className="px-4 py-3 font-medium text-gray-500 text-right font-semibold text-orange-600">
                  Beli (pcs)
                </th>
                <th className="px-4 py-3 font-medium text-gray-500">Waktu Beli</th>
                <th className="px-4 py-3 font-medium text-gray-500">Status</th>
              </tr>
            </thead>
            <tbody>
              {visible.map(rec => {
                const cold = coldStartMessage(
                  rec.phase === 'phase0' ? 0 : rec.phase === 'phase1' ? 1 : null
                )
                return (
                  <tr key={rec.product_id} className={`border-b border-gray-50 hover:bg-gray-50 ${
                    rec.is_urgent ? 'bg-red-50 hover:bg-red-50' : ''
                  }`}>
                    <td className="px-4 py-3">
                      <div className="font-medium text-gray-800">{rec.product_name}</div>
                      <div className="text-xs text-gray-400">{rec.category}</div>
                      {rec.phase === 'phase1' && (
                        <div className="text-xs text-yellow-600 mt-0.5">
                          ⚠️ Perkiraan awal
                          {rec.avg_source === 'tebakan' ? ' (tebakan Anda)' : ' (rata-rata kategori)'}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-medium">{rec.current_stock}</td>
                    <td className="px-4 py-3 text-right text-gray-500">
                      {rec.avg_daily !== null ? rec.avg_daily : '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {rec.days_until_stockout === null ? (
                        <span className="text-gray-300">—</span>
                      ) : rec.days_until_stockout <= 0 ? (
                        <span className="text-red-600 font-bold">Habis!</span>
                      ) : (
                        <span className={rec.days_until_stockout <= 2 ? 'text-red-600 font-bold' : 'text-gray-600'}>
                          {rec.days_until_stockout}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {rec.restock_qty === null ? (
                        <span className="text-gray-300">—</span>
                      ) : rec.restock_qty === 0 ? (
                        <span className="text-green-500">—</span>
                      ) : (
                        <span className="text-lg font-bold text-orange-600">{rec.restock_qty}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {!rec.restock_date || rec.restock_qty === 0 ? (
                        <span className="text-gray-300">—</span>
                      ) : rec.restock_date === todayStr() ? (
                        <span className="font-semibold text-red-600">Hari ini!</span>
                      ) : (
                        <span className="text-gray-700">{formatDateShort(rec.restock_date)}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <UrgencyBadge rec={rec} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>

          {/* Footer keterangan */}
          <div className="px-5 py-3 border-t border-gray-100 bg-gray-50">
            <p className="text-xs text-gray-400">
              💡 Jumlah beli = kebutuhan {RESTOCK_HORIZON} hari sekolah ke depan + buffer 15%, dikurangi stok saat ini.
              Waktu beli = 2 hari sekolah sebelum stok habis (tidak lebih awal dari hari ini).
            </p>
          </div>
        </div>
      )}
    </div>
  )
}
