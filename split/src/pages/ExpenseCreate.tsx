import { useState, useEffect } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { supabase } from '../supabaseClient'
import { useAuth } from '../contexts/AuthContext'
import { ArrowLeft, Camera, Wallet, Sparkles, KeyRound } from 'lucide-react'
import { todayISO, formatCurrency } from '../utils/formatters'
import {
  splitEqually, splitExact, splitByPercentage, splitByShares,
  validateExactSplit, validatePercentageSplit
} from '../utils/splitting'
import { fetchUserWallets, spendFromWalletForExpense } from '../utils/wallet'
import {
  scanReceiptImage,
  getActiveOCRConfig,
  getDemoReceipt,
  saveStoredKey,
  saveStoredProvider,
  PROVIDER_META,
  type AIProvider,
  type ScannedBill,
  type ScannedBillItem,
} from '../utils/ocr'
import type { SplitMechanism, GroupMember, PaymentSource } from '../types'

const schema = z.object({
  description: z.string().min(1, 'Description is required').max(200),
  amount: z.number().positive('Amount must be positive'),
  paid_by: z.string().min(1, 'Select who paid'),
  split_type: z.enum(['equal', 'exact', 'percentage', 'shares']),
  date: z.string().min(1),
})

type FormValues = z.infer<typeof schema>

interface ParticipantSplit {
  userId: string
  name: string
  included: boolean
  value: number
}

export function ExpenseCreate() {
  const { id: routeGroupId } = useParams<{ id: string }>()
  const { user } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [searchParams] = useSearchParams()

  const [selectedGroupId, setSelectedGroupId] = useState(routeGroupId || '')
  const [groupSearchInput, setGroupSearchInput] = useState('')
  const [showGroupResults, setShowGroupResults] = useState(false)

  const [serverError, setServerError] = useState('')
  const [splitError, setSplitError] = useState('')
  const [paymentSource, setPaymentSource] = useState<PaymentSource>('other')
  const [selectedWalletId, setSelectedWalletId] = useState<string>('')

  // Bill scanner states
  const [showScanner, setShowScanner] = useState(() => searchParams.get('scan') === '1')
  const [scanLoading, setScanLoading] = useState(false)
  const [scannedBill, setScannedBill] = useState<ScannedBill | null>(null)
  const [scanError, setScanError] = useState('')
  const [scanPreviewUrl, setScanPreviewUrl] = useState<string | null>(null)
  const [scanProviderUsed, setScanProviderUsed] = useState<string>('')
  const [quickProvider, setQuickProvider] = useState<AIProvider>(() => getActiveOCRConfig().provider)
  const [quickApiKey, setQuickApiKey] = useState('')
  const [, setConfigVersion] = useState(0)
  const [itemShares, setItemShares] = useState<Record<number, string[]>>({})
  const [appliedItems, setAppliedItems] = useState<ScannedBillItem[] | null>(null)

  // Fetch user's groups for search selector
  const { data: groups = [] } = useQuery({
    queryKey: ['all-user-groups', user?.id],
    queryFn: async () => {
      if (!user?.id) return []
      const { data } = await supabase
        .from('group_members')
        .select('groups(id, name)')
        .eq('user_id', user.id)
      return (data || [])
        .map((r) => r.groups as unknown as { id: string; name: string } | null)
        .filter((g): g is { id: string; name: string } => g !== null)
    },
    enabled: !routeGroupId && !!user?.id,
  })

  // Fetch selected group members
  const { data: members = [] } = useQuery({
    queryKey: ['group-members', selectedGroupId],
    queryFn: async () => {
      if (!selectedGroupId) return []
      const { data } = await supabase
        .from('group_members')
        .select('*, users(id, email, full_name)')
        .eq('group_id', selectedGroupId)
      return (data || []) as GroupMember[]
    },
    enabled: !!selectedGroupId,
  })

  const defaultDate = searchParams.get('date') || todayISO()

  const { register, handleSubmit, watch, setValue, formState: { errors, isSubmitting } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      split_type: 'equal',
      paid_by: user?.id || '',
      date: defaultDate,
    },
  })

  const splitType = watch('split_type') as SplitMechanism
  const amount = watch('amount') || 0
  const paidBy = watch('paid_by')

  // Fetch user's wallets (gracefully returns [] if wallet migration isn't run yet)
  const { data: userWallets = [] } = useQuery({
    queryKey: ['wallets', user?.id],
    queryFn: async () => {
      if (!user?.id) return []
      try {
        return await fetchUserWallets(user.id)
      } catch {
        return []
      }
    },
    enabled: !!user?.id,
  })

  // Auto-select trip wallet for the chosen group, or fallback to first wallet
  useEffect(() => {
    if (userWallets.length === 0) {
      setSelectedWalletId('')
      return
    }
    const groupWallet = userWallets.find((w) => w.group_id === selectedGroupId)
    const generalWallet = userWallets.find((w) => w.group_id === null)
    const preferred = groupWallet || generalWallet || userWallets[0]
    if (preferred && (!selectedWalletId || !userWallets.some((w) => w.id === selectedWalletId))) {
      setSelectedWalletId(preferred.id)
    }
  }, [userWallets, selectedGroupId, selectedWalletId])

  const activeWallet = userWallets.find((w) => w.id === selectedWalletId)
  const isPayingWithWallet = paymentSource === 'wallet' && paidBy === user?.id && !!activeWallet

  // Participants state — default all members included
  const [participants, setParticipants] = useState<ParticipantSplit[]>([])

  useEffect(() => {
    if (members.length > 0) {
      setParticipants(members.map((m) => ({
        userId: m.user_id,
        name: m.users?.full_name || 'Unknown',
        included: true,
        value: 1,
      })))
      // Set paid_by default
      const hasMe = members.some((m) => m.user_id === user?.id)
      setValue('paid_by', hasMe ? (user?.id || '') : (members[0]?.user_id || ''))
    } else {
      setParticipants((prev) => prev.length > 0 ? [] : prev)
    }
  }, [members.length, user?.id, setValue])

  // Initialize groupSearchInput if routeGroupId was passed
  const { data: routeGroup } = useQuery({
    queryKey: ['route-group', routeGroupId],
    queryFn: async () => {
      if (!routeGroupId) return null
      const { data } = await supabase.from('groups').select('id, name').eq('id', routeGroupId).single()
      return data
    },
    enabled: !!routeGroupId,
  })

  useEffect(() => {
    if (routeGroup) {
      setGroupSearchInput(routeGroup.name)
    }
  }, [routeGroup])

  const handleSplitTypeChange = (type: SplitMechanism) => {
    setValue('split_type', type)
    const count = participants.filter((p) => p.included).length
    setParticipants((prev) => prev.map((p) => ({
      ...p,
      value: type === 'equal' ? 1 : type === 'percentage' ? (p.included ? +(100 / Math.max(count, 1)).toFixed(2) : 0) : type === 'exact' ? 0 : 1
    })))
    setSplitError('')
  }

  const includedCount = participants.filter((p) => p.included).length
  const totalAssigned = participants.filter((p) => p.included).reduce((s, p) => s + p.value, 0)

  const validateSplit = (): boolean => {
    if (includedCount === 0) { setSplitError('Select at least one participant'); return false }
    if (splitType === 'exact' && !validateExactSplit(participants.filter(p => p.included).map(p => p.value), amount)) {
      setSplitError(`Amounts must add up to ₹${amount.toFixed(2)}. Currently ₹${totalAssigned.toFixed(2)}.`)
      return false
    }
    if (splitType === 'percentage' && !validatePercentageSplit(participants.filter(p => p.included).map(p => p.value))) {
      setSplitError(`Percentages must add up to 100%. Currently ${totalAssigned.toFixed(2)}%.`)
      return false
    }
    setSplitError('')
    return true
  }

  const onSubmit = async (values: FormValues) => {
    if (!selectedGroupId) {
      setServerError('Please select a group first')
      return
    }
    if (!validateSplit()) return
    setServerError('')

    const included = participants.filter((p) => p.included)
    let splits: { userId: string; owedShare: number; shareUnits?: number }[]

    if (values.split_type === 'equal') {
      splits = splitEqually(values.amount, included.map(p => p.userId), values.paid_by)
    } else if (values.split_type === 'exact') {
      splits = splitExact(included.map(p => ({ userId: p.userId, amount: p.value })))
    } else if (values.split_type === 'percentage') {
      splits = splitByPercentage(values.amount, included.map(p => ({ userId: p.userId, percentage: p.value })), values.paid_by)
    } else {
      splits = splitByShares(values.amount, included.map(p => ({ userId: p.userId, units: p.value })), values.paid_by)
    }

    // Validate wallet balance if paying from wallet
    if (isPayingWithWallet && activeWallet && Number(activeWallet.balance) < values.amount) {
      setServerError(
        `Insufficient balance in ${activeWallet.name} (${formatCurrency(activeWallet.balance)} available, ${formatCurrency(values.amount)} required).`
      )
      return
    }

    // Insert expense
    const { data: expense, error } = await supabase.from('expenses').insert({
      group_id: selectedGroupId,
      description: values.description,
      amount: values.amount,
      currency: 'INR',
      paid_by: values.paid_by,
      split_type: values.split_type,
      date: values.date,
      created_by: user?.id,
      items: appliedItems,
      ...(isPayingWithWallet && activeWallet ? { payment_source: 'wallet', wallet_id: activeWallet.id } : {}),
    }).select().single()

    if (error || !expense) { setServerError(error?.message || 'Failed to create expense'); return }

    // Insert splits
    const { error: splitErr } = await supabase.from('expense_splits').insert(
      splits.map((s) => ({
        expense_id: expense.id,
        user_id: s.userId,
        owed_share: s.owedShare,
        share_units: s.shareUnits ?? null,
      }))
    )

    if (splitErr) { setServerError(splitErr.message); return }

    // Deduct from wallet if paid from wallet
    if (isPayingWithWallet && activeWallet) {
      try {
        await spendFromWalletForExpense({
          walletId: activeWallet.id,
          expenseId: expense.id,
          groupId: selectedGroupId,
          amount: values.amount,
          description: values.description,
        })
        qc.invalidateQueries({ queryKey: ['wallets', user?.id] })
        qc.invalidateQueries({ queryKey: ['wallet-transactions', user?.id] })
      } catch (walletErr: unknown) {
        setServerError(walletErr instanceof Error ? walletErr.message : 'Expense saved, but wallet deduction failed')
        return
      }
    }

    qc.invalidateQueries({ queryKey: ['group', selectedGroupId] })
    qc.invalidateQueries({ queryKey: ['dashboard'] })
    navigate(`/groups/${selectedGroupId}/expenses/${expense.id}`)
  }

  const updateParticipant = (userId: string, field: 'included' | 'value', val: boolean | number) => {
    setParticipants((prev) => prev.map((p) => p.userId === userId ? { ...p, [field]: val } : p))
    setSplitError('')
  }

  const initSharesForBill = (bill: ScannedBill) => {
    const initialShares: Record<number, string[]> = {}
    const allUserIds = members.map(m => m.user_id)
    bill.items.forEach((_, idx: number) => {
      initialShares[idx] = [...allUserIds]
    })
    setItemShares(initialShares)
  }

  const handleBillUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    if (scanPreviewUrl) URL.revokeObjectURL(scanPreviewUrl)
    setScanPreviewUrl(URL.createObjectURL(file))

    setScanLoading(true)
    setScanError('')
    setScannedBill(null)

    const ocrConfig = getActiveOCRConfig()
    if (!ocrConfig.apiKey) {
      // Demo fallback when no AI API key is configured
      setTimeout(() => {
        const demo = getDemoReceipt()
        setScannedBill(demo)
        setScanProviderUsed('Demo')
        initSharesForBill(demo)
        setScanLoading(false)
      }, 900)
      return
    }

    try {
      const { bill, provider } = await scanReceiptImage(file)
      setScannedBill(bill)
      setScanProviderUsed(PROVIDER_META[provider].shortName)
      initSharesForBill(bill)
    } catch (err: unknown) {
      setScanError(err instanceof Error ? err.message : 'Failed to scan bill')
    } finally {
      setScanLoading(false)
    }
  }

  const handleQuickSaveKey = () => {
    if (!quickApiKey.trim()) return
    saveStoredProvider(quickProvider)
    saveStoredKey(quickProvider, quickApiKey)
    setQuickApiKey('')
    setConfigVersion(v => v + 1)
    setScanError('')
  }

  const toggleItemShare = (itemIdx: number, userId: string) => {
    setItemShares(prev => {
      const current = prev[itemIdx] || []
      const updated = current.includes(userId)
        ? current.filter(id => id !== userId)
        : [...current, userId]
      return { ...prev, [itemIdx]: updated }
    })
  }

  const calculateSplitsFromBill = () => {
    if (!scannedBill) return {}
    const memberTotals: Record<string, number> = {}
    members.forEach(m => { memberTotals[m.user_id] = 0 })

    scannedBill.items.forEach((item, itemIdx: number) => {
      const sharers = itemShares[itemIdx] || []
      if (sharers.length > 0) {
        const shareAmount = item.total / sharers.length
        sharers.forEach((uid: string) => {
          memberTotals[uid] = (memberTotals[uid] || 0) + shareAmount
        })
      }
    })

    const subtotal = scannedBill.items.reduce((sum: number, item) => sum + item.total, 0)
    const tax = scannedBill.tax || 0
    if (tax > 0 && subtotal > 0) {
      members.forEach(m => {
        const shareRatio = memberTotals[m.user_id] / subtotal
        memberTotals[m.user_id] += tax * shareRatio
      })
    }

    // Normalization to Grand Total
    const totalCalculated = Object.values(memberTotals).reduce((sum, val) => sum + val, 0)
    if (totalCalculated > 0 && Math.abs(totalCalculated - scannedBill.grandTotal) > 0.01) {
      const scale = scannedBill.grandTotal / totalCalculated
      Object.keys(memberTotals).forEach(uid => {
        memberTotals[uid] *= scale
      })
    }

    // Distribute any rounding errors to the first active participant
    const roundedTotals: Record<string, number> = {}
    let sumRounded = 0
    const activeUids = Object.keys(memberTotals).filter(uid => memberTotals[uid] > 0)

    activeUids.forEach(uid => {
      roundedTotals[uid] = +memberTotals[uid].toFixed(2)
      sumRounded += roundedTotals[uid]
    })

    const discrepancy = +(scannedBill.grandTotal - sumRounded).toFixed(2)
    if (Math.abs(discrepancy) > 0 && activeUids.length > 0) {
      roundedTotals[activeUids[0]] = +(roundedTotals[activeUids[0]] + discrepancy).toFixed(2)
    }

    // Set zero for any other users
    members.forEach(m => {
      if (roundedTotals[m.user_id] === undefined) {
        roundedTotals[m.user_id] = 0
      }
    })

    return roundedTotals
  }

  const applyBillToExpense = () => {
    if (!scannedBill) return
    const splits = calculateSplitsFromBill()

    // Set form fields
    setValue('amount', scannedBill.grandTotal)
    setValue('description', scannedBill.merchant || 'Scanned Bill')
    setValue('split_type', 'exact')
    if (scannedBill.date) {
      setValue('date', scannedBill.date)
    }

    // Update participants state
    setParticipants(prev => prev.map(p => ({
      ...p,
      included: (splits[p.userId] || 0) > 0,
      value: +(splits[p.userId] || 0).toFixed(2)
    })))

    setAppliedItems(scannedBill.items)

    // Close modal
    setShowScanner(false)
    setScannedBill(null)
  }

  return (
    <div className="detail-layout">
      <div className="page-header">
        <div className="page-header-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button onClick={() => navigate(-1)} className="btn btn-ghost btn-sm" aria-label="Go back">
              <ArrowLeft size={16} />
            </button>
            <div>
              <p className="caption" style={{ marginBottom: 2 }}>Add expense</p>
              <h1 className="display-lg">New expense</h1>
            </div>
          </div>
        </div>
      </div>

      <div className="page-body">
        <form onSubmit={handleSubmit(onSubmit)} noValidate>
          {/* Group Search / Selection */}
          <div className="card" style={{ marginBottom: 20, overflow: 'visible' }}>
            <h2 className="title-sm" style={{ marginBottom: 16 }}>Group</h2>
            {routeGroupId ? (
              <div style={{ padding: '10px 12px', background: 'var(--color-canvas)', border: '1px solid var(--color-hairline)', borderRadius: 'var(--radius-md)', fontSize: 14, fontWeight: 500, color: 'var(--color-ink)' }}>
                {groupSearchInput || 'Loading group…'}
              </div>
            ) : (
              <div style={{ position: 'relative' }}>
                <input
                  type="text"
                  placeholder="Search groups..."
                  className="input"
                  value={groupSearchInput}
                  onChange={(e) => {
                    setGroupSearchInput(e.target.value)
                    setShowGroupResults(true)
                  }}
                  onFocus={() => setShowGroupResults(true)}
                  onBlur={() => {
                    // Slight delay to allow item click
                    setTimeout(() => setShowGroupResults(false), 200)
                  }}
                />
                {showGroupResults && (
                  <div style={{
                    position: 'absolute',
                    top: '100%',
                    left: 0,
                    right: 0,
                    background: 'var(--color-surface-card)',
                    border: '1px solid var(--color-hairline)',
                    borderRadius: 'var(--radius-md)',
                    zIndex: 100,
                    maxHeight: '200px',
                    overflowY: 'auto',
                    marginTop: '4px',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.08)'
                  }}>
                    {groups
                      .filter(g => g.name.toLowerCase().includes(groupSearchInput.toLowerCase()))
                      .map(g => (
                        <div
                          key={g.id}
                          onMouseDown={() => {
                            setSelectedGroupId(g.id)
                            setGroupSearchInput(g.name)
                            setShowGroupResults(false)
                          }}
                          style={{
                            padding: '10px 14px',
                            cursor: 'pointer',
                            fontSize: '13px',
                            color: 'var(--color-ink)',
                            borderBottom: '1px solid var(--color-hairline-soft)',
                            background: selectedGroupId === g.id ? 'var(--color-canvas)' : 'transparent',
                          }}
                        >
                          {g.name}
                        </div>
                      ))}
                    {groups.filter(g => g.name.toLowerCase().includes(groupSearchInput.toLowerCase())).length === 0 && (
                      <div style={{ padding: '10px 14px', color: 'var(--color-muted)', fontSize: '13px' }}>
                        No groups found
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {selectedGroupId ? (
            <>
              <div className="card" style={{ marginBottom: 20 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
                  <h2 className="title-sm" style={{ marginBottom: 0 }}>Details</h2>
                  <button
                    type="button"
                    onClick={() => setShowScanner(true)}
                    className="btn btn-ghost btn-sm"
                    style={{ color: 'var(--color-primary)', display: 'flex', alignItems: 'center', gap: 6, padding: '4px 8px' }}
                  >
                    <Camera size={15} /> Scan Bill
                  </button>
                </div>

                <div style={{ marginBottom: 18 }}>
                  <label className="form-label" htmlFor="expense-desc">Description</label>
                  <input id="expense-desc" type="text" className={`input ${errors.description ? 'input-error' : ''}`}
                    placeholder="e.g. Dinner at Pista House" {...register('description')} />
                  {errors.description && <p className="form-error">{errors.description.message}</p>}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 18 }}>
                  <div>
                    <label className="form-label" htmlFor="expense-amount">Amount (₹)</label>
                    <input id="expense-amount" type="number" min="0.01" step="0.01"
                      className={`input mono ${errors.amount ? 'input-error' : ''}`}
                      placeholder="0.00" {...register('amount', { valueAsNumber: true })} />
                    {errors.amount && <p className="form-error">{errors.amount.message}</p>}
                  </div>
                  <div>
                    <label className="form-label" htmlFor="expense-date">Date</label>
                    <input id="expense-date" type="date" className="input" {...register('date')} />
                  </div>
                </div>

                <div>
                  <label className="form-label" htmlFor="expense-paidby">Paid by</label>
                  <select id="expense-paidby" className="input" {...register('paid_by')}>
                    {members.map((m) => (
                      <option key={m.user_id} value={m.user_id}>{m.users?.full_name || m.users?.email}</option>
                    ))}
                  </select>
                  {errors.paid_by && <p className="form-error">{errors.paid_by.message}</p>}
                </div>

                {paidBy === user?.id && userWallets.length > 0 && (
                  <div style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--color-hairline-soft)' }}>
                    <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Wallet size={14} /> Payment Source
                    </label>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: paymentSource === 'wallet' ? 12 : 0 }}>
                      <button
                        type="button"
                        onClick={() => setPaymentSource('other')}
                        className={`btn btn-sm ${paymentSource !== 'wallet' ? 'btn-primary' : 'btn-secondary'}`}
                      >
                        Standard (UPI / Cash / Card)
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentSource('wallet')}
                        className={`btn btn-sm ${paymentSource === 'wallet' ? 'btn-primary' : 'btn-secondary'}`}
                      >
                        Pay with Trip Wallet
                      </button>
                    </div>

                    {paymentSource === 'wallet' && (
                      <div>
                        <select
                          className="input"
                          value={selectedWalletId}
                          onChange={(e) => setSelectedWalletId(e.target.value)}
                        >
                          {userWallets.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.name} ({formatCurrency(w.balance)} available)
                            </option>
                          ))}
                        </select>
                        {activeWallet && amount > Number(activeWallet.balance) && (
                          <p className="form-error" style={{ marginTop: 6 }}>
                            Exceeds wallet balance ({formatCurrency(activeWallet.balance)} available). Top up your wallet or use Standard payment.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Split type */}
              <div className="card" style={{ marginBottom: 20 }}>
                <h2 className="title-sm" style={{ marginBottom: 16 }}>Split type</h2>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginBottom: 24 }}>
                  {(['equal', 'exact', 'percentage', 'shares'] as SplitMechanism[]).map((t) => (
                    <button key={t} type="button"
                      onClick={() => handleSplitTypeChange(t)}
                      style={{
                        padding: '10px 8px', borderRadius: 'var(--radius-md)',
                        border: splitType === t ? '2px solid var(--color-primary)' : '1px solid var(--color-hairline)',
                        background: splitType === t ? 'rgba(245,78,0,0.04)' : 'var(--color-surface-card)',
                        cursor: 'pointer', textAlign: 'center', fontSize: 13, fontWeight: 500,
                        color: splitType === t ? 'var(--color-primary)' : 'var(--color-ink)',
                        transition: 'all 120ms',
                      }}>
                      {t === 'equal' ? '÷ Equal' : t === 'exact' ? '₹ Exact' : t === 'percentage' ? '% Percent' : '⊛ Shares'}
                    </button>
                  ))}
                </div>

                {/* Participants & values */}
                <div>
                  <p className="form-label" style={{ marginBottom: 12 }}>
                    Participants
                    {splitType === 'exact' && amount > 0 && (
                      <span style={{ fontWeight: 400, color: totalAssigned !== amount ? 'var(--color-error)' : 'var(--color-success)', marginLeft: 8 }}>
                        {formatCurrency(totalAssigned)} / {formatCurrency(amount)}
                      </span>
                    )}
                    {splitType === 'percentage' && (
                      <span style={{ fontWeight: 400, color: Math.abs(totalAssigned - 100) > 0.01 ? 'var(--color-error)' : 'var(--color-success)', marginLeft: 8 }}>
                        {totalAssigned.toFixed(1)}% / 100%
                      </span>
                    )}
                  </p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {participants.map((p) => (
                      <div key={p.userId} style={{
                        display: 'flex', alignItems: 'center', gap: 12,
                        padding: '10px 14px', borderRadius: 'var(--radius-md)',
                        background: p.included ? 'var(--color-canvas-soft)' : 'transparent',
                        border: '1px solid var(--color-hairline)', transition: 'background 120ms',
                      }}>
                        <input
                          type="checkbox" id={`p-${p.userId}`}
                          checked={p.included}
                          onChange={(e) => updateParticipant(p.userId, 'included', e.target.checked)}
                          style={{ width: 16, height: 16, accentColor: 'var(--color-primary)', flexShrink: 0 }}
                        />
                        <label htmlFor={`p-${p.userId}`} style={{ flex: 1, fontSize: 14, fontWeight: 500, color: 'var(--color-ink)', cursor: 'pointer' }}>
                          {p.name}{p.userId === user?.id ? ' (you)' : ''}
                        </label>

                        {splitType !== 'equal' && p.included && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                            {splitType === 'percentage' && <span style={{ fontSize: 13, color: 'var(--color-muted)' }}>%</span>}
                            {splitType === 'exact' && <span style={{ fontSize: 13, color: 'var(--color-muted)' }}>₹</span>}
                            {splitType === 'shares' && <span style={{ fontSize: 13, color: 'var(--color-muted)' }}>×</span>}
                            <input
                              type="number" min="0" step={splitType === 'shares' ? '1' : '0.01'}
                              value={p.value}
                              onChange={(e) => updateParticipant(p.userId, 'value', +e.target.value)}
                              style={{ width: 80, padding: '6px 10px', borderRadius: 6, border: '1px solid var(--color-hairline)', fontSize: 14, textAlign: 'right', fontFamily: 'var(--font-mono)' }}
                            />
                            {splitType === 'shares' && amount > 0 && includedCount > 0 ? (
                              <span style={{ fontSize: 12, color: 'var(--color-muted)', width: 60, textAlign: 'right' }}>
                                {formatCurrency((p.value / participants.filter(pp => pp.included).reduce((s, pp) => s + pp.value, 0)) * amount)}
                              </span>
                            ) : null}
                          </div>
                        )}
                        {splitType === 'equal' && p.included && amount > 0 && includedCount > 0 && (
                          <span className="caption mono">{formatCurrency(amount / includedCount)}</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {splitError && <p className="form-error" style={{ marginTop: 12 }}>{splitError}</p>}
              </div>

              {serverError && (
                <div style={{
                  background: 'var(--color-error-bg)', color: 'var(--color-error)',
                  padding: '10px 14px', borderRadius: 'var(--radius-md)', fontSize: 14, marginBottom: 20,
                }}>
                  {serverError}
                </div>
              )}

              <div style={{ display: 'flex', gap: 12 }}>
                <button type="button" onClick={() => navigate(-1)} className="btn btn-secondary">Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
                  {isSubmitting ? 'Saving…' : 'Save expense'}
                </button>
              </div>
            </>
          ) : (
            <div className="card" style={{ padding: '24px', textAlign: 'center', color: 'var(--color-muted)', fontSize: '13px' }}>
              Please search and select a group from the field above to add your expense.
            </div>
          )}
        </form>
      </div>

      {showScanner && (() => {
        const ocrConfig = getActiveOCRConfig()
        return (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 1000, padding: 16, overflowY: 'auto'
        }}>
          <div className="card" style={{
            width: '100%', maxWidth: 660, maxHeight: '90vh',
            display: 'flex', flexDirection: 'column', padding: 24,
            overflowY: 'auto', background: 'var(--color-canvas)',
            border: '1px solid var(--color-hairline)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Sparkles size={18} style={{ color: 'var(--color-primary)' }} />
                <h3 className="title-md" style={{ margin: 0 }}>AI Receipt OCR</h3>
                <span className="badge" style={{
                  fontSize: 11,
                  background: ocrConfig.apiKey ? 'var(--color-success-bg)' : 'var(--color-canvas-soft-2)',
                  color: ocrConfig.apiKey ? 'var(--color-success)' : 'var(--color-muted)',
                }}>
                  {ocrConfig.apiKey ? `${PROVIDER_META[ocrConfig.provider].shortName} Ready` : 'Demo Mode'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => { setShowScanner(false); setScannedBill(null); setScanError('') }}
                className="btn btn-ghost btn-sm"
                style={{ fontSize: 18 }}
              >
                ✕
              </button>
            </div>

            {/* Inline API Key Setup if missing */}
            {!ocrConfig.apiKey && !scannedBill && (
              <div style={{
                background: 'var(--color-canvas-soft-2)', border: '1px dashed var(--color-hairline-strong)',
                padding: '14px 16px', borderRadius: 'var(--radius-md)', marginBottom: 16,
              }}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', marginBottom: 10 }}>
                  <KeyRound size={16} style={{ color: 'var(--color-primary)', flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-ink)' }}>
                      Add an AI API Key for real receipt OCR (or upload any image for Demo Mode)
                    </p>
                    <p style={{ fontSize: 12, color: 'var(--color-muted)', marginTop: 2 }}>
                      Supports Google Gemini (free tier), Groq, or OpenAI. Saved locally in your browser.
                    </p>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <select
                    className="input"
                    value={quickProvider}
                    onChange={e => setQuickProvider(e.target.value as AIProvider)}
                    style={{ width: 150, height: 34, fontSize: 12 }}
                  >
                    <option value="gemini">Gemini (Free)</option>
                    <option value="groq">Groq (Free)</option>
                    <option value="grok">xAI Grok</option>
                    <option value="openai">OpenAI</option>
                  </select>
                  <input
                    type="password"
                    className="input mono"
                    placeholder={PROVIDER_META[quickProvider].placeholder}
                    value={quickApiKey}
                    onChange={e => setQuickApiKey(e.target.value)}
                    style={{ flex: 1, minWidth: 160, height: 34, fontSize: 12 }}
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={handleQuickSaveKey}
                    disabled={!quickApiKey.trim()}
                    style={{ height: 34 }}
                  >
                    Save Key
                  </button>
                </div>
              </div>
            )}

            {/* File Upload Box */}
            {!scannedBill && !scanLoading && (
              <div style={{
                border: '2px dashed var(--color-hairline)', borderRadius: 'var(--radius-lg)',
                padding: '40px 20px', textAlign: 'center', background: 'var(--color-surface-card)',
                cursor: 'pointer', position: 'relative'
              }}>
                <Camera size={36} style={{ color: 'var(--color-muted)', marginBottom: 12 }} />
                <p style={{ fontSize: 14, fontWeight: 500, color: 'var(--color-ink)' }}>
                  Take a photo or upload bill image
                </p>
                <p className="caption" style={{ marginTop: 4 }}>
                  Supports JPEG, PNG, WebP up to 10MB
                </p>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleBillUpload}
                  style={{
                    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
                    opacity: 0, cursor: 'pointer', width: '100%'
                  }}
                />
              </div>
            )}

            {/* Loading State */}
            {scanLoading && (
              <div style={{ padding: '40px 0', textAlign: 'center' }}>
                <div style={{
                  width: 32, height: 32, border: '3px solid var(--color-hairline)',
                  borderTopColor: 'var(--color-primary)', borderRadius: '50%',
                  animation: 'spin 1s linear infinite', margin: '0 auto 16px'
                }} />
                <p style={{ fontSize: 14, fontWeight: 500, color: 'var(--color-ink)' }}>
                  {ocrConfig.apiKey
                    ? `${PROVIDER_META[ocrConfig.provider].shortName} AI is reading your bill items…`
                    : 'Loading demo receipt table…'}
                </p>
              </div>
            )}

            {/* Scanned Items Table & Split Allocator */}
            {scannedBill && (
              <div>
                <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start', marginBottom: 16, flexWrap: 'wrap' }}>
                  {scanPreviewUrl && (
                    <img
                      src={scanPreviewUrl}
                      alt="Uploaded receipt"
                      style={{
                        width: 76, height: 96, objectFit: 'cover',
                        borderRadius: 'var(--radius-md)', border: '1px solid var(--color-hairline)',
                        flexShrink: 0,
                      }}
                    />
                  )}
                  <div style={{ flex: 1, minWidth: 200 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <p className="caption">Merchant / Shop</p>
                      {scanProviderUsed && (
                        <span className="caption" style={{ fontSize: 11 }}>Extracted via {scanProviderUsed}</span>
                      )}
                    </div>
                    <input
                      type="text"
                      className="input"
                      value={scannedBill.merchant}
                      onChange={e => setScannedBill({ ...scannedBill, merchant: e.target.value })}
                      style={{ fontSize: 16, fontWeight: 600, marginTop: 4 }}
                    />
                  </div>
                </div>

                <p className="form-label" style={{ marginBottom: 10 }}>Select who shared each item:</p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 20 }}>
                  {scannedBill.items.map((item, idx) => {
                    const sharers = itemShares[idx] || []
                    return (
                      <div key={idx} style={{
                        border: '1px solid var(--color-hairline)',
                        borderRadius: 'var(--radius-md)', padding: 14,
                        background: 'var(--color-surface-card)'
                      }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10, gap: 10 }}>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--color-ink)' }}>{item.name}</p>
                            <p className="caption">Qty: {item.quantity} × ₹{item.unitPrice}</p>
                          </div>
                          <p className="mono" style={{ fontSize: 14, fontWeight: 700, color: 'var(--color-ink)' }}>
                            ₹{item.total}
                          </p>
                        </div>

                        {/* Avatars of group members */}
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                          {members.map(m => {
                            const u = m.users
                            const isShared = sharers.includes(m.user_id)
                            return (
                              <button
                                key={m.user_id}
                                type="button"
                                onClick={() => toggleItemShare(idx, m.user_id)}
                                style={{
                                  padding: '6px 12px', borderRadius: 20,
                                  fontSize: 12, fontWeight: 600, cursor: 'pointer',
                                  border: isShared ? '1px solid var(--color-primary)' : '1px solid var(--color-hairline)',
                                  background: isShared ? 'var(--color-primary)' : 'transparent',
                                  color: isShared ? 'var(--color-on-primary)' : 'var(--color-muted)',
                                  transition: 'all 120ms'
                                }}
                              >
                                {u?.full_name || u?.email}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}
                </div>

                {/* Subtotals & Taxes */}
                <div style={{
                  borderTop: '1px solid var(--color-hairline)',
                  paddingTop: 14, display: 'flex', flexDirection: 'column', gap: 6,
                  marginBottom: 24
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: 'var(--color-muted)' }}>
                    <span>Tax / GST:</span>
                    <span className="mono">₹{scannedBill.tax || 0}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, fontWeight: 700, color: 'var(--color-ink)' }}>
                    <span>Grand Total:</span>
                    <span className="mono">₹{scannedBill.grandTotal}</span>
                  </div>
                </div>

                {/* Confirm actions */}
                <div style={{ display: 'flex', gap: 12 }}>
                  <button
                    type="button"
                    onClick={() => { setScannedBill(null); setScanError('') }}
                    className="btn btn-secondary"
                  >
                    Rescan
                  </button>
                  <button
                    type="button"
                    onClick={applyBillToExpense}
                    className="btn btn-primary"
                    style={{ flex: 1 }}
                  >
                    ✓ Apply Split to Expense
                  </button>
                </div>
              </div>
            )}

            {scanError && (
              <div style={{
                background: 'var(--color-error-bg)', color: 'var(--color-error)',
                padding: '12px 14px', borderRadius: 'var(--radius-md)', fontSize: 13,
                marginTop: 16
              }}>
                {scanError}
              </div>
            )}
          </div>
        </div>
        )
      })()}
    </div>
  )
}
