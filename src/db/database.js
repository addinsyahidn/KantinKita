import { requireSupabase } from './supabaseClient'
import { getCurrentStock } from '../ai/restock'

function throwIfError(error, action) {
  if (error) {
    throw new Error(`Gagal ${action}: ${error.message}`)
  }
}

function generateId(prefix) {
  const rand = Math.random().toString(36).slice(2, 6)
  return `${prefix}_${Date.now()}_${rand}`
}

function normalizeSettings(row) {
  if (!row) return null
  return {
    id: row.id || 'singleton',
    pin_hash: row.pin_hash,
    store_name: row.store_name,
    last_backup_at: row.last_backup_at || null,
    school_calendar: Array.isArray(row.school_calendar) ? row.school_calendar : [],
    setup_done: Boolean(row.setup_done),
    updated_at: row.updated_at || null,
  }
}

function normalizeProduct(row) {
  if (!row) return null
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    buy_price: Number(row.buy_price),
    sell_price: Number(row.sell_price),
    initial_stock: Number(row.initial_stock),
    seller_id: row.seller_id || null,
    estimated_daily_sales:
      row.estimated_daily_sales != null ? Number(row.estimated_daily_sales) : null,
    is_active: Boolean(row.is_active),
    created_at: row.created_at,
    deactivated_at: row.deactivated_at || null,
  }
}

function normalizeDailyLog(row) {
  if (!row) return null
  return {
    date: row.date,
    is_school_day: Boolean(row.is_school_day),
    incoming: Array.isArray(row.incoming) ? row.incoming : [],
    end_of_day_stock: Array.isArray(row.end_of_day_stock) ? row.end_of_day_stock : [],
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

// ─── app_settings ──────────────────────────────────────────────────────────

export async function getSettings() {
  const sb = requireSupabase()
  const { data, error } = await sb
    .from('app_settings')
    .select('*')
    .eq('id', 'singleton')
    .maybeSingle()

  throwIfError(error, 'memuat pengaturan')
  return normalizeSettings(data)
}

export async function saveSettings(settings) {
  const sb = requireSupabase()
  const payload = {
    id: 'singleton',
    pin_hash: settings.pin_hash,
    store_name: settings.store_name,
    last_backup_at: settings.last_backup_at || null,
    school_calendar: settings.school_calendar || [],
    setup_done: Boolean(settings.setup_done),
    updated_at: new Date().toISOString(),
  }

  const { data, error } = await sb
    .from('app_settings')
    .upsert(payload, { onConflict: 'id' })
    .select()
    .single()

  throwIfError(error, 'menyimpan pengaturan')
  return normalizeSettings(data)
}

// ─── sellers ───────────────────────────────────────────────────────────────

export async function getAllSellers() {
  const sb = requireSupabase()
  const { data, error } = await sb
    .from('sellers')
    .select('*')
    .order('name', { ascending: true })

  throwIfError(error, 'memuat daftar seller')
  return data || []
}

export async function getActiveSellers() {
  const sb = requireSupabase()
  const { data, error } = await sb
    .from('sellers')
    .select('*')
    .eq('is_active', true)
    .order('name', { ascending: true })

  throwIfError(error, 'memuat seller aktif')
  return data || []
}

export async function addSeller(input) {
  const sb = requireSupabase()
  const seller = {
    id: generateId('sel'),
    name: input.name,
    phone: input.phone || '',
    note: input.note || '',
    is_active: true,
    created_at: new Date().toISOString(),
  }

  const { data, error } = await sb
    .from('sellers')
    .insert(seller)
    .select()
    .single()

  throwIfError(error, 'menambah seller')
  return data
}

export async function updateSeller(seller) {
  const sb = requireSupabase()
  const { data, error } = await sb
    .from('sellers')
    .upsert(seller, { onConflict: 'id' })
    .select()
    .single()

  throwIfError(error, 'memperbarui seller')
  return data
}

// ─── products ──────────────────────────────────────────────────────────────

export async function getAllProducts() {
  const sb = requireSupabase()
  const { data, error } = await sb
    .from('products')
    .select('*')
    .order('created_at', { ascending: true })

  throwIfError(error, 'memuat daftar produk')
  return (data || []).map(normalizeProduct)
}

export async function getActiveProducts() {
  const sb = requireSupabase()
  const { data, error } = await sb
    .from('products')
    .select('*')
    .eq('is_active', true)
    .order('created_at', { ascending: true })

  throwIfError(error, 'memuat produk aktif')
  return (data || []).map(normalizeProduct)
}

export async function getProductById(id) {
  const sb = requireSupabase()
  const { data, error } = await sb
    .from('products')
    .select('*')
    .eq('id', id)
    .maybeSingle()

  throwIfError(error, 'memuat detail produk')
  return normalizeProduct(data)
}

export async function addProduct(input) {
  const sb = requireSupabase()
  const product = {
    id: generateId('prd'),
    name: input.name,
    category: input.category,
    buy_price: Number(input.buy_price),
    sell_price: Number(input.sell_price),
    initial_stock: Number(input.initial_stock),
    seller_id: input.seller_id || null,
    estimated_daily_sales:
      input.estimated_daily_sales != null && input.estimated_daily_sales !== ''
        ? Number(input.estimated_daily_sales)
        : null,
    is_active: true,
    created_at: new Date().toISOString(),
    deactivated_at: null,
  }

  const { data, error } = await sb
    .from('products')
    .insert(product)
    .select()
    .single()

  throwIfError(error, 'menambah produk')
  const normalized = normalizeProduct(data)
  await syncLiveStocks()
  return normalized
}

export async function updateProduct(product) {
  const sb = requireSupabase()
  const { data, error } = await sb
    .from('products')
    .upsert(product, { onConflict: 'id' })
    .select()
    .single()

  throwIfError(error, 'memperbarui produk')
  const normalized = normalizeProduct(data)
  await syncLiveStocks()
  return normalized
}

export async function deactivateProduct(id) {
  const sb = requireSupabase()
  const { error } = await sb
    .from('products')
    .update({
      is_active: false,
      deactivated_at: new Date().toISOString(),
    })
    .eq('id', id)

  throwIfError(error, 'menonaktifkan produk')
}

// ─── daily_logs ────────────────────────────────────────────────────────────

export async function getDailyLog(date) {
  const sb = requireSupabase()
  const { data, error } = await sb
    .from('daily_logs')
    .select('*')
    .eq('date', date)
    .maybeSingle()

  throwIfError(error, 'memuat catatan harian')
  return normalizeDailyLog(data)
}

export async function getAllDailyLogs() {
  const sb = requireSupabase()
  const { data, error } = await sb
    .from('daily_logs')
    .select('*')
    .order('date', { ascending: true })

  throwIfError(error, 'memuat semua catatan harian')
  return (data || []).map(normalizeDailyLog)
}

export async function getDailyLogRange(startDate, endDate) {
  const sb = requireSupabase()
  const { data, error } = await sb
    .from('daily_logs')
    .select('*')
    .gte('date', startDate)
    .lte('date', endDate)
    .order('date', { ascending: true })

  throwIfError(error, 'memuat catatan harian dalam rentang tanggal')
  return (data || []).map(normalizeDailyLog)
}

export async function saveDailyLog(log) {
  const sb = requireSupabase()
  const now = new Date().toISOString()
  const payload = {
    date: log.date,
    is_school_day: Boolean(log.is_school_day),
    incoming: log.incoming || [],
    end_of_day_stock: log.end_of_day_stock || [],
    created_at: log.created_at || now,
    updated_at: now,
  }

  const { data, error } = await sb
    .from('daily_logs')
    .upsert(payload, { onConflict: 'date' })
    .select()
    .single()

  throwIfError(error, 'menyimpan catatan harian')
  const normalized = normalizeDailyLog(data)
  await syncLiveStocks()
  return normalized
}

// ─── Perhitungan stok awal (in-memory dari log sebelumnya) ────────────────

function sumProductIncoming(logs, productId) {
  return logs.reduce((total, log) => {
    const daySum = (log.incoming || [])
      .filter(item => item.product_id === productId)
      .reduce((s, item) => s + Number(item.qty || 0), 0)
    return total + daySum
  }, 0)
}

async function fetchPriorLogsDesc(beforeDate) {
  const sb = requireSupabase()
  const { data, error } = await sb
    .from('daily_logs')
    .select('date, incoming, end_of_day_stock')
    .lt('date', beforeDate)
    .order('date', { ascending: false })

  throwIfError(error, 'memuat stok hari sebelumnya')
  return data || []
}

/**
 * Hitung opening_stock untuk satu produk dari array log sebelum tanggal target
 * yang sudah terurut menurun (terbaru -> terlama).
 */
export function computeOpeningStockFromLogs(productId, initialStock, priorLogsDesc) {
  const baseInitial = Number(initialStock || 0)
  if (!priorLogsDesc || priorLogsDesc.length === 0) {
    return { opening_stock: baseInitial, warning: null }
  }

  for (let i = 0; i < priorLogsDesc.length; i++) {
    const log = priorLogsDesc[i]
    const entry = log.end_of_day_stock?.find(
      e => e.product_id === productId && e.is_filled
    )
    if (entry) {
      if (i === 0) {
        return { opening_stock: Number(entry.remaining_stock), warning: null }
      }
      const missedIncoming = sumProductIncoming(priorLogsDesc.slice(0, i), productId)
      const warning = missedIncoming > 0
        ? `Stok awal dihitung dari sisa terakhir (${log.date}) + ${missedIncoming} barang masuk setelahnya.`
        : `Stok awal dihitung dari catatan terakhir yang tersedia (${log.date}).`
      return {
        opening_stock: Number(entry.remaining_stock) + missedIncoming,
        warning,
      }
    }
  }

  const totalPriorIncoming = sumProductIncoming(priorLogsDesc, productId)
  return {
    opening_stock: baseInitial + totalPriorIncoming,
    warning: totalPriorIncoming > 0
      ? `Stok awal dihitung dari stok awal produk + ${totalPriorIncoming} barang masuk sebelumnya.`
      : null,
  }
}

/**
 * Hitung opening_stock untuk banyak produk sekaligus dalam 1 query Supabase.
 * @returns {Promise<Record<string, { opening_stock: number, warning: string|null }>>}
 */
export async function computeOpeningStocksForDate(products, date) {
  const priorLogsDesc = await fetchPriorLogsDesc(date)

  const result = {}
  for (const p of products) {
    result[p.id] = computeOpeningStockFromLogs(p.id, p.initial_stock, priorLogsDesc)
  }
  return result
}

export async function computeOpeningStock(productId, date, initialStock) {
  const priorLogsDesc = await fetchPriorLogsDesc(date)
  return computeOpeningStockFromLogs(productId, initialStock, priorLogsDesc)
}

export async function getLastFilledStock(productId, beforeDate) {
  const sb = requireSupabase()
  const { data, error } = await sb
    .from('daily_logs')
    .select('date, end_of_day_stock')
    .lt('date', beforeDate)
    .order('date', { ascending: false })

  throwIfError(error, 'mencari stok terakhir yang diisi')
  for (const log of data || []) {
    const entry = log.end_of_day_stock?.find(
      e => e.product_id === productId && e.is_filled
    )
    if (entry) {
      return { date: log.date, remaining_stock: entry.remaining_stock }
    }
  }
  return null
}

// ─── Recalculation chain (batch di memori, 1x upsert ke Supabase) ─────────

export async function recalculateFromDate(startDate) {
  const sb = requireSupabase()
  const [allProducts, allLogs] = await Promise.all([
    getAllProducts(),
    getAllDailyLogs(), // sudah urut ascending by date
  ])

  const productMap = Object.fromEntries(allProducts.map(p => [p.id, p]))
  const now = new Date().toISOString()
  const updatedLogs = []

  for (let i = 0; i < allLogs.length; i++) {
    const log = allLogs[i]
    if (log.date < startDate || !log.end_of_day_stock) continue

    const priorLogsDesc = allLogs.slice(0, i).reverse()
    const newEod = log.end_of_day_stock.map(entry => {
      const product = productMap[entry.product_id]
      if (!product) return entry

      const { opening_stock } = computeOpeningStockFromLogs(
        entry.product_id,
        product.initial_stock,
        priorLogsDesc
      )

      const incoming_qty = (log.incoming || [])
        .filter(item => item.product_id === entry.product_id)
        .reduce((sum, item) => sum + Number(item.qty || 0), 0)

      const sold_qty = entry.is_filled
        ? opening_stock + incoming_qty - Number(entry.remaining_stock)
        : null

      return {
        ...entry,
        opening_stock,
        incoming_qty,
        sold_qty,
      }
    })

    const updatedLog = {
      ...log,
      end_of_day_stock: newEod,
      updated_at: now,
    }
    allLogs[i] = updatedLog
    updatedLogs.push({
      date: updatedLog.date,
      is_school_day: updatedLog.is_school_day,
      incoming: updatedLog.incoming,
      end_of_day_stock: updatedLog.end_of_day_stock,
      created_at: updatedLog.created_at || now,
      updated_at: now,
    })
  }

  if (updatedLogs.length > 0) {
    const { error } = await sb
      .from('daily_logs')
      .upsert(updatedLogs, { onConflict: 'date' })
    throwIfError(error, 'menghitung ulang catatan hari berikutnya')
    await syncLiveStocks()
  }
}

// ─── product_stocks (Stok Live) ────────────────────────────────────────────

function isMissingStocksTable(error) {
  if (!error) return false
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    error.message?.includes('product_stocks')
  )
}

/**
 * Ambil stok live langsung dari tabel `product_stocks` di Supabase.
 * @returns {Promise<{ map: Record<string, number>, rows: Array, missingTable: boolean }>}
 */
export async function getLiveStocks() {
  const sb = requireSupabase()
  const { data, error } = await sb
    .from('product_stocks')
    .select('*')

  if (error) {
    if (isMissingStocksTable(error)) {
      return { map: {}, rows: [], missingTable: true }
    }
    throwIfError(error, 'memuat stok live')
  }

  const rows = (data || []).map(r => ({
    ...r,
    current_stock: Number(r.current_stock ?? 0),
  }))
  const map = Object.fromEntries(rows.map(r => [r.product_id, r.current_stock]))
  return { map, rows, missingTable: false }
}

/**
 * Sinkronkan isi tabel `product_stocks` berdasarkan `products` dan `daily_logs`.
 * (Aman berjalan berdampingan dengan trigger PostgreSQL.)
 */
export async function syncLiveStocks() {
  const sb = requireSupabase()
  const [allProducts, allLogs] = await Promise.all([
    getAllProducts(),
    getAllDailyLogs(),
  ])
  if (allProducts.length === 0) return

  const sortedDesc = [...allLogs].sort((a, b) => b.date.localeCompare(a.date))
  const now = new Date().toISOString()

  const rows = allProducts.map(p => {
    const lastFilledLog = sortedDesc.find(l =>
      l.end_of_day_stock?.some(e => e.product_id === p.id && e.is_filled)
    )
    return {
      product_id: p.id,
      product_name: p.name,
      current_stock: getCurrentStock(p, allLogs),
      last_log_date: lastFilledLog ? lastFilledLog.date : null,
      updated_at: now,
    }
  })

  const { error } = await sb
    .from('product_stocks')
    .upsert(rows, { onConflict: 'product_id' })

  if (error && !isMissingStocksTable(error)) {
    throwIfError(error, 'memperbarui stok live')
  }
}

// ─── Export / Import ────────────────────────────────────────────────────────

export async function exportAllData() {
  const sb = requireSupabase()
  const [settingsRes, sellersRes, productsRes, logsRes] = await Promise.all([
    sb.from('app_settings').select('*'),
    sb.from('sellers').select('*'),
    sb.from('products').select('*'),
    sb.from('daily_logs').select('*').order('date', { ascending: true }),
  ])

  throwIfError(settingsRes.error, 'mengekspor pengaturan')
  throwIfError(sellersRes.error, 'mengekspor seller')
  throwIfError(productsRes.error, 'mengekspor produk')
  throwIfError(logsRes.error, 'mengekspor catatan harian')

  return {
    version: 1,
    exported_at: new Date().toISOString(),
    settings: (settingsRes.data || []).map(normalizeSettings),
    sellers: sellersRes.data || [],
    products: (productsRes.data || []).map(normalizeProduct),
    daily_logs: (logsRes.data || []).map(normalizeDailyLog),
  }
}

export async function importAllData(data) {
  const sb = requireSupabase()

  // Hapus data lama sesuai urutan relasi FK (products sebelum sellers)
  const delLogs = await sb.from('daily_logs').delete().not('date', 'is', null)
  throwIfError(delLogs.error, 'mengosongkan catatan harian lama')

  const delProducts = await sb.from('products').delete().not('id', 'is', null)
  throwIfError(delProducts.error, 'mengosongkan produk lama')

  const delSellers = await sb.from('sellers').delete().not('id', 'is', null)
  throwIfError(delSellers.error, 'mengosongkan seller lama')

  const delSettings = await sb.from('app_settings').delete().not('id', 'is', null)
  throwIfError(delSettings.error, 'mengosongkan pengaturan lama')

  const now = new Date().toISOString()

  // 1. Insert settings
  if (data.settings?.length) {
    const rows = data.settings.map(s => ({
      id: s.id || 'singleton',
      pin_hash: s.pin_hash,
      store_name: s.store_name,
      last_backup_at: s.last_backup_at || null,
      school_calendar: s.school_calendar || [],
      setup_done: Boolean(s.setup_done),
      updated_at: s.updated_at || now,
    }))
    const { error } = await sb.from('app_settings').upsert(rows, { onConflict: 'id' })
    throwIfError(error, 'mengimpor pengaturan')
  }

  // 2. Insert sellers sebelum products (FK constraint)
  const sellerIds = new Set()
  if (data.sellers?.length) {
    const rows = data.sellers.map(s => {
      sellerIds.add(s.id)
      return {
        id: s.id,
        name: s.name,
        phone: s.phone || '',
        note: s.note || '',
        is_active: s.is_active !== false,
        created_at: s.created_at || now,
      }
    })
    const { error } = await sb.from('sellers').upsert(rows, { onConflict: 'id' })
    throwIfError(error, 'mengimpor seller')
  }

  // 3. Insert products
  if (data.products?.length) {
    const rows = data.products.map(p => ({
      id: p.id,
      name: p.name,
      category: p.category,
      buy_price: Number(p.buy_price),
      sell_price: Number(p.sell_price),
      initial_stock: Number(p.initial_stock),
      seller_id: p.seller_id && sellerIds.has(p.seller_id) ? p.seller_id : null,
      estimated_daily_sales:
        p.estimated_daily_sales != null ? Number(p.estimated_daily_sales) : null,
      is_active: p.is_active !== false,
      created_at: p.created_at || now,
      deactivated_at: p.deactivated_at || null,
    }))
    const { error } = await sb.from('products').upsert(rows, { onConflict: 'id' })
    throwIfError(error, 'mengimpor produk')
  }

  // 4. Insert daily_logs
  if (data.daily_logs?.length) {
    const rows = data.daily_logs.map(l => ({
      date: l.date,
      is_school_day: l.is_school_day !== false,
      incoming: l.incoming || [],
      end_of_day_stock: l.end_of_day_stock || [],
      created_at: l.created_at || now,
      updated_at: l.updated_at || now,
    }))
    const { error } = await sb.from('daily_logs').upsert(rows, { onConflict: 'date' })
    throwIfError(error, 'mengimpor catatan harian')
  }

  await syncLiveStocks()
}
