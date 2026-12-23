export type PasswordStrengthLevel = 'empty' | 'weak' | 'medium' | 'strong';

export interface PasswordRuleResult {
  id: 'length' | 'upper' | 'lower' | 'number';
  label: string;
  passed: boolean;
}

export interface PasswordEvaluation {
  rules: PasswordRuleResult[];
  score: number; // 0..4
  level: PasswordStrengthLevel;
  label: string;
  isValid: boolean;
  progress: number; // 0..1
}

export const MIN_PASSWORD_LENGTH = 10;

export function evaluatePassword(password: string): PasswordEvaluation {
  const lengthOk = password.length >= MIN_PASSWORD_LENGTH;
  const upperOk = /[A-Z]/.test(password);
  const lowerOk = /[a-z]/.test(password);
  const numberOk = /[0-9]/.test(password);

  const rules: PasswordRuleResult[] = [
    { id: 'length', label: `At least ${MIN_PASSWORD_LENGTH} characters`, passed: lengthOk },
    { id: 'upper', label: 'One uppercase letter (A–Z)', passed: upperOk },
    { id: 'lower', label: 'One lowercase letter (a–z)', passed: lowerOk },
    { id: 'number', label: 'One number (0–9)', passed: numberOk },
  ];

  const score = rules.reduce((sum, rule) => sum + (rule.passed ? 1 : 0), 0);

  let level: PasswordStrengthLevel = 'empty';
  let label = '';

  if (password.length === 0) {
    level = 'empty';
    label = '';
  } else if (score <= 2) {
    level = 'weak';
    label = 'Weak';
  } else if (score === 3) {
    level = 'medium';
    label = 'Medium';
  } else {
    level = 'strong';
    label = 'Strong';
  }

  return {
    rules,
    score,
    level,
    label,
    isValid: score === 4,
    progress: password.length === 0 ? 0 : score / 4,
  };
}

export function doPasswordsMatch(password: string, confirmPassword: string): boolean | null {
  if (!confirmPassword) return null;
  return password === confirmPassword;
}

export function isValidEmailFormat(email: string): boolean {
  const trimmed = email.trim();
  return trimmed.length >= 5 && trimmed.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}
