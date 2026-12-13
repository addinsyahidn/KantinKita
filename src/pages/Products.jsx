import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getAllProducts, getAllDailyLogs, getLiveStocks, deactivateProduct } from '../db/database'
import { getCurrentStock } from '../ai/restock'

const CATEGORY_DOT = {
  'Keripik':        'bg-red-500',
  'Minuman':        'bg-blue-500',
  'Permen/Coklat':  'bg-pink-500',
  'Kue/Biskuit':    'bg-amber-500',
  'Mie Instan':     'bg-green-500',
  'Lainnya':        'bg-gray-400',
}

export default function Products() {
  const [products, setProducts]   = useState([])
  const [stockMap, setStockMap]   = useState({})
  const [missingStockTable, setMissingStockTable] = useState(false)
  const [filter, setFilter]       = useState('aktif')   // 'aktif' | 'nonaktif' | 'semua'
  const [search, setSearch]       = useState('')
  const [loading, setLoading]     = useState(true)
  const [confirmId, setConfirmId] = useState(null)      // id produk yang mau dinonaktifkan

  const load = async () => {
    setLoading(true)
    const [all, liveStocks] = await Promise.all([getAllProducts(), getLiveStocks()])
    all.sort((a, b) => a.name.localeCompare(b.name, 'id'))
    setProducts(all)

    if (liveStocks.missingTable) {
      setMissingStockTable(true)
      const allLogs = await getAllDailyLogs()
      const fallbackMap = Object.fromEntries(
        all.map(p => [p.id, getCurrentStock(p, allLogs)])
      )
      setStockMap(fallbackMap)
    } else {
      setMissingStockTable(false)
      setStockMap(liveStocks.map)
    }
    setLoading(false)
  }

  useEffect(() => { load() }, [])

  const handleDeactivate = async (id) => {
    await deactivateProduct(id)
    setConfirmId(null)
    await load()
  }

  const visible = products.filter(p => {
    const matchFilter =
      filter === 'semua' ? true :
      filter === 'aktif' ? p.is_active :
      !p.is_active
    const matchSearch = p.name.toLowerCase().includes(search.toLowerCase())
    return matchFilter && matchSearch
  })

  const aktifCount    = products.filter(p => p.is_active).length
  const nonaktifCount = products.filter(p => !p.is_active).length

  return (
    <div className="max-w-5xl">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">📦 Daftar Produk</h1>
          <p className="text-gray-500 text-sm mt-0.5">
            {aktifCount} produk aktif · {nonaktifCount} nonaktif
          </p>
        </div>
        <Link
          to="/produk/tambah"
          className="bg-orange-500 hover:bg-orange-600 text-white font-semibold px-4 py-2.5 rounded-lg transition-colors flex items-center gap-2"
        >
          <span>+</span> Tambah Produk
        </Link>
      </div>

      {/* Peringatan jika tabel product_stocks belum dibuat di Supabase */}
      {missingStockTable && (
        <div className="bg-yellow-50 border border-yellow-200 text-yellow-800 rounded-lg px-4 py-3 text-sm mb-5">
          ⚠️ Tabel <code className="bg-white px-1 rounded">product_stocks</code> belum dibuat di Supabase.
          Jalankan isi file <code className="bg-white px-1 rounded">supabase/add_product_stocks.sql</code> di SQL Editor Supabase agar stok live tersimpan di tabel khusus.
        </div>
      )}

      {/* Filter + Search */}
      <div className="flex gap-3 mb-5">
        <div className="flex bg-gray-100 rounded-lg p-1 gap-1">
          {[
            { val: 'aktif',    label: 'Aktif' },
            { val: 'nonaktif', label: 'Nonaktif' },
            { val: 'semua',    label: 'Semua' },
          ].map(f => (
            <button
              key={f.val}
              onClick={() => setFilter(f.val)}
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                filter === f.val
                  ? 'bg-white text-gray-800 shadow-sm'
                  : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <input
          type="text"
          placeholder="Cari nama produk…"
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm flex-1 max-w-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
        />
      </div>

      {/* Tabel */}
      {loading ? (
        <div className="text-center py-16 text-gray-400">Memuat…</div>
      ) : visible.length === 0 ? (
        <div className="bg-white border border-dashed border-gray-300 rounded-xl p-12 text-center text-gray-400">
          <div className="text-4xl mb-3">📦</div>
          {products.length === 0
            ? <p className="font-medium">Belum ada produk. Tambahkan produk pertama Anda!</p>
            : <p className="font-medium">Tidak ada produk yang cocok.</p>
          }
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50 text-left">
                <th className="px-4 py-3 font-semibold text-gray-600">Nama Produk</th>
                <th className="px-4 py-3 font-semibold text-gray-600">Kategori</th>
                <th className="px-4 py-3 font-semibold text-gray-600 text-right">Harga Beli</th>
                <th className="px-4 py-3 font-semibold text-gray-600 text-right">Harga Jual</th>
                <th className="px-4 py-3 font-semibold text-gray-600 text-right">Stok Sekarang</th>
                <th className="px-4 py-3 font-semibold text-gray-600">Status</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((p, i) => (
                <tr
                  key={p.id}
                  className={`border-b border-gray-50 ${
                    !p.is_active ? 'opacity-50' : 'hover:bg-gray-50'
                  }`}
                >
                  <td className="px-4 py-3 font-medium text-gray-800">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${
                          CATEGORY_DOT[p.category] || 'bg-gray-400'
                        }`}
                      />
                      <span>{p.name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-gray-500">{p.category}</td>
                  <td className="px-4 py-3 text-right text-gray-600">
                    {p.buy_price.toLocaleString('id-ID')}
                  </td>
                  <td className="px-4 py-3 text-right text-gray-600">
                    {p.sell_price.toLocaleString('id-ID')}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-gray-800">
                    {stockMap[p.id] ?? p.initial_stock}
                  </td>
                  <td className="px-4 py-3">
                    {p.is_active
                      ? <span className="bg-green-100 text-green-700 text-xs font-medium px-2 py-0.5 rounded-full">Aktif</span>
                      : <span className="bg-gray-100 text-gray-500 text-xs font-medium px-2 py-0.5 rounded-full">Nonaktif</span>
                    }
                  </td>
                  <td className="px-4 py-3 text-right">
                    {p.is_active && (
                      <button
                        onClick={() => setConfirmId(p.id)}
                        className="text-xs text-gray-400 hover:text-red-500 transition-colors px-2 py-1 rounded hover:bg-red-50"
                      >
                        Nonaktifkan
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal konfirmasi nonaktifkan */}
      {confirmId && (() => {
        const prod = products.find(p => p.id === confirmId)
        return (
          <div className="fixed inset-0 bg-black bg-opacity-40 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-6">
              <div className="text-3xl mb-3 text-center">⚠️</div>
              <h3 className="font-bold text-gray-800 text-center mb-2">
                Nonaktifkan Produk?
              </h3>
              <p className="text-sm text-gray-600 text-center mb-1">
                <strong>{prod?.name}</strong>
              </p>
              <p className="text-sm text-gray-500 text-center mb-5">
                Produk tidak akan muncul di daftar aktif, tapi riwayat penjualannya tetap tersimpan.
              </p>
              <div className="flex gap-3">
                <button
                  onClick={() => setConfirmId(null)}
                  className="flex-1 border border-gray-300 text-gray-600 font-medium py-2.5 rounded-lg hover:bg-gray-50 transition-colors"
                >
                  Batal
                </button>
                <button
                  onClick={() => handleDeactivate(confirmId)}
                  className="flex-1 bg-red-500 hover:bg-red-600 text-white font-medium py-2.5 rounded-lg transition-colors"
                >
                  Ya, Nonaktifkan
                </button>
              </div>
            </div>
          </div>
        )
      })()}
    </div>
  )
}
