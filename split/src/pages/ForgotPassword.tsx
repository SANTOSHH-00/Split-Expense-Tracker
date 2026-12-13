import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { supabase } from '../supabaseClient'
import { Wallet, ArrowLeft, CheckCircle2 } from 'lucide-react'

const schema = z.object({
  email: z.string().email('Enter a valid email address'),
})

type FormValues = z.infer<typeof schema>

export function ForgotPassword() {
  const [serverError, setServerError] = useState('')
  const [sent, setSent] = useState(false)

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<FormValues>({
    resolver: zodResolver(schema),
  })

  const onSubmit = async (values: FormValues) => {
    setServerError('')
    const { error } = await supabase.auth.resetPasswordForEmail(values.email, {
      redirectTo: `${window.location.origin}/account`,
    })
    if (error) {
      setServerError(error.message)
    } else {
      setSent(true)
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
      <div style={{ width: '100%', maxWidth: 400 }}>
        <div style={{ textAlign: 'center', marginBottom: 36 }}>
          <div style={{
            width: 48, height: 48, borderRadius: 12,
            background: 'var(--color-primary)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            margin: '0 auto 16px',
          }}>
            <Wallet size={22} color="var(--color-on-primary)" />
          </div>
          <h1 className="display-lg" style={{ marginBottom: 6 }}>Reset password</h1>
          <p className="body-sm text-muted">We'll email you a link to reset your password</p>
        </div>

        <div className="card" style={{ padding: '28px 28px' }}>
          {sent ? (
            <div style={{ textAlign: 'center', padding: '12px 0' }}>
              <CheckCircle2 size={36} color="var(--color-success)" style={{ margin: '0 auto 12px' }} />
              <h2 className="title-sm" style={{ marginBottom: 8 }}>Check your inbox</h2>
              <p className="body-sm text-muted" style={{ marginBottom: 20 }}>
                If an account exists for that email, you will receive a password reset link shortly.
              </p>
              <Link to="/login" className="btn btn-primary" style={{ width: '100%', justifyContent: 'center' }}>
                Back to sign in
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit(onSubmit)} noValidate>
              <div style={{ marginBottom: 20 }}>
                <label className="form-label" htmlFor="reset-email">Email</label>
                <input
                  id="reset-email"
                  type="email"
                  className={`input ${errors.email ? 'input-error' : ''}`}
                  placeholder="you@example.com"
                  autoComplete="email"
                  {...register('email')}
                />
                {errors.email && <p className="form-error">{errors.email.message}</p>}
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
                {isSubmitting ? 'Sending link…' : 'Send reset link'}
              </button>
            </form>
          )}
        </div>

        <p className="body-sm text-muted" style={{ textAlign: 'center', marginTop: 20 }}>
          <Link to="/login" style={{ color: 'var(--color-ink)', fontWeight: 500, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <ArrowLeft size={14} /> Back to sign in
          </Link>
        </p>
      </div>
    </div>
  )
}
