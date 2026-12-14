import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../supabaseClient'
import { useAuth } from '../contexts/AuthContext'
import { formatCurrency, getInitials, getBalanceClass } from '../utils/formatters'
import { computeNetBalances, simplifyDebts } from '../utils/simplification'
import { Plus, ArrowLeft, ArrowRight, Users, Clock, History, Download, Search, X, Camera } from 'lucide-react'
import type { Expense, GroupMember, Settlement, SimplifiedTransaction } from '../types'
import type { NetBalance } from '../utils/simplification'

async function fetchGroupData(groupId: string) {
  const [groupRes, membersRes, expensesRes, settlementsRes] = await Promise.all([
    supabase.from('groups').select('*').eq('id', groupId).single(),
    supabase.from('group_members').select('*, users(id, email, full_name)').eq('group_id', groupId),
    supabase.from('expenses')
      .select('*, payer:users!paid_by(id, full_name, email), splits:expense_splits(user_id, owed_share, share_units)')
      .eq('group_id', groupId)
      .is('deleted_at', null)
      .order('date', { ascending: false }),
    supabase.from('settlements')
      .select('*, payer:users!paid_by(id, full_name), payee:users!paid_to(id, full_name)')
      .eq('group_id', groupId)
      .order('created_at', { ascending: false }),
  ])

  return {
    group: groupRes.data,
    members: (membersRes.data || []) as GroupMember[],
    expenses: (expensesRes.data || []) as Expense[],
    settlements: (settlementsRes.data || []) as Settlement[],
  }
}

export function GroupDetail() {
  const { id } = useParams<{ id: string }>()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [tab, setTab] = useState<'expenses' | 'balances'>('expenses')
  const [simplifyMode, setSimplifyMode] = useState(true)

  // Use URL search params to deep-link to balances tab
  const [searchParams] = useSearchParams()
  const tabParam = searchParams.get('tab')
  const [tabInit] = useState(() => (tabParam === 'balances' ? 'balances' : 'expenses') as 'expenses' | 'balances')
  const activeTab = tabParam === 'balances' ? 'balances' : tab === 'balances' ? 'balances' : tabInit === 'balances' ? 'balances' : tab

  const { data, isLoading } = useQuery({
    queryKey: ['group', id],
    queryFn: () => fetchGroupData(id!),
    enabled: !!id,
  })

  const group = data?.group
  const members = data?.members || []
  const expenses = data?.expenses || []
  const settlements = data?.settlements || []

  // Compute balances
  const memberList = members.map((m) => ({ id: m.user_id, name: m.users?.full_name || 'Unknown' }))
  const netBalances = computeNetBalances(
    memberList,
    expenses.filter(e => !e.is_draft && e.paid_by).map((e) => ({
      paid_by: e.paid_by as string,
      splits: (e.splits || []).map((s) => ({ user_id: s.user_id, owed_share: s.owed_share })),
    })),
    settlements
      .filter((s) => s.status === 'SETTLED')
      .map((s) => ({ paid_by: s.paid_by, paid_to: s.paid_to, amount: s.amount }))
  )
  const simplified = simplifyDebts(netBalances)

  // Pending confirmations where current user is receiver
  const pendingForMe = settlements.filter(
    (s) => s.paid_to === user?.id && s.status === 'AWAITING_CONFIRMATION'
  )

  const handleExportCSV = () => {
    if (!expenses.length) return
    const memberMap = new Map(members.map((m) => [m.user_id, m.users?.full_name || m.users?.email || m.user_id]))
    const header = ['date', 'description', 'paid_by', 'amount', 'currency', 'split_type', 'split_with']
    const rows = expenses.map((e) => {
      const payerName = e.paid_by ? (e.payer?.full_name || memberMap.get(e.paid_by) || '') : ''
      const splitNames = (e.splits || [])
        .map((s) => memberMap.get(s.user_id) || s.user_id)
        .join(';')
      const escape = (val: string) => `"${String(val).replace(/"/g, '""')}"`
      return [
        escape(e.date),
        escape(e.description),
        escape(payerName),
        e.amount.toFixed(2),
        escape(e.currency || 'INR'),
        escape(e.split_type || 'equal'),
        escape(splitNames),
      ].join(',')
    })
    const csv = [header.join(','), ...rows].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${(group?.name || 'group').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-expenses.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (isLoading) {
    return (
      <div className="page-body">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="card" style={{ marginBottom: 12 }}>
            <div className="skeleton" style={{ height: 18, width: '50%', marginBottom: 8 }} />
            <div className="skeleton" style={{ height: 14, width: '30%' }} />
          </div>
        ))}
      </div>
    )
  }

  if (!group) return <div className="page-body"><p className="body-sm text-muted">Group not found.</p></div>

  return (
    <div>
      {/* Header */}
      <div className="page-header">
        <div className="page-header-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button onClick={() => navigate('/dashboard')} className="btn btn-ghost btn-sm" aria-label="Go back">
              <ArrowLeft size={16} />
            </button>
            <div>
              <p className="caption" style={{ marginBottom: 2 }}>Group</p>
              <h1 className="display-lg">{group.name}</h1>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Link to={`/groups/${id}/settings`} className="btn btn-secondary btn-sm" id="group-settings-btn">
              <Users size={14} />
              {group.created_by === user?.id ? `Manage Members (${members.length})` : `Members (${members.length})`}
            </Link>
            {expenses.length > 0 && (
              <button onClick={handleExportCSV} className="btn btn-secondary btn-sm" id="export-csv-btn" title="Export expenses to CSV">
                <Download size={14} />
                Export CSV
              </button>
            )}
            <Link to={`/groups/${id}/import`} className="btn btn-secondary btn-sm" id="import-csv-btn">
              Import CSV
            </Link>
            <Link to={`/groups/${id}/expenses/new?scan=1`} className="btn btn-secondary btn-sm" id="scan-receipt-btn">
              <Camera size={14} />
              Scan Receipt
            </Link>
            <Link to={`/groups/${id}/expenses/new`} className="btn btn-primary" id="add-expense-btn">
              <Plus size={16} />
              Add expense
            </Link>
          </div>
        </div>

        {/* Tabs */}
        <div className="tab-bar">
          <button
            className={`tab-btn ${activeTab === 'expenses' ? 'active' : ''}`}
            onClick={() => setTab('expenses')}
            id="tab-expenses"
          >
            Expenses
          </button>
          <button
            className={`tab-btn ${activeTab === 'balances' ? 'active' : ''}`}
            onClick={() => setTab('balances')}
            id="tab-balances"
          >
            Balances
            {pendingForMe.length > 0 && (
              <span className="notification-badge" style={{ marginLeft: 6 }}>
                {pendingForMe.length}
              </span>
            )}
          </button>
        </div>
      </div>

      <div className="page-body">
        {activeTab === 'expenses' ? (
          <ExpensesTab expenses={expenses} groupId={id!} userId={user!.id} groupCreatedAt={group.created_at} />
        ) : (
          <BalancesTab
            netBalances={netBalances}
            simplified={simplified}
            simplifyMode={simplifyMode}
            setSimplifyMode={setSimplifyMode}
            groupId={id!}
            userId={user!.id}
            pendingForMe={pendingForMe}
          />
        )}
      </div>
    </div>
  )
}

function ExpensesTab({
  expenses,
  groupId,
  userId,
  groupCreatedAt
}: {
  expenses: Expense[]
  groupId: string
  userId: string
  groupCreatedAt: string
}) {
  const [searchQuery, setSearchQuery] = useState('')

  if (!expenses.length) {
    return (
      <div className="card">
        <div className="empty-state">
          <div className="empty-state-icon"><Users size={40} /></div>
          <p className="empty-state-title">No expenses yet</p>
          <p className="empty-state-desc">Add the first expense to start tracking splits.</p>
          <Link to={`/groups/${groupId}/expenses/new`} className="btn btn-primary" style={{ marginTop: 8 }}>
            <Plus size={16} />
            Add first expense
          </Link>
        </div>
      </div>
    )
  }

  const normalizedQuery = searchQuery.trim().toLowerCase()
  const filteredExpenses = normalizedQuery
    ? expenses.filter((e) => {
        const descMatch = e.description.toLowerCase().includes(normalizedQuery)
        const payerMatch = (e.payer?.full_name || '').toLowerCase().includes(normalizedQuery)
        return descMatch || payerMatch
      })
    : expenses

  const totalGroupSpend = filteredExpenses.reduce((sum, e) => sum + e.amount, 0)

  // Calculate calendar days difference (day_number starts at 1)
  const getDayNumber = (expenseDate: string) => {
    const start = new Date(groupCreatedAt.split('T')[0])
    const current = new Date(expenseDate)
    const diffTime = current.getTime() - start.getTime()
    const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24))
    return Math.max(1, diffDays + 1)
  }

  const grouped: Record<number, { date: string; list: Expense[] }> = {}
  filteredExpenses.forEach((e) => {
    const day = getDayNumber(e.date)
    if (!grouped[day]) {
      grouped[day] = { date: e.date, list: [] }
    }
    grouped[day].list.push(e)
  })

  const sortedDays = Object.keys(grouped)
    .map(Number)
    .sort((a, b) => b - a)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Search & Summary Bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: 360 }}>
          <Search size={15} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--color-muted)' }} />
          <input
            type="text"
            className="input"
            placeholder="Search expenses or payer…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ paddingLeft: 36, paddingRight: searchQuery ? 32 : 12, height: 38, fontSize: 13 }}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              style={{
                position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)',
                background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-muted)', display: 'flex',
              }}
            >
              <X size={14} />
            </button>
          )}
        </div>
        <div className="caption" style={{ fontSize: 13 }}>
          {filteredExpenses.length} {filteredExpenses.length === 1 ? 'expense' : 'expenses'} · Total{' '}
          <span className="mono" style={{ fontWeight: 600, color: 'var(--color-ink)' }}>
            {formatCurrency(totalGroupSpend)}
          </span>
        </div>
      </div>

      {filteredExpenses.length === 0 ? (
        <div className="card" style={{ padding: '32px 24px', textAlign: 'center' }}>
          <p className="body-sm text-muted">No expenses match "{searchQuery}".</p>
        </div>
      ) : sortedDays.map((dayNum) => {
        const { date, list } = grouped[dayNum]
        const formattedDate = new Date(date).toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'short',
          year: 'numeric'
        })

        return (
          <div key={dayNum}>
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              paddingBottom: 6,
              borderBottom: '1px solid var(--color-hairline-soft)',
              marginBottom: 12
            }}>
              <h3 className="title-sm" style={{ margin: 0, fontSize: 13, fontWeight: 700, color: 'var(--color-primary)' }}>
                Day {dayNum}
              </h3>
              <span className="caption" style={{ fontSize: 11 }}>{formattedDate}</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {list.map((expense) => {
                const myShare = (expense.splits || []).find((s) => s.user_id === userId)
                const iAmPayer = expense.paid_by === userId

                return (
                  <Link
                    key={expense.id}
                    to={`/groups/${groupId}/expenses/${expense.id}`}
                    style={{ textDecoration: 'none' }}
                  >
                    <div className="card card-hover" style={{ padding: '14px 20px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3 }}>
                            <p className="title-sm truncate" style={{ margin: 0 }}>{expense.description}</p>
                            {expense.is_draft && (
                              <span className="badge" style={{ background: 'var(--color-warning)', color: '#fff', fontSize: 10 }}>Needs Review</span>
                            )}
                          </div>
                          <p className="caption">
                            {expense.is_draft ? 'Payer unknown' : `Paid by ${expense.payer?.full_name || '…'}`}
                          </p>
                        </div>
                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                          <p className="mono" style={{ fontSize: 15, fontWeight: 600, color: 'var(--color-ink)', marginBottom: 2 }}>
                            {formatCurrency(expense.amount)}
                          </p>
                          {iAmPayer && myShare ? (
                            <span style={{ fontSize: 12, color: 'var(--color-success)' }}>you paid</span>
                          ) : myShare ? (
                            <span style={{ fontSize: 12, color: 'var(--color-error)' }}>
                              you owe {formatCurrency(myShare.owed_share)}
                            </span>
                          ) : null}
                        </div>
                        <ArrowRight size={14} style={{ color: 'var(--color-muted)', flexShrink: 0 }} />
                      </div>
                    </div>
                  </Link>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function BalancesTab({
  netBalances, simplified, simplifyMode, setSimplifyMode, groupId, userId, pendingForMe
}: {
  netBalances: NetBalance[]
  simplified: SimplifiedTransaction[]
  simplifyMode: boolean
  setSimplifyMode: (val: boolean) => void
  groupId: string
  userId: string
  pendingForMe: Settlement[]
}) {
  const myBalance = netBalances.find((b) => b.userId === userId)

  return (
    <div>
      {/* My summary */}
      {myBalance && (
        <div className="card" style={{ marginBottom: 20, padding: '16px 20px' }}>
          <p className="caption" style={{ marginBottom: 6, fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.5px', fontSize: 11 }}>
            Your balance in this group
          </p>
          <span className={getBalanceClass(myBalance.balance)} style={{ fontSize: 18, fontWeight: 700 }}>
            {Math.abs(myBalance.balance) < 0.005 ? 'Settled up ✓' : myBalance.balance > 0
              ? `+${formatCurrency(myBalance.balance)} owed to you`
              : `${formatCurrency(Math.abs(myBalance.balance))} you owe`}
          </span>
        </div>
      )}

      {/* ── Pending confirmations banner ── */}
      {pendingForMe && pendingForMe.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 20 }}>
          {pendingForMe.map((s) => {
            const payerName = s.payer?.full_name || 'Someone'
            return (
              <div key={s.id} className="notification-banner" role="alert">
                <div className="notification-banner-icon">💸</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--color-ink)', marginBottom: 2 }}>
                    {payerName} claims to have paid {formatCurrency(s.amount)}
                  </p>
                  {s.note && <p className="caption">for "{s.note}"</p>}
                  {s.claimed_paid_at && (
                    <div className="timestamp-row" style={{ marginTop: 4 }}>
                      <Clock size={11} style={{ color: 'var(--color-warning)' }} />
                      <span>{new Date(s.claimed_paid_at).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}</span>
                    </div>
                  )}
                </div>
                <Link
                  to={`/groups/${groupId}/settlements/${s.id}/confirm`}
                  className="btn btn-sm"
                  style={{ background: 'var(--color-warning)', color: '#fff', border: 'none', flexShrink: 0 }}
                >
                  Review
                </Link>
              </div>
            )
          })}
        </div>
      )}

      {/* History link */}
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 16 }}>
        <Link to={`/groups/${groupId}/settlement-history`} className="btn btn-ghost btn-sm">
          <History size={14} /> Settlement history
        </Link>
      </div>

      {/* Toggle */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <h2 className="title-sm">Who owes whom</h2>
        <div style={{ display: 'flex', background: 'var(--color-canvas)', border: '1px solid var(--color-hairline)', borderRadius: 'var(--radius-md)', padding: 3 }}>
          <button
            className={`btn btn-sm ${simplifyMode ? 'btn-secondary' : 'btn-ghost'}`}
            style={{ border: 'none', borderRadius: 6, fontSize: 12 }}
            onClick={() => setSimplifyMode(true)}
          >
            Simplified
          </button>
          <button
            className={`btn btn-sm ${!simplifyMode ? 'btn-secondary' : 'btn-ghost'}`}
            style={{ border: 'none', borderRadius: 6, fontSize: 12 }}
            onClick={() => setSimplifyMode(false)}
          >
            Raw
          </button>
        </div>
      </div>

      {simplifyMode ? (
        simplified.length === 0 ? (
          <div className="card">
            <div className="empty-state" style={{ padding: 40 }}>
              <div style={{ fontSize: 32, marginBottom: 8 }}>✅</div>
              <p className="empty-state-title">All settled up!</p>
              <p className="empty-state-desc">Everyone in this group is even.</p>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {simplified.map((tx, i: number) => (
              <div key={i} className="card" style={{ padding: '14px 20px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div className="avatar avatar-md" style={{ background: 'var(--color-error-bg)', color: 'var(--color-error)' }}>
                      {getInitials(tx.fromUserName)}
                    </div>
                    <div>
                      <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--color-ink)' }}>
                        <span style={{ color: 'var(--color-error)' }}>{tx.fromUserName}</span>
                        {' → '}
                        <span style={{ color: 'var(--color-success)' }}>{tx.toUserName}</span>
                      </p>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span className="mono" style={{ fontWeight: 700, color: 'var(--color-error)' }}>
                      {formatCurrency(tx.amount)}
                    </span>
                    {tx.fromUserId === userId && (
                      <Link
                        to={`/groups/${groupId}/settle?from=${tx.fromUserId}&to=${tx.toUserId}&amount=${tx.amount}`}
                        className="btn btn-primary btn-sm"
                      >
                        Settle
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {netBalances.filter((b) => Math.abs(b.balance) > 0.005).map((b) => (
            <div key={b.userId} className="card" style={{ padding: '14px 20px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div className="avatar avatar-md">{getInitials(b.userName)}</div>
                  <p style={{ fontSize: 14, fontWeight: 500, color: 'var(--color-ink)' }}>{b.userName}</p>
                </div>
                <span className={getBalanceClass(b.balance)}>
                  {b.balance > 0 ? `+${formatCurrency(b.balance)}` : formatCurrency(b.balance)}
                </span>
              </div>
            </div>
          ))}
          {netBalances.every((b) => Math.abs(b.balance) <= 0.005) && (
            <div className="card">
              <div className="empty-state" style={{ padding: 40 }}>
                <div style={{ fontSize: 32, marginBottom: 8 }}>✅</div>
                <p className="empty-state-title">All settled up!</p>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
