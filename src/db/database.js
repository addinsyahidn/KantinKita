import { requireSupabase } from './supabaseClient'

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
  return normalizeProduct(data)
}

export async function updateProduct(product) {
  const sb = requireSupabase()
  const { data, error } = await sb
    .from('products')
    .upsert(product, { onConflict: 'id' })
    .select()
    .single()

  throwIfError(error, 'memperbarui produk')
  return normalizeProduct(data)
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
  return normalizeDailyLog(data)
}

// ─── Perhitungan stok awal ─────────────────────────────────────────────────

export function computeOpeningStockFromLogs(productId, initialStock, priorLogsDesc) {
  if (!priorLogsDesc || priorLogsDesc.length === 0) {
    return { opening_stock: initialStock, warning: null }
  }

  const yesterday = priorLogsDesc[0]
  const yesterdayEntry = yesterday.end_of_day_stock?.find(
    e => e.product_id === productId
  )

  if (yesterdayEntry?.is_filled) {
    return { opening_stock: yesterdayEntry.remaining_stock, warning: null }
  }

  for (const log of priorLogsDesc) {
    const entry = log.end_of_day_stock?.find(
      e => e.product_id === productId && e.is_filled
    )
    if (entry) {
      return {
        opening_stock: entry.remaining_stock,
        warning: `Stok awal dihitung dari catatan terakhir yang tersedia (${log.date}).`,
      }
    }
  }

  return { opening_stock: initialStock, warning: null }
}

export async function computeOpeningStocksForDate(products, date) {
  const sb = requireSupabase()
  const { data, error } = await sb
    .from('daily_logs')
    .select('date, end_of_day_stock')
    .lt('date', date)
    .order('date', { ascending: false })

  throwIfError(error, 'memuat stok hari sebelumnya')
  const priorLogsDesc = data || []

  const result = {}
  for (const p of products) {
    result[p.id] = computeOpeningStockFromLogs(p.id, p.initial_stock, priorLogsDesc)
  }
  return result
}

export async function computeOpeningStock(productId, date, initialStock) {
  const sb = requireSupabase()
  const { data, error } = await sb
    .from('daily_logs')
    .select('date, end_of_day_stock')
    .lt('date', date)
    .order('date', { ascending: false })

  throwIfError(error, 'memuat stok hari sebelumnya')
  return computeOpeningStockFromLogs(productId, initialStock, data || [])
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
    getAllDailyLogs(),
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
  }
}
