/**
 * Password rules and strength guidance for sign-up, reset and change-password.
 *
 * The auth server is the authority: it enforces its own minimum length (6 locally, Supabase's
 * default) and any character requirements configured on the hosted project. The client asks
 * for at least PASSWORD_MIN_LENGTH so it never accepts a password the server would reject for
 * length; set the hosted project's "Minimum password length" to the same value so both match.
 */
export const PASSWORD_MIN_LENGTH = 8;
/** GoTrue rejects passwords longer than 72 bytes (bcrypt). Keep well inside that. */
export const PASSWORD_MAX_LENGTH = 72;

export type StrengthLevel = 0 | 1 | 2 | 3 | 4;

export interface PasswordStrength {
  level: StrengthLevel;
  /** "Too short" | "Weak" | "Fair" | "Good" | "Strong" */
  label: string;
  /** Plain suggestions, in order of usefulness. Empty when nothing to improve. */
  suggestions: string[];
}

// A small list of the passwords most often tried by attackers. The hosted project's
// leaked-password protection is the real check; this only catches the obvious ones early.
const COMMON = new Set([
  'password', 'password1', 'password123', '12345678', '123456789', '1234567890', 'qwerty123', 'qwertyuiop',
  'iloveyou', 'letmein1', 'welcome1', 'admin123', 'abc12345', 'football', 'baseball', 'sunshine', 'princess',
  'jesus123', 'jesuschrist', 'jesuslovesme', 'blessed1', 'godisgood', 'amen1234', 'hallelujah', 'faith123',
]);

function hasSequence(pw: string) {
  const s = pw.toLowerCase();
  for (let i = 0; i + 3 < s.length; i++) {
    const a = s.charCodeAt(i);
    if (s.charCodeAt(i + 1) === a + 1 && s.charCodeAt(i + 2) === a + 2 && s.charCodeAt(i + 3) === a + 3) return true;
  }
  return /(.)\1\1\1/.test(s);
}

/** Byte length as the auth server counts it (UTF-8). */
export function passwordByteLength(pw: string) {
  return new TextEncoder().encode(pw).length;
}

export function passwordStrength(pw: string, context: string[] = []): PasswordStrength {
  if (pw.length < PASSWORD_MIN_LENGTH) {
    return {
      level: 0,
      label: 'Too short',
      suggestions: [`Use at least ${PASSWORD_MIN_LENGTH} characters.`],
    };
  }
  const lower = pw.toLowerCase();
  const suggestions: string[] = [];
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  const personal = context
    .map((c) => c.trim().toLowerCase())
    .filter((c) => c.length >= 3)
    .some((c) => lower.includes(c));

  if (COMMON.has(lower)) {
    return { level: 1, label: 'Weak', suggestions: ['This is a very common password. Choose something only you would know.'] };
  }

  let score = 0;
  if (pw.length >= 12) score += 2;
  else if (pw.length >= 10) score += 1;
  if (classes >= 3) score += 2;
  else if (classes === 2) score += 1;
  if (pw.length >= 16) score += 1;
  if (hasSequence(pw)) score -= 1;
  if (personal) score -= 2;

  if (pw.length < 12) suggestions.push('A longer password is stronger: try a short phrase of three or four words.');
  if (classes < 3) suggestions.push('Mix upper and lower case letters, numbers or symbols.');
  if (hasSequence(pw)) suggestions.push('Avoid runs like “1234”, “abcd” or repeated characters.');
  if (personal) suggestions.push('Avoid using your name or email address.');

  const level = Math.max(1, Math.min(4, score)) as StrengthLevel;
  const label = (['Too short', 'Weak', 'Fair', 'Good', 'Strong'] as const)[level];
  return { level, label, suggestions: level === 4 ? [] : suggestions };
}
