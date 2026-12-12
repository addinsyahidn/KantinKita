import { useState, useEffect, useRef } from 'react'
import {
  getActiveProducts,
  getActiveSellers,
  getDailyLog,
  saveDailyLog,
  computeOpeningStocksForDate,
  recalculateFromDate,
  getSettings,
} from '../db/database'
import { todayStr, formatDateLong, isSchoolDay } from '../utils/calendar'

// ─── Searchable Dropdown ───────────────────────────────────────────────────
function SearchableDropdown({ products, value, onChange, placeholder }) {
  const [query, setQuery]     = useState('')
  const [open, setOpen]       = useState(false)
  const ref                   = useRef(null)

  const selected = products.find(p => p.id === value)

  const filtered = query.length >= 1
    ? products.filter(p => p.name.toLowerCase().includes(query.toLowerCase()))
    : products

  useEffect(() => {
    const handler = e => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const selectProduct = (p) => {
    onChange(p.id)
    setQuery('')
    setOpen(false)
  }

  return (
    <div className={`relative ${open ? 'z-40' : ''}`} ref={ref}>
      <div
        className="border border-gray-300 rounded-lg px-3 py-2 cursor-pointer flex items-center justify-between hover:border-orange-400 focus-within:ring-2 focus-within:ring-orange-400"
        onClick={() => setOpen(true)}
      >
        {open ? (
          <input
            autoFocus
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={placeholder || 'Ketik nama produk…'}
            className="outline-none w-full text-sm"
            onClick={e => e.stopPropagation()}
          />
        ) : (
          <span className={`text-sm ${selected ? 'text-gray-800' : 'text-gray-400'}`}>
            {selected ? selected.name : (placeholder || 'Pilih produk…')}
          </span>
        )}
        <span className="text-gray-400 ml-2">▾</span>
      </div>

      {open && (
        <div className="absolute z-50 mt-1 w-full bg-white border border-gray-200 rounded-lg shadow-lg max-h-52 overflow-y-auto">
          {filtered.length === 0 ? (
            <div className="px-3 py-3 text-sm text-gray-400">Tidak ada produk ditemukan</div>
          ) : (
            filtered.map(p => (
              <div
                key={p.id}
                onClick={() => selectProduct(p)}
                className={`px-3 py-2.5 text-sm cursor-pointer hover:bg-orange-50 hover:text-orange-700 ${
                  p.id === value ? 'bg-orange-50 font-medium text-orange-700' : 'text-gray-700'
                }`}
              >
                {p.name}
                <span className="text-gray-400 text-xs ml-2">{p.category}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}

// ─── Komponen utama ────────────────────────────────────────────────────────
export default function DailyLog() {
  const [date, setDate]           = useState(todayStr())
  const [products, setProducts]   = useState([])
  const [sellers, setSellers]     = useState([])
  const [settings, setSettings]   = useState(null)
  const [log, setLog]             = useState(null)       // log yang sudah ada di DB
  const [loading, setLoading]     = useState(true)
  const [savingTarget, setSavingTarget] = useState(null) // 'incoming' | 'all' | null
  const [savedMsg, setSavedMsg]   = useState('')
  const [errorMsg, setErrorMsg]   = useState('')

  // Barang masuk: array of { id, product_id, qty, buy_price, seller_id }
  const [incoming, setIncoming]   = useState([newIncomingRow()])

  // Sisa stok: array of { product_id, name, remaining_stock, warning }
  const [endStock, setEndStock]   = useState([])

  function newIncomingRow() {
    return { id: Date.now() + Math.random(), product_id: '', qty: '', buy_price: '', seller_id: '' }
  }

  // ── Load data saat date berubah ─────────────────────────────────────────
  useEffect(() => {
    async function load() {
      setLoading(true)
      setSavedMsg('')
      setErrorMsg('')
      try {
        const [prods, sels, stg] = await Promise.all([
          getActiveProducts(),
          getActiveSellers(),
          getSettings(),
        ])
        prods.sort((a, b) => a.name.localeCompare(b.name, 'id'))
        setProducts(prods)
        setSellers(sels)
        setSettings(stg)

        // Ambil log yang sudah ada untuk tanggal ini
        const existing = await getDailyLog(date)
        setLog(existing || null)

        if (existing) {
          // Isi ulang form dari data yang ada
          setIncoming(
            existing.incoming?.length
              ? existing.incoming.map(r => ({ ...r, id: Date.now() + Math.random() }))
              : [newIncomingRow()]
          )
        } else {
          setIncoming([newIncomingRow()])
        }

        // Buat daftar sisa stok — semua produk aktif (1 query untuk semua produk)
        const openingMap = await computeOpeningStocksForDate(prods, date)
        const stockRows = prods.map(p => {
          const { opening_stock, warning } = openingMap[p.id] || {
            opening_stock: p.initial_stock,
            warning: null,
          }
          // Hitung incoming hari ini dari existing log jika ada
          const inc = (existing?.incoming || [])
            .filter(r => r.product_id === p.id)
            .reduce((s, r) => s + r.qty, 0)

          // Cari sisa stok dari log yang ada
          const existingEntry = existing?.end_of_day_stock?.find(e => e.product_id === p.id)

          return {
            product_id:      p.id,
            name:            p.name,
            category:        p.category,
            opening_stock,
            incoming_qty:    inc,
            remaining_stock: existingEntry?.is_filled ? String(existingEntry.remaining_stock) : '',
            is_filled:       existingEntry?.is_filled ?? false,
            buy_price:       existingEntry?.buy_price ?? p.buy_price,
            sell_price:      existingEntry?.sell_price ?? p.sell_price,
            warning,
          }
        })
        setEndStock(stockRows)
      } catch (err) {
        setErrorMsg(err.message || 'Gagal memuat catatan harian dari Supabase.')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [date])

  // ── Kalkulasi sold_qty real-time ────────────────────────────────────────
  // incoming qty per produk (dari form yang belum disimpan)
  const incomingByProduct = incoming.reduce((acc, r) => {
    if (r.product_id && r.qty) {
      acc[r.product_id] = (acc[r.product_id] || 0) + Number(r.qty)
    }
    return acc
  }, {})

  // ── Barang masuk handlers ───────────────────────────────────────────────
  const addIncomingRow = () =>
    setIncoming(prev => [...prev, newIncomingRow()])

  const removeIncomingRow = (id) =>
    setIncoming(prev => prev.filter(r => r.id !== id))

  const updateIncoming = (id, field, val) =>
    setIncoming(prev => prev.map(r => r.id === id ? { ...r, [field]: val } : r))

  // Saat memilih produk di barang masuk → auto-isi harga beli dari produk
  const handleIncomingProductChange = (rowId, productId) => {
    const prod = products.find(p => p.id === productId)
    setIncoming(prev => prev.map(r =>
      r.id === rowId
        ? { ...r, product_id: productId, buy_price: prod ? String(prod.buy_price) : '' }
        : r
    ))
  }

  // ── Sisa stok handlers ──────────────────────────────────────────────────
  const updateEndStock = (productId, val) => {
    setEndStock(prev => prev.map(r =>
      r.product_id === productId
        ? { ...r, remaining_stock: val, is_filled: val !== '' }
        : r
    ))
  }

  // ── Simpan (dipakai bersama oleh Simpan Barang Masuk & Simpan Catatan) ──
  const persistLog = async (target, successMessage) => {
    setSavedMsg('')
    setErrorMsg('')

    // Bersihkan baris barang masuk yang kosong
    const cleanIncoming = incoming
      .filter(r => r.product_id && r.qty && Number(r.qty) > 0)
      .map(r => ({
        product_id: r.product_id,
        qty:        Number(r.qty),
        buy_price:  Number(r.buy_price) || 0,
        seller_id:  r.seller_id || null,
      }))

    if (
      target === 'incoming' &&
      cleanIncoming.length === 0 &&
      !(log?.incoming?.length > 0)
    ) {
      setErrorMsg('Pilih produk dan isi jumlah (> 0) terlebih dahulu sebelum menyimpan barang masuk.')
      return
    }

    setSavingTarget(target)
    try {
      const exceptions = settings?.school_calendar || []

      // Hitung incoming per produk dari form saat ini
      const incMap = cleanIncoming.reduce((acc, r) => {
        acc[r.product_id] = (acc[r.product_id] || 0) + r.qty
        return acc
      }, {})

      // Buat end_of_day_stock
      const eodStock = endStock.map(r => {
        const inc = incMap[r.product_id] || 0
        const remaining = r.is_filled ? Number(r.remaining_stock) : null
        const sold = r.is_filled
          ? r.opening_stock + inc - Number(r.remaining_stock)
          : null
        return {
          product_id:      r.product_id,
          remaining_stock: remaining,
          opening_stock:   r.opening_stock,
          incoming_qty:    inc,
          sold_qty:        sold,
          buy_price:       r.buy_price,
          sell_price:      r.sell_price,
          is_filled:       r.is_filled,
        }
      })

      await saveDailyLog({
        date,
        created_at:    log?.created_at,
        is_school_day: isSchoolDay(date, exceptions),
        incoming:      cleanIncoming,
        end_of_day_stock: eodStock,
      })

      // Hitung ulang hari-hari setelahnya jika mitra mengisi hari terlewat
      await recalculateFromDate(date)

      setSavedMsg(successMessage)
      // Reload untuk tampilkan kalkulasi terbaru
      const refreshed = await getDailyLog(date)
      setLog(refreshed)
    } catch (err) {
      setErrorMsg(err.message || 'Gagal menyimpan catatan ke Supabase.')
    } finally {
      setSavingTarget(null)
    }
  }

  const handleSaveIncoming = () =>
    persistLog('incoming', 'Barang masuk berhasil disimpan')

  const handleSave = () =>
    persistLog('all', 'Catatan harian berhasil disimpan')

  const isSchoolDayFlag = settings
    ? isSchoolDay(date, settings.school_calendar || [])
    : true

  if (loading) {
    return (
      <div className="text-center py-16 text-gray-400">Memuat…</div>
    )
  }

  return (
    <div className="max-w-5xl space-y-6">
      {/* Header + pilih tanggal */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">📝 Catat Harian</h1>
          <p className="text-gray-500 text-sm mt-0.5">{formatDateLong(date)}</p>
        </div>
        <div className="flex items-center gap-3">
          {!isSchoolDayFlag && (
            <span className="bg-blue-100 text-blue-700 text-xs font-medium px-2.5 py-1 rounded-full">
              🏖️ Hari Libur
            </span>
          )}
          <input
            type="date"
            value={date}
            max={todayStr()}
            onChange={e => setDate(e.target.value)}
            className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
        </div>
      </div>

      {/* Pesan tersimpan / error */}
      {savedMsg && (
        <div className="bg-green-50 border border-green-200 text-green-700 rounded-lg px-4 py-3 text-sm font-medium">
          ✓ {savedMsg}
        </div>
      )}
      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-4 py-3 text-sm font-medium">
          ⚠️ {errorMsg}
        </div>
      )}

      {/* ── Bagian 1: Barang Masuk ──────────────────────────────────────── */}
      <section className="bg-white rounded-xl border border-gray-200">
        <div className="px-5 py-4 border-b border-gray-100 bg-gray-50 rounded-t-xl">
          <h2 className="font-semibold text-gray-800">📥 Barang Masuk</h2>
          <p className="text-xs text-gray-500 mt-0.5">Catat produk yang diterima hari ini</p>
        </div>
        <div className="p-5">
          <div className="space-y-3">
            {/* Header kolom */}
            <div className="grid grid-cols-[2fr_1fr_1fr_1.5fr_auto] gap-2 text-xs font-medium text-gray-500 px-1">
              <span>Produk</span>
              <span>Jumlah</span>
              <span>Harga Beli (Rp)</span>
              <span>Supplier</span>
              <span></span>
            </div>

            {incoming.map(row => (
              <div key={row.id} className="grid grid-cols-[2fr_1fr_1fr_1.5fr_auto] gap-2 items-center">
                {/* Dropdown produk */}
                <SearchableDropdown
                  products={products}
                  value={row.product_id}
                  onChange={id => handleIncomingProductChange(row.id, id)}
                  placeholder="Pilih produk…"
                />
                {/* Jumlah */}
                <input
                  type="number"
                  min="1"
                  value={row.qty}
                  onChange={e => updateIncoming(row.id, 'qty', e.target.value)}
                  placeholder="0"
                  className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 text-right"
                />
                {/* Harga beli */}
                <input
                  type="number"
                  min="0"
                  value={row.buy_price}
                  onChange={e => updateIncoming(row.id, 'buy_price', e.target.value)}
                  placeholder="0"
                  className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 text-right"
                />
                {/* Seller */}
                <select
                  value={row.seller_id}
                  onChange={e => updateIncoming(row.id, 'seller_id', e.target.value)}
                  className="border border-gray-300 rounded-lg px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 bg-white"
                >
                  <option value="">— Seller —</option>
                  {sellers.map(s => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
                {/* Hapus baris */}
                {incoming.length > 1 && (
                  <button
                    onClick={() => removeIncomingRow(row.id)}
                    className="text-gray-300 hover:text-red-400 transition-colors text-lg leading-none"
                    title="Hapus baris"
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="mt-4 pt-3 border-t border-gray-100 flex items-center justify-between gap-3">
            <button
              onClick={addIncomingRow}
              className="text-sm text-orange-500 hover:text-orange-700 font-medium flex items-center gap-1"
            >
              + tambah baris
            </button>
            <div className="flex items-center gap-3">
              {savedMsg && savedMsg.includes('Barang masuk') && (
                <span className="text-xs text-green-600 font-medium">✓ Tersimpan ke database</span>
              )}
              <button
                onClick={handleSaveIncoming}
                disabled={savingTarget !== null}
                className="bg-orange-500 hover:bg-orange-600 disabled:bg-orange-300 text-white font-semibold px-5 py-2 rounded-lg transition-colors text-sm"
              >
                {savingTarget === 'incoming' ? 'Menyimpan…' : '💾 Simpan Barang Masuk'}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ── Bagian 2: Sisa Stok Akhir Hari ─────────────────────────────── */}
      <section className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 bg-gray-50">
          <h2 className="font-semibold text-gray-800">📤 Sisa Stok Akhir Hari</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Isi jumlah sisa stok tiap produk setelah kantin tutup.
            Baris yang dikosongkan dianggap belum dicatat (tidak dihitung terjual).
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 text-left bg-gray-50">
                <th className="px-4 py-3 font-medium text-gray-500">Produk</th>
                <th className="px-4 py-3 font-medium text-gray-500 text-right">Stok Awal</th>
                <th className="px-4 py-3 font-medium text-gray-500 text-right">Barang Masuk</th>
                <th className="px-4 py-3 font-medium text-gray-500 text-right">Total Tersedia</th>
                <th className="px-4 py-3 font-medium text-gray-500 text-right w-36">
                  Sisa Stok <span className="text-orange-500">← isi ini</span>
                </th>
                <th className="px-4 py-3 font-medium text-gray-500 text-right">Terjual</th>
              </tr>
            </thead>
            <tbody>
              {endStock.map(row => {
                const inc = incomingByProduct[row.product_id] ?? 0
                const totalAvailable = row.opening_stock + inc
                const sold = row.is_filled && row.remaining_stock !== ''
                  ? totalAvailable - Number(row.remaining_stock)
                  : null
                const soldNegative = sold !== null && sold < 0

                return (
                  <tr key={row.product_id} className="border-b border-gray-50 hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <div className="font-medium text-gray-800">{row.name}</div>
                      {row.warning && (
                        <div className="text-xs text-yellow-600 mt-0.5">⚠️ {row.warning}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right text-gray-500">{row.opening_stock}</td>
                    <td className="px-4 py-3 text-right text-gray-500">
                      {inc > 0 ? <span className="text-green-600">+{inc}</span> : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-gray-800">{totalAvailable}</td>
                    <td className="px-4 py-3">
                      <input
                        type="number"
                        min="0"
                        value={row.remaining_stock}
                        onChange={e => updateEndStock(row.product_id, e.target.value)}
                        placeholder="—"
                        className={`w-full border rounded-lg px-3 py-1.5 text-right text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 ${
                          soldNegative
                            ? 'border-red-400 bg-red-50'
                            : row.is_filled
                            ? 'border-green-300 bg-green-50'
                            : 'border-gray-300'
                        }`}
                      />
                    </td>
                    <td className="px-4 py-3 text-right">
                      {sold === null ? (
                        <span className="text-gray-300">—</span>
                      ) : soldNegative ? (
                        <span className="text-red-500 font-medium">⚠️ {sold} (cek angka)</span>
                      ) : (
                        <span className="font-semibold text-gray-800">{sold}</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        {/* Tombol simpan */}
        <div className="px-5 py-4 border-t border-gray-100 flex items-center justify-between">
          <p className="text-xs text-gray-400">
            Jumlah terjual dihitung otomatis: Stok Awal + Barang Masuk − Sisa Stok
          </p>
          <button
            onClick={handleSave}
            disabled={savingTarget !== null}
            className="bg-orange-500 hover:bg-orange-600 disabled:bg-orange-300 text-white font-semibold px-6 py-2.5 rounded-lg transition-colors"
          >
            {savingTarget === 'all' ? 'Menyimpan…' : '💾 Simpan Catatan'}
          </button>
        </div>
      </section>
    </div>
  )
}
