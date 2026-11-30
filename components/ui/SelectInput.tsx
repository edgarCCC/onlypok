'use client'
import { useState } from 'react'
import { ChevronDown } from 'lucide-react'

interface SelectOption {
  value: string
  label: string
}

interface SelectInputProps {
  value: string
  onChange: (value: string) => void
  options: SelectOption[]
  placeholder?: string
  disabled?: boolean
  style?: React.CSSProperties
  selectStyle?: React.CSSProperties
  id?: string
  ariaLabel?: string
}

export default function SelectInput({
  value,
  onChange,
  options,
  placeholder,
  disabled = false,
  style,
  selectStyle,
  id,
  ariaLabel,
}: SelectInputProps) {
  const [focused, setFocused] = useState(false)

  return (
    <div style={{ position: 'relative', width: '100%', ...style }}>
      <select
        id={id}
        aria-label={ariaLabel}
        value={value}
        onChange={e => onChange(e.target.value)}
        disabled={disabled}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={{
          width: '100%',
          background: 'var(--surface-2)',
          border: `1px solid ${focused ? 'var(--focus)' : 'var(--border-input)'}`,
          borderRadius: 10,
          padding: '11px 40px 11px 14px',
          color: value ? 'var(--text)' : 'var(--text-3)',
          fontSize: 16, /* 16 px : iOS ne zoome pas la page au focus */
          minHeight: 44,
          outline: 'none',
          fontFamily: 'inherit',
          cursor: disabled ? 'not-allowed' : 'pointer',
          opacity: disabled ? 0.5 : 1,
          transition: 'border-color 150ms',
          WebkitAppearance: 'none',
          MozAppearance: 'none',
          appearance: 'none',
          ...selectStyle,
        }}
      >
        {placeholder && (
          <option value="" disabled hidden style={{ color: 'var(--text-3)' }}>
            {placeholder}
          </option>
        )}
        {options.map(opt => (
          <option
            key={opt.value}
            value={opt.value}
            style={{ background: 'var(--surface-2)', color: 'var(--text)' }}
          >
            {opt.label}
          </option>
        ))}
      </select>

      <ChevronDown
        size={15}
        style={{
          position: 'absolute',
          right: 12,
          top: '50%',
          transform: 'translateY(-50%)',
          color: 'var(--text-3)',
          pointerEvents: 'none',
          transition: 'color 150ms',
        }}
      />
    </div>
  )
}
