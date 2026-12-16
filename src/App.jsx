import { useEffect, useMemo, useState } from 'react'
import './App.css'

const METRIC_DEFINITIONS = [
  { key: 'revenue', label: 'Ingresos', description: 'Total de ingresos del periodo' },
  { key: 'expenses', label: 'Gastos operativos', description: 'Gastos del periodo' },
  { key: 'profit', label: 'Utilidad neta', description: 'Resultado neto del periodo' },
  { key: 'cashFlow', label: 'Flujo de caja', description: 'Variación neta de efectivo' },
]

const SECTION_ITEMS = [
  { id: 'overview', index: '01', label: 'Resumen ejecutivo' },
  { id: 'financials', index: '02', label: 'Resultados financieros' },
  { id: 'actions', index: '03', label: 'Recomendaciones' },
]

function createEmptyReport() {
  return {
    clientName: '',
    title: 'Reporte financiero',
    reportDate: new Date().toISOString().slice(0, 10),
    period: '',
    currency: '',
    executiveSummary: '',
    metrics: METRIC_DEFINITIONS.map((metric) => ({ ...metric, value: null })),
    trend: [],
    recommendation: '',
    conclusion: '',
  }
}

function cloneReport(report) {
  return JSON.parse(JSON.stringify(report))
}

function formatAmount(value, currency) {
  if (value === null || value === undefined || value === '') return '—'
  const amount = Number(value)
  if (!Number.isFinite(amount)) return '—'
  const options = currency
    ? { style: 'currency', currency, maximumFractionDigits: 2 }
    : { maximumFractionDigits: 2 }
  try {
    return new Intl.NumberFormat('es-MX', options).format(amount)
  } catch {
    return new Intl.NumberFormat('es-MX', { maximumFractionDigits: 2 }).format(amount)
  }
}

function formatDate(value) {
  if (!value) return 'Sin fecha'
  const date = new Date(`${value}T12:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('es-MX', { dateStyle: 'long' }).format(date)
}

function formatMonth(value) {
  if (!value) return '—'
  const date = new Date(`${value}-01T12:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('es-MX', { month: 'short', year: '2-digit' }).format(date)
}

function Icon({ name }) {
  const paths = {
    overview: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
    financials: <><path d="M4 19V5" /><path d="M4 19h17" /><path d="m7 15 4-4 3 2 6-7" /><path d="M16 6h4v4" /></>,
    actions: <><path d="M8 6h13" /><path d="M8 12h13" /><path d="M8 18h13" /><path d="m3 6 1 1 2-2" /><path d="m3 12 1 1 2-2" /><path d="m3 18 1 1 2-2" /></>,
    edit: <><path d="m15 5 4 4" /><path d="M4 20h4l11-11a2.8 2.8 0 0 0-4-4L4 16v4Z" /></>,
    download: <><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M5 21h14" /></>,
    lock: <><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3" /></>,
    plus: <><path d="M12 5v14" /><path d="M5 12h14" /></>,
    close: <><path d="m18 6-12 12" /><path d="m6 6 12 12" /></>,
    check: <path d="m5 12 4 4L19 6" />,
  }
  return (
    <svg aria-hidden="true" className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      {paths[name]}
    </svg>
  )
}

function EditableText({ editing, value, onChange, multiline = false, placeholder = '', className = '' }) {
  if (!editing) {
    return <span className={className}>{value || <span className="muted-copy">{placeholder}</span>}</span>
  }
  if (multiline) {
    return <textarea className={`edit-input ${className}`} value={value || ''} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} rows={4} />
  }
  return <input className={`edit-input ${className}`} value={value || ''} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />
}

function MetricValue({ value, currency, editing, onChange }) {
  if (!editing) return <strong className="metric-value">{formatAmount(value, currency)}</strong>
  return (
    <input
      className="edit-input metric-input"
      type="number"
      step="any"
      value={value ?? ''}
      placeholder="Sin dato"
      onChange={(event) => onChange(event.target.value === '' ? null : Number(event.target.value))}
      aria-label="Valor del indicador"
    />
  )
}

function MetricCards({ report, editing, updateMetric }) {
  return (
    <div className="metric-grid">
      {report.metrics.map((metric, index) => (
        <article className="metric-card" key={metric.key}>
          <div className="metric-topline">
            {editing ? (
              <input
                className="edit-input metric-label-input"
                value={metric.label}
                onChange={(event) => updateMetric(metric.key, 'label', event.target.value)}
                aria-label="Nombre del indicador"
              />
            ) : (
              <span className="metric-label">{metric.label}</span>
            )}
            <span className={`metric-marker metric-marker-${index + 1}`} />
          </div>
          <MetricValue
            value={metric.value}
            currency={report.currency}
            editing={editing}
            onChange={(value) => updateMetric(metric.key, 'value', value)}
          />
          <span className="metric-description">{metric.description}</span>
        </article>
      ))}
    </div>
  )
}

function Chart({ points, currency }) {
  const plotted = useMemo(() => {
    const values = points.flatMap((point) => [point.revenue, point.cashFlow]).filter(Number.isFinite)
    if (!values.length) return null
    const min = Math.min(0, ...values)
    const max = Math.max(0, ...values)
    const range = max - min || 1
    const x = (index) => 64 + (index * 620) / Math.max(points.length - 1, 1)
    const y = (value) => 18 + ((max - value) / range) * 178
    const makePath = (key) => {
      let open = false
      return points.map((point, index) => {
        const value = point[key]
        if (!Number.isFinite(value)) {
          open = false
          return ''
        }
        const command = open ? 'L' : 'M'
        open = true
        return `${command}${x(index)},${y(value)}`
      }).filter(Boolean).join(' ')
    }
    return { min, max, x, y, makePath }
  }, [points])

  if (!plotted) {
    return (
      <div className="chart-empty">
        <div className="empty-chart-mark"><span /><span /><span /><span /></div>
        <p>Agrega cifras por periodo para visualizar la tendencia.</p>
      </div>
    )
  }

  return (
    <div className="chart-wrap">
      <svg className="trend-chart" viewBox="0 0 720 250" role="img" aria-label="Gráfico de ingresos y flujo de caja por periodo">
        {[0, 1, 2, 3].map((line) => {
          const value = plotted.max - ((plotted.max - plotted.min) * line) / 3
          const y = 18 + (line * 178) / 3
          return (
            <g key={line}>
              <line x1="58" x2="700" y1={y} y2={y} className="chart-gridline" />
              <text x="0" y={y + 4} className="chart-axis-label">{formatAmount(value, currency)}</text>
            </g>
          )
        })}
        <path d={plotted.makePath('revenue')} className="chart-line chart-line-revenue" />
        <path d={plotted.makePath('cashFlow')} className="chart-line chart-line-cash" />
        {points.map((point, index) => (
          <g key={point.id || point.period}>
            {Number.isFinite(point.revenue) && <circle cx={plotted.x(index)} cy={plotted.y(point.revenue)} r="4" className="chart-point-revenue" />}
            {Number.isFinite(point.cashFlow) && <circle cx={plotted.x(index)} cy={plotted.y(point.cashFlow)} r="4" className="chart-point-cash" />}
            <text x={plotted.x(index)} y="226" textAnchor="middle" className="chart-axis-label">{formatMonth(point.period)}</text>
          </g>
        ))}
      </svg>
      <div className="chart-legend">
        <span><i className="legend-dot revenue-dot" />Ingresos</span>
        <span><i className="legend-dot cash-dot" />Flujo de caja</span>
      </div>
    </div>
  )
}

function PointEditor({ points, updatePoint, removePoint }) {
  if (!points.length) return <p className="editor-hint">Agrega periodos para completar el gráfico.</p>
  return (
    <div className="point-editor">
      {points.map((point) => (
        <div className="point-row" key={point.id}>
          <label>
            <span>Periodo</span>
            <input type="month" value={point.period} onChange={(event) => updatePoint(point.id, 'period', event.target.value)} />
          </label>
          <label>
            <span>Ingresos</span>
            <input type="number" step="any" value={point.revenue ?? ''} placeholder="—" onChange={(event) => updatePoint(point.id, 'revenue', event.target.value === '' ? null : Number(event.target.value))} />
          </label>
          <label>
            <span>Flujo de caja</span>
            <input type="number" step="any" value={point.cashFlow ?? ''} placeholder="—" onChange={(event) => updatePoint(point.id, 'cashFlow', event.target.value === '' ? null : Number(event.target.value))} />
          </label>
          <button type="button" className="icon-button point-remove" onClick={() => removePoint(point.id)} aria-label={`Eliminar periodo ${formatMonth(point.period)}`}>
            <Icon name="close" />
          </button>
        </div>
      ))}
    </div>
  )
}

function Modal({ title, children, onClose, className = '' }) {
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className={`modal ${className}`} role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <button type="button" className="icon-button modal-close" aria-label="Cerrar" onClick={onClose}><Icon name="close" /></button>
        <div className="modal-lock"><Icon name="lock" /></div>
        <h2 id="modal-title">{title}</h2>
        {children}
      </section>
    </div>
  )
}

function ReportFrame({ report, children, print = false }) {
  return (
    <div className={print ? 'print-document' : 'app-shell'}>
      {!print && (
        <aside className="sidebar">
          <a className="brand" href="/" aria-label="Syderal Technologies, inicio">
            <span className="brand-mark">S</span>
            <span className="brand-name">SYDERAL<small>TECHNOLOGIES</small></span>
          </a>
          <div className="sidebar-caption">ESPACIO DE CLIENTES</div>
          <div className="sidebar-report">
            <span className="sidebar-report-label">REPORTE ACTUAL</span>
            <span className="sidebar-report-name">{report.clientName || 'Reporte financiero'}</span>
          </div>
          <div className="sidebar-bottom">
            <span className="sidebar-status-dot" />
            <span>Documento confidencial</span>
          </div>
        </aside>
      )}
      <div className={print ? 'print-content' : 'main-column'}>
        {children}
      </div>
    </div>
  )
}

function PrintReport({ report }) {
  useEffect(() => {
    const timer = window.setTimeout(() => window.print(), 550)
    return () => window.clearTimeout(timer)
  }, [])

  return (
    <ReportFrame report={report} print>
      <header className="print-brand">
        <span className="brand-mark">S</span>
        <span className="brand-name">SYDERAL<small>TECHNOLOGIES</small></span>
        <span className="print-confidential">REPORTE CONFIDENCIAL</span>
      </header>
      <section className="print-cover">
        <p className="eyebrow">REPORTE PARA CLIENTE</p>
        <h1>{report.title}</h1>
        <div className="cover-rule" />
        <dl className="cover-details">
          <div><dt>Cliente</dt><dd>{report.clientName || 'No especificado'}</dd></div>
          <div><dt>Periodo</dt><dd>{report.period || 'No especificado'}</dd></div>
          <div><dt>Fecha del reporte</dt><dd>{formatDate(report.reportDate)}</dd></div>
        </dl>
        <div className="cover-index">
          <span>CONTENIDO</span>
          {SECTION_ITEMS.map((item) => <p key={item.id}><b>{item.index}</b>{item.label}</p>)}
        </div>
      </section>
      <section className="print-section">
        <p className="eyebrow">01 / RESUMEN EJECUTIVO</p>
        <h2>Panorama financiero</h2>
        <p className="print-prose">{report.executiveSummary || 'No se ha agregado una síntesis ejecutiva.'}</p>
        <MetricCards report={report} editing={false} />
      </section>
      <section className="print-section">
        <p className="eyebrow">02 / RESULTADOS FINANCIEROS</p>
        <h2>Desempeño por periodo</h2>
        <p className="print-prose">{report.period ? `Periodo analizado: ${report.period}.` : 'El periodo de análisis no ha sido especificado.'}</p>
        <Chart points={report.trend} currency={report.currency} />
        {report.trend.length > 0 && (
          <table className="print-table">
            <thead><tr><th>Periodo</th><th>Ingresos</th><th>Flujo de caja</th></tr></thead>
            <tbody>{report.trend.map((point) => <tr key={point.id || point.period}><td>{formatMonth(point.period)}</td><td>{formatAmount(point.revenue, report.currency)}</td><td>{formatAmount(point.cashFlow, report.currency)}</td></tr>)}</tbody>
          </table>
        )}
      </section>
      <section className="print-section">
        <p className="eyebrow">03 / RECOMENDACIONES</p>
        <h2>Plan de acción</h2>
        <p className="print-prose">{report.recommendation || 'No se han agregado recomendaciones.'}</p>
        <h3>Conclusión ejecutiva</h3>
        <p className="print-prose">{report.conclusion || 'No se ha agregado una conclusión ejecutiva.'}</p>
      </section>
      <footer className="print-footer">SYDERAL TECHNOLOGIES · {report.clientName || 'REPORTE FINANCIERO'}</footer>
    </ReportFrame>
  )
}

function LoadingView({ error, onRetry }) {
  return (
    <main className="loading-view">
      <span className="brand-mark">S</span>
      <h1>{error ? 'No se pudo abrir el reporte' : 'Cargando reporte'}</h1>
      {error && <><p>{error}</p><button className="button button-primary" type="button" onClick={onRetry}>Volver a intentar</button></>}
    </main>
  )
}

function App() {
  const printMode = new URLSearchParams(window.location.search).get('print') === '1'
  const [report, setReport] = useState(null)
  const [savedReport, setSavedReport] = useState(null)
  const [activeSection, setActiveSection] = useState('overview')
  const [editing, setEditing] = useState(false)
  const [sessionToken, setSessionToken] = useState('')
  const [showPasswordModal, setShowPasswordModal] = useState(false)
  const [password, setPassword] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [showCancelConfirm, setShowCancelConfirm] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')

  const dirty = useMemo(() => report && savedReport && JSON.stringify(report) !== JSON.stringify(savedReport), [report, savedReport])

  async function loadReport() {
    setLoading(true)
    setLoadError('')
    try {
      const response = await fetch('/api/report')
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'No se pudo cargar el reporte.')
      setReport(body)
      setSavedReport(cloneReport(body))
    } catch (error) {
      setLoadError(error.message === 'Failed to fetch'
        ? 'No hay conexión con el servidor del reporte. Inicia también el servicio de API.'
        : error.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { loadReport() }, [])

  useEffect(() => {
    if (!notice) return undefined
    const timer = window.setTimeout(() => setNotice(''), 3500)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (!editing || !dirty) return undefined
    const warnBeforeLeave = (event) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeLeave)
    return () => window.removeEventListener('beforeunload', warnBeforeLeave)
  }, [editing, dirty])

  const updateReport = (key, value) => setReport((current) => ({ ...current, [key]: value }))
  const updateMetric = (key, field, value) => setReport((current) => ({
    ...current,
    metrics: current.metrics.map((metric) => metric.key === key ? { ...metric, [field]: value } : metric),
  }))
  const updatePoint = (id, field, value) => setReport((current) => ({
    ...current,
    trend: current.trend.map((point) => point.id === id ? { ...point, [field]: value } : point),
  }))
  const removePoint = (id) => setReport((current) => ({ ...current, trend: current.trend.filter((point) => point.id !== id) }))

  const requestEdit = () => {
    setPassword('')
    setPasswordError('')
    setShowPasswordModal(true)
  }

  const authenticate = async (event) => {
    event.preventDefault()
    setPasswordError('')
    try {
      const response = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'No fue posible verificar la contraseña.')
      setSessionToken(body.token)
      setReport(cloneReport(savedReport))
      setEditing(true)
      setShowPasswordModal(false)
      setNotice('Modo de edición habilitado.')
    } catch (error) {
      setPasswordError(error.message)
    }
  }

  const saveChanges = async () => {
    setSaving(true)
    try {
      const response = await fetch('/api/report', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify(report),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'No se pudieron guardar los cambios.')
      setReport(body)
      setSavedReport(cloneReport(body))
      setEditing(false)
      setSessionToken('')
      setNotice('Cambios guardados.')
    } catch (error) {
      setNotice(error.message)
    } finally {
      setSaving(false)
    }
  }

  const cancelEditing = () => {
    if (dirty) {
      setShowCancelConfirm(true)
      return
    }
    setReport(cloneReport(savedReport))
    setEditing(false)
    setSessionToken('')
  }

  const confirmCancel = () => {
    setReport(cloneReport(savedReport))
    setEditing(false)
    setSessionToken('')
    setShowCancelConfirm(false)
    setNotice('Se descartaron los cambios.')
  }

  const addPoint = () => {
    const lastPeriod = report.trend.at(-1)?.period
    const nextMonth = lastPeriod ? new Date(`${lastPeriod}-01T12:00:00`) : new Date()
    if (lastPeriod) nextMonth.setMonth(nextMonth.getMonth() + 1)
    const period = `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, '0')}`
    setReport((current) => ({
      ...current,
      trend: [...current.trend, { id: crypto.randomUUID(), period, revenue: null, cashFlow: null }],
    }))
  }

  const downloadPdf = () => {
    const printUrl = new URL(window.location.href)
    printUrl.searchParams.set('print', '1')
    window.open(printUrl.toString(), '_blank')
    setNotice('Se abrió el documento. Elige «Guardar como PDF» en las opciones de impresión.')
  }

  if (loading || !report) return <LoadingView error={loadError} onRetry={loadReport} />
  if (printMode) return <PrintReport report={report} />

  return (
    <>
      <ReportFrame report={report}>
        <header className="topbar">
          <div className="breadcrumb"><span>Espacio de clientes</span><i>/</i><b>Reportes</b></div>
          <div className="topbar-actions">
            <span className={`document-state ${report.metrics.some((metric) => metric.value !== null) ? 'has-data' : ''}`}>
              <span />{report.metrics.some((metric) => metric.value !== null) ? 'Reporte en preparación' : 'Sin datos cargados'}
            </span>
            {editing ? (
              <>
                <button className="button button-quiet" type="button" onClick={cancelEditing}>Cancelar edición</button>
                <button className="button button-primary" type="button" onClick={saveChanges} disabled={saving || !dirty}>
                  <Icon name="check" />{saving ? 'Guardando…' : 'Guardar cambios'}
                </button>
              </>
            ) : (
              <>
                <button className="button button-secondary" type="button" onClick={downloadPdf}><Icon name="download" />Descargar PDF</button>
                <button className="button button-primary" type="button" onClick={requestEdit}><Icon name="edit" />Editar reporte</button>
              </>
            )}
          </div>
        </header>
        <main className="report-main">
          <section className="report-heading">
            <div className="heading-main">
              <div className="eyebrow">REPORTE FINANCIERO <span>·</span> {report.period || 'PERIODO NO DEFINIDO'}</div>
              <h1><EditableText editing={editing} value={report.title} onChange={(value) => updateReport('title', value)} placeholder="Título del reporte" /></h1>
              <p className="report-subtitle">
                <EditableText editing={editing} value={report.clientName} onChange={(value) => updateReport('clientName', value)} placeholder="Nombre del cliente" />
                <span className="subtitle-divider">·</span>
                {formatDate(report.reportDate)}
              </p>
            </div>
            <div className="report-meta">
              {editing && (
                <label className="meta-edit">
                  <span>Periodo</span>
                  <input className="edit-input" value={report.period} onChange={(event) => updateReport('period', event.target.value)} placeholder="Ej. Enero – Marzo 2026" />
                </label>
              )}
              {editing && (
                <label className="meta-edit">
                  <span>Fecha del reporte</span>
                  <input className="edit-input" type="date" value={report.reportDate} onChange={(event) => updateReport('reportDate', event.target.value)} />
                </label>
              )}
              <label className="meta-edit currency-edit">
                {editing ? (
                  <>
                    <span>Moneda</span>
                    <select className="edit-input" value={report.currency} onChange={(event) => updateReport('currency', event.target.value)}>
                      <option value="">Sin especificar</option>
                      <option value="MXN">MXN · Peso mexicano</option>
                      <option value="USD">USD · Dólar estadounidense</option>
                      <option value="COP">COP · Peso colombiano</option>
                      <option value="EUR">EUR · Euro</option>
                      <option value="CLP">CLP · Peso chileno</option>
                    </select>
                  </>
                ) : report.currency ? <span className="currency-readonly">Moneda: {report.currency}</span> : null}
              </label>
            </div>
          </section>

          <nav className="section-nav" aria-label="Secciones del reporte">
            {SECTION_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`section-tab ${activeSection === item.id ? 'active' : ''}`}
                onClick={() => setActiveSection(item.id)}
              >
                <Icon name={item.id} />
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          {activeSection === 'overview' && (
            <div className="section-content">
              <div className="section-title-row">
                <div><h2>Resumen ejecutivo</h2><p>Una lectura rápida de las cifras más relevantes.</p></div>
                {editing && <span className="editing-indicator"><i />Edición habilitada</span>}
              </div>
              <MetricCards report={report} editing={editing} updateMetric={updateMetric} />
              {editing && (
                <div className="inline-meta">
                  <span>Moneda del reporte</span>
                  <span>{report.currency || 'Selecciona la moneda en la cabecera'}</span>
                </div>
              )}
              <div className="overview-grid">
                <article className="panel summary-panel">
                  <div className="panel-heading"><div><h3>Panorama general</h3><span>Contexto y lectura del periodo</span></div></div>
                  <div className="summary-copy">
                    <EditableText
                      editing={editing}
                      value={report.executiveSummary}
                      onChange={(value) => updateReport('executiveSummary', value)}
                      multiline
                      placeholder="La síntesis ejecutiva aparecerá aquí cuando se agregue al reporte."
                    />
                  </div>
                </article>
                <article className="panel note-panel">
                  <div className="panel-heading"><div><h3>Periodo analizado</h3><span>Alcance de este reporte</span></div></div>
                  <div className="period-value">{report.period || 'Por definir'}</div>
                  <p>{report.currency ? `Cifras expresadas en ${report.currency}.` : 'Moneda pendiente de especificar.'}</p>
                </article>
              </div>
            </div>
          )}

          {activeSection === 'financials' && (
            <div className="section-content">
              <div className="section-title-row">
                <div><h2>Resultados financieros</h2><p>Indicadores y evolución por periodo.</p></div>
              </div>
              <MetricCards report={report} editing={editing} updateMetric={updateMetric} />
              <article className="panel chart-panel">
                <div className="panel-heading chart-heading">
                  <div><h3>Evolución financiera</h3><span>Ingresos y flujo de caja</span></div>
                  {editing && <button className="button button-small" type="button" onClick={addPoint}><Icon name="plus" />Agregar periodo</button>}
                </div>
                <Chart points={report.trend} currency={report.currency} />
                {editing && <PointEditor points={report.trend} updatePoint={updatePoint} removePoint={removePoint} />}
              </article>
              {report.trend.length > 0 && (
                <article className="panel table-panel">
                  <div className="panel-heading"><div><h3>Detalle por periodo</h3><span>Valores utilizados en el gráfico</span></div></div>
                  <div className="table-scroll">
                    <table>
                      <thead><tr><th>Periodo</th><th>Ingresos</th><th>Flujo de caja</th></tr></thead>
                      <tbody>{report.trend.map((point) => <tr key={point.id || point.period}><td>{formatMonth(point.period)}</td><td>{formatAmount(point.revenue, report.currency)}</td><td>{formatAmount(point.cashFlow, report.currency)}</td></tr>)}</tbody>
                    </table>
                  </div>
                </article>
              )}
            </div>
          )}

          {activeSection === 'actions' && (
            <div className="section-content">
              <div className="section-title-row">
                <div><h2>Recomendaciones</h2><p>Próximos pasos y conclusión ejecutiva.</p></div>
              </div>
              <div className="action-grid">
                <article className="panel action-panel">
                  <div className="action-number">01</div>
                  <div className="panel-heading"><div><h3>Plan de acción</h3><span>Recomendaciones para el cliente</span></div></div>
                  <div className="summary-copy">
                    <EditableText editing={editing} value={report.recommendation} onChange={(value) => updateReport('recommendation', value)} multiline placeholder="No hay recomendaciones agregadas." />
                  </div>
                </article>
                <article className="panel action-panel">
                  <div className="action-number">02</div>
                  <div className="panel-heading"><div><h3>Conclusión ejecutiva</h3><span>Síntesis final del reporte</span></div></div>
                  <div className="summary-copy">
                    <EditableText editing={editing} value={report.conclusion} onChange={(value) => updateReport('conclusion', value)} multiline placeholder="No hay una conclusión agregada." />
                  </div>
                </article>
              </div>
            </div>
          )}
          <footer className="report-footer"><span>Syderal Technologies</span><span>Reporte confidencial · {formatDate(report.reportDate)}</span></footer>
        </main>
      </ReportFrame>

      {showPasswordModal && (
        <Modal title="Acceso de edición" onClose={() => setShowPasswordModal(false)}>
          <p className="modal-description">Ingresa la contraseña autorizada para modificar este reporte.</p>
          <form onSubmit={authenticate}>
            <label className="form-label" htmlFor="report-password">Contraseña</label>
            <input
              id="report-password"
              type="password"
              autoComplete="current-password"
              autoFocus
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={`edit-input password-input ${passwordError ? 'input-error' : ''}`}
              aria-invalid={Boolean(passwordError)}
            />
            {passwordError && <p className="form-error" role="alert">{passwordError}</p>}
            <button type="submit" className="button button-primary modal-submit">Continuar</button>
          </form>
        </Modal>
      )}

      {showCancelConfirm && (
        <Modal title="¿Descartar cambios?" onClose={() => setShowCancelConfirm(false)} className="confirm-modal">
          <p className="modal-description">Los cambios que no hayas guardado se perderán.</p>
          <div className="modal-actions">
            <button className="button button-secondary" type="button" onClick={() => setShowCancelConfirm(false)}>Seguir editando</button>
            <button className="button button-danger" type="button" onClick={confirmCancel}>Descartar cambios</button>
          </div>
        </Modal>
      )}

      {notice && <div className="toast" role="status">{notice}</div>}
    </>
  )
}

export default App
