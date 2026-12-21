import { useCallback, useEffect, useState } from 'react'
import { api, clearSession, UNAUTHORIZED_EVENT } from '../services/api'
import type { User } from '../types/api'
import { AuthContext } from './useAuth'

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  // Until the refresh-cookie check resolves we don't know whether the visitor is signed in.
  const [loading, setLoading] = useState<boolean>(true)

  const refreshUser = useCallback(async () => {
    try {
      setUser(await api.auth.me())
    } catch {
      clearSession()
      setUser(null)
    } finally {
      setLoading(false)
    }
  }, [])

  // Restore the session from the HttpOnly refresh cookie (single-flight, so StrictMode's double
  // effect shares one request and doesn't trip refresh-token rotation).
  useEffect(() => {
    let active = true
    api.auth
      .refresh()
      .then((res) => {
        if (active) setUser(res?.user ?? null)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  // Any request whose session can't be refreshed signs the user out globally;
  // ProtectedRoute then redirects to /login.
  useEffect(() => {
    const onUnauthorized = () => {
      setUser(null)
      setLoading(false)
    }
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
  }, [])

  const login = async (email: string, password: string) => {
    const res = await api.auth.login({ email, password })
    setUser(res.user)
  }

  const register = async (email: string, fullName: string, password: string) => {
    const res = await api.auth.register({ email, full_name: fullName, password })
    setUser(res.user)
  }

  const logout = useCallback(async () => {
    await api.auth.logout()
    setUser(null)
  }, [])

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  )
}
