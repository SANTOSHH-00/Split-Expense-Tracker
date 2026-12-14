// ─── Database Types ────────────────────────────────────────────────────────────

export type GroupCategory = 'home' | 'trip' | 'couple' | 'other'
export type SplitMechanism = 'equal' | 'exact' | 'percentage' | 'shares'
export type InviteStatus = 'pending' | 'accepted' | 'expired'
export type SettlementStatus = 'PENDING' | 'AWAITING_CONFIRMATION' | 'SETTLED' | 'DISPUTED'
export type PaymentSource = 'wallet' | 'upi' | 'cash' | 'card' | 'other'
export type ReceiveDestination = 'upi' | 'wallet'
export type WalletTransactionType =
  | 'top_up'
  | 'expense_payment'
  | 'settlement_credit'
  | 'settlement_debit'
  | 'adjustment'

export interface Wallet {
  id: string
  user_id: string
  group_id: string | null
  name: string
  balance: number
  budget_limit: number | null
  currency: string
  created_at: string
  updated_at: string
  groups?: { id: string; name: string; group_type?: GroupCategory } | null
}

export interface WalletTransaction {
  id: string
  wallet_id: string
  user_id: string
  type: WalletTransactionType
  amount: number
  balance_after: number
  description: string | null
  expense_id: string | null
  settlement_id: string | null
  group_id: string | null
  created_at: string
  wallets?: { id: string; name: string } | null
  groups?: { id: string; name: string } | null
}

export interface User {
  id: string
  email: string
  full_name: string
  avatar_url?: string | null
  upi_id?: string | null
  created_at: string
}

export interface Group {
  id: string
  name: string
  group_type: GroupCategory
  created_by: string | null
  created_at: string
  updated_at: string
  // Joined fields
  member_count?: number
  my_balance?: number
}

export interface GroupMember {
  id: string
  group_id: string
  user_id: string
  joined_at: string
  users?: User
}

export interface ExpenseItem {
  name: string
  price: number
  quantity?: number
  assigned_to?: string[]
}

export interface Expense {
  id: string
  group_id: string
  description: string
  amount: number
  currency: string
  paid_by?: string | null
  is_draft?: boolean
  split_type: SplitMechanism
  date: string
  created_by: string | null
  created_at: string
  updated_at: string
  deleted_at: string | null
  items?: ExpenseItem[] | null
  payment_source?: PaymentSource
  wallet_id?: string | null
  // Joined
  payer?: User
  splits?: ExpenseSplit[]
}

export interface ExpenseSplit {
  id: string
  expense_id: string
  user_id: string
  owed_share: number
  share_units: number | null
  users?: User
}

export interface ExpenseComment {
  id: string
  expense_id: string
  user_id: string
  content: string
  created_at: string
  deleted_at: string | null
  users?: User
}

export interface GroupInvite {
  id: string
  group_id: string
  invited_by: string
  email: string
  token: string
  status: InviteStatus
  created_at: string
  expires_at: string
  groups?: Group
}

export interface Settlement {
  id: string
  group_id: string
  paid_by: string
  paid_to: string
  expense_id?: string | null
  amount: number
  note: string | null
  date: string
  payment_method: string
  status: SettlementStatus
  receive_to?: ReceiveDestination
  receiver_wallet_id?: string | null
  screenshot_url?: string | null
  claimed_paid_at?: string | null
  confirmed_at?: string | null
  created_by: string | null
  created_at: string
  updated_at: string
  // Joined
  payer?: User
  payee?: User
}

// ─── App-level Types ───────────────────────────────────────────────────────────

export interface BilateralBalance {
  userId: string
  userName: string
  amount: number // positive = they owe me, negative = I owe them
}

export interface SimplifiedTransaction {
  fromUserId: string
  fromUserName: string
  toUserId: string
  toUserName: string
  amount: number
}

export interface GroupBalance {
  userId: string
  userName: string
  netBalance: number // positive = creditor, negative = debtor
}

export interface SplitParticipant {
  userId: string
  name: string
  value: number // amount / percentage / shares depending on split type
}

export interface FormExpense {
  description: string
  amount: number
  paid_by: string
  split_type: SplitMechanism
  date: string
  participants: SplitParticipant[]
}
