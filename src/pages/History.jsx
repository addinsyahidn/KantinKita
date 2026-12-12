import { useState, useEffect } from 'react'
import {
  getAllDailyLogs, getDailyLog, saveDailyLog,
  getAllProducts, getActiveSellers,
  recalculateFromDate, computeOpeningStocksForDate,
} from '../db/database'
import { formatDateLong, formatDateShort, isSchoolDay } from '../utils/calendar'

// ─── Komponen edit barang masuk (satu baris) ───────────────────────────────
function IncomingEditRow({ row, products, sellers, onChange, onRemove }) {
  return (
    <div className="grid grid-cols-[2fr_1fr_1fr_1.5fr_auto] gap-2 items-center">
      <select
        value={row.product_id}
        onChange={e => onChange({ ...row, product_id: e.target.value })}
        className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 bg-white"
      >
        <option value="">— Pilih produk —</option>
        {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <input
        type="number" min="0"
        value={row.qty}
        onChange={e => onChange({ ...row, qty: e.target.value })}
        placeholder="Qty"
        className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm text-right focus:outline-none focus:ring-2 focus:ring-orange-400"
      />
      <input
        type="number" min="0"
        value={row.buy_price}
        onChange={e => onChange({ ...row, buy_price: e.target.value })}
        placeholder="Harga beli"
        className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm text-right focus:outline-none focus:ring-2 focus:ring-orange-400"
      />
      <select
        value={row.seller_id || ''}
        onChange={e => onChange({ ...row, seller_id: e.target.value })}
        className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 bg-white"
      >
        <option value="">— Seller —</option>
        {sellers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      <button
        onClick={onRemove}
        className="text-gray-300 hover:text-red-400 transition-colors text-xl leading-none"
      >×</button>
    </div>
  )
}

// ─── Panel detail untuk satu tanggal ──────────────────────────────────────
function LogDetail({ date, allProducts, sellers, onSaved }) {
  const [log, setLog]               = useState(null)
  const [loading, setLoading]       = useState(true)
  const [editMode, setEditMode]     = useState(false)

  // edit state
  const [editIncoming, setEditIncoming] = useState([])
  const [editEndStock, setEditEndStock] = useState([])
  const [saving, setSaving]             = useState(false)
  const [savedMsg, setSavedMsg]         = useState('')

  useEffect(() => {
    setEditMode(false)
    setSavedMsg('')
    setLoading(true)
    getDailyLog(date).then(l => {
      setLog(l)
      setLoading(false)
    })
  }, [date])

  const startEdit = async () => {
    if (!log) return
    // Kloning incoming
    setEditIncoming(
      (log.incoming || []).map((r, i) => ({ ...r, _id: i }))
    )
    // Siapkan edit end_of_day_stock — hitung opening_stock terkini dalam 1 query
    const entries = log.end_of_day_stock || []
    const entryProducts = entries.map(e => {
      const prod = allProducts.find(p => p.id === e.product_id)
      return { id: e.product_id, initial_stock: prod?.initial_stock ?? 0 }
    })
    const openingMap = await computeOpeningStocksForDate(entryProducts, date)
    const rows = entries.map(entry => {
      const { opening_stock, warning } = openingMap[entry.product_id] || {
        opening_stock: allProducts.find(p => p.id === entry.product_id)?.initial_stock ?? 0,
        warning: null,
      }
      const prod = allProducts.find(p => p.id === entry.product_id)
      return {
        ...entry,
        _name: prod?.name ?? entry.product_id,
        _opening_stock: opening_stock,
        _warning: warning,
        _remaining_input: entry.is_filled ? String(entry.remaining_stock) : '',
      }
    })
    setEditEndStock(rows)
    setEditMode(true)
  }

  const cancelEdit = () => {
    setEditMode(false)
    setSavedMsg('')
  }

  const handleSave = async () => {
    setSaving(true)
    setSavedMsg('')
    try {
      // Bersihkan incoming
      const cleanIncoming = editIncoming
        .filter(r => r.product_id && Number(r.qty) > 0)
        .map(r => ({
          product_id: r.product_id,
          qty:        Number(r.qty),
          buy_price:  Number(r.buy_price) || 0,
          seller_id:  r.seller_id || null,
        }))

      // Hitung incoming per produk
      const incMap = cleanIncoming.reduce((acc, r) => {
        acc[r.product_id] = (acc[r.product_id] || 0) + r.qty
        return acc
      }, {})

      // Buat end_of_day_stock baru
      const newEod = editEndStock.map(r => {
        const isFilled = r._remaining_input !== ''
        const remaining = isFilled ? Number(r._remaining_input) : null
        const inc = incMap[r.product_id] || 0
        const sold = isFilled ? r._opening_stock + inc - remaining : null
        return {
          product_id:      r.product_id,
          remaining_stock: remaining,
          opening_stock:   r._opening_stock,
          incoming_qty:    inc,
          sold_qty:        sold,
          buy_price:       r.buy_price,
          sell_price:      r.sell_price,
          is_filled:       isFilled,
        }
      })

      // Simpan log yang diedit
      await saveDailyLog({
        ...log,
        incoming:         cleanIncoming,
        end_of_day_stock: newEod,
      })

      // !! Hitung ulang berantai dari tanggal ini ke depan
      await recalculateFromDate(date)

      const refreshed = await getDailyLog(date)
      setLog(refreshed)
      setEditMode(false)
      setSavedMsg('Catatan diperbarui dan semua hari sesudahnya dihitung ulang. ✓')
      onSaved?.()
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div className="text-gray-400 text-center py-10">Memuat…</div>
  if (!log)    return <div className="text-gray-400 text-center py-10">Tidak ada catatan untuk tanggal ini.</div>

  return (
    <div className="space-y-5">
      {savedMsg && (
        <div className="bg-green-50 border border-green-200 text-green-700 rounded-lg px-4 py-3 text-sm">
          ✓ {savedMsg}
        </div>
      )}

      {/* Tombol Edit / Batal */}
      <div className="flex justify-end gap-2">
        {!editMode ? (
          <button
            onClick={startEdit}
            className="text-sm border border-orange-300 text-orange-600 hover:bg-orange-50 px-4 py-2 rounded-lg transition-colors font-medium"
          >
            ✏️ Edit Catatan
          </button>
        ) : (
          <>
            <button
              onClick={cancelEdit}
              className="text-sm border border-gray-300 text-gray-600 hover:bg-gray-50 px-4 py-2 rounded-lg transition-colors"
            >
              Batal
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="text-sm bg-orange-500 hover:bg-orange-600 disabled:bg-orange-300 text-white px-4 py-2 rounded-lg transition-colors font-semibold"
            >
              {saving ? 'Menyimpan…' : '💾 Simpan & Hitung Ulang'}
            </button>
          </>
        )}
      </div>

      {/* ── Barang Masuk ───────────────────────────────────────────────── */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div className="px-5 py-3 border-b border-gray-100 bg-gray-50 flex items-center justify-between">
          <h3 className="font-semibold text-gray-700 text-sm">📥 Barang Masuk</h3>
        </div>

        {editMode ? (
          <div className="p-4 space-y-3">
            <div className="grid grid-cols-[2fr_1fr_1fr_1.5fr_auto] gap-2 text-xs font-medium text-gray-500 px-1">
              <span>Produk</span><span>Qty</span><span>Harga Beli</span><span>Seller</span><span/>
            </div>
            {editIncoming.map((row, idx) => (
              <IncomingEditRow
                key={row._id ?? idx}
                row={row}
                products={allProducts}
                sellers={sellers}
                onChange={updated => setEditIncoming(prev =>
                  prev.map((r, i) => i === idx ? updated : r)
                )}
                onRemove={() => setEditIncoming(prev => prev.filter((_, i) => i !== idx))}
              />
            ))}
            <button
              onClick={() => setEditIncoming(prev => [...prev, {
                _id: Date.now(), product_id: '', qty: '', buy_price: '', seller_id: ''
              }])}
              className="text-sm text-orange-500 hover:text-orange-700 font-medium"
            >
              + tambah baris
            </button>
          </div>
        ) : (
          <>
            {(!log.incoming || log.incoming.length === 0) ? (
              <p className="px-5 py-4 text-sm text-gray-400">Tidak ada barang masuk hari ini.</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100 text-left">
                    <th className="px-4 py-2.5 font-medium text-gray-500">Produk</th>
                    <th className="px-4 py-2.5 font-medium text-gray-500 text-right">Qty</th>
                    <th className="px-4 py-2.5 font-medium text-gray-500 text-right">Harga Beli</th>
                    <th className="px-4 py-2.5 font-medium text-gray-500">Seller</th>
                  </tr>
                </thead>
                <tbody>
                  {log.incoming.map((r, i) => {
                    const prod = allProducts.find(p => p.id === r.product_id)
                    const sel  = sellers.find(s => s.id === r.seller_id)
                    return (
                      <tr key={i} className="border-b border-gray-50">
                        <td className="px-4 py-2.5">{prod?.name ?? r.product_id}</td>
                        <td className="px-4 py-2.5 text-right">{r.qty}</td>
                        <td className="px-4 py-2.5 text-right">
                          {r.buy_price ? `Rp ${r.buy_price.toLocaleString('id-ID')}` : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-gray-500">{sel?.name ?? '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </>
        )}
      </div>

      {/* ── Sisa Stok & Penjualan ──────────────────────────────────────── */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div className="px-5 py-3 border-b border-gray-100 bg-gray-50">
          <h3 className="font-semibold text-gray-700 text-sm">📤 Sisa Stok & Penjualan</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 text-left bg-gray-50">
                <th className="px-4 py-2.5 font-medium text-gray-500">Produk</th>
                <th className="px-4 py-2.5 font-medium text-gray-500 text-right">Stok Awal</th>
                <th className="px-4 py-2.5 font-medium text-gray-500 text-right">Barang Masuk</th>
                <th className="px-4 py-2.5 font-medium text-gray-500 text-right">Sisa Stok</th>
                <th className="px-4 py-2.5 font-medium text-gray-500 text-right">Terjual</th>
                <th className="px-4 py-2.5 font-medium text-gray-500 text-right">Keuntungan</th>
              </tr>
            </thead>
            <tbody>
              {editMode
                ? editEndStock.map((row, idx) => {
                    const inc = (editIncoming
                      .filter(r => r.product_id === row.product_id)
                      .reduce((s, r) => s + Number(r.qty || 0), 0))
                    const isFilled = row._remaining_input !== ''
                    const sold = isFilled
                      ? row._opening_stock + inc - Number(row._remaining_input)
                      : null
                    const neg = sold !== null && sold < 0
                    const profit = sold !== null ? sold * (row.sell_price - row.buy_price) : null

                    return (
                      <tr key={row.product_id} className="border-b border-gray-50">
                        <td className="px-4 py-2.5">
                          <div>{row._name}</div>
                          {row._warning && (
                            <div className="text-xs text-yellow-600">⚠️ {row._warning}</div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right text-gray-500">{row._opening_stock}</td>
                        <td className="px-4 py-2.5 text-right text-gray-500">
                          {inc > 0 ? <span className="text-green-600">+{inc}</span> : '—'}
                        </td>
                        <td className="px-4 py-2.5">
                          <input
                            type="number" min="0"
                            value={row._remaining_input}
                            onChange={e => setEditEndStock(prev =>
                              prev.map((r, i) => i === idx
                                ? { ...r, _remaining_input: e.target.value }
                                : r
                              )
                            )}
                            placeholder="—"
                            className={`w-24 border rounded-lg px-2 py-1 text-right text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 ${
                              neg ? 'border-red-400 bg-red-50'
                              : isFilled ? 'border-green-300 bg-green-50'
                              : 'border-gray-300'
                            }`}
                          />
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {sold === null ? <span className="text-gray-300">—</span>
                           : neg ? <span className="text-red-500">⚠️ {sold}</span>
                           : <span className="font-semibold">{sold}</span>}
                        </td>
                        <td className="px-4 py-2.5 text-right text-xs">
                          {profit === null ? '—'
                           : profit >= 0
                           ? <span className="text-green-600">+Rp {profit.toLocaleString('id-ID')}</span>
                           : <span className="text-red-500">-Rp {Math.abs(profit).toLocaleString('id-ID')}</span>}
                        </td>
                      </tr>
                    )
                  })
                : (log.end_of_day_stock || []).map(entry => {
                    const prod   = allProducts.find(p => p.id === entry.product_id)
                    const profit = entry.is_filled && entry.sold_qty != null
                      ? entry.sold_qty * (entry.sell_price - entry.buy_price)
                      : null

                    return (
                      <tr key={entry.product_id} className={`border-b border-gray-50 ${!entry.is_filled ? 'opacity-40' : ''}`}>
                        <td className="px-4 py-2.5">{prod?.name ?? entry.product_id}</td>
                        <td className="px-4 py-2.5 text-right text-gray-500">{entry.opening_stock ?? '—'}</td>
                        <td className="px-4 py-2.5 text-right text-gray-500">
                          {entry.incoming_qty > 0
                            ? <span className="text-green-600">+{entry.incoming_qty}</span>
                            : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {entry.is_filled ? entry.remaining_stock : <span className="text-gray-300">belum diisi</span>}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold">
                          {entry.is_filled ? entry.sold_qty : <span className="text-gray-300">—</span>}
                        </td>
                        <td className="px-4 py-2.5 text-right text-xs">
                          {profit === null ? '—'
                           : profit >= 0
                           ? <span className="text-green-600">+Rp {profit.toLocaleString('id-ID')}</span>
                           : <span className="text-red-500">-Rp {Math.abs(profit).toLocaleString('id-ID')}</span>}
                        </td>
                      </tr>
                    )
                  })
              }
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

// ─── Halaman Riwayat Catatan ───────────────────────────────────────────────
export default function History() {
  const [logs, setLogs]           = useState([])   // semua tanggal yang ada log-nya
  const [selectedDate, setSelected] = useState(null)
  const [allProducts, setProducts]  = useState([])
  const [sellers, setSellers]       = useState([])
  const [loading, setLoading]       = useState(true)

  const loadList = async () => {
    const [all, prods, sels] = await Promise.all([
      getAllDailyLogs(),
      getAllProducts(),
      getActiveSellers(),
    ])
    // Urutkan terbaru dulu
    const sorted = [...all].sort((a, b) => b.date.localeCompare(a.date))
    setLogs(sorted)
    setProducts(prods)
    setSellers(sels)
    if (sorted.length > 0 && !selectedDate) setSelected(sorted[0].date)
    setLoading(false)
  }

  useEffect(() => { loadList() }, [])

  if (loading) return <div className="text-gray-400 text-center py-16">Memuat…</div>

  return (
    <div className="max-w-6xl">
      <h1 className="text-2xl font-bold text-gray-800 mb-1">📜 Riwayat Catatan</h1>
      <p className="text-gray-500 text-sm mb-6">
        Pilih tanggal untuk melihat atau memperbaiki catatan.
        Edit akan menghitung ulang semua hari sesudahnya secara otomatis.
      </p>

      {logs.length === 0 ? (
        <div className="bg-white border border-dashed border-gray-300 rounded-xl p-12 text-center text-gray-400">
          <div className="text-4xl mb-3">📜</div>
          <p className="font-medium">Belum ada catatan harian.</p>
          <p className="text-sm mt-1">Mulai dari halaman Catat Harian.</p>
        </div>
      ) : (
        <div className="flex gap-5">
          {/* ── Daftar tanggal (kiri) ─────────────────────────── */}
          <aside className="w-52 flex-shrink-0">
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <div className="px-4 py-3 border-b border-gray-100 bg-gray-50">
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
                  Tanggal ({logs.length})
                </p>
              </div>
              <div className="max-h-[72vh] overflow-y-auto">
                {logs.map(l => {
                  const totalSold = (l.end_of_day_stock || []).reduce(
                    (s, e) => s + (e.is_filled && e.sold_qty ? e.sold_qty : 0), 0
                  )
                  return (
                    <button
                      key={l.date}
                      onClick={() => setSelected(l.date)}
                      className={`w-full text-left px-4 py-3 border-b border-gray-50 hover:bg-orange-50 transition-colors ${
                        selectedDate === l.date ? 'bg-orange-50 border-l-4 border-l-orange-400' : ''
                      }`}
                    >
                      <div className={`text-sm font-medium ${selectedDate === l.date ? 'text-orange-700' : 'text-gray-800'}`}>
                        {formatDateShort(l.date)}
                      </div>
                      <div className="text-xs text-gray-400 mt-0.5 flex items-center gap-1">
                        {l.is_school_day
                          ? <><span>📚</span><span>Terjual: {totalSold}</span></>
                          : <><span>🏖️</span><span>Hari libur</span></>}
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>
          </aside>

          {/* ── Detail tanggal (kanan) ────────────────────────── */}
          <div className="flex-1 min-w-0">
            {selectedDate && (
              <>
                <div className="flex items-center gap-3 mb-4">
                  <h2 className="text-lg font-semibold text-gray-800">
                    {formatDateLong(selectedDate)}
                  </h2>
                  {logs.find(l => l.date === selectedDate)?.is_school_day === false && (
                    <span className="bg-blue-100 text-blue-700 text-xs px-2 py-0.5 rounded-full">Hari Libur</span>
                  )}
                </div>
                <LogDetail
                  key={selectedDate}
                  date={selectedDate}
                  allProducts={allProducts}
                  sellers={sellers}
                  onSaved={loadList}
                />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
