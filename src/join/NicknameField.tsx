import type { KeyboardEvent, Ref } from 'react'

interface NicknameFieldProps {
  id: string
  ref: Ref<HTMLInputElement>
  value: string
  onChange: (value: string) => void
  // What is wrong with the nickname, shown under the box.
  problem: string | null
  readOnly: boolean
  enterKeyHint: 'done' | 'go'
  autoFocus?: boolean
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void
}

export function NicknameField({
  id,
  ref,
  value,
  onChange,
  problem,
  readOnly,
  enterKeyHint,
  autoFocus,
  onKeyDown,
}: NicknameFieldProps) {
  return (
    <div className="nickname">
      <label htmlFor={id}>Your nickname</label>
      <input
        ref={ref}
        id={id}
        name="nickname"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        readOnly={readOnly}
        autoComplete="nickname"
        autoCapitalize="words"
        spellCheck={false}
        enterKeyHint={enterKeyHint}
        data-autofocus={autoFocus || undefined}
        aria-invalid={problem !== null}
        aria-describedby={`${id}-problem`}
      />
      <p id={`${id}-problem`} className="form-error" role="alert">
        {problem}
      </p>
    </div>
  )
}
