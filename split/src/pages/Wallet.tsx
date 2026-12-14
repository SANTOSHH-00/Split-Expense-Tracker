import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../supabaseClient'
import { useAuth } from '../contexts/AuthContext'
import { formatCurrency } from '../utils/formatters'
import {
  fetchUserWallets,
  fetchWalletTransactions,
  createWallet,
  topUpWallet,
  isWalletSchemaMissingError,
} from '../utils/wallet'
import {
  Wallet as WalletIcon,
  Plus,
  ArrowDownLeft,
  ArrowUpRight,
  Plane,
  AlertTriangle,
  CheckCircle2,
  X,
} from 'lucide-react'
import type { Wallet as WalletType, WalletTransaction } from '../types'

const PRESET_AMOUNTS = [500, 1000, 2500, 5000]

function txMeta(type: WalletTransaction['type']) {
  switch (type) {
    case 'top_up':
      return { label: 'Added Funds', sign: '+', color: 'var(--color-success)', bg: 'var(--color-success-bg)', icon: ArrowDownLeft }
    case 'settlement_credit':
      return { label: 'Settlement Received', sign: '+', color: 'var(--color-success)', bg: 'var(--color-success-bg)', icon: ArrowDownLeft }
    case 'expense_payment':
      return { label: 'Paid Expense', sign: '-', color: 'var(--color-error)', bg: 'var(--color-error-bg)', icon: ArrowUpRight }
    case 'settlement_debit':
      return { label: 'Paid Settlement', sign: '-', color: 'var(--color-error)', bg: 'var(--color-error-bg)', icon: ArrowUpRight }
    default:
      return { label: 'Adjustment', sign: '', color: 'var(--color-muted)', bg: 'var(--color-canvas-soft-2)', icon: WalletIcon }
  }
}

export function WalletPage() {
  const { user } = useAuth()
  const qc = useQueryClient()

  const [selectedWalletId, setSelectedWalletId] = useState<string>('all')
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [topUpTarget, setTopUpTarget] = useState<WalletType | null>(null)
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null)

  // Create wallet form
  const [newGroupId, setNewGroupId] = useState<string>('')
  const [newName, setNewName] = useState('Trip Wallet')
  const [newInitialAmount, setNewInitialAmount] = useState<string>('5000')
  const [newBudgetLimit, setNewBudgetLimit] = useState<string>('5000')
  const [creating, setCreating] = useState(false)

  // Top-up form
  const [topUpAmount, setTopUpAmount] = useState<string>('1000')
  const [topUpDesc, setTopUpDesc] = useState('Trip budget top-up')
  const [toppingUp, setToppingUp] = useState(false)

  const showToast = (msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type })
    setTimeout(() => setToast(null), 4500)
  }

  // Fetch user's groups for creating trip-scoped wallets
  const { data: groups = [] } = useQuery({
    queryKey: ['wallet-user-groups', user?.id],
    queryFn: async () => {
      if (!user?.id) return []
      const { data } = await supabase
        .from('group_members')
        .select('groups(id, name, group_type)')
        .eq('user_id', user.id)
      return (data || [])
        .map((r) => r.groups as unknown as { id: string; name: string; group_type: string } | null)
        .filter((g): g is { id: string; name: string; group_type: string } => g !== null)
    },
    enabled: !!user?.id,
  })

  // Fetch wallets
  const {
    data: wallets = [],
    isLoading: walletsLoading,
    error: walletsError,
  } = useQuery({
    queryKey: ['wallets', user?.id],
    queryFn: () => fetchUserWallets(user!.id),
    enabled: !!user?.id,
  })

  // Fetch transactions
  const { data: transactions = [], isLoading: txLoading } = useQuery({
    queryKey: ['wallet-transactions', user?.id, selectedWalletId],
    queryFn: () =>
      fetchWalletTransactions(
        user!.id,
        selectedWalletId === 'all' ? undefined : selectedWalletId,
        60
      ),
    enabled: !!user?.id && !walletsError,
  })

  const schemaMissing = isWalletSchemaMissingError(walletsError)

  const totalBalance = wallets.reduce((sum, w) => sum + Number(w.balance || 0), 0)
  const totalBudget = wallets.reduce((sum, w) => sum + Number(w.budget_limit || 0), 0)
  const totalSpent = transactions
    .filter((t) => t.type === 'expense_payment' || t.type === 'settlement_debit')
    .reduce((sum, t) => sum + Number(t.amount || 0), 0)

  const usedGroupIds = new Set(wallets.map((w) => w.group_id).filter(Boolean))
  const hasGeneralWallet = wallets.some((w) => w.group_id === null)

  const handleCreateWallet = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user?.id) return
    const initial = parseFloat(newInitialAmount) || 0
    const budget = parseFloat(newBudgetLimit) || null
    if (initial < 0) {
      showToast('Initial amount cannot be negative', 'error')
      return
    }
    setCreating(true)
    try {
      await createWallet({
        userId: user.id,
        groupId: newGroupId || null,
        name: newName,
        initialAmount: initial,
        budgetLimit: budget,
      })
      qc.invalidateQueries({ queryKey: ['wallets', user.id] })
      qc.invalidateQueries({ queryKey: ['wallet-transactions', user.id] })
      setShowCreateModal(false)
      setNewName('Trip Wallet')
      setNewGroupId('')
      setNewInitialAmount('5000')
      setNewBudgetLimit('5000')
      showToast('Wallet created successfully!')
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Failed to create wallet', 'error')
    } finally {
      setCreating(false)
    }
  }

  const handleTopUp = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!topUpTarget || !user?.id) return
    const amt = parseFloat(topUpAmount)
    if (!amt || amt <= 0) {
      showToast('Enter a valid amount greater than 0', 'error')
      return
    }
    setToppingUp(true)
    try {
      await topUpWallet({
        walletId: topUpTarget.id,
        amount: amt,
        description: topUpDesc,
      })
      qc.invalidateQueries({ queryKey: ['wallets', user.id] })
      qc.invalidateQueries({ queryKey: ['wallet-transactions', user.id] })
      setTopUpTarget(null)
      setTopUpAmount('1000')
      setTopUpDesc('Trip budget top-up')
      showToast(`Added ${formatCurrency(amt)} to ${topUpTarget.name}`)
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Top-up failed', 'error')
    } finally {
      setToppingUp(false)
    }
  }

  return (
    <div className="detail-layout">
      {toast && (
        <div
          className="toast animate-fade-in"
          style={{
            background: toast.type === 'success' ? 'var(--color-success)' : 'var(--color-error)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          {toast.type === 'success' ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
          <span>{toast.msg}</span>
        </div>
      )}

      {/* Header */}
      <div className="page-header">
        <div className="page-header-inner">
          <div>
            <p className="caption" style={{ marginBottom: 2 }}>Personal & Trip Budgets</p>
            <h1 className="display-lg" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <WalletIcon size={24} />
              Trip Wallet
            </h1>
          </div>
          {!schemaMissing && (
            <div className="page-header-actions">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  const firstAvailableGroup = groups.find((g) => !usedGroupIds.has(g.id))
                  if (firstAvailableGroup) {
                    setNewGroupId(firstAvailableGroup.id)
                    setNewName(`${firstAvailableGroup.name} Wallet`)
                  } else {
                    setNewGroupId('')
                    setNewName(hasGeneralWallet ? 'Trip Wallet' : 'Personal Wallet')
                  }
                  setShowCreateModal(true)
                }}
              >
                <Plus size={15} /> New Trip Wallet
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="page-body" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {schemaMissing && (
          <div
            className="card"
            style={{
              padding: 20,
              borderColor: 'var(--color-warning)',
              background: 'var(--color-canvas-soft)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
              <AlertTriangle size={20} style={{ color: 'var(--color-warning)', flexShrink: 0, marginTop: 2 }} />
              <div>
                <h2 className="title-sm" style={{ marginBottom: 4 }}>Wallet database setup required</h2>
                <p className="body-sm text-muted" style={{ lineHeight: 1.6 }}>
                  Run the SQL migration in <code>supabase/wallet_migration.sql</code> in your Supabase SQL Editor to enable Trip Wallets, atomic expense deductions, and Wallet/UPI settlement credits.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Summary KPIs */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 14 }}>
          <div className="card" style={{ padding: '18px 20px' }}>
            <p className="caption" style={{ marginBottom: 6 }}>Total Wallet Balance</p>
            <p className="mono" style={{ fontSize: 24, fontWeight: 700, color: 'var(--color-ink)' }}>
              {formatCurrency(totalBalance)}
            </p>
            <p className="caption" style={{ marginTop: 4 }}>{wallets.length} active wallet{wallets.length === 1 ? '' : 's'}</p>
          </div>

          <div className="card" style={{ padding: '18px 20px' }}>
            <p className="caption" style={{ marginBottom: 6 }}>Configured Trip Budgets</p>
            <p className="mono" style={{ fontSize: 24, fontWeight: 700, color: 'var(--color-ink)' }}>
              {totalBudget > 0 ? formatCurrency(totalBudget) : '—'}
            </p>
            <p className="caption" style={{ marginTop: 4 }}>Across trip & personal wallets</p>
          </div>

          <div className="card" style={{ padding: '18px 20px' }}>
            <p className="caption" style={{ marginBottom: 6 }}>Spent from Wallets</p>
            <p className="mono" style={{ fontSize: 24, fontWeight: 700, color: 'var(--color-ink)' }}>
              {formatCurrency(totalSpent)}
            </p>
            <p className="caption" style={{ marginTop: 4 }}>Recent ledger outflows</p>
          </div>
        </div>

        {/* Wallets List */}
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <h2 className="title-md">Your Wallets</h2>
            {selectedWalletId !== 'all' && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSelectedWalletId('all')}
              >
                Show all transactions
              </button>
            )}
          </div>

          {walletsLoading ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14 }}>
              {[1, 2].map((i) => (
                <div key={i} className="card" style={{ padding: 20 }}>
                  <div className="skeleton" style={{ height: 18, width: '50%', marginBottom: 12 }} />
                  <div className="skeleton" style={{ height: 28, width: '40%' }} />
                </div>
              ))}
            </div>
          ) : wallets.length === 0 ? (
            <div className="card" style={{ padding: '32px 24px', textAlign: 'center' }}>
              <WalletIcon size={32} style={{ margin: '0 auto 10px', color: 'var(--color-muted)' }} />
              <p className="title-sm" style={{ marginBottom: 6 }}>No trip wallets yet</p>
              <p className="body-sm text-muted" style={{ marginBottom: 18, maxWidth: 420, marginInline: 'auto' }}>
                Add money to a Trip Wallet before your trip to track your budget, pay expenses directly from it, and choose whether repayments go back to your wallet or your UPI ID.
              </p>
              {!schemaMissing && (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowCreateModal(true)}>
                  <Plus size={14} /> Create your first wallet
                </button>
              )}
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))', gap: 14 }}>
              {wallets.map((w) => {
                const isSelected = selectedWalletId === w.id
                const budget = Number(w.budget_limit || 0)
                const balance = Number(w.balance || 0)
                const pct = budget > 0 ? Math.min(100, Math.round((balance / budget) * 100)) : null
                const lowBudget = pct !== null && pct <= 20

                return (
                  <div
                    key={w.id}
                    className="card"
                    onClick={() => setSelectedWalletId(isSelected ? 'all' : w.id)}
                    style={{
                      padding: '18px 20px',
                      cursor: 'pointer',
                      borderColor: isSelected ? 'var(--color-ink)' : undefined,
                      transition: 'border-color 0.15s ease',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
                      <div style={{ minWidth: 0 }}>
                        <p className="title-sm truncate">{w.name}</p>
                        {w.groups ? (
                          <Link
                            to={`/groups/${w.groups.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="caption"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--color-muted)', marginTop: 2 }}
                          >
                            <Plane size={11} /> {w.groups.name}
                          </Link>
                        ) : (
                          <p className="caption" style={{ marginTop: 2 }}>Personal Wallet</p>
                        )}
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={(e) => {
                          e.stopPropagation()
                          setTopUpTarget(w)
                        }}
                      >
                        <Plus size={13} /> Add Money
                      </button>
                    </div>

                    <p className="mono" style={{ fontSize: 22, fontWeight: 700, color: 'var(--color-ink)', marginBottom: 8 }}>
                      {formatCurrency(balance)}
                    </p>

                    {budget > 0 && pct !== null && (
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--color-muted)', marginBottom: 4 }}>
                          <span>Remaining of {formatCurrency(budget)} budget</span>
                          <span style={{ color: lowBudget ? 'var(--color-error)' : 'var(--color-ink)', fontWeight: 600 }}>
                            {pct}%
                          </span>
                        </div>
                        <div style={{ height: 6, borderRadius: 999, background: 'var(--color-canvas-soft-2)', overflow: 'hidden' }}>
                          <div
                            style={{
                              width: `${pct}%`,
                              height: '100%',
                              background: lowBudget ? 'var(--color-error)' : 'var(--color-success)',
                              borderRadius: 999,
                            }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Transaction History */}
        <div className="card" style={{ padding: '20px 24px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
            <h2 className="title-md">
              {selectedWalletId === 'all'
                ? 'Wallet Ledger'
                : `${wallets.find((w) => w.id === selectedWalletId)?.name || 'Wallet'} Ledger`}
            </h2>
            <span className="caption">{transactions.length} entries</span>
          </div>

          {txLoading ? (
            <div className="skeleton" style={{ height: 80 }} />
          ) : transactions.length === 0 ? (
            <p className="body-sm text-muted" style={{ padding: '16px 0' }}>
              No wallet transactions yet. Top up a wallet or pay an expense using your wallet to see entries here.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {transactions.map((tx) => {
                const meta = txMeta(tx.type)
                const Icon = meta.icon
                return (
                  <div
                    key={tx.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      padding: '10px 0',
                      borderBottom: '1px solid var(--color-hairline-soft)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                      <div
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: '50%',
                          background: meta.bg,
                          color: meta.color,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <Icon size={16} />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-ink)' }} className="truncate">
                          {tx.description || meta.label}
                        </p>
                        <p className="caption">
                          {meta.label}
                          {tx.wallets?.name ? ` • ${tx.wallets.name}` : ''}
                          {' • '}
                          {new Date(tx.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                        </p>
                      </div>
                    </div>

                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <p className="mono" style={{ fontSize: 14, fontWeight: 700, color: meta.color }}>
                        {meta.sign}{formatCurrency(tx.amount)}
                      </p>
                      <p className="caption mono">Bal: {formatCurrency(tx.balance_after)}</p>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {/* Create Wallet Modal */}
      {showCreateModal && (
        <div className="modal-overlay" onClick={() => setShowCreateModal(false)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
              <h2 className="title-md">Create Trip / Personal Wallet</h2>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowCreateModal(false)}>
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleCreateWallet} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label className="form-label" htmlFor="wallet-group">Link to Trip / Group (optional)</label>
                <select
                  id="wallet-group"
                  className="input"
                  value={newGroupId}
                  onChange={(e) => {
                    const gid = e.target.value
                    setNewGroupId(gid)
                    const g = groups.find((x) => x.id === gid)
                    if (g) setNewName(`${g.name} Wallet`)
                    else setNewName('Personal Wallet')
                  }}
                >
                  {!hasGeneralWallet && <option value="">Personal General Wallet (All Groups)</option>}
                  {groups
                    .filter((g) => !usedGroupIds.has(g.id))
                    .map((g) => (
                      <option key={g.id} value={g.id}>{g.name}</option>
                    ))}
                </select>
              </div>

              <div>
                <label className="form-label" htmlFor="wallet-name">Wallet Name</label>
                <input
                  id="wallet-name"
                  className="input"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  required
                  placeholder="e.g. Goa Trip Budget"
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <label className="form-label" htmlFor="wallet-initial">Add Money (₹)</label>
                  <input
                    id="wallet-initial"
                    type="number"
                    min="0"
                    step="0.01"
                    className="input mono"
                    value={newInitialAmount}
                    onChange={(e) => setNewInitialAmount(e.target.value)}
                  />
                </div>
                <div>
                  <label className="form-label" htmlFor="wallet-budget">Trip Budget Goal (₹)</label>
                  <input
                    id="wallet-budget"
                    type="number"
                    min="0"
                    step="0.01"
                    className="input mono"
                    value={newBudgetLimit}
                    onChange={(e) => setNewBudgetLimit(e.target.value)}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowCreateModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={creating}>
                  {creating ? 'Creating...' : 'Create Wallet'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Top Up Modal */}
      {topUpTarget && (
        <div className="modal-overlay" onClick={() => setTopUpTarget(null)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
              <h2 className="title-md">Add Money to {topUpTarget.name}</h2>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTopUpTarget(null)}>
                <X size={16} />
              </button>
            </div>
            <p className="caption" style={{ marginBottom: 14 }}>
              Current balance: <strong className="mono">{formatCurrency(topUpTarget.balance)}</strong>
            </p>

            <form onSubmit={handleTopUp} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {PRESET_AMOUNTS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    className="btn btn-secondary btn-sm mono"
                    onClick={() => setTopUpAmount(String(amt))}
                  >
                    +₹{amt}
                  </button>
                ))}
              </div>

              <div>
                <label className="form-label" htmlFor="topup-amount">Amount (₹)</label>
                <input
                  id="topup-amount"
                  type="number"
                  min="1"
                  step="0.01"
                  className="input mono"
                  value={topUpAmount}
                  onChange={(e) => setTopUpAmount(e.target.value)}
                  required
                />
              </div>

              <div>
                <label className="form-label" htmlFor="topup-desc">Note</label>
                <input
                  id="topup-desc"
                  type="text"
                  className="input"
                  value={topUpDesc}
                  onChange={(e) => setTopUpDesc(e.target.value)}
                  placeholder="e.g. Added cash for trip"
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 6 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setTopUpTarget(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={toppingUp}>
                  {toppingUp ? 'Adding...' : 'Add Money'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
