import { supabase } from '../supabaseClient'
import type { ReceiveDestination, Wallet, WalletTransaction } from '../types'

/**
 * Checks whether a Supabase error indicates the wallet tables/RPCs
 * have not been migrated yet in the user's database.
 */
export function isWalletSchemaMissingError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const msg = String((error as { message?: string }).message || '').toLowerCase()
  const code = String((error as { code?: string }).code || '')
  return (
    code === '42P01' ||
    code === 'PGRST202' ||
    code === '42883' ||
    msg.includes('wallets') && msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('could not find the function')
  )
}

export async function fetchUserWallets(userId: string): Promise<Wallet[]> {
  const { data, error } = await supabase
    .from('wallets')
    .select('*, groups(id, name, group_type)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })

  if (error) throw error
  return (data || []) as Wallet[]
}

export async function fetchWalletTransactions(
  userId: string,
  walletId?: string,
  limit = 50
): Promise<WalletTransaction[]> {
  let query = supabase
    .from('wallet_transactions')
    .select('*, wallets(id, name), groups(id, name)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit)

  if (walletId) {
    query = query.eq('wallet_id', walletId)
  }

  const { data, error } = await query
  if (error) throw error
  return (data || []) as WalletTransaction[]
}

export async function createWallet(params: {
  userId: string
  groupId: string | null
  name: string
  initialAmount?: number
  budgetLimit?: number | null
}): Promise<Wallet> {
  const { userId, groupId, name, initialAmount = 0, budgetLimit = null } = params

  const { data: wallet, error } = await supabase
    .from('wallets')
    .insert({
      user_id: userId,
      group_id: groupId,
      name: name.trim() || 'Trip Wallet',
      balance: 0,
      budget_limit: budgetLimit && budgetLimit > 0 ? budgetLimit : null,
      currency: 'INR',
    })
    .select('*, groups(id, name, group_type)')
    .single()

  if (error) throw error

  if (initialAmount > 0) {
    return await topUpWallet({
      walletId: wallet.id,
      amount: initialAmount,
      description: 'Initial trip budget deposit',
      budgetLimit: budgetLimit && budgetLimit > 0 ? budgetLimit : initialAmount,
    })
  }

  return wallet as Wallet
}

export async function topUpWallet(params: {
  walletId: string
  amount: number
  description?: string
  budgetLimit?: number | null
}): Promise<Wallet> {
  const { data, error } = await supabase.rpc('wallet_top_up', {
    p_wallet_id: params.walletId,
    p_amount: params.amount,
    p_description: params.description || 'Added funds to wallet',
    p_budget_limit: params.budgetLimit ?? null,
  })

  if (error) throw error
  return data as Wallet
}

export async function spendFromWalletForExpense(params: {
  walletId: string
  expenseId: string
  groupId: string
  amount: number
  description: string
}): Promise<Wallet> {
  const { data, error } = await supabase.rpc('wallet_spend_for_expense', {
    p_wallet_id: params.walletId,
    p_expense_id: params.expenseId,
    p_group_id: params.groupId,
    p_amount: params.amount,
    p_description: params.description,
  })

  if (error) throw error
  return data as Wallet
}

export async function confirmSettlementWithDestination(params: {
  settlementId: string
  receiveTo: ReceiveDestination
  walletId?: string | null
}) {
  const { data, error } = await supabase.rpc('confirm_settlement_with_destination', {
    p_settlement_id: params.settlementId,
    p_receive_to: params.receiveTo,
    p_wallet_id: params.walletId ?? null,
  })

  if (error) throw error
  return data
}

/**
 * Builds a standard UPI deep link (upi://pay) for one-tap payment on mobile.
 */
export function buildUpiDeepLink(params: {
  upiId: string
  payeeName: string
  amount: number
  note?: string
}): string {
  const query = new URLSearchParams({
    pa: params.upiId,
    pn: params.payeeName,
    am: params.amount.toFixed(2),
    cu: 'INR',
    tn: params.note || 'SplitApp Settlement',
  })
  return `upi://pay?${query.toString()}`
}
