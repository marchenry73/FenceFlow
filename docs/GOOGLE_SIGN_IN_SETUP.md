# Google sign-in — the four steps only you can do

The code is in and tested. The button is **not on the page yet**, on purpose:
three of the four steps below are account work in Google and Supabase that
needs your logins, and until all three are done the button does not fail
gently. Pressing it today lands on this, measured against the live project on
6 Dec 2026:

```
400 {"code":400,"error_code":"validation_failed","msg":"Unsupported provider: provider is not enabled"}
```

A bare JSON page, not a return to the office. That is why `GOOGLE_SIGNIN` in
`website/config.js` ships `false`, and why flipping it is step 4 rather than
step 1.

---

## 1. Google Cloud — make the OAuth client

<https://console.cloud.google.com/> → pick or create a project.

**OAuth consent screen**
- User type **External**.
- App name: `FenceFlowApp`. Support email: your own.
- Scopes: the default `email`, `profile`, `openid`. Nothing more — anything
  beyond those three triggers Google's verification review and weeks of delay,
  and the sign-in does not need them.
- While it is in **Testing**, only addresses you list as test users can sign
  in. **Publish** it when you want real customers to use it.

**Credentials → Create credentials → OAuth client ID → Web application**
- Authorised JavaScript origins:
  ```
  https://fenceflowapp.com
  ```
- Authorised redirect URI — this one is Supabase's address, not ours, and
  getting it wrong is the commonest reason the whole thing fails:
  ```
  https://newcrgafcptspmapacrx.supabase.co/auth/v1/callback
  ```

Copy the **Client ID** and **Client secret**.

## 2. Supabase — turn the provider on

Dashboard → **Authentication → Providers → Google**
- Enable it, paste the Client ID and Client secret, save.

## 3. Supabase — allow the address we send people back to

Dashboard → **Authentication → URL Configuration → Redirect URLs**

The page asks to be returned to its own address, and Supabase refuses any
address not on this list:

```
https://fenceflowapp.com/dashboard.html
https://fenceflowapp.com/dev/dashboard.html
```

The second line is only needed if you want the dev copy of the site to be able
to sign in with Google too. Leave it out and the dev copy simply cannot.

## 4. Flip the switch

In `website/config.js`:

```js
GOOGLE_SIGNIN: true,
```

Commit and push to `main` — that is what republishes the live office. A push to
`dev` only republishes the staging copy at `/dev/`.

A test in `tests/a247-google-sign-in.test.mjs` asserts this flag ships `false`,
so that change turns the suite red until you edit the test too. That is
deliberate: it makes putting the button in front of paying customers a decision
somebody takes on purpose rather than a line that slips through in a diff.

---

## What happens to people who already have an account

**They keep it.** Supabase Auth looks for an existing user with the same email
address and attaches the Google identity to that user, so an owner who has been
signing in with a password and then presses "Continue with Google" lands in the
same account, the same company, the same jobs. It does not make a second empty
company.

Two things follow from that, both worth knowing:

- Anyone who controls the Google account for that email address can sign in as
  that user. That is how signing in with Google works everywhere, and Google
  has verified the address, but it does mean the Google account is now as good
  as the password.
- **Confirm it with a real test account before you tell any customer about
  it.** The linking rule above is Supabase's documented behaviour, not
  something measured on this project — our provider has never been switched on,
  so nobody has watched it happen here. Sign in with a throwaway Google address
  that already has a password account, and check it lands in the right company.

## A brand-new person signing in with Google

They arrive with an account and no company, which is the state the office
already handles: it shows **"One last step"**, where they either type a
business name or enter a setup code you have read to them. Nothing new was
needed for that, and the "Continue with Google" button is deliberately hidden
on that screen — by then they are already signed in.

## What is still password-only

- **`admin.html`**, the FenceFlowApp staff sign-in. Left alone deliberately;
  being a platform admin is decided by `is_platform_admin()` on the server, not
  by how you signed in, but there was no reason to widen that door in the same
  change.
- **The phone app.** Adding Google there is a separate piece of work in the
  Android project and has not been started.
