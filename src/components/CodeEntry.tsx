import React, { useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';

interface CodeEntryProps {
  onSubmit: (code: string) => void;
  disabled?: boolean;
  initialCode?: string;
}

const CODE_LENGTH = 5;

export const CodeEntry: React.FC<CodeEntryProps> = ({
  onSubmit,
  disabled = false,
  initialCode = '',
}) => {
  const [digits, setDigits] = useState<string[]>(() => {
    const clean = initialCode.replace(/\D/g, '').slice(0, CODE_LENGTH);
    return Array.from({ length: CODE_LENGTH }, (_, i) => clean[i] || '');
  });

  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  const handleChange = (index: number, value: string) => {
    const clean = value.replace(/\D/g, '');
    if (!clean) {
      const next = [...digits];
      next[index] = '';
      setDigits(next);
      return;
    }

    if (clean.length > 1) {
      // Handle paste or autofill
      const next = Array.from({ length: CODE_LENGTH }, (_, i) => clean[i] || '');
      setDigits(next);
      const focusIdx = Math.min(clean.length, CODE_LENGTH - 1);
      inputRefs.current[focusIdx]?.focus();
      if (clean.length >= CODE_LENGTH) {
        onSubmit(next.join(''));
      }
      return;
    }

    const next = [...digits];
    next[index] = clean;
    setDigits(next);

    if (index < CODE_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    } else if (next.every((d) => d !== '')) {
      onSubmit(next.join(''));
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'Enter') {
      const joined = digits.join('');
      if (joined.length === CODE_LENGTH) {
        onSubmit(joined);
      }
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, CODE_LENGTH);
    if (!pasted) return;
    const next = Array.from({ length: CODE_LENGTH }, (_, i) => pasted[i] || '');
    setDigits(next);
    if (pasted.length === CODE_LENGTH) {
      onSubmit(next.join(''));
    } else {
      inputRefs.current[Math.min(pasted.length, CODE_LENGTH - 1)]?.focus();
    }
  };

  const fullCode = digits.join('');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18, width: '100%' }}>
      <div className="otp-row">
        {digits.map((digit, i) => (
          <input
            key={i}
            ref={(el) => {
              inputRefs.current[i] = el;
            }}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={CODE_LENGTH}
            value={digit}
            disabled={disabled}
            onChange={(e) => handleChange(i, e.target.value)}
            onKeyDown={(e) => handleKeyDown(i, e)}
            onPaste={handlePaste}
            aria-label={`Code digit ${i + 1}`}
            className="otp-box"
          />
        ))}
      </div>

      <button
        type="button"
        className="btn-primary"
        disabled={disabled || fullCode.length < CODE_LENGTH}
        onClick={() => onSubmit(fullCode)}
      >
        <span>Connect</span>
        <ArrowRight size={18} />
      </button>
    </div>
  );
};
