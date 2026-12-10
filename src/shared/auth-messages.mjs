// @ts-check
// Plain-language messages for the Supabase Auth errors people can fix themselves. The account page shows these
// in place of the generic "Something went wrong" line. Only the error's code is read, never its message, so
// nothing Supabase writes is shown as it is.

/** Supabase Auth error codes, and what the account page says for each. */
export const AUTH_MESSAGES = Object.freeze({
  invalid_credentials: 'Wrong email or password. Check them and try again, or use Forgot password.',
  user_already_exists: 'That email already has an account. Sign in, or use Forgot password.',
  email_exists: 'That email already has an account. Sign in, or use Forgot password.',
  email_address_invalid: 'That email address doesn\'t look right. Check it and try again.',
  weak_password: 'Choose a stronger password: at least 12 characters, and not a common one.',
  same_password: 'Your new password must be different from your old one.',
  over_request_rate_limit: 'Too many tries. Wait a few minutes, then try again.',
  over_email_send_rate_limit: 'Too many emails sent. Wait a few minutes, then try again.',
  captcha_failed: 'The bot check didn\'t go through. Reload the page and try again.',
  signup_disabled: 'New accounts are closed right now. Check back soon.',
  user_banned: 'This account can\'t sign in right now.',
});

/**
 * The plain-language message for a Supabase Auth error, or null when the error has no code listed here.
 * Supabase uses HTTP 429 for rate limits, so a 429 with an unknown code still gets the rate-limit line.
 * @param {unknown} error
 * @returns {string | null}
 */
export function authErrorMessage(error) {
  if (typeof error !== 'object' || error === null) return null;
  const { code, status } = /** @type {{ code?: unknown, status?: unknown }} */ (error);
  if (typeof code === 'string' && Object.hasOwn(AUTH_MESSAGES, code)) {
    return AUTH_MESSAGES[/** @type {keyof typeof AUTH_MESSAGES} */ (code)];
  }
  if (status === 429) return AUTH_MESSAGES.over_request_rate_limit;
  return null;
}
