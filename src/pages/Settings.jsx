import { useState, useEffect } from 'react'
import { getSettings, saveSettings, exportAllData, importAllData } from '../db/database'
import { hashPin, verifyPin } from '../utils/crypto'
import { formatDateLong, todayStr, isoToLocalDateStr } from '../utils/calendar'

const EXCEPTION_TYPES = [
  { val: 'libur',         label: 'Libur (tidak ada sekolah)' },
  { val: 'ujian',         label: 'Ujian (penjualan turun ~40%)' },
  { val: 'class_meeting', label: 'Class Meeting (penjualan naik ~20%)' },
  { val: 'ramadan',       label: 'Ramadan (penjualan turun ~30%)' },
]

// ─── Seksi Ekspor / Impor ─────────────────────────────────────────────────
function BackupSection({ settings, onBackupDone }) {
  const [importing, setImporting] = useState(false)
  const [msg, setMsg]             = useState('')

  const handleExport = async () => {
    const data = await exportAllData()
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a')
    a.href     = url
    a.download = `kantinkita-backup-${todayStr()}.json`
    a.click()
    URL.revokeObjectURL(url)

    // Catat waktu backup terakhir
    await saveSettings({ ...settings, last_backup_at: new Date().toISOString() })
    setMsg('Ekspor berhasil! File sudah diunduh.')
    onBackupDone?.()
  }

  const handleImport = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setImporting(true)
    setMsg('')
    try {
      const text = await file.text()
      const data = JSON.parse(text)
      if (!data.version || !data.settings) {
        setMsg('File tidak valid. Pastikan ini file cadangan KantinKita.')
        return
      }
      const confirmed = window.confirm(
        'Impor akan MENGGANTI SEMUA data yang ada sekarang dengan data dari file ini. Lanjutkan?'
      )
      if (!confirmed) return
      await importAllData(data)
      setMsg('Impor berhasil! Halaman akan dimuat ulang.')
      setTimeout(() => window.location.reload(), 1500)
    } catch {
      setMsg('Gagal membaca file. Pastikan file tidak rusak.')
    } finally {
      setImporting(false)
      e.target.value = ''
    }
  }

  const lastBackup = settings?.last_backup_at
  const daysSince  = lastBackup
    ? Math.floor((Date.now() - new Date(lastBackup)) / 86400000)
    : null

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <h2 className="font-semibold text-gray-800 mb-1">💾 Cadangan Data</h2>
      <p className="text-sm text-gray-500 mb-4">
        Simpan salinan data ke file JSON sebagai cadangan pribadi atau untuk memindahkan data.
      </p>

      {lastBackup ? (
        <p className="text-sm text-gray-500 mb-4">
          Cadangan terakhir: <strong>{formatDateLong(isoToLocalDateStr(lastBackup))}</strong>
          {daysSince !== null && daysSince >= 7 && (
            <span className="text-orange-500 ml-1">(sudah {daysSince} hari — segera ekspor!)</span>
          )}
        </p>
      ) : (
        <p className="text-sm text-orange-500 mb-4">⚠️ Belum pernah ekspor cadangan.</p>
      )}

      <div className="flex gap-3 flex-wrap">
        <button
          onClick={handleExport}
          className="bg-orange-500 hover:bg-orange-600 text-white font-semibold px-5 py-2.5 rounded-lg transition-colors text-sm"
        >
          ⬇️ Ekspor Cadangan
        </button>
        <label className={`cursor-pointer border border-gray-300 hover:border-orange-400 text-gray-600 hover:text-orange-600 font-medium px-5 py-2.5 rounded-lg transition-colors text-sm ${importing ? 'opacity-50 cursor-not-allowed' : ''}`}>
          ⬆️ Impor dari File
          <input
            type="file"
            accept=".json"
            onChange={handleImport}
            disabled={importing}
            className="hidden"
          />
        </label>
      </div>

      {msg && (
        <p className={`text-sm mt-3 ${msg.includes('berhasil') ? 'text-green-600' : 'text-red-500'}`}>
          {msg}
        </p>
      )}
    </div>
  )
}

// ─── Seksi Ganti PIN ──────────────────────────────────────────────────────
function ChangePinSection({ settings }) {
  const [oldPin, setOld]       = useState('')
  const [newPin, setNew]       = useState('')
  const [confirm, setConfirm]  = useState('')
  const [error, setError]      = useState('')
  const [success, setSuccess]  = useState('')

  const handleChange = async (e) => {
    e.preventDefault()
    setError('')
    setSuccess('')

    const valid = await verifyPin(oldPin, settings.pin_hash)
    if (!valid)                      return setError('PIN lama salah.')
    if (!/^\d{4,6}$/.test(newPin))  return setError('PIN baru harus 4–6 angka.')
    if (newPin !== confirm)          return setError('Konfirmasi PIN tidak cocok.')

    const pin_hash = await hashPin(newPin)
    await saveSettings({ ...settings, pin_hash })
    setSuccess('PIN berhasil diubah.')
    setOld(''); setNew(''); setConfirm('')
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <h2 className="font-semibold text-gray-800 mb-1">🔐 Ganti PIN</h2>
      <p className="text-sm text-gray-500 mb-4">Ubah PIN masuk KantinKita.</p>
      <form onSubmit={handleChange} className="space-y-3 max-w-xs">
        {[
          { label: 'PIN Lama', val: oldPin,   set: setOld },
          { label: 'PIN Baru', val: newPin,   set: setNew },
          { label: 'Ulangi PIN Baru', val: confirm, set: setConfirm },
        ].map(f => (
          <div key={f.label}>
            <label className="block text-xs font-medium text-gray-600 mb-1">{f.label}</label>
            <input
              type="password"
              inputMode="numeric"
              value={f.val}
              onChange={e => f.set(e.target.value.replace(/\D/g,'').slice(0,6))}
              placeholder="••••"
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-center text-lg tracking-widest focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </div>
        ))}
        {error   && <p className="text-red-500 text-xs">{error}</p>}
        {success && <p className="text-green-600 text-xs">{success}</p>}
        <button
          type="submit"
          className="bg-orange-500 hover:bg-orange-600 text-white font-semibold px-4 py-2 rounded-lg transition-colors text-sm"
        >
          Simpan PIN Baru
        </button>
      </form>
    </div>
  )
}

// ─── Seksi Kalender Sekolah ───────────────────────────────────────────────
function CalendarSection({ settings, onSaved }) {
  const [exceptions, setExceptions] = useState(settings?.school_calendar || [])
  const [newDate, setNewDate]       = useState('')
  const [newType, setNewType]       = useState('libur')
  const [newLabel, setNewLabel]     = useState('')
  const [saved, setSaved]           = useState(false)

  const add = () => {
    if (!newDate) return
    if (exceptions.some(e => e.date === newDate)) {
      setExceptions(prev => prev.map(e =>
        e.date === newDate ? { ...e, type: newType, label: newLabel } : e
      ))
    } else {
      setExceptions(prev => [...prev, { date: newDate, type: newType, label: newLabel || newType }])
    }
    setNewDate(''); setNewLabel('')
  }

  const remove = (date) => setExceptions(prev => prev.filter(e => e.date !== date))

  const saveCalendar = async () => {
    await saveSettings({ ...settings, school_calendar: exceptions })
    setSaved(true)
    onSaved?.()
    setTimeout(() => setSaved(false), 2000)
  }

  const sorted = [...exceptions].sort((a, b) => a.date.localeCompare(b.date))

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <h2 className="font-semibold text-gray-800 mb-1">📅 Kalender Sekolah</h2>
      <p className="text-sm text-gray-500 mb-4">
        Tambahkan pengecualian dari jadwal default (Sen–Jum = sekolah, Sab–Min = libur).
        Contoh: libur nasional di hari kerja, ujian, bulan puasa.
      </p>

      {/* Form tambah pengecualian */}
      <div className="bg-gray-50 rounded-lg p-4 mb-4">
        <p className="text-xs font-semibold text-gray-600 mb-3">Tambah Pengecualian</p>
        <div className="grid grid-cols-[1fr_1.5fr_2fr_auto] gap-2 items-end">
          <div>
            <label className="block text-xs text-gray-500 mb-1">Tanggal</label>
            <input
              type="date"
              value={newDate}
              onChange={e => setNewDate(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Tipe</label>
            <select
              value={newType}
              onChange={e => setNewType(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-400"
            >
              {EXCEPTION_TYPES.map(t => (
                <option key={t.val} value={t.val}>{t.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Keterangan (opsional)</label>
            <input
              type="text"
              value={newLabel}
              onChange={e => setNewLabel(e.target.value)}
              placeholder="mis: Libur Idul Fitri"
              className="w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </div>
          <button
            onClick={add}
            disabled={!newDate}
            className="bg-orange-500 hover:bg-orange-600 disabled:bg-gray-300 text-white px-3 py-1.5 rounded-lg text-sm font-medium transition-colors"
          >
            Tambah
          </button>
        </div>
      </div>

      {/* Daftar pengecualian */}
      {sorted.length === 0 ? (
        <p className="text-sm text-gray-400 text-center py-4">Belum ada pengecualian kalender.</p>
      ) : (
        <table className="w-full text-sm mb-4">
          <thead>
            <tr className="border-b border-gray-100 text-left">
              <th className="py-2 font-medium text-gray-500">Tanggal</th>
              <th className="py-2 font-medium text-gray-500">Tipe</th>
              <th className="py-2 font-medium text-gray-500">Keterangan</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {sorted.map(e => (
              <tr key={e.date} className="border-b border-gray-50">
                <td className="py-2">{formatDateLong(e.date)}</td>
                <td className="py-2">
                  <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                    e.type === 'libur' ? 'bg-blue-100 text-blue-700' :
                    e.type === 'ujian' ? 'bg-yellow-100 text-yellow-700' :
                    e.type === 'class_meeting' ? 'bg-purple-100 text-purple-700' :
                    'bg-orange-100 text-orange-700'
                  }`}>
                    {EXCEPTION_TYPES.find(t => t.val === e.type)?.label.split(' ')[0] ?? e.type}
                  </span>
                </td>
                <td className="py-2 text-gray-500">{e.label || '—'}</td>
                <td className="py-2 text-right">
                  <button
                    onClick={() => remove(e.date)}
                    className="text-xs text-gray-400 hover:text-red-500 transition-colors"
                  >
                    Hapus
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <button
        onClick={saveCalendar}
        className="bg-orange-500 hover:bg-orange-600 text-white font-semibold px-5 py-2.5 rounded-lg transition-colors text-sm"
      >
        {saved ? '✓ Tersimpan' : 'Simpan Kalender'}
      </button>
    </div>
  )
}

// ─── Halaman Pengaturan ────────────────────────────────────────────────────
export default function Settings() {
  const [settings, setSettings] = useState(null)
  const [loading, setLoading]   = useState(true)

  const reload = async () => {
    const s = await getSettings()
    setSettings(s)
  }

  useEffect(() => { reload().then(() => setLoading(false)) }, [])

  if (loading || !settings) {
    return <div className="text-gray-400 text-center py-16">Memuat…</div>
  }

  return (
    <div className="max-w-3xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-gray-800">⚙️ Pengaturan</h1>
        <p className="text-gray-500 text-sm mt-0.5">
          {settings.store_name}
        </p>
      </div>
      <BackupSection settings={settings} onBackupDone={reload} />
      <ChangePinSection settings={settings} />
      <CalendarSection settings={settings} onSaved={reload} />
    </div>
  )
}
