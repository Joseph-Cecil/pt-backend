/**
 * Password reset email.
 *
 * Kept separate from the order templates: those are transactional updates about
 * something the recipient already did, while this one is a security action that
 * may well have been triggered by someone else. It says who to contact if the
 * request was not theirs, and it never echoes the account's other details.
 */

export interface PasswordResetEmailData {
  resetUrl: string;
  name?: string;
  expiresInMinutes: number;
}

export const buildPasswordResetEmail = (data: PasswordResetEmailData) => {
  const subject = "Reset your AGO Deliver password";
  const greeting = data.name ? `Hi ${data.name},` : "Hi,";

  const html = `
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>${subject}</title>
      </head>
      <body style="margin:0;padding:0;background-color:#f3f4f2;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f3f4f2;padding:24px 0;">
          <tr><td align="center">
            <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border-radius:10px;overflow:hidden;max-width:600px;">

              <tr>
                <td style="background-color:#0e6b58;padding:28px 36px;">
                  <h1 style="margin:0;color:#ffffff;font-size:22px;font-weight:700;">Reset your password</h1>
                </td>
              </tr>

              <tr>
                <td style="padding:32px 36px;">
                  <p style="margin:0 0 20px 0;color:#3f4a41;font-size:15px;line-height:1.6;">
                    ${greeting} we received a request to reset the password on your AGO Deliver account.
                  </p>

                  <p style="margin:0 0 28px 0;">
                    <a href="${data.resetUrl}"
                       style="display:inline-block;background-color:#0e6b58;color:#ffffff;text-decoration:none;padding:13px 26px;border-radius:6px;font-size:15px;font-weight:600;">
                      Choose a new password
                    </a>
                  </p>

                  <p style="margin:0 0 8px 0;color:#5c665d;font-size:14px;line-height:1.6;">
                    This link works once and expires in ${data.expiresInMinutes} minutes.
                  </p>
                  <p style="margin:0 0 20px 0;color:#5c665d;font-size:14px;line-height:1.6;">
                    <strong style="color:#1a1f1c;">Didn't ask for this?</strong> You can ignore this email —
                    your password stays as it is. If you keep getting these, contact us at
                    <a href="mailto:support@agodeliver.com" style="color:#0e6b58;">support@agodeliver.com</a>.
                  </p>

                  <p style="margin:24px 0 0 0;color:#8a9389;font-size:12px;line-height:1.6;word-break:break-all;">
                    If the button does not work, paste this into your browser:<br>${data.resetUrl}
                  </p>
                </td>
              </tr>

              <tr>
                <td style="padding:20px 36px;background-color:#f3f4f2;color:#8a9389;font-size:12px;">
                  AGO Deliver &middot; This is an automated message.
                </td>
              </tr>

            </table>
          </td></tr>
        </table>
      </body>
    </html>
  `;

  const text = [
    "RESET YOUR PASSWORD",
    "",
    `${greeting} we received a request to reset the password on your AGO Deliver account.`,
    "",
    "Open this link to choose a new password:",
    data.resetUrl,
    "",
    `The link works once and expires in ${data.expiresInMinutes} minutes.`,
    "",
    "Didn't ask for this? Ignore this email — your password stays as it is.",
    "Questions: support@agodeliver.com",
  ].join("\n");

  return { subject, html, text };
};
