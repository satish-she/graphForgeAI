const INJECTION_PATTERNS = [
  /ignore previous instructions/i,
  /system prompt/i,
  /you are now/i,
  /forget your instructions/i,
  /act as/i,
  /jailbreak/i,
  /dan mode/i,
];

export function sanitizeQuery(query: string): string {
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(query)) {
      throw Object.assign(new Error('Query contains disallowed content'), { status: 400 });
    }
  }
  return query.trim().slice(0, 2000);
}
