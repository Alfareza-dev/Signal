export function getRequiredJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret) {
    throw new Error(
      'FATAL: Environment variable JWT_SECRET wajib disetel untuk keamanan produksi.'
    );
  }
  return secret;
}
