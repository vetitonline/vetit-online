# Vetit Online Test cross-device email Auth

Use only Supabase project `apfyfmokcynqiaxqvvxx`. Keep the existing Auth credentials and administrator account. Confirm a stable HTTPS Vetit Test deployment of the development branch before changing Auth settings. Verify that the deployment loads on a phone off the laptop network and connects to Vetit Online Test. An authenticated Vercel dashboard link or Expo Metro tunnel is insufficient as an email return URL.

## Dashboard configuration

1. In Test **Authentication → URL Configuration**, set **Site URL** to the verified HTTPS Test origin. Allow the exact HTTPS callback URL used by staff email requests, including `/auth/callback?next=%2Fadmin%2Flogin` if the pilot requests that URL, and `/auth/confirm` for password recovery. Keep any other Test redirect entries that are still needed. Exclude live domains from this Test flow.
2. Under **Authentication → Emails → Templates**, use links to the new confirmation screen. For example, in Magic Link and Confirm signup use `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&amp;type=email`. Staff can add `&amp;next=%2Fadmin%2Flogin` when using a staff-specific template. Also include `{{ .Token }}` in the template if testers need to enter a code instead of tapping a link.
3. For Invite user use the same link with `type=invite`. For Reset password use `type=recovery`. The confirmation page requires an explicit POST so opening a link in an email scanner does not consume it. A recovery form asks for a new password and redirects only after a confirmed update.
4. Check the email OTP expiry under **Authentication → Sign In / Providers → Email**. Use a suitable short duration such as one hour. A link can be invalidated before that time by a previous redemption. A fresh message after configuration is required.

For native Test, enter the email OTP in the app when its secure Auth configuration is enabled. The current Expo entry point still requires a configured secure native session owner before that feature is available in a device build. A web confirmation in Safari or Chrome establishes a browser session, separate from the native session. The HTTPS login page can navigate to the app's Account tab via `vetit://account` on an installed development build. The app ignores account links carrying tokens or query parameters and requires an HTTPS Test origin before opening web account pages. Android and iOS need their own signed-in acceptance runs. Keep all links and codes private.

## Acceptance

Send exactly one fresh email to the existing dedicated Test administrator after the HTTPS callback is reachable and the dashboard settings are verified. Open it on iPhone, confirm on the Test page, and verify `/admin/login` leads to the admin workspace. Confirm the protected admin view and reviewer role separation before provisioning the remaining four identities. Exercise fresh invite and recovery messages against dedicated Test users. Record the endpoint, template type and outcome without recording links, codes or passwords.

References: [Supabase redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls), [email templates and prefetching](https://supabase.com/docs/guides/auth/auth-email-templates), [password recovery](https://supabase.com/docs/guides/auth/passwords).
