import { useState } from 'react'
import { GraduationCap, ShieldCheck } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { AlertBanner, Button, Card, Input } from '../components/ui'
import { useAuth } from '../contexts/useAuth'
import { ApiError } from '../services/api'

export function LoginPage() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      await login(email, password)
      navigate('/dashboard')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#FCFBF9] px-4 dark:bg-[#121110]">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#161514] text-white shadow-sm dark:bg-[#F5F2EE] dark:text-[#161514]">
            <GraduationCap className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[#161514] dark:text-[#F5F2EE]">
            Sign in to Padhle-Beta
          </h1>
          <p className="mt-1 text-sm text-[#6E6A66] dark:text-[#A39D96]">
            Your syllabus. Your pace. Your personal AI tutor.
          </p>
        </div>

        <Card className="bg-[#F5EFEA]/70 p-6 dark:bg-[#1C1A17]">
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {error && <AlertBanner variant="error" message={error} />}
            <div>
              <label htmlFor="login-email" className="mb-1.5 block text-xs font-medium text-[#4C4844] dark:text-[#D8D2CA]">
                Email address
              </label>
              <Input
                id="login-email"
                type="email"
                required
                placeholder="student@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="login-password" className="mb-1.5 block text-xs font-medium text-[#4C4844] dark:text-[#D8D2CA]">
                Password
              </label>
              <Input
                id="login-password"
                type="password"
                required
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <Button type="submit" className="w-full" size="lg" disabled={submitting}>
              {submitting ? 'Signing in...' : 'Sign in'}
            </Button>
          </form>

          <div className="mt-4 flex items-center justify-between border-t border-[#E5DDD5] pt-4 text-xs text-[#6E6A66] dark:border-[#2C2824] dark:text-[#A39D96]">
            <span className="flex items-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              100% local privacy
            </span>
            <Link to="/register" className="font-semibold text-[#161514] underline-offset-2 hover:underline dark:text-[#F5F2EE]">
              Create an account
            </Link>
          </div>
        </Card>
      </div>
    </div>
  )
}
