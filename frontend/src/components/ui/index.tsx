import React from 'react'
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'
import { cn } from '../../utils/format'

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline'
  size?: 'sm' | 'md' | 'lg'
}

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  children,
  ...props
}: ButtonProps) {
  const variants = {
    primary:
      'bg-[#161514] text-white hover:bg-[#2C2A28] focus-visible:ring-[#161514] dark:bg-[#F5F2EE] dark:text-[#161514] dark:hover:bg-[#E4DFD8] disabled:opacity-50',
    secondary:
      'bg-[#F5EFEA] text-[#161514] hover:bg-[#EAE1DA] dark:bg-[#272420] dark:text-[#F5F2EE] dark:hover:bg-[#332F2A] disabled:opacity-50',
    outline:
      'border border-[#E6DFD8] bg-white text-[#161514] hover:bg-[#F5EFEA]/70 dark:border-[#332F2A] dark:bg-[#1C1A17] dark:text-[#F5F2EE] dark:hover:bg-[#272420] disabled:opacity-50',
    ghost:
      'text-[#6E6A66] hover:bg-[#F5EFEA] hover:text-[#161514] dark:text-[#A39D96] dark:hover:bg-[#272420] dark:hover:text-[#F5F2EE] disabled:opacity-50',
    danger:
      'bg-[#D94854] text-white hover:bg-[#BF3742] focus-visible:ring-[#D94854] disabled:opacity-50',
  }
  const sizes = {
    sm: 'h-8 px-3.5 text-xs rounded-full gap-1.5',
    md: 'h-9 px-4 text-sm rounded-full gap-2',
    lg: 'h-11 px-6 text-sm rounded-full gap-2',
  }
  return (
    <button
      className={cn(
        'inline-flex items-center justify-center font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 cursor-pointer disabled:cursor-not-allowed',
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    >
      {children}
    </button>
  )
}

export function Card({
  className,
  children,
}: {
  className?: string
  children: React.ReactNode
}) {
  return (
    <div
      className={cn(
        'rounded-3xl border border-[#ECE5DE] bg-white shadow-[0_2px_12px_rgba(22,21,20,0.03)] dark:border-[#2C2824] dark:bg-[#1C1A17]',
        className
      )}
    >
      {children}
    </div>
  )
}

export function Badge({
  variant = 'neutral',
  className,
  children,
}: {
  variant?: 'neutral' | 'indigo' | 'violet' | 'success' | 'warning' | 'danger'
  className?: string
  children: React.ReactNode
}) {
  const styles = {
    neutral: 'bg-[#F5EFEA] text-[#4C4844] dark:bg-[#2A2622] dark:text-[#D8D2CA]',
    indigo: 'bg-[#D7CEFC]/70 text-[#2E2363] dark:bg-[#382F63] dark:text-[#DFD8FF]',
    violet: 'bg-[#F7D7BA]/80 text-[#5C3412] dark:bg-[#4F3721] dark:text-[#FBE4CE]',
    success: 'bg-[#C4F1DF]/80 text-[#124B34] dark:bg-[#184635] dark:text-[#C4F1DF]',
    warning: 'bg-[#FDE8B4] text-[#5C410A] dark:bg-[#4A3814] dark:text-[#FDE8B4]',
    danger: 'bg-[#F4C9CE]/85 text-[#661D25] dark:bg-[#522329] dark:text-[#F7CDD2]',
  }
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium',
        styles[variant],
        className
      )}
    >
      {children}
    </span>
  )
}

export function Input({
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'w-full rounded-2xl border border-[#E5DDD5] bg-white px-3.5 py-2.5 text-sm text-[#161514] placeholder:text-[#9A948D] focus:border-[#161514] focus:outline-none focus:ring-2 focus:ring-[#161514]/10 dark:border-[#332F2A] dark:bg-[#121110] dark:text-[#F5F2EE] dark:placeholder:text-[#78726B] dark:focus:border-[#D7CEFC]',
        className
      )}
      {...props}
    />
  )
}

export function Textarea({
  className,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        'w-full rounded-2xl border border-[#E5DDD5] bg-white px-3.5 py-2.5 text-sm text-[#161514] placeholder:text-[#9A948D] focus:border-[#161514] focus:outline-none focus:ring-2 focus:ring-[#161514]/10 dark:border-[#332F2A] dark:bg-[#121110] dark:text-[#F5F2EE] dark:placeholder:text-[#78726B] dark:focus:border-[#D7CEFC]',
        className
      )}
      {...props}
    />
  )
}

export function Select({
  className,
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        'w-full rounded-2xl border border-[#E5DDD5] bg-white px-3.5 py-2.5 text-sm text-[#161514] focus:border-[#161514] focus:outline-none focus:ring-2 focus:ring-[#161514]/10 dark:border-[#332F2A] dark:bg-[#121110] dark:text-[#F5F2EE]',
        className
      )}
      {...props}
    >
      {children}
    </select>
  )
}

export function AlertBanner({
  variant = 'info',
  title,
  message,
  action,
}: {
  variant?: 'info' | 'success' | 'warning' | 'error'
  title?: string
  message: string
  action?: React.ReactNode
}) {
  const styles = {
    info: 'border-[#D7CEFC] bg-[#D7CEFC]/35 text-[#221A4A] dark:border-[#3E356B] dark:bg-[#241F3D] dark:text-[#E7E2FF]',
    success:
      'border-[#A8E6CE] bg-[#C4F1DF]/45 text-[#11422E] dark:border-[#225441] dark:bg-[#17362A] dark:text-[#C4F1DF]',
    warning:
      'border-[#F4C89E] bg-[#F7D7BA]/50 text-[#522D0D] dark:border-[#5C3D21] dark:bg-[#382617] dark:text-[#F7D7BA]',
    error:
      'border-[#EBB2B9] bg-[#F4C9CE]/50 text-[#5E1A22] dark:border-[#632930] dark:bg-[#3D1D21] dark:text-[#F7CDD2]',
  }
  const Icon = variant === 'success' ? CheckCircle2 : variant === 'info' ? Info : AlertCircle
  return (
    <div className={cn('flex items-start justify-between gap-3 rounded-2xl border p-4 text-sm', styles[variant])}>
      <div className="flex items-start gap-2.5">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          {title && <p className="font-semibold">{title}</p>}
          <p className="opacity-90">{message}</p>
        </div>
      </div>
      {action}
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode
  title: string
  description: string
  action?: React.ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-[#DED5CC] bg-[#F5EFEA]/45 px-6 py-12 text-center dark:border-[#332F2A] dark:bg-[#1C1A17]/60">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-[#161514] shadow-xs dark:bg-[#272420] dark:text-[#F5F2EE]">
        {icon}
      </div>
      <h3 className="text-sm font-semibold text-[#161514] dark:text-[#F5F2EE]">{title}</h3>
      <p className="mt-1 max-w-md text-xs text-[#6E6A66] dark:text-[#A39D96]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-3xl bg-[#EDE6DF] dark:bg-[#272420]', className)} />
}

export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: React.ReactNode
}) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#161514]/55 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-3xl border border-[#ECE5DE] bg-[#FCFBF9] p-6 shadow-xl dark:border-[#2C2824] dark:bg-[#1C1A17]">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-semibold text-[#161514] dark:text-[#F5F2EE]">{title}</h3>
          <button
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-full bg-[#F5EFEA] p-1.5 text-[#6E6A66] hover:text-[#161514] dark:bg-[#272420] dark:text-[#A39D96] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
