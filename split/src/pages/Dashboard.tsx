import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../supabaseClient'
import { useAuth } from '../contexts/AuthContext'
import { formatCurrency, getBalanceClass, formatDate } from '../utils/formatters'
import { Plus, Users, TrendingUp, TrendingDown, ArrowRight, Calendar as CalendarIcon, Search, X } from 'lucide-react'
import type { Group } from '../types'
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, ReferenceLine } from 'recharts'

interface ChartPoint {
  name: string
  Owed: number
  Owe: number
}

interface DashboardBalance {
  totalOwed: number
  totalOwing: number
  groups: (Group & { my_balance: number; member_count: number; active_dates: string[] })[]
  monthlyChart: ChartPoint[]
  thisMonthChart: ChartPoint[]
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function CustomTick(props: { x?: number; y?: number; payload?: { value: string }; highlightLabel?: string }) {
  const { x = 0, y = 0, payload, highlightLabel } = props
  const val = payload?.value || ''
  const isHighlighted = highlightLabel && val === highlightLabel
  if (isHighlighted) {
    return (
      <g transform={`translate(${x},${y})`}>
        <rect x={-22} y={3} width={44} height={20} rx={4} fill="var(--color-primary)" />
        <text x={0} y={16} textAnchor="middle" fill="var(--color-on-primary)" fontSize={11} fontWeight={600}>{val}</text>
      </g>
    )
  }
  return (
    <text x={x} y={y + 16} textAnchor="middle" fill="var(--color-muted)" fontSize={11}>{val}</text>
  )
}

function ExpensesChart({ monthlyChart, thisMonthChart }: { monthlyChart: ChartPoint[]; thisMonthChart: ChartPoint[] }) {
  const [range, setRange] = useState<'6m' | '1m'>('6m')
  const chartData = range === '6m' ? monthlyChart : thisMonthChart
  const currentMonthLabel = MONTH_SHORT[new Date().getMonth()]
  const highlightLabel = range === '6m' ? currentMonthLabel : chartData[chartData.length - 1]?.name

  const hasAnyData = chartData.some((d) => d.Owed > 0 || d.Owe > 0)

  return (
    <div className="card" style={{ padding: '24px', marginBottom: '30px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h3 className="title-sm" style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>Expenses Overview</h3>
          <div style={{ display: 'flex', gap: '12px', marginTop: '6px' }}>
            <span style={{ fontSize: '11px', display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--color-muted)', fontWeight: 500 }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--color-success)', display: 'inline-block' }}></span>
              You're Owed
            </span>
            <span style={{ fontSize: '11px', display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--color-muted)', fontWeight: 500 }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--color-error)', display: 'inline-block' }}></span>
              You Owe
            </span>
          </div>
        </div>
        <select
          className="input"
          value={range}
          onChange={(e) => setRange(e.target.value as '6m' | '1m')}
          aria-label="Chart timeframe"
          style={{ width: 'auto', height: '32px', fontSize: '13px', padding: '0 30px 0 12px', borderRadius: 'var(--radius-sm)' }}
        >
          <option value="6m">Last 6 Months</option>
          <option value="1m">This Month</option>
        </select>
      </div>

      {!hasAnyData ? (
        <div style={{ height: 220, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-muted)', fontSize: 13 }}>
          No expense activity recorded in this period yet.
        </div>
      ) : (
        <div style={{ width: '100%', height: 220 }}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 10, right: 8, left: -16, bottom: 5 }}>
              <defs>
                <linearGradient id="colorOwed" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--color-success)" stopOpacity={0.18} />
                  <stop offset="95%" stopColor="var(--color-success)" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="colorOwe" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--color-error)" stopOpacity={0.15} />
                  <stop offset="95%" stopColor="var(--color-error)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="name"
                axisLine={false}
                tickLine={false}
                tick={<CustomTick highlightLabel={highlightLabel} />}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fill: 'var(--color-muted)', fontSize: 11 }}
              />
              <Tooltip
                formatter={(value) => formatCurrency(Number(value) || 0)}
                contentStyle={{
                  background: 'var(--color-canvas)',
                  border: '1px solid var(--color-hairline)',
                  borderRadius: 'var(--radius-sm)',
                  boxShadow: '0px 4px 12px rgba(0,0,0,0.08)',
                  color: 'var(--color-ink)',
                }}
              />
              {highlightLabel && <ReferenceLine x={highlightLabel} stroke="var(--color-hairline)" strokeWidth={1} />}
              <Area
                type="monotone"
                dataKey="Owed"
                stroke="var(--color-success)"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#colorOwed)"
                dot={{ stroke: 'var(--color-success)', strokeWidth: 2, r: 4, fill: 'var(--color-canvas)' }}
                activeDot={{ r: 6, strokeWidth: 0, fill: 'var(--color-success)' }}
              />
              <Area
                type="monotone"
                dataKey="Owe"
                stroke="var(--color-error)"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#colorOwe)"
                dot={{ stroke: 'var(--color-error)', strokeWidth: 2, r: 4, fill: 'var(--color-canvas)' }}
                activeDot={{ r: 6, strokeWidth: 0, fill: 'var(--color-error)' }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  )
}

async function fetchDashboardData(userId: string): Promise<DashboardBalance> {
  const { data: memberRows } = await supabase
    .from('group_members')
    .select('group_id, groups(id, name, group_type, created_by, created_at, updated_at)')
    .eq('user_id', userId)

  if (!memberRows || memberRows.length === 0) {
    return { totalOwed: 0, totalOwing: 0, groups: [], monthlyChart: [], thisMonthChart: [] }
  }

  const groupsRaw = memberRows
    .map((r) => r.groups as unknown as Group | null)
    .filter((g): g is Group => g !== null)

  const groupIds = groupsRaw.map((g) => g.id)

  const [allMembersRes, allExpensesRes, allSettlementsRes] = await Promise.all([
    supabase.from('group_members').select('group_id').in('group_id', groupIds),
    supabase
      .from('expenses')
      .select('id, group_id, paid_by, date, expense_splits(user_id, owed_share)')
      .in('group_id', groupIds)
      .is('deleted_at', null),
    supabase
      .from('settlements')
      .select('group_id, paid_by, paid_to, amount')
      .in('group_id', groupIds)
      .eq('status', 'SETTLED'),
  ])

  if (allExpensesRes.error) {
    throw allExpensesRes.error
  }

  const memberCountByGroup = new Map<string, number>()
  for (const row of allMembersRes.data || []) {
    memberCountByGroup.set(row.group_id, (memberCountByGroup.get(row.group_id) || 0) + 1)
  }

  const allExpenses = (allExpensesRes.data || []) as Array<{
    id: string
    group_id: string
    paid_by: string | null
    date: string
    is_draft?: boolean
    expense_splits?: Array<{ user_id: string; owed_share: number }>
  }>

  const allSettlements = (allSettlementsRes.data || []) as Array<{
    group_id: string
    paid_by: string
    paid_to: string
    amount: number
  }>

  const groupsWithBalance = groupsRaw.map((g) => {
    const expenses = allExpenses.filter((e) => e.group_id === g.id && !e.is_draft)
    const settlements = allSettlements.filter((s) => s.group_id === g.id)

    let net = 0
    for (const exp of expenses) {
      for (const split of exp.expense_splits || []) {
        if (split.user_id !== exp.paid_by) {
          const share = Number(split.owed_share) || 0
          if (exp.paid_by === userId) net += share
          if (split.user_id === userId) net -= share
        }
      }
    }
    for (const s of settlements) {
      const amt = Number(s.amount) || 0
      if (s.paid_by === userId) net += amt
      if (s.paid_to === userId) net -= amt
    }

    const activeDates = new Set<string>()
    const gd = new Date(g.created_at)
    activeDates.add(`${gd.getFullYear()}-${String(gd.getMonth() + 1).padStart(2, '0')}-${String(gd.getDate()).padStart(2, '0')}`)
    for (const exp of expenses) {
      if (exp.date) {
        const ed = new Date(exp.date)
        activeDates.add(`${ed.getFullYear()}-${String(ed.getMonth() + 1).padStart(2, '0')}-${String(ed.getDate()).padStart(2, '0')}`)
      }
    }

    return {
      ...g,
      my_balance: Math.round(net * 100) / 100,
      member_count: memberCountByGroup.get(g.id) || 0,
      active_dates: Array.from(activeDates),
    }
  })

  // Build real 6-month chart data
  const now = new Date()
  const monthlyBuckets: { key: string; name: string; Owed: number; Owe: number }[] = []
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    monthlyBuckets.push({ key, name: MONTH_SHORT[d.getMonth()], Owed: 0, Owe: 0 })
  }

  // Build this-month weekly buckets (W1-W4/W5)
  const thisMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const weekBuckets: ChartPoint[] = [
    { name: 'Wk 1', Owed: 0, Owe: 0 },
    { name: 'Wk 2', Owed: 0, Owe: 0 },
    { name: 'Wk 3', Owed: 0, Owe: 0 },
    { name: 'Wk 4', Owed: 0, Owe: 0 },
  ]

  for (const exp of allExpenses) {
    if (exp.is_draft || !exp.date) continue
    const monthKey = exp.date.slice(0, 7)
    const bucket = monthlyBuckets.find((b) => b.key === monthKey)

    let expOwed = 0
    let expOwe = 0
    for (const split of exp.expense_splits || []) {
      if (split.user_id !== exp.paid_by) {
        const share = Number(split.owed_share) || 0
        if (exp.paid_by === userId) expOwed += share
        if (split.user_id === userId) expOwe += share
      }
    }

    if (bucket) {
      bucket.Owed = Math.round((bucket.Owed + expOwed) * 100) / 100
      bucket.Owe = Math.round((bucket.Owe + expOwe) * 100) / 100
    }

    if (monthKey === thisMonthKey) {
      const dayOfMonth = parseInt(exp.date.slice(8, 10), 10) || 1
      const weekIdx = Math.min(3, Math.floor((dayOfMonth - 1) / 7))
      weekBuckets[weekIdx].Owed = Math.round((weekBuckets[weekIdx].Owed + expOwed) * 100) / 100
      weekBuckets[weekIdx].Owe = Math.round((weekBuckets[weekIdx].Owe + expOwe) * 100) / 100
    }
  }

  const totalOwed = groupsWithBalance.filter(g => g.my_balance > 0).reduce((s, g) => s + g.my_balance, 0)
  const totalOwing = groupsWithBalance.filter(g => g.my_balance < 0).reduce((s, g) => s + Math.abs(g.my_balance), 0)

  return {
    totalOwed: Math.round(totalOwed * 100) / 100,
    totalOwing: Math.round(totalOwing * 100) / 100,
    groups: groupsWithBalance,
    monthlyChart: monthlyBuckets.map(({ name, Owed, Owe }) => ({ name, Owed, Owe })),
    thisMonthChart: weekBuckets,
  }
}

// Visual calendar component
function Calendar({ groups }: { groups: (Group & { member_count: number; active_dates: string[] })[] }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const selectedDate = searchParams.get('date')

  const [currentDate, setCurrentDate] = useState(() => {
    if (selectedDate) {
      const d = new Date(selectedDate)
      if (!isNaN(d.getTime())) return d
    }
    return new Date()
  })

  const year = currentDate.getFullYear()
  const month = currentDate.getMonth()

  // First day of the month (0 = Sunday, 1 = Monday, etc.)
  const firstDayIndex = new Date(year, month, 1).getDay()
  // Number of days in the current month
  const totalDays = new Date(year, month + 1, 0).getDate()

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ]

  const handlePrevMonth = () => {
    setCurrentDate(new Date(year, month - 1, 1))
  }

  const handleNextMonth = () => {
    setCurrentDate(new Date(year, month + 1, 1))
  }

  const handleDateClick = (day: number) => {
    const mm = String(month + 1).padStart(2, '0')
    const dd = String(day).padStart(2, '0')
    const dateStr = `${year}-${mm}-${dd}`

    const nextParams = new URLSearchParams(searchParams)
    if (selectedDate === dateStr) {
      nextParams.delete('date')
    } else {
      nextParams.set('date', dateStr)
    }
    setSearchParams(nextParams)
  }

  const daysArray = Array.from({ length: totalDays }, (_, i) => i + 1)
  const emptyDays = Array.from({ length: firstDayIndex })

  // Map dates of groups (YYYY-MM-DD local format)
  const groupDates = groups.flatMap((g) => g.active_dates || [])

  // Check if a specific local date string has groups
  const hasGroup = (day: number) => {
    const mm = String(month + 1).padStart(2, '0')
    const dd = String(day).padStart(2, '0')
    const dateStr = `${year}-${mm}-${dd}`
    return groupDates.includes(dateStr)
  }

  // Check if a specific local date string is selected
  const isSelected = (day: number) => {
    const mm = String(month + 1).padStart(2, '0')
    const dd = String(day).padStart(2, '0')
    const dateStr = `${year}-${mm}-${dd}`
    return selectedDate === dateStr
  }

  return (
    <div className="card" style={{ padding: '24px', overflow: 'visible' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' }}>
        <h3 className="title-sm" style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{monthNames[month]} {year}</h3>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            onClick={handlePrevMonth}
            className="btn-secondary btn-sm"
            style={{ width: 32, height: 32, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '50%', fontSize: '14px' }}
            title="Previous month"
          >
            &larr;
          </button>
          <button
            onClick={handleNextMonth}
            className="btn-secondary btn-sm"
            style={{ width: 32, height: 32, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '50%', fontSize: '14px' }}
            title="Next month"
          >
            &rarr;
          </button>
        </div>
      </div>

      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(7, 1fr)',
        gap: '6px',
        textAlign: 'center',
        fontWeight: 600,
        fontSize: '11px',
        color: 'var(--color-muted)',
        textTransform: 'uppercase',
        marginBottom: '10px',
      }}>
        <div>Su</div>
        <div>Mo</div>
        <div>Tu</div>
        <div>We</div>
        <div>Th</div>
        <div>Fr</div>
        <div>Sa</div>
      </div>

      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(7, 1fr)',
        gap: '6px',
      }}>
        {emptyDays.map((_, idx) => (
          <div key={`empty-${idx}`} />
        ))}
        {daysArray.map((day) => {
          const selected = isSelected(day)
          const active = hasGroup(day)

          const mm = String(month + 1).padStart(2, '0')
          const dd = String(day).padStart(2, '0')
          const dateStr = `${year}-${mm}-${dd}`

          // Filter groups active on this date
          const dayGroups = groups.filter((g) => g.active_dates.includes(dateStr))

          // Latest 3 groups
          const latestGroups = [...dayGroups]
            .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
            .slice(0, 3)

          return (
            <div
              key={day}
              onClick={() => handleDateClick(day)}
              className="calendar-day-btn"
              style={{
                aspectRatio: '0.82',
                width: '100%',
                borderRadius: '18px',
                background: selected
                  ? 'var(--color-primary)'
                  : active
                    ? 'var(--color-canvas-soft-2)'
                    : 'transparent',
                color: selected
                  ? 'var(--color-on-primary)'
                  : 'var(--color-ink)',
                fontSize: '13px',
                fontWeight: selected || active ? '600' : '400',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                position: 'relative',
                transition: 'all 0.2s ease',
                boxShadow: (selected || active) ? '0 4px 10px rgba(0, 0, 0, 0.04)' : 'none',
                border: selected ? '1px solid var(--color-primary)' : active ? '1px solid var(--color-hairline)' : 'none',
              }}
            >
              <span style={{ transform: (selected || active) ? 'translateY(-3.5px)' : 'none' }}>{day}</span>
              {active && (
                <span style={{
                  position: 'absolute',
                  bottom: '7px',
                  width: '4px',
                  height: '4px',
                  borderRadius: '50%',
                  background: selected ? '#ffffff' : 'var(--color-success)',
                }} />
              )}
              {active && latestGroups.length > 0 && (
                <div className="calendar-tooltip">
                  <div style={{
                    fontWeight: 600,
                    fontSize: '10px',
                    color: 'var(--color-muted)',
                    marginBottom: '6px',
                    borderBottom: '1px solid var(--color-hairline)',
                    paddingBottom: '4px',
                    textTransform: 'uppercase',
                    letterSpacing: '0.5px'
                  }}>
                    Groups ({dayGroups.length})
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {latestGroups.map((g) => (
                      <Link
                        key={g.id}
                        to={`/groups/${g.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="calendar-tooltip-link"
                      >
                        <span style={{
                          fontSize: '11px',
                          fontWeight: 500,
                          color: 'var(--color-ink)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          maxWidth: '176px',
                          display: 'block'
                        }}>
                          {g.name}
                        </span>
                        <span style={{ fontSize: '9px', color: 'var(--color-muted)' }}>
                          {g.member_count} members
                        </span>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function Dashboard() {
  const { user, profile } = useAuth()
  const [searchParams] = useSearchParams()
  const searchDate = searchParams.get('date')
  const [groupQuery, setGroupQuery] = useState('')

  const { data, isLoading } = useQuery({
    queryKey: ['dashboard', user?.id],
    queryFn: () => fetchDashboardData(user!.id),
    enabled: !!user,
  })

  const totalNet = (data?.totalOwed || 0) - (data?.totalOwing || 0)

  return (
    <div>
      {/* Page Header */}
      <div className="page-header">
        <div className="page-header-inner">
          <div>
            <p className="caption" style={{ marginBottom: 4 }}>Good day,</p>
            <h1 className="display-lg">{profile?.full_name || 'Loading…'}</h1>
          </div>
          <div className="page-header-actions" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <Link to="/groups/new" className="btn btn-secondary" id="create-group-btn">
              <Plus size={16} />
              New Group
            </Link>
            <Link to="/expenses/new" className="btn btn-primary" id="add-expense-btn">
              <Plus size={16} />
              Add Expense
            </Link>
          </div>
        </div>
      </div>

      <div className="page-body">
        {/* Balance Summary Cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginBottom: 40 }}>
          <SummaryCard
            label="You are owed"
            amount={data?.totalOwed || 0}
            type="positive"
            icon={<TrendingUp size={18} />}
            loading={isLoading}
          />
          <SummaryCard
            label="You owe"
            amount={data?.totalOwing || 0}
            type="negative"
            icon={<TrendingDown size={18} />}
            loading={isLoading}
          />
          <SummaryCard
            label="Net balance"
            amount={totalNet}
            type={totalNet >= 0 ? 'positive' : 'negative'}
            icon={<Users size={18} />}
            loading={isLoading}
          />
        </div>

        {/* Dashboard 2-column Grid */}
        <div className="dashboard-grid">
          {/* Left Column: Chart */}
          <div className="dashboard-chart">
            <ExpensesChart
              monthlyChart={data?.monthlyChart || []}
              thisMonthChart={data?.thisMonthChart || []}
            />
          </div>

          {/* Left Column: Groups */}
          <div className="dashboard-groups">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 12, flexWrap: 'wrap' }}>
              <h2 className="title-md" style={{ margin: 0 }}>
                {searchDate ? `Active groups on ${searchDate}` : 'Your groups'}
              </h2>
              {data && data.groups.length > 0 && (
                <div style={{ position: 'relative', width: 200 }}>
                  <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--color-muted)' }} />
                  <input
                    type="text"
                    className="input"
                    placeholder="Filter groups…"
                    value={groupQuery}
                    onChange={(e) => setGroupQuery(e.target.value)}
                    style={{ paddingLeft: 30, paddingRight: groupQuery ? 26 : 10, height: 32, fontSize: 12 }}
                  />
                  {groupQuery && (
                    <button
                      type="button"
                      onClick={() => setGroupQuery('')}
                      aria-label="Clear group filter"
                      style={{
                        position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)',
                        background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-muted)', display: 'flex',
                      }}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              )}
            </div>

            {isLoading ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {[...Array(3)].map((_, i) => (
                  <div key={i} className="card" style={{ padding: '16px 20px' }}>
                    <div className="skeleton" style={{ height: 20, width: '40%', marginBottom: 8 }} />
                    <div className="skeleton" style={{ height: 14, width: '25%' }} />
                  </div>
                ))}
              </div>
            ) : !data?.groups.length ? (
              <div className="card">
                <div className="empty-state">
                  <Users size={40} className="empty-state-icon" />
                  <p className="empty-state-title">No groups yet</p>
                  <p className="empty-state-desc">Create a group to start tracking shared expenses with friends.</p>
                  <Link to="/groups/new" className="btn btn-primary" style={{ marginTop: 8 }}>
                    <Plus size={16} />
                    Create first group
                  </Link>
                </div>
              </div>
            ) : (() => {
              const dateFiltered = searchDate
                ? data.groups.filter((g) => g.active_dates.includes(searchDate))
                : data.groups
              const q = groupQuery.trim().toLowerCase()
              const dashboardFilteredGroups = q
                ? dateFiltered.filter((g) => g.name.toLowerCase().includes(q))
                : dateFiltered

              if (dashboardFilteredGroups.length === 0) {
                return (
                  <div className="card" style={{ padding: '24px', textAlign: 'center' }}>
                    <p style={{ color: 'var(--color-muted)', fontSize: 14 }}>
                      {q ? `No groups match "${groupQuery}".` : 'No active groups on this date.'}
                    </p>
                  </div>
                )
              }

              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {dashboardFilteredGroups.map((group) => (
                    <Link
                      key={group.id}
                      to={`/groups/${group.id}`}
                      style={{ textDecoration: 'none' }}
                    >
                      <div className="card card-hover" style={{ padding: '16px 20px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
                            <div style={{
                              width: 42, height: 42, borderRadius: 10,
                              background: 'var(--color-canvas)',
                              border: '1px solid var(--color-hairline)',
                              display: 'flex', alignItems: 'center', justifyContent: 'center',
                              flexShrink: 0,
                            }}>
                              <Users size={18} style={{ color: 'var(--color-muted)' }} />
                            </div>
                            <div style={{ minWidth: 0 }}>
                              <p className="title-sm truncate">{group.name}</p>
                              <p className="caption">{group.member_count} members · {formatDate(group.updated_at)}</p>
                            </div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                            {group.my_balance !== 0 && (
                              <span className={getBalanceClass(group.my_balance)}>
                                {group.my_balance > 0 ? '+' : ''}{formatCurrency(group.my_balance)}
                              </span>
                            )}
                            {group.my_balance === 0 && (
                              <span className="balance-chip balance-chip-zero">Settled</span>
                            )}
                            <ArrowRight size={14} style={{ color: 'var(--color-muted)', flexShrink: 0 }} />
                          </div>
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              )
            })()}
          </div>

          {/* Right Column: Calendar */}
          <div className="dashboard-calendar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
              <CalendarIcon size={18} style={{ color: 'var(--color-muted)' }} />
              <h2 className="title-md" style={{ margin: 0 }}>Filter by Date</h2>
            </div>
            <Calendar groups={data?.groups || []} />
          </div>
        </div>
      </div>
    </div>
  )
}

function SummaryCard({ label, amount, type, icon, loading }: {
  label: string
  amount: number
  type: 'positive' | 'negative'
  icon: React.ReactNode
  loading: boolean
}) {
  const color = type === 'positive' ? 'var(--color-success)' : 'var(--color-error)'

  return (
    <div className="card" style={{ padding: '20px 24px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
        <div style={{ color, opacity: 0.7 }}>{icon}</div>
        <span className="caption" style={{ fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.5px', fontSize: 11 }}>
          {label}
        </span>
      </div>
      {loading ? (
        <div className="skeleton" style={{ height: 28, width: '60%' }} />
      ) : (
        <p className="mono" style={{ fontSize: 24, fontWeight: 600, color, letterSpacing: '-0.5px' }}>
          {formatCurrency(amount)}
        </p>
      )}
    </div>
  )
}
