/**
 * The branded sign-in code email. Pure: Cognito substitutes the real code for
 * `codePlaceholder` (its `{####}` codeParameter) when it sends the message.
 *
 * Inline styles and hex colours are deliberate: email clients ignore
 * stylesheets and can't read the app's CSS variables. The colours are the light
 * theme's, from website/src/styles/tokens.css: change them together.
 *
 * The logo is the website's own icon: emails can't show an SVG. Where pictures
 * are blocked, its `alt` shows the name instead.
 */
export const SIGN_IN_CODE_SUBJECT = 'Your Filacrypt sign-in code';

export function buildSignInCodeEmail(codePlaceholder: string, websiteUrl: string): string {
  return `
    <div style="background-color:#e9ebee;padding:40px 20px;font-family:'Hanken Grotesk',Arial,sans-serif;">
      <div style="max-width:420px;margin:0 auto;background-color:#ffffff;border-radius:16px;padding:40px 32px;text-align:center;">
        <img src="${websiteUrl}/icon-192.png" width="56" height="56" alt="Filacrypt" style="display:block;margin:0 auto 24px;border:0;font-size:11px;font-weight:700;color:#1d1f22;">
        <h1 style="margin:0 0 8px;font-size:20px;color:#1d1f22;">Your sign-in code</h1>
        <p style="margin:0 0 28px;font-size:14px;color:#555a62;">Enter this code to finish signing in to Filacrypt.</p>
        <div style="display:inline-block;padding:16px 24px;background-color:#e9ebee;border-radius:12px;font-size:28px;font-weight:700;letter-spacing:6px;color:#a5501a;">${codePlaceholder}</div>
        <p style="margin:28px 0 0;font-size:12px;color:#555a62;">This code expires shortly. If you didn't request this, you can safely ignore this email.</p>
      </div>
    </div>
  `.trim();
}
