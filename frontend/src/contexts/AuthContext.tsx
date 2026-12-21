import { useCallback, useEffect, useState } from 'react'
import { api, getStoredToken, setStoredToken, UNAUTHORIZED_EVENT } from '../services/api'
import type { User } from '../types/api'
import { AuthContext } from './useAuth'

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState<boolean>(() => Boolean(getStoredToken()))

  const refreshUser = useCallback(async () => {
    const token = getStoredToken()
    if (!token) {
      setUser(null)
      setLoading(false)
      return
    }
    try {
      const me = await api.auth.me()
      setUser(me)
    } catch {
      setStoredToken(null)
      setUser(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const token = getStoredToken()
    if (!token) return
    let active = true
    api.auth
      .me()
      .then((me) => {
        if (active) setUser(me)
      })
      .catch(() => {
        if (active) {
          setStoredToken(null)
          setUser(null)
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  // Any API call that returns 401 (expired/revoked token) signs the user out globally;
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
    setStoredToken(res.access_token)
    setUser(res.user)
  }

  const register = async (email: string, fullName: string, password: string) => {
    const res = await api.auth.register({ email, full_name: fullName, password })
    setStoredToken(res.access_token)
    setUser(res.user)
  }

  const logout = () => {
    setStoredToken(null)
    setUser(null)
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  )
}
