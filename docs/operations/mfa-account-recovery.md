# SchoolMS two-factor account recovery

An account with two-factor authentication enabled can recover access using the account's verified email address and current password.

1. On sign-in, choose **Lost access to your authenticator?**.
2. Request a recovery link using the account email. The response is the same whether or not the account exists or has MFA enabled.
3. Open the email link within 15 minutes and enter the current account password.
4. The recovery link is consumed once, two-factor authentication is disabled, and existing sessions are revoked.
5. Sign in with the password and set up two-factor authentication again.

The token is kept in the URL fragment, stored only as a digest, and cleared from the browser address bar when the recovery page opens. The request and completion routes have rate limits. Do not forward or share the recovery email. If the email account is unavailable, an administrator must follow the school's identity-verification process before arranging recovery.
