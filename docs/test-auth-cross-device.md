# Vetit Online Test cross-device email Auth

Use only Supabase project `apfyfmokcynqiaxqvvxx`. Keep the existing Auth credentials and administrator account. Confirm a stable HTTPS Vetit Test deployment of the development branch before changing Auth settings. Verify that the deployment loads on a phone off the laptop network and connects to Vetit Online Test. An authenticated Vercel dashboard link or Expo Metro tunnel is insufficient as an email return URL.

## Dashboard configuration

### Test email delivery

In project `apfyfmokcynqiaxqvvxx`, open **Authentication → Emails → SMTP Settings**. Enable custom SMTP with host `smtp.resend.com`, port `465`, username `resend`, sender `no-reply@mail.vetit.online`, and sender name `Vetit Online Test`. Enter the domain-restricted Resend sending key directly into the dashboard password field. Keep the key out of the repository, terminal and app environment. Verify that click tracking is disabled for Auth mail so links reach the confirmation route directly.

After saving SMTP and the configuration below, request a single pilot email for the existing Test administrator. Check the Resend delivery event and the recipient inbox separately. Use the private Vercel Preview access flow in the same browser before opening the confirmation email. Record the send, delivery and dashboard sign-in outcomes separately. [Resend SMTP settings](https://resend.com/changelog/smtp-service) · [Supabase custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp)

### Redirects and templates

1. In Test **Authentication → URL Configuration**, set **Site URL** to the verified HTTPS Test origin. Allow the exact HTTPS callback URL used by staff email requests, including `/auth/callback?next=%2Fadmin%2Flogin` if the pilot requests that URL, and `/auth/confirm` for password recovery. Keep any other Test redirect entries that are still needed. Exclude live domains from this Test flow.
2. Under **Authentication → Emails → Templates**, use links to the new confirmation screen. For example, in Magic Link and Confirm signup use `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&amp;type=email`. Staff can add `&amp;next=%2Fadmin%2Flogin` when using a staff-specific template. For native Test sign-in, **both Magic link or OTP and Confirm sign up must include** `{{ .Token }}` as a plainly labelled, typed verification code. Confirmed accounts receive Magic link or OTP; unconfirmed accounts receive Confirm sign up. Keep the existing verified Test confirmation link for web use. Do not disable email confirmation or change account confirmation flags.
3. For Invite user use the same link with `type=invite`. For Reset password use `type=recovery`. The confirmation page requires an explicit POST so opening a link in an email scanner does not consume it. A recovery form asks for a new password and redirects only after a confirmed update.
4. Check the email OTP expiry under **Authentication → Sign In / Providers → Email**. Use a suitable short duration such as one hour. A link can be invalidated before that time by a previous redemption. A fresh message after configuration is required.

For native Test, set `EXPO_PUBLIC_VETIT_TEST_NATIVE_AUTH=true`, the exact `EXPO_PUBLIC_VETIT_TEST_SUPABASE_URL`, and its publishable key using the mobile environment example. Both mobile API options must point to the same device-reachable HTTPS Test origin. The API must accept the app's Test bearer session without an interactive Vercel sign-in before live native testing can pass. Keep Preview protection enabled and keep bypass secrets out of the build. On iOS and Android, open **Account**, choose **Send email code**, enter the code, then verify session restoration after relaunch and sign-out on that device. Safari or Chrome confirmation establishes a separate browser session. The HTTPS login page can navigate to the app's Account tab via `vetit://account` on an installed development build. The app ignores account links carrying tokens or query parameters. Keep links and codes private.

Use a separate HTTPS service for native Test traffic. Run the feature branch with `VETIT_NATIVE_TEST_API_ONLY=true`, `PUBLIC_SUPABASE_URL=https://apfyfmokcynqiaxqvvxx.supabase.co`, and the Test `PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Keep this flag off the existing website deployments. API-only mode admits the catalogue and service discovery reads and requires a bearer token on the allowlisted account operations. Existing Auth verification, role checks and RLS apply after that boundary. Confirm `/admin` and `/api/auth/otp` return 404, `/api/moderation-session` without a bearer returns 401, and catalogue discovery returns Test data before enabling native Auth. Set `EXPO_PUBLIC_VETIT_TEST_WEB_ORIGIN` to the protected website Preview for explicit browser handoffs. The app sends no Vercel automation secret.

## Acceptance

### Catalogue fixtures for device acceptance

Prepare the following drafts through the dedicated Test seller account. Look up categories in the live Test taxonomy and use seller-owned sample photographs with the stated subject as alt text. Use the existing seller image upload, submission, reviewer screening and publication steps. Record each listing slug and review outcome before using it in buyer acceptance. These are proposed fixtures and have not been published.

| Browse group | Draft product | Published category | Price and stock | Photo subject |
| --- | --- | --- | --- | --- |
| Dogs | Stainless steel slow-feed bowl | Feeding Accessories | ₹649, 12 units | Steel bowl on a white background |
| Cats | High-sided litter tray | Litter and Trays | ₹849, 8 units | Tray front and side views |
| Fish | Aquarium sponge filter | Filtration and Aeration | ₹399, 15 units | Filter body and airline inlet |
| Livestock | Wall-mounted calf feeder bucket | Handling, Hygiene and Animal Care | ₹1,290, 6 units | Bucket and mounting bracket |
| Other Pets | Untreated willow enrichment tunnel for rabbits | Small Animal Care and Enrichment | ₹499, 10 units | Willow tunnel with a scale reference |

Verify each listing in its browse group and category and open its detail page on web, iOS and Android. Check that the uploaded image loads and the displayed price agrees with the cart quote. Exercise one out-of-stock variant and use a separately reviewed, published Test service for appointment verification. Use sandbox checkout only.

Resume checkpoint: the owner confirmed saving Resend SMTP for `mail.vetit.online`. Hosted SMTP settings and delivery have not been independently verified. The last observed redirect allowlist was empty, and an external check could not reach the Preview confirmation route. Verify the current allowlist, templates, expiry and Preview access before requesting the next administrator email.

The owner subsequently reported completing the redirect configuration. A token-free GET to either Preview Auth route returned `302 text/plain` to Vercel SSO. Following the confirmation route with an iPhone Safari user agent and a synthetic value reached a `307` to Vercel login, then `200 text/html` with `Content-Disposition: inline`. This trace confirms the unauthenticated Preview gate and does not reproduce the Gmail `document.txt` download. Before sending another real email, open the private Preview share link in Safari, then open `/auth/confirm` on the same origin in the same Safari session. The application should display an invalid-link message. If there is a download or an SSO redirect, capture only status and content headers from the token-free request. Never capture a real confirmation link or an unredacted redirect location.

Local HTTP verification at `406213a`: token-free `/auth/confirm` returned `400 text/html` with the invalid-link view. A synthetic confirmation GET returned `200 text/html` with the confirmation form. Neither returned `Content-Disposition`. A callback without an authorization code returned `303` to `/login?reason=callback-failed`. These requests did not redeem a token or verify the deployed Preview response.

Hosted checkpoint: Vercel showed `58fd190` as the Ready Preview. Signed-in desktop Edge rendered both the token-free invalid-link view and the synthetic confirmation form. The earlier iPhone download remains a mobile release blocker. Supabase Test accepted one OTP request for the existing administrator using the branch Preview origin. Inbox delivery, redemption and dashboard access are pending. Do not send another pilot while verifying this one.

Current milestone: Preview redeploy of `ad52140` used the branch-scoped Test Supabase configuration. A synthetic confirmation reached normal token rejection. The owner redeemed a fresh email link in desktop Edge and then successfully signed in with an email OTP in a separate InPrivate session. Both reached protected `/admin` with Marketplace controls and 52 published categories. Dedicated reviewer, buyer and seller Test identities were provisioned through the existing role-scoped launcher. Their live permissions and native device sessions still require acceptance. The earlier iPhone download still requires separate device verification.

Send exactly one fresh email to the existing dedicated Test administrator after the HTTPS callback is reachable and the dashboard settings are verified. Open it on iPhone, confirm on the Test page, and verify `/admin/login` leads to the admin workspace. Confirm the protected admin view and reviewer role separation before provisioning the remaining four identities. Exercise fresh invite and recovery messages against dedicated Test users. Record the endpoint, template type and outcome without recording links, codes or passwords.

References: [Supabase redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls), [email templates and prefetching](https://supabase.com/docs/guides/auth/auth-email-templates), [password recovery](https://supabase.com/docs/guides/auth/passwords).


## Native buyer OTP delivery incident — 25 December 2026

Read-only investigation after the physical iPhone session: Gmail received two Test messages from the configured sender (12:20 and 12:29 GMT). The latest message was a Confirm sign up email with a link, no typed numeric code. The isolated Test buyer exists and is unconfirmed (one matching account, zero confirmed). Auth logs in the test window contain OTP activity but no verification messages. SMTP delivery for these two messages is established, not native authentication. The Test Auth adapter requests only existing accounts and verifies numeric OTP without browser redirect ingestion. The active template therefore cannot satisfy native sign-in.

**Configuration gate (Test project only; pending):** open the Test project's Authentication → Emails → Templates. Preserve existing template subject, HTTPS confirmation link and expiry; add the following visible alternative to both **Confirm sign up** and **Magic link or OTP**:

```html
<p>Signing in to the Vetit Online Test app? Enter this verification code in the app:</p>
<p><strong>{{ .Token }}</strong></p>
<p>Use either the app code or the confirmation link, not both. Do not share this code.</p>
```

Do not log in to the production dashboard, change credentials, approve users manually, disable verification, or broaden redirect allowlists. Save both Test templates, then send exactly one fresh OTP to the existing Test buyer when the owner is ready. Inspect email delivery and confirm the code is present without storing it; type the code only on the device. Verify the account becomes confirmed, the isolated API verifies the correct buyer session, and device-scoped sign-out works. A browser-link confirmation alone remains insufficient. Test already-confirmed accounts separately through Magic link or OTP when necessary. See [Supabase email OTP template behavior](https://supabase.com/docs/guides/auth/auth-email-passwordless#with-otp).

The connector provides read-only data/log evidence but no template update operation; dashboard access currently requires sign-in. The template change and fresh delivery/verification are pending, not completed. No test account or SMTP configuration was changed during this investigation.

### After an accepted code: recover the session without another email

The native Test sign-in UI distinguishes successful OTP verification from the subsequent independent verified API session. If that session cannot be confirmed after the OTP itself succeeds, use **Retry session check**. This requests no new email and does not re-submit the code. The email and code are cleared from the form. Private account access remains dependent on the existing verified session host; successful OTP verification alone is not role acceptance. If a different sign-in is required, **Clear local sign-in and start again** must confirm local sign-out before reopening the email form. In the actual Account workspace, a successful verified session replaces the sign-in form. Closing or backgrounding the app uses the existing session lifecycle; do not infer device restoration from a component test. The new recovery applies after an accepted code, not to a missing typed code: the two dashboard template updates above are still required before the single fresh Test buyer OTP pilot. No hosted Auth configuration was modified.

## Superseding delivery evidence — 2 January 2027

The 28 December hosted Test evidence in [the current checkpoint](test-activation-checkpoint-2026-12-28.md#hosted-test-email-delivery-and-buyer-identity-evidence--28-december-2026-18411844-gmt) supersedes the historical missing-code/template blocker described above: both signup and existing-account email messages delivered a labelled code alternative, and the existing buyer was confirmed through a verified Test Auth session. This is not a native typed-code/session acceptance result or independent attestation of all current dashboard settings. Preserve the existing templates/configuration and accounts unless actual drift or a new problem is found. Do not request email merely to repeat delivery. Once the exact protected Test deployment, API and fixture gates pass, request a fresh existing-account code only when needed to sign into each actual device, verify the independent API session, then verify relaunch and sign-out. Keep codes private; after accepted OTP use Retry session check rather than requesting another message. See the [remaining device acceptance sequence](physical-device-acceptance-2026-12-25.md#2-january-2027--remaining-device-acceptance).
