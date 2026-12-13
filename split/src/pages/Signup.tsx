import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { supabase } from '../supabaseClient'
import { Wallet, Eye, EyeOff, Users } from 'lucide-react'

const schema = z.object({
  full_name: z.string().min(2, 'Name must be at least 2 characters').max(80, 'Name is too long'),
  email: z.string().email('Enter a valid email'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  confirm: z.string(),
}).refine((d) => d.password === d.confirm, {
  message: 'Passwords do not match',
  path: ['confirm'],
})

type FormValues = z.infer<typeof schema>

export function Signup() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const inviteToken = searchParams.get('invite')
  const [showPw, setShowPw] = useState(false)
  const [serverError, setServerError] = useState('')
  const [success, setSuccess] = useState(false)
  const [needsEmailConfirm, setNeedsEmailConfirm] = useState(false)
  const [inviteGroupName, setInviteGroupName] = useState('')

  const { register, handleSubmit, setValue, formState: { errors, isSubmitting } } = useForm<FormValues>({
    resolver: zodResolver(schema),
  })

  useEffect(() => {
    if (!inviteToken) return
    supabase
      .from('group_invites')
      .select('email, status, expires_at, groups(name)')
      .eq('token', inviteToken)
      .maybeSingle()
      .then(({ data }) => {
        if (!data || data.status !== 'pending' || new Date(data.expires_at) < new Date()) return
        if (data.email) setValue('email', data.email)
        const groupObj = data.groups as unknown as { name: string } | null
        if (groupObj?.name) setInviteGroupName(groupObj.name)
      })
  }, [inviteToken, setValue])

  const onSubmit = async (values: FormValues) => {
    setServerError('')
    const redirectPath = inviteToken ? `/invite/${inviteToken}` : '/dashboard'
    const { data, error } = await supabase.auth.signUp({
      email: values.email,
      password: values.password,
      options: {
        data: { full_name: values.full_name },
        emailRedirectTo: `${window.location.origin}${redirectPath}`,
      },
    })

    if (error) {
      setServerError(error.message)
    } else {
      setSuccess(true)
      if (data.session) {
        setTimeout(() => navigate(inviteToken ? `/invite/${inviteToken}` : '/dashboard'), 1500)
      } else {
        setNeedsEmailConfirm(true)
      }
    }
  }

  return (
    <div style={{
      minHeight: '100vh',
      background: 'var(--color-canvas)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '24px 16px',
    }}>
      <div style={{ width: '100%', maxWidth: 420 }}>
        {/* Logo */}
        <div style={{ textAlign: 'center', marginBottom: 36 }}>
          <div style={{
            width: 48, height: 48, borderRadius: 12,
            background: 'var(--color-primary)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            margin: '0 auto 16px',
          }}>
            <Wallet size={22} color="var(--color-on-primary)" />
          </div>
          <h1 className="display-lg" style={{ marginBottom: 6 }}>Create account</h1>
          <p className="body-sm text-muted">Start splitting expenses with friends</p>
        </div>

        {inviteGroupName && !success && (
          <div style={{
            display: 'flex', alignItems: 'center', gap: 10,
            padding: '12px 14px', borderRadius: 'var(--radius-md)',
            background: 'var(--color-canvas-soft)', border: '1px solid var(--color-hairline)',
            marginBottom: 16, fontSize: 13, color: 'var(--color-ink)',
          }}>
            <Users size={16} style={{ color: 'var(--color-primary)', flexShrink: 0 }} />
            <span>
              You&apos;ve been invited to join <strong>{inviteGroupName}</strong>. Register below to automatically become a member.
            </span>
          </div>
        )}

        {success ? (
          <div className="card" style={{ padding: 28, textAlign: 'center' }}>
            <div style={{ fontSize: 36, marginBottom: 12 }}>🎉</div>
            <h2 className="title-md" style={{ marginBottom: 8 }}>Account created!</h2>
            <p className="body-sm text-muted">
              {needsEmailConfirm
                ? `Check your email to confirm your account. Once confirmed, you'll automatically join ${inviteGroupName || 'your group'}.`
                : inviteGroupName
                  ? `Joining ${inviteGroupName}…`
                  : 'Redirecting…'}
            </p>
          </div>
        ) : (
          <div className="card" style={{ padding: '28px 28px' }}>
            <form onSubmit={handleSubmit(onSubmit)} noValidate>
              <div style={{ marginBottom: 18 }}>
                <label className="form-label" htmlFor="signup-name">Full name</label>
                <input
                  id="signup-name"
                  type="text"
                  className={`input ${errors.full_name ? 'input-error' : ''}`}
                  placeholder="Your full name"
                  autoComplete="name"
                  {...register('full_name')}
                />
                {errors.full_name && <p className="form-error">{errors.full_name.message}</p>}
              </div>

              <div style={{ marginBottom: 18 }}>
                <label className="form-label" htmlFor="signup-email">Email</label>
                <input
                  id="signup-email"
                  type="email"
                  className={`input ${errors.email ? 'input-error' : ''}`}
                  placeholder="you@example.com"
                  autoComplete="email"
                  {...register('email')}
                />
                {errors.email && <p className="form-error">{errors.email.message}</p>}
              </div>

              <div style={{ marginBottom: 18 }}>
                <label className="form-label" htmlFor="signup-password">Password</label>
                <div style={{ position: 'relative' }}>
                  <input
                    id="signup-password"
                    type={showPw ? 'text' : 'password'}
                    className={`input ${errors.password ? 'input-error' : ''}`}
                    placeholder="At least 8 characters"
                    autoComplete="new-password"
                    style={{ paddingRight: 44 }}
                    {...register('password')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw(!showPw)}
                    style={{
                      position: 'absolute', right: 12, top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none', border: 'none', cursor: 'pointer',
                      color: 'var(--color-muted)', display: 'flex',
                    }}
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                  >
                    {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {errors.password && <p className="form-error">{errors.password.message}</p>}
              </div>

              <div style={{ marginBottom: 24 }}>
                <label className="form-label" htmlFor="signup-confirm">Confirm password</label>
                <input
                  id="signup-confirm"
                  type="password"
                  className={`input ${errors.confirm ? 'input-error' : ''}`}
                  placeholder="Re-enter password"
                  autoComplete="new-password"
                  {...register('confirm')}
                />
                {errors.confirm && <p className="form-error">{errors.confirm.message}</p>}
              </div>

              {serverError && (
                <div style={{
                  background: 'var(--color-error-bg)', color: 'var(--color-error)',
                  padding: '10px 14px', borderRadius: 'var(--radius-md)',
                  fontSize: 14, marginBottom: 20,
                }}>
                  {serverError}
                </div>
              )}

              <button
                type="submit"
                className="btn btn-primary btn-lg"
                style={{ width: '100%' }}
                disabled={isSubmitting}
              >
                {isSubmitting ? 'Creating account…' : 'Create account'}
              </button>
            </form>
          </div>
        )}

        <p className="body-sm text-muted" style={{ textAlign: 'center', marginTop: 20 }}>
          Already have an account?{' '}
          <Link to={inviteToken ? `/login?invite=${inviteToken}` : '/login'} style={{ color: 'var(--color-ink)', fontWeight: 500, textDecoration: 'none' }}>
            Sign in
          </Link>
        </p>
      </div>
    </div>
  )
}
