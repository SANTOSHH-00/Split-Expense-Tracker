import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../supabaseClient'
import { useAuth } from '../contexts/AuthContext'
import { formatCurrency, getBalanceClass, formatDate } from '../utils/formatters'
import { fetchUserWallets, isWalletSchemaMissingError } from '../utils/wallet'
import {
  Plus,
  Users,
  TrendingUp,
  TrendingDown,
  ArrowRight,
  Calendar as CalendarIcon,
  Search,
  X,
  Wallet as WalletIcon,
  Home,
  Plane,
  Heart,
  Clock,
  AlertCircle,
  Receipt,
  CheckCircle2,
  RefreshCw,
  ArrowUpDown,
  Camera,
} from 'lucide-react'
import type { Group, GroupCategory, SettlementStatus } from '../types'
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, ReferenceLine } from 'recharts'

interface ChartPoint {
  name: string
  Owed: number
  Owe: number
  Net: number
}

interface RecentActivityItem {
  id: string
  kind: 'expense' | 'settlement'
  group_id: string
  group_name: string
  title: string
  date: string
  amount: number
  userDelta: number
  status?: SettlementStatus
}

interface ActionableAlert {
  id: string
  kind: 'pending_settlement' | 'draft_expense'
  label: string
  sublabel: string
  to: string
}

interface DashboardGroup extends Group {
  my_balance: number
  member_count: number
  active_dates: string[]
}

interface DashboardBalance {
  totalOwed: number
  totalOwing: number
  walletBalance: number | null
  groups: DashboardGroup[]
  monthlyChart: ChartPoint[]
  yearlyChart: ChartPoint[]
  thisMonthChart: ChartPoint[]
  recentActivity: RecentActivityItem[]
  alerts: ActionableAlert[]
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function getGreeting(): string {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning,'
  if (hour < 17) return 'Good afternoon,'
  return 'Good evening,'
}

function getGroupIcon(category?: GroupCategory) {
  switch (category) {
    case 'home':
      return <Home size={18} style={{ color: 'var(--color-muted)' }} />
    case 'trip':
      return <Plane size={18} style={{ color: 'var(--color-muted)' }} />
    case 'couple':
      return <Heart size={18} style={{ color: 'var(--color-muted)' }} />
    default:
      return <Users size={18} style={{ color: 'var(--color-muted)' }} />
  }
}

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

function ExpensesChart({
  monthlyChart,
  yearlyChart,
  thisMonthChart,
}: {
  monthlyChart: ChartPoint[]
  yearlyChart: ChartPoint[]
  thisMonthChart: ChartPoint[]
}) {
  const [range, setRange] = useState<'6m' | '12m' | '1m'>('6m')
  const [showNet, setShowNet] = useState(false)

  const chartData = range === '6m' ? monthlyChart : range === '12m' ? yearlyChart : thisMonthChart
  const currentMonthLabel = MONTH_SHORT[new Date().getMonth()]
  const highlightLabel = range === '1m' ? chartData[chartData.length - 1]?.name : currentMonthLabel

  const hasAnyData = chartData.some((d) => d.Owed > 0 || d.Owe > 0)

  return (
    <div className="card" style={{ padding: '24px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h3 className="title-sm" style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>Expenses Overview</h3>
          <div style={{ display: 'flex', gap: '12px', marginTop: '6px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '11px', display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--color-muted)', fontWeight: 500 }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--color-success)', display: 'inline-block' }}></span>
              You're Owed
            </span>
            <span style={{ fontSize: '11px', display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--color-muted)', fontWeight: 500 }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--color-error)', display: 'inline-block' }}></span>
              You Owe
            </span>
            {showNet && (
              <span style={{ fontSize: '11px', display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--color-muted)', fontWeight: 500 }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--color-primary)', display: 'inline-block' }}></span>
                Net
              </span>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            onClick={() => setShowNet((v) => !v)}
            className={showNet ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm'}
            style={{ height: 32, fontSize: 12, padding: '0 10px' }}
          >
            {showNet ? 'Hide Net' : 'Show Net'}
          </button>
          <select
            className="input"
            value={range}
            onChange={(e) => setRange(e.target.value as '6m' | '12m' | '1m')}
            aria-label="Chart timeframe"
            style={{ width: 'auto', height: '32px', fontSize: '13px', padding: '0 30px 0 12px', borderRadius: 'var(--radius-sm)' }}
          >
            <option value="6m">Last 6 Months</option>
            <option value="12m">Last 12 Months</option>
            <option value="1m">This Month</option>
          </select>
        </div>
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
              {showNet && (
                <Area
                  type="monotone"
                  dataKey="Net"
                  stroke="var(--color-primary)"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  fillOpacity={0}
                  dot={{ stroke: 'var(--color-primary)', strokeWidth: 2, r: 3, fill: 'var(--color-canvas)' }}
                  activeDot={{ r: 5, strokeWidth: 0, fill: 'var(--color-primary)' }}
                />
              )}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  )
}

async function fetchDashboardData(userId: string): Promise<DashboardBalance> {
  const { data: memberRows, error: memberError } = await supabase
    .from('group_members')
    .select('group_id, groups(id, name, group_type, created_by, created_at, updated_at)')
    .eq('user_id', userId)

  if (memberError) throw memberError

  let walletBalance: number | null = null
  try {
    const wallets = await fetchUserWallets(userId)
    walletBalance = wallets.reduce((sum, w) => sum + (Number(w.balance) || 0), 0)
  } catch (err) {
    if (!isWalletSchemaMissingError(err)) {
      walletBalance = null
    }
  }

  if (!memberRows || memberRows.length === 0) {
    return {
      totalOwed: 0,
      totalOwing: 0,
      walletBalance,
      groups: [],
      monthlyChart: [],
      yearlyChart: [],
      thisMonthChart: [],
      recentActivity: [],
      alerts: [],
    }
  }

  const groupsRaw = memberRows
    .map((r) => r.groups as unknown as Group | null)
    .filter((g): g is Group => g !== null)

  const groupIds = groupsRaw.map((g) => g.id)
  const groupNameMap = new Map(groupsRaw.map((g) => [g.id, g.name]))

  const [allMembersRes, allExpensesRes, allSettlementsRes] = await Promise.all([
    supabase.from('group_members').select('group_id').in('group_id', groupIds),
    supabase
      .from('expenses')
      .select('id, group_id, description, amount, paid_by, date, is_draft, created_at, expense_splits(user_id, owed_share)')
      .in('group_id', groupIds)
      .is('deleted_at', null),
    supabase
      .from('settlements')
      .select('id, group_id, paid_by, paid_to, amount, note, date, status, created_at')
      .in('group_id', groupIds),
  ])

  if (allExpensesRes.error) {
    throw allExpensesRes.error
  }
  if (allSettlementsRes.error) {
    throw allSettlementsRes.error
  }

  const memberCountByGroup = new Map<string, number>()
  for (const row of allMembersRes.data || []) {
    memberCountByGroup.set(row.group_id, (memberCountByGroup.get(row.group_id) || 0) + 1)
  }

  const allExpenses = (allExpensesRes.data || []) as Array<{
    id: string
    group_id: string
    description: string
    amount: number
    paid_by: string | null
    date: string
    is_draft?: boolean
    created_at: string
    expense_splits?: Array<{ user_id: string; owed_share: number }>
  }>

  const allSettlements = (allSettlementsRes.data || []) as Array<{
    id: string
    group_id: string
    paid_by: string
    paid_to: string
    amount: number
    note: string | null
    date: string
    status: SettlementStatus
    created_at: string
  }>

  const settledSettlements = allSettlements.filter((s) => s.status === 'SETTLED')

  const groupsWithBalance: DashboardGroup[] = groupsRaw.map((g) => {
    const expenses = allExpenses.filter((e) => e.group_id === g.id && !e.is_draft)
    const settlements = settledSettlements.filter((s) => s.group_id === g.id)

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

  // Build 12-month and 6-month chart buckets
  const now = new Date()
  const yearlyBuckets: { key: string; name: string; Owed: number; Owe: number }[] = []
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    yearlyBuckets.push({ key, name: MONTH_SHORT[d.getMonth()], Owed: 0, Owe: 0 })
  }

  // Build this-month weekly buckets dynamically (Wk 1..Wk 4 or Wk 5)
  const thisMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const daysInThisMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
  const totalWeeks = Math.ceil(daysInThisMonth / 7)
  const weekBuckets: ChartPoint[] = Array.from({ length: totalWeeks }, (_, idx) => ({
    name: `Wk ${idx + 1}`,
    Owed: 0,
    Owe: 0,
    Net: 0,
  }))

  for (const exp of allExpenses) {
    if (exp.is_draft || !exp.date) continue
    const monthKey = exp.date.slice(0, 7)
    const bucket = yearlyBuckets.find((b) => b.key === monthKey)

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
      const weekIdx = Math.min(totalWeeks - 1, Math.floor((dayOfMonth - 1) / 7))
      weekBuckets[weekIdx].Owed = Math.round((weekBuckets[weekIdx].Owed + expOwed) * 100) / 100
      weekBuckets[weekIdx].Owe = Math.round((weekBuckets[weekIdx].Owe + expOwe) * 100) / 100
      weekBuckets[weekIdx].Net = Math.round((weekBuckets[weekIdx].Owed - weekBuckets[weekIdx].Owe) * 100) / 100
    }
  }

  const yearlyChart: ChartPoint[] = yearlyBuckets.map(({ name, Owed, Owe }) => ({
    name,
    Owed,
    Owe,
    Net: Math.round((Owed - Owe) * 100) / 100,
  }))
  const monthlyChart = yearlyChart.slice(-6)

  // Build Recent Activity (latest 6 items across expenses & settlements)
  const activityItems: RecentActivityItem[] = []
  for (const exp of allExpenses) {
    if (exp.is_draft) continue
    let delta = 0
    for (const split of exp.expense_splits || []) {
      if (split.user_id !== exp.paid_by) {
        const share = Number(split.owed_share) || 0
        if (exp.paid_by === userId) delta += share
        if (split.user_id === userId) delta -= share
      }
    }
    activityItems.push({
      id: exp.id,
      kind: 'expense',
      group_id: exp.group_id,
      group_name: groupNameMap.get(exp.group_id) || 'Group',
      title: exp.description || 'Expense',
      date: exp.date || exp.created_at,
      amount: Number(exp.amount) || 0,
      userDelta: Math.round(delta * 100) / 100,
    })
  }
  for (const s of allSettlements) {
    const amt = Number(s.amount) || 0
    const delta = s.paid_by === userId ? amt : s.paid_to === userId ? -amt : 0
    activityItems.push({
      id: s.id,
      kind: 'settlement',
      group_id: s.group_id,
      group_name: groupNameMap.get(s.group_id) || 'Group',
      title: s.note ? `Settlement: ${s.note}` : 'Settlement payment',
      date: s.date || s.created_at,
      amount: amt,
      userDelta: Math.round(delta * 100) / 100,
      status: s.status,
    })
  }
  activityItems.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
  const recentActivity = activityItems.slice(0, 6)

  // Build Actionable Alerts (pending settlements & draft expenses)
  const alerts: ActionableAlert[] = []
  for (const s of allSettlements) {
    if (s.status === 'AWAITING_CONFIRMATION' && s.paid_to === userId) {
      alerts.push({
        id: `settlement-${s.id}`,
        kind: 'pending_settlement',
        label: `Confirm ${formatCurrency(Number(s.amount) || 0)} settlement`,
        sublabel: `${groupNameMap.get(s.group_id) || 'Group'} · Awaiting your confirmation`,
        to: `/groups/${s.group_id}/settlements/${s.id}/confirm`,
      })
    } else if (s.status === 'PENDING' && (s.paid_by === userId || s.paid_to === userId)) {
      alerts.push({
        id: `settlement-${s.id}`,
        kind: 'pending_settlement',
        label: `Pending ${formatCurrency(Number(s.amount) || 0)} settlement`,
        sublabel: `${groupNameMap.get(s.group_id) || 'Group'} · Payment pending`,
        to: `/groups/${s.group_id}/settlement-history`,
      })
    }
  }
  for (const exp of allExpenses) {
    if (exp.is_draft) {
      alerts.push({
        id: `draft-${exp.id}`,
        kind: 'draft_expense',
        label: `Draft: ${exp.description || 'Untitled expense'}`,
        sublabel: `${groupNameMap.get(exp.group_id) || 'Group'} · ${formatCurrency(Number(exp.amount) || 0)}`,
        to: `/groups/${exp.group_id}/expenses/${exp.id}/edit`,
      })
    }
  }

  const totalOwed = groupsWithBalance.filter((g) => g.my_balance > 0).reduce((s, g) => s + g.my_balance, 0)
  const totalOwing = groupsWithBalance.filter((g) => g.my_balance < 0).reduce((s, g) => s + Math.abs(g.my_balance), 0)

  return {
    totalOwed: Math.round(totalOwed * 100) / 100,
    totalOwing: Math.round(totalOwing * 100) / 100,
    walletBalance: walletBalance !== null ? Math.round(walletBalance * 100) / 100 : null,
    groups: groupsWithBalance,
    monthlyChart,
    yearlyChart,
    thisMonthChart: weekBuckets,
    recentActivity,
    alerts,
  }
}

// Visual calendar component
function Calendar({ groups }: { groups: DashboardGroup[] }) {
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
  const today = new Date()
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`

  const firstDayIndex = new Date(year, month, 1).getDay()
  const totalDays = new Date(year, month + 1, 0).getDate()

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ]

  const handlePrevMonth = () => {
    setCurrentDate(new Date(year, month - 1, 1))
  }

  const handleNextMonth = () => {
    setCurrentDate(new Date(year, month + 1, 1))
  }

  const handleJumpToday = () => {
    setCurrentDate(new Date())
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
  const groupDates = groups.flatMap((g) => g.active_dates || [])

  const isCurrentMonth = year === today.getFullYear() && month === today.getMonth()

  return (
    <div className="card" style={{ padding: '24px', overflow: 'visible' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px', gap: 8 }}>
        <h3 className="title-sm" style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{monthNames[month]} {year}</h3>
        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
          {!isCurrentMonth && (
            <button
              type="button"
              onClick={handleJumpToday}
              className="btn-secondary btn-sm"
              style={{ height: 28, padding: '0 8px', fontSize: 11 }}
              title="Jump to current month"
            >
              Today
            </button>
          )}
          <button
            type="button"
            onClick={handlePrevMonth}
            className="btn-secondary btn-sm"
            style={{ width: 32, height: 32, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '50%', fontSize: '14px' }}
            title="Previous month"
          >
            &larr;
          </button>
          <button
            type="button"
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
          const mm = String(month + 1).padStart(2, '0')
          const dd = String(day).padStart(2, '0')
          const dateStr = `${year}-${mm}-${dd}`
          const selected = selectedDate === dateStr
          const active = groupDates.includes(dateStr)
          const isToday = dateStr === todayStr

          const dayGroups = groups.filter((g) => g.active_dates.includes(dateStr))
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
                fontWeight: selected || active || isToday ? '600' : '400',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                position: 'relative',
                transition: 'all 0.2s ease',
                boxShadow: (selected || active) ? '0 4px 10px rgba(0, 0, 0, 0.04)' : 'none',
                border: selected
                  ? '1px solid var(--color-primary)'
                  : isToday
                    ? '1.5px solid var(--color-primary)'
                    : active
                      ? '1px solid var(--color-hairline)'
                      : 'none',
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
                    letterSpacing: '0.5px',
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
                          display: 'block',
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
  const [searchParams, setSearchParams] = useSearchParams()
  const searchDate = searchParams.get('date')
  const [groupQuery, setGroupQuery] = useState('')
  const [balanceFilter, setBalanceFilter] = useState<'all' | 'owe' | 'owed' | 'settled'>('all')
  const [sortBy, setSortBy] = useState<'recent' | 'balance' | 'name'>('recent')

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['dashboard', user?.id],
    queryFn: () => fetchDashboardData(user!.id),
    enabled: !!user,
  })

  const totalNet = (data?.totalOwed || 0) - (data?.totalOwing || 0)
  const firstOwingGroup = data?.groups.find((g) => g.my_balance < 0)

  const clearDateFilter = () => {
    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete('date')
    setSearchParams(nextParams)
  }

  return (
    <div>
      {/* Page Header */}
      <div className="page-header">
        <div className="page-header-inner">
          <div>
            <p className="caption" style={{ marginBottom: 4 }}>{getGreeting()}</p>
            <h1 className="display-lg">{profile?.full_name || 'Loading…'}</h1>
            {!isLoading && data && (
              <p className="body-sm text-muted" style={{ marginTop: 4 }}>
                {totalNet > 0
                  ? `You are owed ${formatCurrency(totalNet)} overall across ${data.groups.length} ${data.groups.length === 1 ? 'group' : 'groups'}.`
                  : totalNet < 0
                    ? `You owe ${formatCurrency(Math.abs(totalNet))} overall across ${data.groups.length} ${data.groups.length === 1 ? 'group' : 'groups'}.`
                    : `All settled up across ${data.groups.length} ${data.groups.length === 1 ? 'group' : 'groups'}.`}
              </p>
            )}
          </div>
          <div className="page-header-actions" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {firstOwingGroup && (
              <Link to={`/groups/${firstOwingGroup.id}/settle`} className="btn btn-secondary">
                <CheckCircle2 size={16} />
                Settle Up
              </Link>
            )}
            <Link to="/expenses/new?scan=1" className="btn btn-secondary" id="scan-receipt-home-btn">
              <Camera size={16} />
              Scan Receipt
            </Link>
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
        {/* Error State */}
        {isError && (
          <div className="card" style={{ padding: '20px 24px', marginBottom: 24, borderColor: 'var(--color-error)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <AlertCircle size={18} style={{ color: 'var(--color-error)' }} />
                <span style={{ fontSize: 14 }}>Could not load your dashboard data. Please try again.</span>
              </div>
              <button type="button" onClick={() => refetch()} className="btn btn-secondary btn-sm">
                <RefreshCw size={14} />
                Retry
              </button>
            </div>
          </div>
        )}

        {/* Actionable Alerts Banner */}
        {data && data.alerts.length > 0 && (
          <div className="card" style={{ padding: '14px 20px', marginBottom: 24, background: 'var(--color-canvas-soft-2)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <AlertCircle size={15} style={{ color: 'var(--color-primary)' }} />
              <span style={{ fontSize: 12, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px', color: 'var(--color-muted)' }}>
                Needs your attention ({data.alerts.length})
              </span>
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {data.alerts.slice(0, 4).map((alert) => (
                <Link
                  key={alert.id}
                  to={alert.to}
                  className="card card-hover"
                  style={{
                    padding: '10px 14px',
                    textDecoration: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    flex: '1 1 220px',
                    background: 'var(--color-canvas)',
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-ink)', margin: 0 }}>{alert.label}</p>
                    <p className="caption truncate" style={{ margin: 0 }}>{alert.sublabel}</p>
                  </div>
                  <ArrowRight size={14} style={{ color: 'var(--color-muted)', flexShrink: 0 }} />
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Balance Summary Cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginBottom: 28 }}>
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
          {data?.walletBalance !== null && (
            <Link to="/wallet" style={{ textDecoration: 'none' }}>
              <SummaryCard
                label="Wallet balance"
                amount={data?.walletBalance || 0}
                type="neutral"
                icon={<WalletIcon size={18} />}
                loading={isLoading}
                hoverable
              />
            </Link>
          )}
        </div>

        {/* Dashboard 2-column Grid */}
        <div className="dashboard-grid">
          {/* Primary Column: Groups first, then Expenses Overview Chart */}
          <div className="dashboard-primary">
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 12, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <h2 className="title-md" style={{ margin: 0 }}>
                  {searchDate ? `Active groups on ${searchDate}` : 'Your groups'}
                </h2>
                {searchDate && (
                  <button
                    type="button"
                    onClick={clearDateFilter}
                    className="btn btn-secondary btn-sm"
                    style={{ height: 26, fontSize: 11, padding: '0 8px' }}
                  >
                    <X size={12} />
                    Clear date
                  </button>
                )}
              </div>
              {data && data.groups.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{ position: 'relative', width: 180 }}>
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
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <ArrowUpDown size={13} style={{ color: 'var(--color-muted)' }} />
                    <select
                      className="input"
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as 'recent' | 'balance' | 'name')}
                      aria-label="Sort groups"
                      style={{ width: 'auto', height: 32, fontSize: 12, padding: '0 26px 0 8px' }}
                    >
                      <option value="recent">Recent</option>
                      <option value="balance">Largest balance</option>
                      <option value="name">Name</option>
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* Balance Filter Pills */}
            {data && data.groups.length > 0 && (
              <div style={{ display: 'flex', gap: 6, marginBottom: 14, flexWrap: 'wrap' }}>
                {([
                  { id: 'all', label: 'All' },
                  { id: 'owed', label: 'Owed to you' },
                  { id: 'owe', label: 'You owe' },
                  { id: 'settled', label: 'Settled' },
                ] as const).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setBalanceFilter(pill.id)}
                    className={balanceFilter === pill.id ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm'}
                    style={{ height: 28, fontSize: 12, padding: '0 10px' }}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            )}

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

              const statusFiltered = dateFiltered.filter((g) => {
                if (balanceFilter === 'owed') return g.my_balance > 0
                if (balanceFilter === 'owe') return g.my_balance < 0
                if (balanceFilter === 'settled') return g.my_balance === 0
                return true
              })

              const q = groupQuery.trim().toLowerCase()
              const searched = q
                ? statusFiltered.filter((g) => g.name.toLowerCase().includes(q))
                : statusFiltered

              const dashboardFilteredGroups = [...searched].sort((a, b) => {
                if (sortBy === 'balance') return Math.abs(b.my_balance) - Math.abs(a.my_balance)
                if (sortBy === 'name') return a.name.localeCompare(b.name)
                return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
              })

              if (dashboardFilteredGroups.length === 0) {
                return (
                  <div className="card" style={{ padding: '24px', textAlign: 'center' }}>
                    <p style={{ color: 'var(--color-muted)', fontSize: 14 }}>
                      {q
                        ? `No groups match "${groupQuery}".`
                        : searchDate
                          ? 'No active groups on this date.'
                          : 'No groups match this filter.'}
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
                            <div
                              title={group.group_type}
                              style={{
                                width: 42, height: 42, borderRadius: 10,
                                background: 'var(--color-canvas)',
                                border: '1px solid var(--color-hairline)',
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                flexShrink: 0,
                              }}
                            >
                              {getGroupIcon(group.group_type)}
                            </div>
                            <div style={{ minWidth: 0 }}>
                              <p className="title-sm truncate">{group.name}</p>
                              <p className="caption">
                                {group.member_count} members · {formatDate(group.updated_at)}
                              </p>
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
            {/* Expenses Overview Chart */}
            <ExpensesChart
              monthlyChart={data?.monthlyChart || []}
              yearlyChart={data?.yearlyChart || []}
              thisMonthChart={data?.thisMonthChart || []}
            />
          </div>

          {/* Secondary Column: Recent Activity first, then Activity Calendar */}
          <div className="dashboard-secondary">
            {/* Recent Activity Feed */}
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
                <Clock size={18} style={{ color: 'var(--color-muted)' }} />
                <h2 className="title-md" style={{ margin: 0 }}>Recent Activity</h2>
              </div>
              <div className="card" style={{ padding: '8px 0' }}>
                {isLoading ? (
                  <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {[...Array(3)].map((_, i) => (
                      <div key={i} className="skeleton" style={{ height: 32, width: '100%' }} />
                    ))}
                  </div>
                ) : !data?.recentActivity.length ? (
                  <div style={{ padding: '24px 20px', textAlign: 'center', color: 'var(--color-muted)', fontSize: 13 }}>
                    No recent expenses or settlements yet.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    {data.recentActivity.map((item, idx) => {
                      const targetUrl = item.kind === 'expense'
                        ? `/groups/${item.group_id}/expenses/${item.id}`
                        : `/groups/${item.group_id}/settlement-history`
                      return (
                        <Link
                          key={`${item.kind}-${item.id}`}
                          to={targetUrl}
                          style={{
                            textDecoration: 'none',
                            padding: '12px 20px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 12,
                            borderTop: idx > 0 ? '1px solid var(--color-hairline)' : 'none',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                            <div style={{
                              width: 32, height: 32, borderRadius: 8,
                              background: 'var(--color-canvas-soft-2)',
                              display: 'flex', alignItems: 'center', justifyContent: 'center',
                              flexShrink: 0,
                              color: 'var(--color-muted)',
                            }}>
                              {item.kind === 'expense' ? <Receipt size={15} /> : <CheckCircle2 size={15} />}
                            </div>
                            <div style={{ minWidth: 0 }}>
                              <p className="truncate" style={{ fontSize: 13, fontWeight: 500, color: 'var(--color-ink)', margin: 0 }}>
                                {item.title}
                              </p>
                              <p className="caption truncate" style={{ margin: 0 }}>
                                {item.group_name} · {formatDate(item.date)}
                              </p>
                            </div>
                          </div>
                          <div style={{ textAlign: 'right', flexShrink: 0 }}>
                            <p className="mono" style={{
                              fontSize: 13,
                              fontWeight: 600,
                              margin: 0,
                              color: item.userDelta > 0
                                ? 'var(--color-success)'
                                : item.userDelta < 0
                                  ? 'var(--color-error)'
                                  : 'var(--color-muted)',
                            }}>
                              {item.userDelta > 0 ? '+' : ''}{formatCurrency(item.userDelta !== 0 ? item.userDelta : item.amount)}
                            </p>
                          </div>
                        </Link>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
                <CalendarIcon size={18} style={{ color: 'var(--color-muted)' }} />
                <h2 className="title-md" style={{ margin: 0 }}>Filter by Date</h2>
              </div>
              <Calendar groups={data?.groups || []} />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function SummaryCard({ label, amount, type, icon, loading, hoverable }: {
  label: string
  amount: number
  type: 'positive' | 'negative' | 'neutral'
  icon: React.ReactNode
  loading: boolean
  hoverable?: boolean
}) {
  const color = type === 'positive'
    ? 'var(--color-success)'
    : type === 'negative'
      ? 'var(--color-error)'
      : 'var(--color-ink)'

  return (
    <div className={hoverable ? 'card card-hover' : 'card'} style={{ padding: '20px 24px' }}>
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
