# Pintar Pintar Backend

Backend API for Pintar Pintar.

## Description

NestJS, TypeORM and PostgreSQL API behind the Pintar Pintar frontend. It covers accounts, the catalog (classes, bootcamps, digital products, bundles), learning, merchant tools, vouchers and discount codes, cart and wishlist, checkout with Duitku POP, and merchant wallets.

## Installation

```bash
$ cp .env.example .env         # then fill in the values (see Deployment and environment)
$ cp .env.example .env.local   # for the local Compose database: start:local and db:local:* read it
$ npm ci                       # or: yarn install (both lockfiles are tracked)
```

## Running the app

```bash
# development
$ yarn start

# local development
$ yarn start:local

# local database
$ yarn db:local:up
$ yarn db:local:migrate
```

## API

Every route requires a Bearer token except those marked **public**; on a public route a token is optional, and an invalid or expired one is ignored (the caller counts as a visitor). The full request and response schemas are in Swagger (below). Routes follow `/api/v1/<resource>[/<id>][/<action>]`: the HTTP method is the operation, `merchant/…`, `mentor/…` and `profile/…` act on the signed-in user's own store, mentor workspace and profile, and `merchants/:merchant`, `mentors/:id` and `users/:userId/profile` are the public pages of a store, a mentor and a user. Path ids are UUIDs; anything else is a 400.

Responses are `{data, responseMessage}`; a delete that answers 204 has no body. Paginated lists take `page` (default 1) and `limit` (default 10, at most 100). A blank or non-numeric value means the default and an out-of-range value is clamped to the nearest bound (a page past the last one returns an empty `data`), so paging never fails a request. They return `meta: {page, limit, total, total_page}` next to `data`, also when the list sits inside an object (job board, applications, class grades, reviews). A few lists take only a `limit` and return no `meta`: the home collections (default 10, at most 50), the promo items and vouchers (default and at most 6) and the recent orders (default 3, at most 20). Errors are `{statusCode, error, responseMessage, errors?}`: `error` is the status name (`BAD_REQUEST`, `UNAUTHORIZED`, `NOT_FOUND`, `TOO_MANY_REQUESTS`, …), `responseMessage` is one message (a rate limit answers "Too many requests, please try again later"), and a validation failure (also an unknown query parameter) lists every reason in `errors`. Some errors add a `details` object, for example the pending `order_id` of the "awaiting payment" 409. Every stored image in a response comes with a ready `*_url` (`image_url`, `cover_url`, `avatar_url`, …), `null` without an image, so the client never needs the storage base URL; outside the S3 upload flow, responses carry no storage object keys.

Request fields follow the same rules everywhere. An optional text field is cleared with `""` or `null`; a field the data needs (a title, a name, a mentor's phone) rejects `""`, whitespace and `null`. Text is trimmed (passwords are not). Choice values (`type`, `status`, `level`, `badge`, sort values) match ignoring case and surrounding spaces and are stored in their canonical spelling. Numbers may be sent as numeric strings, and a blank optional number means "not sent". A blank query filter (`?search=`, `?category=`, `?sub=`, `?status=`) means no filter. Wherever an item id is sent (cart, wishlist, checkout, bundle items, discount targets), `type` is optional: the server resolves it from the id, and a sent `type` only has to name the right family (`kelas` and `bootcamp` both accept any class).

Naming is the same everywhere: fields are snake_case (the envelope keys `responseMessage` and `statusCode`, and the S3 upload and Duitku callback bodies, are the documented exceptions), and an item kind is always `kelas` (video class), `bootcamp`, `digital` or `bundle`. Prices are `price`, `original_price`, `discount_price`, `discount_amount` and `discount_percent`; discounts and vouchers share `minimum_purchase`, `starts_at`, `ends_at`, `usage_limit` and `used_count`. Lists search with `search` and order with `sort_by` and `sort_order` (`asc`/`desc`). A request body or query field the endpoint does not define — a typo or an old name — is a 400 naming it, also on a route that takes no query parameters (the Duitku callback ignores the extra fields Duitku sends).

Phone numbers are stored and returned as digits with the country code, ready for `https://wa.me/<number>`: any common format is accepted (`0812-3456-7890`, `+62 812 3456 7890`, `812…`, `+62 0812…` all become `6281234567890`; `+65 9123 4567` becomes `6591234567`), and anything that is not 8–15 digits is a 400. This applies to the profile, merchant, mentor, job application and partnership phone fields.

The 2026-10-03 renames (one coordinated frontend release):

| Where                                                                    | Before                                                                                             | Now                                                                                                                                                                                   |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| class create/update/response                                             | `originalPrice`, `discountedPrice`                                                                 | `original_price`, `discount_price`                                                                                                                                                    |
| class `type` (management, learner, mentor workspace, roster, attendance) | `video`, `live-bootcamp`; attendance `class_type`                                                  | `kelas`, `bootcamp`; `type`                                                                                                                                                           |
| videos, meetings, students                                               | `youtubeUrl`, `liveUrl`, `joinDate`                                                                | `youtube_url`, `live_url`, `join_date`                                                                                                                                                |
| check-in and attendance comment                                          | `review`, `notes`                                                                                  | `feedback`                                                                                                                                                                            |
| class and learning file `size`, catalog chapter file `size`              | text                                                                                               | number of bytes (null when unknown)                                                                                                                                                   |
| pagination `meta`                                                        | `totalPage`                                                                                        | `total_page`                                                                                                                                                                          |
| error body                                                               | `responseMessage: string[]`                                                                        | `responseMessage: string`, `errors: string[]`                                                                                                                                         |
| vouchers                                                                 | `minimum_order_amount`, `expires_at`, `max_uses`, `usage_count`                                    | `minimum_purchase`, `ends_at`, `usage_limit`, `used_count`                                                                                                                            |
| discounts `status`                                                       | —                                                                                                  | adds `limit_reached`                                                                                                                                                                  |
| bundles                                                                  | `bundle_price`, `original_total`, `saving_amount`, `saving_percent`; item `class_type`             | `price`, `original_price`, `discount_amount`, `discount_percent`; item `type` `kelas`/`bootcamp`/`digital`                                                                            |
| portal items and `?type=`                                                | `kelas-video`, `live-bootcamp`, `produk-digital`                                                   | `kelas`, `bootcamp`, `digital` (and `all`)                                                                                                                                            |
| `/profile/learning`                                                      | `product_id`, `product_type`                                                                       | `item_id`, `item_type`                                                                                                                                                                |
| visits `target_type`                                                     | `class`, `digital_product`                                                                         | `kelas`, `bootcamp`, `digital`, `bundle` (and `storefront`)                                                                                                                           |
| catalog `?sort=`                                                         | `terbaru`, `terlama`, `terpopuler`, `terkurang-populer`, `termurah`, `termahal`, `rating`, `title` | `sort_by` `created_at`, `popularity`, `price`, `rating`, `title` with `sort_order`; each field has a natural default (newest, most popular, best rated first; cheapest and A–Z first) |
| promo `?type=`, `?sort=`                                                 | `kelas` (classes and bootcamps) or `digital`; `sort`                                               | comma-separated kinds (default `kelas,bootcamp`); `sort_by`/`sort_order` (omit for a random pick)                                                                                     |
| job board `?keyword=`                                                    | `keyword`                                                                                          | `search`                                                                                                                                                                              |
| images                                                                   | `*_object_key`, image-only `*_asset_id`                                                            | removed; use the `*_url` siblings (editors keep the asset ids they send back)                                                                                                         |
| mentor registration                                                      | multipart `cv`, `skill_certificate`; the public mentor sign-up (removed)                           | JSON `cv_asset_id`, `skill_certificate_asset_id` from the normal upload flow; sign up as a user first                                                                                 |

The catalog keeps accepting `kelas-live` in `type` (the "Kelas Live" filter); it matches no items until that kind exists (PM item 21).

### Authentication and user

- `POST /api/v1/auth/sign-up` — **public**; 200 with `data: {token, user}` (`user` as in `GET /api/v1/users/me`); 409 when the email is registered; 20 per 10 minutes per client address (429 beyond)
- `POST /api/v1/auth/sign-in` — **public**; `data: {token, user}`; a wrong email or password is 403; 10 per 10 minutes for one email from one client address and 100 per 10 minutes per address (429 beyond). After 10 failed sign-ins for one email within 15 minutes, from any address and also with the master password, the email answers 429 with the same message until 15 minutes after the first failure, even to the right password; a successful sign-in resets the count, and unknown emails are limited the same way (table `sign_in_failures`, keyed by a SHA-256 hash of the email; ended windows are deleted hourly). Passwords are hashed with bcrypt (cost 10) off the main thread; hashes from before keep working. For development and testing only, when `MASTER_PASSWORD_HASH` is set, the master password also signs in to any active account (including one without a password) with a token valid for 1 hour; each use logs the user id. The account's own password is checked first and keeps its normal session
- `POST /api/v1/auth/google` — **public**; `id_token`: the Firebase ID token the frontend gets from the Firebase web SDK after a Google sign-in (`user.getIdToken()`); answers like sign-in with `data: {token, user}`. It signs in the account already linked to that Google account; otherwise, when the active account with the same email has no password, it links that account (its name and roles stay); otherwise it creates an account with the Google name, no password and an empty profile. 403 "Google sign-in failed" with `details: {code: "GOOGLE_TOKEN_REJECTED"}` for a token that is invalid, expired, from another Firebase project, not from a Google sign-in, or without a verified email; 409 with `details: {code: "PASSWORD_ACCOUNT_EXISTS"}` when the email's account has a password and is not linked to Google, and nothing changes (emails are not verified at sign-up, so linking without the password could hand the account to whoever set it; the person confirms the password once through `POST /api/v1/auth/google/link`, signs in with the password, or resets it); 409 without `details` when the email's account is linked to another Google account; 503 when `FIREBASE_PROJECT_ID` is unset; 100 per 10 minutes per client address (429 beyond). The frontend uses the Firebase web config, never a service-account key
- `POST /api/v1/auth/google/link` — **public**; `{id_token, password}`: links Google to the password account of the token's email after its password is confirmed once, then answers exactly like sign-in (`data: {token, user}`); afterwards `POST /api/v1/auth/google` signs that account in directly, and the password keeps working. The token is checked as on `POST /api/v1/auth/google` (403 `GOOGLE_TOKEN_REJECTED`, which tells it apart from a wrong password). The password is checked as on sign-in: 403 "invalid username or password" for a wrong password or an account without one; every attempt counts against sign-in's failure limit for that email (10 failures in 15 minutes from any address, then 429 even for the right password; shared with `POST /api/v1/auth/sign-in`); the master password never links. 404 when no active account has the email; 409 `details.code` `GOOGLE_ALREADY_LINKED` when the account is already linked to this Google account; 409 without `details` when it is linked to another Google account; 409 `details.code` `GOOGLE_ACCOUNT_LINKED_ELSEWHERE` when this Google account is linked to another account; 503 as above; 20 per 10 minutes per client address. The account row is locked while linking, so of two concurrent links one wins and the other gets 409
- `PATCH /api/v1/auth/password` — current password required (a wrong one is 400; an account without a password gets 400 pointing to password reset); the new one has at least 8 characters with a digit and differs from the current one; other devices are signed out; `data.token` replaces this device's token
- `POST /api/v1/auth/end-other-sessions` — signs out every other device; `data.token` replaces this device's token
- `POST /api/v1/auth/password-reset` — **public**; `email`; always 200 `{data: null, responseMessage: "If the email is registered, a reset link has been sent"}`, so it reveals no accounts. An active account gets the "Atur ulang kata sandi" email with a single-use link to `<frontend>/reset-password?token=…`, valid for 60 minutes; at most one email a minute and five an hour per account; 5 requests per 10 minutes per client address (429)
- `POST /api/v1/auth/password-reset/confirm` — **public**; `token` (from the link) and `new_password` (at least 8 characters with a digit); 200 `{data: null, responseMessage: "Password reset"}` signs the account out everywhere, makes every reset link of the account unusable and emails the "Kata sandi diubah" notice; an unknown, malformed, expired or used token is 400 "This reset link is invalid or has expired"; 10 requests per 10 minutes per client address (429). Frontend flow: `/reset-password` without `token` asks for the email and calls the first route; with `token` it asks for the new password and calls this one, then sends the user to `/login`
- `GET /api/v1/users/me` — `{data, responseMessage}` like every other route; `has_password` is false for an account created through Google until password reset sets its first password (show "Tambah kata sandi" through `/reset-password` instead of the change form)
- `PATCH /api/v1/users/me` — `name` only (up to 120 characters); returns the same user object as `GET`
- `DELETE /api/v1/users/me` — returns the account as it was; its tokens stop working; frees the email for a new sign-up and deactivates the user's merchant (buyers keep access) and mentor record

### Beranda (home)

The collections take `limit` (default 10, at most 50) and return the newest first.

- `GET /api/v1/home/statistics` — **public**; active learners (enrolled, or with unexpired digital-product access; deleted accounts are not counted), published classes and digital products of active merchants (the catalog's count), platform rating (average of every review)
- `GET /api/v1/home/bootcamps` — **public**; with `in_wishlist`
- `GET /api/v1/home/video-classes` — **public**; with `in_wishlist`
- `GET /api/v1/home/digital-products` — **public**; with `in_wishlist`
- `GET /api/v1/home/merchants` — **public**; active merchants, each with its latest published digital product (`best_product_*`)
- `GET /api/v1/home/testimonials` — **public**; reviews of 4 or 5 stars with a comment on published classes of active merchants; reviews of deleted accounts stay, as in every review list

### Catalog (Kelas, Bootcamp, Produk Digital)

- `GET /api/v1/catalog/items` — **public**; filter by `type` (comma-separated `kelas`, `bootcamp`, `digital`; blank means all), search (title, merchant name, category name, a whole file format), `level` (`Pemula`, `Menengah`, `Mahir`), category (a digital-product category slug or name, which includes its sub-categories, or a class Bidang), sub-category (`sub`, a slug or name; narrows digital products to that sub-category, must also match `category` when both are sent, never matches classes), merchant (`merchant_id`), and digital file type (`file_format`, comma-separated); `sort_by` + `sort_order` (default newest first); paginate; each card has `in_wishlist` (false without a login token; also on the home and promo cards)
- `GET /api/v1/catalog/categories` — **public**; the digital-product category tree (Desain Grafis › Photoshop, Illustrator, Figma; Videografi › Video Effect, Sound Effect, Video Animasi)
- `GET /api/v1/catalog/classes/:id` — **public**; also an archived (unlisted) class; with a login token `in_wishlist`, `in_cart`, `has_reviewed` and `is_owned` (also on the digital product detail); `covers`, syllabus (each video and file with its `isPublic` flag), mentors, FAQ, and the bootcamp meeting schedule (status, duration, mentor), without video, file, or meeting links
- `GET /api/v1/catalog/digital-products/:id` — **public**; `covers`, file formats and sizes, without download links

### Promo

- `GET /api/v1/promo/items` — **public**; discounted items of the kinds in `type` (comma-separated `kelas`, `bootcamp`, `digital`; default `kelas,bootcamp`), a random pick unless `sort_by`/`sort_order` is sent; `limit` up to 6
- `GET /api/v1/promo/vouchers` — **public**; `featured` (3) and `vouchers` (up to 6) from one random draw, without overlap while enough vouchers exist

### Vouchers

- `GET /api/v1/vouchers` — **public**; usable vouchers of active merchants, paginated; `search` (name, code, description, store name), `category_slug`, and merchant (`merchant_slug` or `merchant_id`) filters
- `GET /api/v1/vouchers/featured` — **public**; 3 random usable vouchers (every public voucher carries a `tag`, and `is_claimed`, false without a token)
- `GET /api/v1/vouchers/claimed` — the caller's claimed vouchers that are still usable, newest claim first, paginated
- `POST /api/v1/vouchers/:id/claim` — claims a usable voucher (200, again changes nothing; 404 when it is not usable). A claim only saves the voucher for checkout: it reserves no use, and a typed code works without one
- `DELETE /api/v1/vouchers/:id/claim` — removes the claim (204, also when there is none)
- `POST /api/v1/merchant/vouchers` — merchant
- `GET /api/v1/merchant/vouchers` — merchant
- `GET /api/v1/merchant/vouchers/:id` — merchant
- `PATCH /api/v1/merchant/vouchers/:id` — merchant
- `DELETE /api/v1/merchant/vouchers/:id` — merchant

### Class reviews

- `POST /api/v1/reviews` — `class_id` (enrolled learners) or `product_id` (buyers with unexpired access), `rating` 1–5, optional `comment`; one review per class or product (409 for a second)
- `GET /api/v1/reviews/classes/:classId` — **public**; average, count, and paged reviews. Each review has `helpful_count`, `viewer_has_voted`, `is_own_review` and `replies` (oldest first, with `author_role` `merchant`, `mentor` or `buyer`); `viewer_can_reply` says whether the caller may reply. The caller fields are false without a token
- `GET /api/v1/reviews/digital-products/:productId` — **public**; reviews of a digital product that is not deleted, also after the merchant unpublishes it (its buyers still open it from Portal Saya), with the same fields
- `PUT /api/v1/reviews/:id/helpful` — marks a review "Membantu", once per user (repeating changes nothing); not on your own review (403). Returns `helpful_count` and `viewer_has_voted`
- `DELETE /api/v1/reviews/:id/helpful` — removes the caller's mark (repeating changes nothing); returns the same fields
- `POST /api/v1/reviews/:id/replies` — `{comment}` (1–2,000 characters); enrolled learners or buyers of the item, its merchant owner and the class's active mentors (others 403); the reply keeps the author's role; no edit or delete; 10 replies a minute per client address
- `GET /api/v1/reviews/merchants/:merchantId` — **public**; reviews of a merchant's classes and products (Review tab)
- `GET /api/v1/merchant/platform-review` — the store's review of Pintar Pintar, or `null`
- `PUT /api/v1/merchant/platform-review` — `{rating, comment}` (rating 1–5, comment up to 2,000); active store owners only; one review per store: 201 when created, 200 when replaced
- `GET /api/v1/platform-reviews` — **public**; store reviews of Pintar Pintar, newest first, paginated, with `average_rating` (one decimal) and `review_count`; each with the store's name, slug and logo, never the owner

### Komunitas

Groups with threads, replies and likes. A group is `public` (anyone joins at once; anyone, signed in or not, reads its threads) or `request` (the owner accepts each request; only members read it). Only the owner and members post or reply. Authors show name, avatar and a badge (`Merchant` with a store, else `Mentor`, else `Siswa`), never contact data.

- `POST /api/v1/community-groups` — `{name, image_asset_id, description, access}` (name up to 80, image any file type up to 5 MB, description up to 500); the creator owns the group
- `GET /api/v1/community-groups` — **public**; newest first, paginated, `search` on the name; `joined=true` (with a token) lists only the caller's groups; each with `member_count`, `owner` and the caller's `membership` (`owner`, `member`, `pending`, `none`)
- `GET /api/v1/community-groups/:id` — **public**; one group
- `POST /api/v1/community-groups/:id/join` — joins a public group or requests a request-only one; repeating changes nothing
- `DELETE /api/v1/community-groups/:id/membership` — leaves or cancels a request; the owner cannot leave (400)
- `GET /api/v1/community-groups/:id/requests` — owner only (403); pending requests oldest first
- `POST /api/v1/community-groups/:id/requests/:userId/accept` — owner only; the requester becomes a member; 404 when there is no pending request
- `POST /api/v1/community-groups/:id/requests/:userId/reject` — owner only; removes the request; 404 when there is no pending request
- `GET /api/v1/community-threads` — **public**; newest first, paginated; `group_id` for one group (403 for a request-only group the caller is not in), otherwise every group the caller can read; each with `like_count`, `liked`, `reply_count`, the attachment (`name`, `size`, a signed `download_url` valid 10 minutes) and the promoted `item` card (`is_available` false once it is no longer sold)
- `GET /api/v1/community-threads/:id` — **public** for readable groups; the thread with its replies, oldest first
- `POST /api/v1/community-threads` — members only; `{group_id, content, attachment_asset_id, item}`: content up to 5,000; an attachment of any file type, up to 20 MB; `item` (`{id}`) only for merchants and only a published item of their own store; at least one of the three (400)
- `DELETE /api/v1/community-threads/:id` — the author or the group owner (403 otherwise); 204
- `POST /api/v1/community-threads/:id/replies` — members only; `{content}` up to 2,000
- `DELETE /api/v1/community-replies/:id` — the author or the group owner; 204
- `PUT /api/v1/community-threads/:id/like` — like a thread the caller can read; repeating changes nothing; returns `like_count` and `liked`
- `DELETE /api/v1/community-threads/:id/like` — remove the like
- `PUT /api/v1/community-replies/:id/like` — like a reply the caller can read; repeating changes nothing
- `DELETE /api/v1/community-replies/:id/like` — remove the like

### Pusat Bantuan

- `GET /api/v1/faqs` — **public**
- `POST /api/v1/help-tickets` — **public**; anonymous unless a valid token is sent; 5 per visitor address per 10 minutes (429 beyond)
- `GET /api/v1/help-tickets` — the caller's tickets, paginated; an admin (`ADMIN_USER_IDS`) gets every ticket, including anonymous ones
- `GET /api/v1/help-tickets/:id` — one of the caller's tickets

### Internal requests (admin)

Admin routes answer only to accounts listed in `ADMIN_USER_IDS`: any other signed-in account gets 403 (also while the setting is empty), and a call without a token 401.

- `GET /api/v1/merchant-pro-requests` — **admin**; every merchant Pro request, newest first, paginated
- `GET /api/v1/certification-requests` — **admin**; every certification request, newest first, paginated
- `GET /api/v1/merchant-registration-requests` — **admin**; every merchant registration request, newest first, paginated

### Sertifikasi

- `POST /api/v1/certification-partnership-requests` — **public**; the "Ajukan Kerjasama Sertifikasi" form: `institution_name` (required, up to 200), `profile` (optional, up to 2,000), `email` and `phone` (required, phone up to 32); linked to the user when a valid token is sent; stored only (no email or status yet); 5 per visitor address per 10 minutes (429 beyond)

### Profile and Portal Saya

- `GET /api/v1/profile/notification-preferences` — twelve email switches for the authenticated account, including applicants who are not yet mentors; all default to `true`, with no write on GET
- `PATCH /api/v1/profile/notification-preferences` — a partial object of the switches below, strict booleans only; omitted fields are preserved; returns the complete current settings; never accepts an account id or grants roles

The frontend groups these switches under **Notifikasi Email**, caption `atur notifikasi email yang ingin kamu terima`:

| Settings screen | Label                                        | API key                       |
| --------------- | -------------------------------------------- | ----------------------------- |
| User            | Konfirmasi Pembayaran Berhasil               | `email_order_paid`            |
| User            | Pengumuman Baru di Portal Saya               | `email_learner_announcement`  |
| User            | Konfirmasi Lamaran sebagai Mentor            | `email_application_submitted` |
| User            | Konfirmasi Pendaftaran Merchant Berhasil     | `email_merchant_registered`   |
| User            | Konfirmasi Pendaftaran Pro Berhasil          | `email_pro_paid`              |
| Mentor          | Konfirmasi Wawancara Mentor                  | `email_interview_scheduled`   |
| Mentor          | Hasil Lamaran Mentor                         | `email_application_result`    |
| Mentor          | Pengumuman Baru di Portal Saya dari Merchant | `email_mentor_announcement`   |
| Merchant        | Transaksi Baru dari Pelanggan                | `email_new_sale`              |
| Merchant        | Lamaran Baru dari Mentor                     | `email_new_applicant`         |
| Merchant        | Pengumuman Baru di Portal Saya dari Mentor   | `email_merchant_announcement` |
| Merchant        | Konfirmasi Cashflow Berhasil                 | `email_cashflow_success`      |

The two merchant-registration labels represent one success confirmation, not a submission/approval flow. Cashflow success controls both settlement-ready and withdrawal-success emails. Application-result controls accepted and rejected results; interview includes rescheduling; purchase success includes free orders and Pro plans. Announcement switches follow the account's role in that specific class (owner, then tutor, then learner), not its global role flags; existing eligible audiences and author exclusion are unchanged.

Preferences apply when emails are queued and again before SMTP submission. Disabling a switch discards its pending/retry emails without changing the business event. Enabling it does not replay past suppressed events. SMTP submissions already in progress cannot be recalled. Unlisted security, failure, expiry, reminder and other email kinds retain their existing behavior.

The existing merchant preference GET/PATCH routes retain their eight legacy fields, add `email_merchant_announcement` and `email_cashflow_success`, and share the same account row. Legacy WhatsApp, promotion, weekly-report and review settings remain available there and are not reset by this feature.

Migration `1794800000000` adds ten boolean columns and performs the owner-requested **one-time reset** of existing `email_new_sale` and `email_new_applicant` to enabled. Compatible reruns preserve later opt-outs; partial/incompatible column state stops deployment for reconciliation. Take an approved backup of those saved choices before deploying outside local development. Down removes only the ten added columns; it cannot reconstruct overwritten opt-outs, which require that backup. Old application code can read the expanded schema but will not enforce most new switches; prefer forward recovery. No historical merchant registration emails are generated.

Local migration verification after building: `node scripts/verify/email-preferences-migration.cjs <path-to-local-env>` creates and removes only its own disposable loopback PostgreSQL database. It checks defaults, the reset, unrelated data preservation, reruns, incompatible/partial guards and down/up behavior; it never connects to the shared database.

`node scripts/verify/email-preferences.cjs <path-to-local-env> <local-harness-directory>` runs real HTTP/PostgreSQL/business flows and the existing TLS SMTP sink (`smtp/smtp-sink.mjs` and its fixture certificate). It checks all switches, account isolation, concurrent first writes, merchant API compatibility, queue/retry behavior, payments/grants/wallets, Pro, applications and class announcements. Only synthetic fixtures are used; the script creates/removes its own database and sink process. Temporary SMTP evidence contains only fixture messages, never client mail or account tokens.

`node scripts/verify/email-preferences-performance.cjs <built-baseline-worktree> <built-candidate-worktree> <path-to-local-env>` compares settings and 100-recipient announcements at concurrency 1/10/30 with pool 20, recording p50/p95/p99, throughput and queries. Three fresh trials alternate version order; investigate a median p95 increase above both 25% and 10 ms. New profile routes have no old equivalent, so their measurements are reported separately. Neither benchmark contacts SMTP nor the shared database.

- `GET /api/v1/profile` — includes `member_since` and `onboarding {role, custom_role, skills, completed_at}`
- `PATCH /api/v1/profile`
- `PUT /api/v1/profile/onboarding` — onboarding pop-up: `role` (`mahasiswa`, `content_creator`, `professional`, `ibu_rumah_tangga`, `brand_bisnis`, `custom` + `custom_role`) and up to 20 `skills` (50 characters each); saving again replaces the answers; never grants the mentor or merchant role
- `GET /api/v1/profile/learning` — everything the user can open, not paginated: enrolled classes (`kelas`) and bootcamps (`bootcamp`), and digital products with unexpired access, also after their merchant deletes them, each with progress. Bundles are not listed (the catalog's `is_owned` covers them)
- `GET /api/v1/users/:userId/profile` — **public** profile page: name, avatar, headline, bio, `member_since`, roles, store link (`merchant`), mentor expertise, learning and teaching statistics, teaching classes, issued certificates (without files or scores); never email or phone
- `GET /api/v1/profile/certificates` — issued class certificates with the class's first mentor; `skills` is the class Bidang; `delivery` (`link`, `file` or `template`), `certificate_url` (link mode) and `verification_code`
- `GET /api/v1/profile/statistics` — bootcamps, video classes, digital products, and certificates (Statistik Pembelajaran)
- `GET /api/v1/profile/portal-items` — owned classes, bootcamps, and digital products (also those their merchant deleted), paginated; `type` (`all`, `kelas`, `bootcamp`, `digital`) and `search` filters

### Wishlist, cart, and transactions

- `POST /api/v1/wishlist/items` — `{id}` (`type` optional); 201 with the entry, also when it is already there; rejects unavailable items
- `GET /api/v1/wishlist` — paginated
- `DELETE /api/v1/wishlist/items/:id` — the entry id or the item's own id; 204
- `POST /api/v1/cart/items` — `{id}` (`type` optional); returns the cart: 201 for a new item, 200 when it is already there; rejects items the user already owns, by the checkout rule (a bundle also counts as owned when every item in it is)
- `GET /api/v1/cart`
- `DELETE /api/v1/cart/items/:id` — the entry id or the item's own id; returns the updated cart (200)
- `DELETE /api/v1/cart` — returns the empty cart (200)
- `GET /api/v1/orders/recent` — the latest orders (`limit`, default 3, at most 20), with order numbers
- `GET /api/v1/orders` — full history, paginated, filter by `status` (`pending`, `paid`, `expired`, `failed`, `cancelled`; an unpaid order past its window already reads as `expired`); items carry `image_url` and `merchant_name`

### Checkout and payment (DOKU Checkout or Duitku POP)

`PAYMENT_PROVIDER` chooses the gateway of new payments: `duitku` (default) or `doku`; another value stops the startup. Every order and Pro transaction keeps the gateway it was opened on (`payment_provider`; null means Duitku), so payments open during a switch still finish.

On DOKU the buyer pays the gateway fee, except for QRIS, where Bank Indonesia forbids it. The preview lists `payment_options: [{code, label, description, fee_amount, total_amount}]`, and checkout requires the chosen code as `payment_option` (400 without it). Only methods active on the DOKU account are listed: `DOKU_PAYMENT_METHOD_TYPES` names the active DOKU channels, comma-separated (for example `VIRTUAL_ACCOUNT_BRI`); unset or blank means all of them, and an unknown channel stops the startup. `va_other` names its active banks in `description`, or is labelled after its only bank ("BRI Virtual Account"). The fee (DOKU's price plus 11% PPN, `src/api/payment/payment-options.ts`) is recalculated at checkout, stored in `payment_fee_amount`, included in `total_amount`, and is never merchant income. On Duitku `payment_options` is empty and Duitku's page adds its own fee.

Every item carries a platform fee of 2.5% of its price after code discounts, rounded to the nearest rupiah (halves up), fixed when the order is created. The merchant pays it on every sale, whatever the payment method: it is deducted from the merchant's net and never added to the buyer's total. Orders from before 2026-12-12 keep their stored payer, which may be the buyer ("Biaya layanan"), and orders from before the fee have none.

- `POST /api/v1/orders/preview` — prices up to 20 items with up to one voucher and one discount code (each applies to its own merchant's items); writes nothing. An invalid code does not fail the preview: it is left out and listed in `rejected_codes: [{code, reason}]` (`not_found`, `expired`, `not_started`, `used_up`, `already_used`, `minimum_not_met`, `not_applicable`); `POST /api/v1/orders` still rejects it. Unavailable, owned or repeated items and two codes of one kind are a 400 in both; the preview also lists the usable vouchers of the selected items' merchants: `claimed_vouchers` (claimed by the caller) and `recommended_vouchers` (the others). `total_amount` = `subtotal` − `discount_amount`, before a payment fee
- `POST /api/v1/orders` — creates one `ORD-YYYYMMDD-NNNN` order that stays payable for 60 minutes and returns the gateway's `payment_reference` and `payment_url`; a Rp0 order is paid at once, and totals between Rp1 and Rp9,999 are rejected. 409 with `details.order_id` when an item already awaits payment in another order; 503 when DOKU refuses or does not answer (the order becomes `failed` and its codes are released; "This payment method is not available right now" with `details.reason: payment_method_unavailable` when DOKU says the channel is inactive, else "Payment gateway is unavailable"), 502 for the same on Duitku, and 503 when payment is not configured. DOKU failures are 503 because Cloudflare replaces an origin 502 with its own page, which the browser cannot read
- `GET /api/v1/orders/:id` — the buyer's order for the return page; the payment link is included only while the order can be paid; `payment_method` is the gateway's channel code and `payment_method_label` its name ("Gratis" for a free order, `null` while unpaid)
- `POST /api/v1/orders/:id/cancel` — cancels a pending order within its window and releases its codes
- `POST /api/v1/orders/:id/check-payment` — asks the order's gateway for the status of an unpaid order and applies a success like the callback (recovers a missed notification); 10 per minute per client address
- `POST /api/v1/payments/duitku/callback` — **public**; Duitku's signed payment notification for orders (`ORD-…`) and Pro transactions (`PRO-…`): marks the order or transaction paid, or a pending one `failed` on any other result; a bad signature, an unknown order or a wrong amount is 400. DOKU posts to the same address and is recognised by its signature headers (`Client-Id`, `Request-Id`, `Request-Timestamp`, `Signature`), checked over the raw body: only `SUCCESS` changes a payment, a failed attempt leaves it pending because the buyer can retry on DOKU's page, and a refund or void is only logged for a manual check

An order is paid by the callback, by check-payment, by the background check below, or at checkout when its total is Rp0. Payment grants class enrolments and digital-product access (bundles expanded), removes the items from the cart, and credits each merchant's wallet with its net: the item price minus its code discounts, minus the platform fee when the merchant pays it. Income becomes withdrawable on the settlement date: DOKU's published working days for the channel (weekends skipped, national holidays not known), or the date Duitku reports (H+4, Asia/Jakarta, when none is reported, which is always the case after check-payment). A job also asks DOKU about every unpaid DOKU order, first 2 minutes after its payment page opens and then every 5 minutes, until DOKU has answered at least 60 minutes after the order expires (at most 7 days), so a payment is found without its notification, even after the order expired or was cancelled; each payment found this way is logged as a warning. Overdue unpaid orders are marked `expired` every minute; settlement runs every 30 minutes.

Deployment on DOKU needs `PAYMENT_PROVIDER=doku`, `DOKU_API_URL`, `DOKU_CLIENT_ID`, `DOKU_SECRET_KEY`, `PAYMENT_CALLBACK_URL` and `PAYMENT_RETURN_URL`. Set `DOKU_PAYMENT_METHOD_TYPES` while DOKU has activated only some channels; add each channel when DOKU activates it (a restart is enough). The callback's path must be registered in DOKU's dashboard for every payment method. Never use one DOKU client for two environments: both create the same order numbers.

Deployment on Duitku needs the six `PAYMENT_*` variables in `.env.example` other than `PAYMENT_PROVIDER`. `PAYMENT_GATEWAY_URL` is the POP API base (`https://api-sandbox.duitku.com/api` or `https://api-prod.duitku.com/api`), not the demo page; `PAYMENT_GATEWAY_STATUS_URL` is the full `transactionStatus` URL, on another host (see `.env.example`). Until all six are set, paid checkout, check-payment and the callback answer 503. The return page receives `?order_id=<order id>`. The callback and return URLs are sent with every invoice, so nothing has to be registered in the Duitku dashboard; `PAYMENT_CALLBACK_URL` must be public on port 80 or 443, and Cloudflare must let Duitku's POSTs to `/api/v1/payments/duitku/callback` through (no bot challenge on that path).

### Merchant profile and settings

- `POST /api/v1/merchant/register` — the registration form, all required: `store_name`, `store_description` (sanitized like the profile description; 400 when no text is left), `terms_accepted` (must be `true`; stored as `terms_accepted_at`), `business_type` (Jenis Merchant), `category_label` (Bidang Utama; `null`, blank or omitted for no category), `city` (Kota Operasional), `public_phone` (Nomor WhatsApp Bisnis, shown on the storefront) and `product_types` (one to three of `kelas`, `bootcamp`, `digital`; repeats collapse, returned in that order); `business_type` and `category_label` are the form's labels, stored as sent with no fixed list, up to 64 characters after HTML tags, stray `<` `>` and control characters are removed, and only Teknik & Arsitektur, Pemrograman & IT, Desain & Kreatif and Bisnis & Manajemen get a storefront `category_slug` and match the promotion category filter; optional selling-experience answers, stored as sent: `has_sold_before` (boolean), `product_idea` and `sold_products` (text up to 2,000 characters), `monthly_revenue_range` and `monthly_transaction_range` (text up to 100 characters; blank text means none); the store starts at Basic; 409 when the user already has a store
- `GET /api/v1/merchants/:merchant` — **public** storefront by id or slug; stats, skills (Bidang), landing settings, and `is_owner` for the signed-in owner
- `GET /api/v1/merchant/profile` — includes `level` (see Merchant levels) and the registration answers `business_type`, `product_types` and the five selling-experience answers (`null` when not given); the selling-experience answers appear only here, never on public responses
- `PATCH /api/v1/merchant/profile` — includes logo (`avatar_asset_id`), banner (`cover_asset_id`), sanitized rich-text description, skills (up to 20; replaces the list), and landing background (`landing_background_asset_id`) and layout (`landing_layout`; `null` resets it); `business_type` and `product_types` can be changed (not cleared) and `category_label` changed or cleared, with the same rules as registration; `terms_accepted_at` is read-only; `platform_fee_paid_by` is always `merchant`, and any other value is a 400
- `GET /api/v1/merchant/notification-preferences`
- `PATCH /api/v1/merchant/notification-preferences`

### Merchant levels

Each store is Basic, Silver or Gold by its monthly revenue (net of paid sales, Asia/Jakarta months): Silver from Rp 2,500,000 and Gold from Rp 5,000,000. A daily job (00:30 WIB) evaluates the month that ended, once per store:

- a store moves up straight to the level the month reaches (Basic can jump to Gold); a Gold month under Rp 5,000,000 makes it Silver, however low the month is; Silver drops to Basic only after two consecutive months under Rp 2,500,000 (counting the month before, whatever its level), so two very low months take Gold to Silver and then Basic;
- a store with non-deleted items (drafts included) and no paid sale in two consecutive counted months gets a warning; a further month without a sale soft-deletes its digital products, classes, bootcamps and bundles, ends buyers' access to them and deactivates its discounts and vouchers. Counted months are full months after tracking started (registration, or deploy for older stores) and after any earlier removal;
- every evaluation writes `notifications` rows for the owner (`merchant_level_evaluated`, plus `merchant_inactivity_warning` or `merchant_items_removed`) for an external email sender; this API neither sends nor lists them (`level.inactivity_warning` shows a warning).

Per-file upload limit by level: 1, 5 or 10 GB for class materials, class videos, assignment attachments and digital-product files, checked when the file is attached; a Pro store has no per-file limit (see Pintar Pintar Pro). Storage quota by level: 30, 100 or 200 GB, counting each distinct file attached to the store's non-deleted (drafts included) class materials, class videos, assignment attachments and digital-product files (covers, logos and profile images do not count). Attaching a file that would pass the quota is refused with 400; removing an item frees its space (the stored object is kept); a store over its quota after a level drop keeps its files but cannot add new ones. `level.storage_used_bytes` shows the current use.

- `GET /api/v1/merchant/level-evaluations` — the store's monthly evaluations, newest first

### Pintar Pintar Pro

Pro is for merchants. Each store's Pro time is a list of periods (`merchant_pro_periods`); a store is Pro while an `active` period covers now, so Pro ends by itself at the end date. Plans (`pro_plans`: duration in months and price) are rows set by the platform team; none exist yet. A merchant buys a plan through Duitku (`pro_transactions`, numbered `PRO-YYYYMMDD-NNNN`); a paid transaction adds an `active` period starting at the payment time. While Pro, the store's content files have no per-file limit; the storage quota still applies, image caps stay, and files attached while Pro stay after it ends.

After the Pro time ends without a following period, the Pro benefits continue until 00.00 WIB of the 7th Asia/Jakarta date after the end (the date the merchant is told Pro ends): `is_pro` is then false, `in_grace` true and `grace_until` that time. The Pro subscription and both profiles return `in_grace` and `grace_until`.

- `GET /api/v1/pro-plans` — **public**; the offered plans (empty until plans exist)
- `GET /api/v1/merchant/pro-subscription` — `is_pro`, `pro_until` (end of the Pro time continuing from now), the current period, upcoming periods and past or cancelled periods
- `GET /api/v1/profile` and `GET /api/v1/merchant/profile` also return `is_pro` and `pro_until`
- `POST /api/v1/pro-subscription/preview` — `{plan_id, code}`; the plan's name, duration, `base_price`, `discount_amount` and `total_amount`; 404 for a plan that is not offered; Pro has no discount codes: a non-empty `code` is a 400 `Discount codes do not apply to Pro subscriptions` (an omitted, null or blank `code` is no code), `discount_amount` is 0
- `POST /api/v1/pro-subscription` — merchants only (404 without a store); `{plan_id, code}`; creates a pending Pro transaction and its gateway invoice (`payment_reference`, `payment_url`), payable for 60 minutes; a Rp0 total is paid at once; 503 when DOKU is unavailable or refuses the method (502 on Duitku), 503 when it is not configured; a non-empty `code` is a 400 as in the preview, before any transaction is created
- `POST /api/v1/pro-subscription/:id/check-payment` — asks the gateway for the status of the caller's own Pro transaction and applies a success like the callback; 404 otherwise; 10 per minute per client address
- `POST /api/v1/pro-subscription/:id/cancel` — cancels the caller's own pending, unexpired Pro transaction; 404 otherwise

### Merchant dashboard

- `GET /api/v1/merchant/dashboard` — summary and `level` (see Merchant levels); rating and latest review cover class and digital-product reviews; activity lists the 10 newest enrolments, reviews and digital or bundle purchases. `period_days` is 7, 30 (default), 90 or 365: N covers today and the N − 1 days before it (Asia/Jakarta), compared with the N days before that. Revenue, transactions and the chart follow the Analitik rules; `students` counts distinct buyers of paid orders
- `GET /api/v1/merchant/sales` — price (`amount`), the platform fee (`platform_fee`) and who paid it (`platform_fee_paid_by`), net after the item's share of the voucher and discount code and the platform fee the merchant pays (`net_amount`), and payment method per item (`payment_method` code and readable `payment_method_label`, as in the order detail); revenue figures across the dashboard use the net
- `GET /api/v1/merchant/sales/export` — the filtered sales as JSON `rows` (up to 5,000, `truncated` when there are more) for the page to save as a spreadsheet; same filters as the list
- `GET /api/v1/merchant/customers`
- `GET /api/v1/merchant/wallet` — `earning_balance`, `settled_balance` (withdrawable), `clearing_balance` (not yet settled), `lifetime_earnings`, `total_withdrawn`, and the terms of a withdrawal (`withdrawal_fee`, `minimum_withdrawal`)
- `GET /api/v1/merchant/balance-history`
- `POST /api/v1/merchant/withdrawals` — "Tarik Saldo": `amount` (minimum Rp100.000) from the settled balance, to the primary account or a chosen `payout_account_id`; the Rp5.000 fee comes out of the amount (`transfer_amount`); the amount leaves the balance at once and is transferred manually

### Merchant analytics (Analitik)

Asia/Jakarta days; paid orders only, dated at payment (at order time when no payment time is stored); revenue is the merchant's net, as on the dashboard; a transaction is a paid order with the merchant's items. Student growth counts class enrolments instead.

Daily transactions and revenue are stored per merchant and day in `merchant_daily_stats`: every start rebuilds it, and a job refreshes the last 7 closed days every 10 minutes. Daily sales, monthly revenue, the dashboard revenue, transactions and chart, the level's `current_month_revenue` and the level evaluation read the stored days before yesterday and compute yesterday and today from the orders, so they never wait for the job.

- `GET /api/v1/merchant/analytics/student-growth` — `from`, `to` (YYYY-MM-DD), optional `granularity` (`day`/`month`/`year`; by default daily within a month, monthly within a year, otherwise yearly); running total of distinct class students, including those enrolled before `from` (a person counts once; digital products excluded); at most 400 points and 10 years; `from` after `to`, or a longer range, is a 400
- `GET /api/v1/merchant/analytics/daily-sales` — `month` (YYYY-MM, default the current Asia/Jakarta month); transactions and revenue for every day, plus totals
- `GET /api/v1/merchant/analytics/monthly-revenue` — `year` (2000–2100, default the current Asia/Jakarta year); revenue for each month, plus the year total
- `GET /api/v1/merchant/analytics/summary` — `period` (`today`/`month`/`year`, default `month`); conversion (buyers ÷ distinct visitors, at most 100%, null without visits), retention (buyers with another purchase from the merchant in the previous 90 days), and average order value, each compared with the same elapsed span of the previous period
- `POST /api/v1/analytics/visits` — **public**; `{target_type: storefront|kelas|bootcamp|digital|bundle, target_id, visitor_id}` from the storefront and detail pages; `visitor_id` is needed only without a login token; a storefront `target_id` is the merchant id or slug, and an unknown or hidden page is 404; one visit per merchant, visitor, and day (a login makes the user the visitor); the merchant's own visits and bots are ignored; 60 per minute per client

### Merchant payout accounts (Rekening)

Account numbers are always returned masked. They are stored encrypted when `PAYOUT_ACCOUNT_ENCRYPTION_KEY` is set, and as plain text otherwise. `bank_name` is Bank BCA, Bank Mandiri, Bank BNI, Bank BRI or Bank Syariah Indonesia (BSI); `account_number` is 6–20 digits (spaces and dashes are removed).

- `POST /api/v1/merchant/payout-accounts` — optional `is_primary`; the first account is always primary
- `GET /api/v1/merchant/payout-accounts`
- `PATCH /api/v1/merchant/payout-accounts/:id` — `is_primary: true` makes it the primary account (`false` on the primary is a 400); changing the bank, holder or number resets the verification
- `POST /api/v1/merchant/payout-accounts/:id/set-primary`
- `DELETE /api/v1/merchant/payout-accounts/:id` — deleting the primary makes the oldest remaining account primary

### Merchant discounts

- `GET /api/v1/merchant/discounts/eligible-items` — with `price`, `image_url` and `is_available`
- `POST /api/v1/merchant/discounts` — codes are system-generated: a `once` entry of N creates N single-use codes ("Kode Sekali Pakai", at most 1,000 per request); a `recurring` entry creates one code shared up to its limit, usable once per user ("Kode Berulang"). An expired, failed or cancelled order gives its code use back. `percentage` (up to 100) or `nominal`; `starts_at` before `ends_at`; no `targets` means every item of the store
- `GET /api/v1/merchant/discounts` — `status` is `inactive`, `scheduled`, `active`, `expired` or `limit_reached` (every code used up)
- `GET /api/v1/merchant/discounts/:id`
- `PATCH /api/v1/merchant/discounts/:id`
- `POST /api/v1/merchant/discounts/:id/codes`
- `POST /api/v1/merchant/discounts/:id/remove-codes` — `{code_ids}` (up to 1,000) removes those codes at once and returns the discount; an id of another discount is a 400 and nothing changes
- `DELETE /api/v1/merchant/discount-codes/:codeId`
- `DELETE /api/v1/merchant/discounts/:id`

### Covers (classes, bootcamps, digital products, bundles)

Each item has up to 5 ordered covers; the first is the main cover, returned as `cover_asset_id` / `cover_url` and used on cards. Create and update take `cover_asset_ids` (the whole ordered list; `[]` removes all) or the single `cover_asset_id` (sets the main cover and keeps the others; `null` removes the main cover), never both. Details, the merchant lists and the public bundle list return `covers: [{ asset_id, url }]`.

### Merchant bundles

- `GET /api/v1/merchant/bundles/eligible-items`
- `POST /api/v1/merchant/bundles` — 2–20 distinct items, each `{id}` (`type` optional); `price` above 0 and below the items' total; `description` is optional (`""` or `null` clears it, returned as `null`); a bundle without `status` starts `unpublished`, and `published` or `unlisted` needs every item available
- `GET /api/v1/merchant/bundles`
- `GET /api/v1/merchant/bundles/:id`
- `PATCH /api/v1/merchant/bundles/:id`
- `DELETE /api/v1/merchant/bundles/:id`
- `GET /api/v1/bundles` — **public**; published bundles of active merchants, optionally of one merchant (`merchant_id`)

### Merchant digital products

- `GET /api/v1/merchant/digital-products` — own products with downloads, rating, and revenue; filter by `status` (`published`, `unpublished`, `unlisted`) and `search`
- `GET /api/v1/merchant/digital-products/:id` — includes a signed download link for the product file
- `POST /api/v1/merchant/digital-products` — `category_slug` (`pdf`, `template`, `e-book`, `project-files`, `template-canva`, `excel`, `desain-grafis`, `videografi`, `lainnya`, or a sub-category such as `photoshop` or `video-effect`; the tree is `GET /api/v1/catalog/categories`), prices (`discount_price` at most `original_price`), status (default `unpublished`), covers, one file (required for `published`; any file type; its extension becomes `file_format`, e.g. `RVT`, or `FILE` without one), post-purchase instructions, and the required Kategori Skill (`skill_category`: the label of the form's selector, 1–64 characters, as on classes; `PATCH` can change but not clear it; products created before it have `null`). Product responses and catalog cards return `skill_category`
- `PATCH /api/v1/merchant/digital-products/:id` — a new `file_asset_id` replaces the single file
- `DELETE /api/v1/merchant/digital-products/:id` — 409 while the product is in a published or unlisted bundle; buyers keep access

### Merchant classes and class management

The class owner has full access. Assigned tutors (`lead`, `assistant`, `moderator`) act within their permission matrix (areas `materi`, `meeting`, `tugas`, `nilai`, `sertifikat` × `lihat`, `tambah`, `edit`, `delete`): a missing permission or an owner-only action is 403, anyone else gets 404 (inviting a tutor is 404 for everyone but the owner). Class status `archived` means unlisted (hidden from lists, open by link). Writes return `{data, responseMessage}`; deletes return 204.

- `GET /api/v1/merchant/classes` — the signed-in owner's store; filter by `status` and `type`; `limit` up to 100
- `POST /api/v1/merchant/classes` — requires Kategori Skill (`skill_category`: the label of the form's selector, 1–64 characters, trimmed; the FE owns the options); also accepts Bidang (`category`: Coding/Elektro/Mesin/Desain/Sipil/Kimia), `level` (Pemula/Menengah/Mahir), `duration`, `prerequisites`, and `learning_outcomes` (up to 20); `PATCH /api/v1/classes/:classId` updates them (`skill_category` can be changed but not cleared; classes created before it have `null`). Class responses, catalog cards and the home carousels return `skill_category`
- `GET /api/v1/classes/:classId`
- `PATCH /api/v1/classes/:classId` — details, prices, covers, post-purchase instructions; a lead tutor may change everything except `type`, `status` and prices; other tutors get 403
- `DELETE /api/v1/classes/:classId` — owner only (tutors get 403, others 404); soft-deletes an unused class: it leaves the owner's and tutors' lists, the catalog and new purchases, and cart or wishlist items read as unavailable. 409 while a learner is enrolled (archive it instead), while an unexpired unpaid order contains it, or while a published or unlisted bundle contains it
- `POST /api/v1/classes/:classId/duplicate` — owner only; `{type}`; a draft "(Salinan)" copy with details, prices, covers, syllabus, assignments (with their questions, attached files and original due dates), certificate settings, and FAQ (no learners, reviews, discussions, submissions, certificates, tutors, or meetings)
- `GET /api/v1/classes/:classId/faqs`, `POST /api/v1/classes/:classId/faqs` — `materi` permission; question up to 300, answer up to 3000 characters; at most 50 per class
- `PATCH /api/v1/classes/:classId/faqs/:faqId`, `DELETE /api/v1/classes/:classId/faqs/:faqId`
- `GET /api/v1/classes/:classId/chapters` — `materi.lihat`; chapters with `videos` and `files` (resources) in order; uploaded files carry signed download links, and each file video a signed `video_url` (6 hours; reload or refetch for a new one) for previews in the merchant and mentor editors (`null` for a YouTube/link video). The learner view `GET /api/v1/learning/classes/:id` is only for enrolled learners and answers 404 to the merchant and tutors. Without `limit` it returns every chapter (the bab reorder needs them all); with `limit` it paginates
- `POST /api/v1/classes/:classId/chapters` — a new bab goes last unless `order` is sent
- `PATCH /api/v1/classes/:classId/chapters/:chapterId`
- `DELETE /api/v1/classes/:classId/chapters/:chapterId` — also removes its videos and resources; progress is re-evaluated
- `PUT /api/v1/classes/:classId/chapters/order` — `materi.edit`; the complete `chapter_ids` list in the new bab order (400 otherwise); returns the reordered chapters
- `PUT /api/v1/classes/:classId/chapters/:chapterId/order` — complete `video_ids` and `resource_ids` lists (`[]` when there are none)
- `POST /api/v1/classes/:classId/chapters/:chapterId/videos` — `videos`: 1–20 videos (also for one), each a `title` with either an https `youtube_url` (a link video; other video links are accepted too) or the `asset_id` of an upload of any file type (a file video, within the store level's per-file limit), plus optional `description` and `duration`. The unused field may be left out, `null` or `""`; both filled is a 400. There is no `source` field: it follows the filled field (responses still carry `source`). `data` is the list, stored after the last item in the order sent; if one video is invalid, the 400 names its title (`Video "Intro": …`) and none is stored; the storage quota counts the whole list
- `PATCH /api/v1/classes/:classId/chapters/:chapterId/videos/:videoId` — filling `youtube_url` or `asset_id` switches the video to that source; an empty one (left out, `null` or `""`) keeps the current link or file
- `DELETE /api/v1/classes/:classId/chapters/:chapterId/videos/:videoId`
- `POST /api/v1/classes/:classId/chapters/:chapterId/resources` — `resources`: 1–20 materials, each a `name` with an uploaded `asset_id` or an https `url`; `type` (`pdf`, `archive`, `image`, `file`, `link`) is derived from the file or the link, whatever is sent; `data` is the array of added materials
- `PATCH /api/v1/classes/:classId/chapters/:chapterId/resources/:resourceId` — `url` can change only on a link material
- `DELETE /api/v1/classes/:classId/chapters/:chapterId/resources/:resourceId`
- `GET /api/v1/classes/:classId/meetings` — `meeting.lihat`
- `POST /api/v1/classes/:classId/meetings` — `meeting.tambah`; live bootcamps only (400 for video classes); `title`, date `YYYY-MM-DD`, time `HH:mm` (Asia/Jakarta), optional https `live_url`, `duration_minutes` (1–1440) and `mentor_id` (the `mentor_id` of an active tutor of the class)
- `PATCH /api/v1/classes/:classId/meetings/:meetingId` — `meeting.edit`; `null` clears the content, link, duration and mentor
- `DELETE /api/v1/classes/:classId/meetings/:meetingId` — `meeting.delete`; soft delete; its attendance stops counting

Meeting responses include `duration_minutes` and `mentor {id, name}`. `status` is `upcoming` until the start plus the duration (180 minutes when unset) has passed, then `completed`. A live bootcamp that has meetings cannot become a video class.

- `GET /api/v1/classes/:classId/mentors` — tutors with name, email, avatar, role, and permissions
- `POST /api/v1/classes/:classId/mentors` — owner only; invite an active mentor account by email with a role; without a matrix every role gets `lihat` only in every area (a sent matrix's missing entries are `false`); the mentor is emailed "Kamu ditugaskan di kelas …"; 409 when already assigned
- `PATCH /api/v1/classes/:classId/mentors/:classMentorId` — owner only; a role change without a matrix resets the permissions to `lihat` only
- `DELETE /api/v1/classes/:classId/mentors/:classMentorId` — owner only; the tutor loses access immediately
- `GET /api/v1/classes/:classId/students`
- `GET /api/v1/classes/:classId/assignments` — any tutor of the class; submission counts; correct answers only for the owner and tutors with a `tugas` or `nilai` permission
- `POST /api/v1/classes/:classId/assignments` — `tugas.tambah`; future `due`, `file_upload` or `quiz` (1–100 `multiple_choice` or `essay` questions, 2–4 options per multiple-choice question), up to 10 ordered attached files as `resource_asset_ids` (or one as `resource_asset_id`; sent together, `resource_asset_id` must be the first id). Assignment lists, for tutors and learners, return `resources` (every file in order) and `resource` (the first)
- `PATCH /api/v1/classes/:classId/assignments/:assignmentId` — `tugas.edit`; any field of the create body; `resource_asset_ids` or `resource_asset_id` replaces all attached files (`[]` or `null` removes them); submissions are kept, and once there are submissions the type and the quiz questions cannot change (409)
- `DELETE /api/v1/classes/:classId/assignments/:assignmentId` — `tugas.delete`; its scores leave the averages
- `GET /api/v1/classes/:classId/assignments/:assignmentId/submissions` — `nilai.lihat`; latest submission per learner with file link and answers
- `PATCH /api/v1/classes/:classId/submissions/:submissionId/grade` — `nilai.edit`; a file `score` 0–100, or quiz `essay_scores` up to each question's weight (the quiz score appears once every essay is scored); `feedback`
- `GET /api/v1/classes/:classId/grades` — `nilai.lihat`; scores per learner and assignment, learner and class averages
- `GET /api/v1/classes/:classId/attendance-summary` — `meeting.lihat`
- `GET /api/v1/classes/:classId/meetings/:meetingId/attendances` — `meeting.lihat`; no record counts as `alpa`
- `PATCH /api/v1/classes/:classId/meetings/:meetingId/attendances/:userId` — `meeting.edit`; `hadir`, `izin` or `alpa`
- `GET /api/v1/classes/:classId/certificate-settings` — `sertifikat.lihat`; defaults: manual, attendance 80, score 75, `delivery_mode` `template`; also `signature_url` (signed, 10 minutes), `default_class_name` (the class title) and `default_mentor_name` (the class's first mentor)
- `PATCH /api/v1/classes/:classId/certificate-settings` — `sertifikat.edit`; `delivery_mode` (`template` = the Pintar Pintar certificate, `link` = the merchant's own link, which needs `certificate_url`, an http(s) link); template fields `number_prefix` (up to 20 letters, digits, `.`, `/`, `-`; not `PP-CERT…`), `class_name` and `mentor_name` (up to 150, shown on the certificate only), `signature_asset_id` (any file type, 5 MB, private) and `show_score`. Omitted fields are kept; `null` or `""` clears one. `auto_issue`, `min_attendance_percent` and `min_score` (0–100) are deprecated: still validated, saved and returned, with no effect
- `GET /api/v1/classes/:classId/certificates` — `sertifikat.lihat`; status `issued` or `pending` (not sent yet) per learner, with `progress`, `attendance_percent`, `average_score`, `graded_assignments` and `assignment_count` for the merchant to decide; they do not gate issuing
- `POST /api/v1/classes/:classId/certificates/:userId/issue` — `sertifikat.tambah`; any enrolled learner without a certificate, whatever their progress, attendance or grades (409 when already issued); numbers `PREFIX-NNNN` counted per class and prefix when the class has a `number_prefix`, otherwise `PP-CERT-YYYY-NNNN` (Asia/Jakarta year); numbers are unique per class and never reused, and a prefix change applies to new certificates only
- `PUT /api/v1/classes/:classId/certificates/:userId/file` — `sertifikat.edit`; an uploaded file of any type up to 10 MB; for a learner without a certificate it also issues the certificate with that file (also needs `sertifikat.tambah`)
- `DELETE /api/v1/classes/:classId/certificates/:userId` — `sertifikat.delete`; withdraws the certificate
- `GET /api/v1/certificates/verify/:code` — **public**, for the certificate's QR code (30 lookups a minute per client); an issued certificate's number, date, learner name, class name, store name and logo, mentor name, and the final score when the class shows it; never email, user id or signature; 404 for an unknown or withdrawn certificate

Certificates have no requirements and are never issued automatically: the owner or a tutor with `sertifikat.tambah` sends each one (client decision, 2026-10-23).

An issued certificate (in the learner's class view and the merchant's list) has `delivery`: `link` in link mode (open `certificate_url`); in template mode `file` when a file was uploaded for it (`file_download_url`), otherwise `template`, whose `template` object holds what the frontend draws: number, date, learner name, class name, store name and logo, mentor name, signature link, `show_score` with `final_score`, and `verification_code` for the QR code. Before a certificate is issued there is no delivery, link or template data.

### Learning (enrolled learners and buyers)

Every route that needs a login requires an active enrollment or product access and answers 404 otherwise; the two `attendance` routes are public.

- `GET /api/v1/learning/classes/:id` — `post_purchase_instructions`, chapters, videos (`source`; YouTube id, or a signed `video_url` for file videos, valid 6 hours because the player keeps fetching it while playing; completion), files (a signed `download_url`, or the `url` of a link), meetings with live links and `my_attendance_status`, FAQ (`faqs`), progress, next video, certificate
- `POST /api/v1/learning/videos/:videoId/complete` — idempotent; returns progress and the next video
- `GET /api/v1/learning/classes/:classId/assignments` — without answer keys; own latest submission
- `GET /api/v1/learning/assignments/:assignmentId/quiz`
- `POST /api/v1/learning/assignments/:assignmentId/submit` — `file_asset_id` of an own upload (any file type; 500 MB); replaces before the due time (clearing the grade); a late first submission is accepted, a late change is 409
- `POST /api/v1/learning/assignments/:assignmentId/submit-quiz` — every question answered once; multiple choice is scored at once and essays wait for a tutor; a quiz with only multiple-choice questions is graded on submission
- `GET /api/v1/learning/classes/:classId/grades` — scores, feedback, Partisipasi and average
- `GET /api/v1/learning/meetings/:meetingId` — the check-in page (`/absensi`)
- `POST /api/v1/learning/meetings/:meetingId/check-in` — after the start; identity from the account (`name` or `email` is a 400); optional `feedback`
- `GET /api/v1/attendance/classes/:classId` — **public** attendance page (`/absensi/{classId}`): class, merchant, mentors, and the latest started meeting (or the next one); never the meeting link
- `POST /api/v1/attendance/classes/:classId/check-in` — **public**; `{name, email, feedback?}`; the email must belong to a learner enrolled in the class; checks in to the latest started meeting; 10 per 10 minutes per client; `feedback` only fills an empty note and never replaces one (the signed-in check-in replaces the learner's own feedback)
- `GET /api/v1/learning/digital-products/:id` — owned product with a signed download, also after the merchant deletes it

### File upload (S3 multipart)

- `POST /api/v1/upload/initiate` — `fileName`, `contentType` and, optionally, `fileSize` in bytes: a file larger than the caller may upload is then refused with 400 before any part is sent
- `POST /api/v1/upload/presigned-urls`
- `POST /api/v1/upload/complete` — `parts` lists each `ETag` with its `PartNumber` (an integer from 1 to 10,000); also registers the file and returns its `asset_id`; send it in the form field the file is for. The field checks the file when the form is saved. No field limits the file type: any file is accepted, with or without an extension (development-phase decision, 2026-11-05). Covers, logos, banners, landing backgrounds, the user photo and community group images (5 MB each; a cover list takes up to 5 files of 5 MB each) make the file public; class materials, assignment attachments, digital-product files and class videos (each up to the store level's per-file limit: 1, 5 or 10 GB, and within its storage quota), submissions (500 MB), community attachments (20 MB), certificate files (10 MB), certificate signatures (5 MB) and CVs (10 MB) make it private. A file used in a public field cannot go into a private one, or the reverse. Each field's size limit is in its Swagger description, and an oversized file gets a plain message such as "The file must be 5 MB or smaller". Private files are only served through signed links that expire after 10 minutes. The `contentType` sent to initiate is kept as the file type; a file that is not an image (SVG counts as not an image), video, audio or PDF is stored with `Content-Disposition: attachment`, so its public or signed link downloads it instead of opening it in the browser (objects stored before this rule keep their original headers). The file must be the caller's own finished upload: presigning or completing another user's key is a 403. `partsCount` is 1–10,000, and part upload URLs last 1 hour. Every upload, attached or not, has a size cap: 500 MB (the largest fixed field, a submission), or more for a caller that can attach files to a store's content (its own store, or a class it tutors as an active mentor): the store level's per-file limit (1, 5 or 10 GB), or, while the store is Pro, its level's storage quota (30, 100 or 200 GB). Complete checks the stored size; a larger object is deleted and answers 400 ("The file must be 500 MB or smaller"). A failed complete aborts the multipart upload, and a daily job (03.40 WIB) aborts multipart uploads under `uploads/` started more than a day ago, so their parts are not kept.

### Mentor

- `POST /api/v1/mentor/register` — the mentor fields plus `cv_asset_id` and `skill_certificate_asset_id` (any file type, 10 MB each), two different uploads of the caller; a new mentor signs up as a user first; also completes the mentor record of an accepted job applicant
- `GET /api/v1/mentors/:id` — **public**; `:id` is the mentor id (`mentor_id`); every active mentor of a live account; a mentor who has not completed the registration (such as an accepted job applicant) has `null` registration fields and an empty `expertise_list`
- `GET /api/v1/mentor/profile` — also for a mentor hired through a job posting before the registration: `registration_complete` is false and the professional fields and documents are null until `POST /api/v1/mentor/register` completes the record
- `PATCH /api/v1/mentor/profile` — 404 until the registration is complete
- `GET /api/v1/mentor/assignments` — merchant, product, and class tutor assignments (with role and permissions)
- `GET /api/v1/mentor/dashboard` — stats, upcoming sessions, recent learner messages, class progress
- `GET /api/v1/mentor/classes` — assigned classes (Kelas-kelas) with `cover_url`, filterable by type and search
- `GET /api/v1/mentor/teaching-history` — teaching history (Kelas Mentor on the profile)
- `GET /api/v1/mentor/documents` — CV and skill certificate with download URLs that expire after 10 minutes; a mentor accepted through a job application before registering gets the CV of that application and no certificate (404 only for users who are not mentors)
- `PATCH /api/v1/mentor/documents` — `cv_asset_id` and/or `skill_certificate_asset_id`; the previous files are kept

### Karir (job board and mentor recruitment)

Merchants publish teaching vacancies; any logged-in user except the vacancy's merchant applies once per vacancy. Statuses: `review` → `interview` → `accepted` or `rejected` (a rejected applicant can still be accepted; acceptance is final). Accepting makes the applicant an active mentor (`is_mentor`), adds them to the merchant's mentor list, and, when the vacancy has a class, assigns them as its `assistant` tutor.

- `GET /api/v1/job-postings` — **public**; active vacancies of active merchants with `search` (title, merchant, category, skills), `location`, `category`, `contract_type`, `work_type`, paging, applicant counts, `is_new` (7 days), and the board totals
- `GET /api/v1/job-postings/:id` — **public**; 404 once closed or while the merchant is inactive
- Job responses carry `is_saved`: true when the signed-in caller saved the job, false without a token (the board and detail stay public)
- `GET /api/v1/job-postings/saved` — the caller's saved jobs ("Lowongan Tersimpan"), newest save first, paginated; each has the job fields plus `saved_at` and `is_open` (false once closed or removed; it stays listed until unsaved)
- `PUT /api/v1/job-postings/:id/save` — save an active job; saving again is a no-op; 404 for a closed or unknown job
- `DELETE /api/v1/job-postings/:id/save` — unsave; also succeeds when it was not saved
- `POST /api/v1/merchant/job-postings` — active merchants only; `category` is the Kategori Spesialisasi label of the form's selector (1–64 characters, no fixed list; the board filter matches it exactly), `Part-Time`/`Full-Time`, `Remote`/`Hybrid`/`On-Site`, optional free-text `location` and `salary` (`null` when not given), up to 20 skills, optional own `class_id`
- `GET /api/v1/merchant/job-postings` — own active vacancies
- `GET /api/v1/merchant/job-postings/:id`
- `PATCH /api/v1/merchant/job-postings/:id` — `class_id: null` unlinks the class; `location` and `salary` are cleared with `null` or `""`; closed vacancies cannot be edited
- `POST /api/v1/merchant/job-postings/:id/close` — permanent; applications are kept
- `POST /api/v1/job-postings/:jobId/apply` — name, email, WhatsApp, optional LinkedIn (`linkedin_url`, an http or https URL when sent; `null` in responses when not given), `cv_asset_id` (an upload of any file type up to 10 MB, or the applicant's mentor CV), optional note; 409 on a second application
- `GET /api/v1/job-applications` — Progress Lamaran; `status` filter, paginated; counts per status
- `GET /api/v1/merchant/job-applications` — filter by `job_id`, `status`, `search`; counts per status; `mentor_id` when the applicant is a mentor
- `GET /api/v1/merchant/job-applications/:id/cv` — signed CV link (10 minutes)
- `POST /api/v1/merchant/job-applications/:id/schedule-interview` — `interview_at` (ISO 8601 with offset) and `interview_url`; rescheduling replaces both
- `POST /api/v1/merchant/job-applications/:id/accept`
- `POST /api/v1/merchant/job-applications/:id/reject`
- `GET /api/v1/merchant/mentors` — accepted applicants plus the tutors of the merchant's classes, with `mentor_id`, class counts and ratings, and the page summary
- `GET /api/v1/merchant/mentors/:userId` — the mentor's classes with students, ratings, and review counts

### Automatic emails

The backend emails users when these events happen. Every email has an HTML part and a plain-text part, in Indonesian (placeholder wording), with times in WIB and amounts in Rupiah:

| Email                                                                                             | To                                                                                                    | When                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Menunggu pembayaran                                                                               | buyer                                                                                                 | a paid order's Duitku invoice is created (payment link and deadline)                                                                                                                                                                                                                                                                                                                                                                                           |
| Pembayaran berhasil                                                                               | buyer                                                                                                 | the order is paid, including free orders, unless `email_order_paid` is off; lists items and each item's `post_purchase_instructions`                                                                                                                                                                                                                                                                                                                           |
| Pesanan kedaluwarsa / Pembayaran gagal                                                            | buyer                                                                                                 | the 60-minute expiry closes the order / Duitku reports a failure                                                                                                                                                                                                                                                                                                                                                                                               |
| Pembayaran baru diterima                                                                          | each merchant in the order                                                                            | the order is paid, unless the merchant turned `email_new_sale` off; its own net amount, items and a button to the merchant dashboard                                                                                                                                                                                                                                                                                                                           |
| Pendaftaran merchant kamu berhasil                                                                | merchant owner                                                                                        | immediate registration succeeds unless `email_merchant_registered` is off; once per new merchant, never a historical backfill                                                                                                                                                                                                                                                                                                                                  |
| Saldo siap ditarik                                                                                | merchant                                                                                              | settlement makes paid-order income withdrawable; amount credited and order count, once per merchant/run, unless `email_cashflow_success` is off                                                                                                                                                                                                                                                                                                                |
| Laporan mingguan                                                                                  | merchant                                                                                              | Mondays from 08.00 WIB (hourly until 23.00, once per store and week), for the Monday–Sunday that ended: net income and change vs the week before, transactions, buyers, top 3 items, new reviews and average, withdrawable balance (dashboard figures); unless `email_weekly_report` is off or the week had no sale and no review                                                                                                                              |
| Hasil level, Peringatan, Produk dihapus                                                           | merchant                                                                                              | each monthly level evaluation, inactivity warning and removal                                                                                                                                                                                                                                                                                                                                                                                                  |
| Penarikan saldo diajukan                                                                          | merchant                                                                                              | a withdrawal request                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Menunggu pembayaran Pro Subscription / Pro Subscription aktif / Pembayaran Pro Subscription gagal | merchant                                                                                              | a Pro invoice is created / paid / failed, once per transaction; only the success confirmation respects `email_pro_paid`; invoice and failure notices remain unchanged                                                                                                                                                                                                                                                                                          |
| Pro Subscription berakhir / belum diperpanjang / telah berakhir                                   | merchant                                                                                              | a daily job from 08.00 WIB: 7 days before the Pro time ends ("berakhir pada" the end date); on the end date and the next 6 dates ("belum diperpanjang dan akan berakhir pada" the end date plus 7 days); on that date ("telah berakhir", the benefits no longer apply); once per store and day, regardless of switches; a renewal stops the rest. Buttons: Perpanjang Pro, then Daftar Ulang Pro (to the merchant dashboard until the frontend has a Pro page) |
| Penarikan saldo berhasil / gagal diproses                                                         | merchant                                                                                              | a job every 10 minutes detects success/failed withdrawals, once per outcome, from 2026-10-05 within 60 days; success respects `email_cashflow_success`, failures always send without promising a refund; suppressed successes never replay                                                                                                                                                                                                                     |
| Rekening pencairan diubah                                                                         | merchant                                                                                              | a payout account is added, changed, deleted or made primary (masked number)                                                                                                                                                                                                                                                                                                                                                                                    |
| Atur ulang kata sandi                                                                             | user                                                                                                  | a password reset request (link valid 60 minutes; the token is removed from the stored email once sent)                                                                                                                                                                                                                                                                                                                                                         |
| Kata sandi diubah                                                                                 | user                                                                                                  | a password change or a reset                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Lamaran: terkirim, jadwal wawancara, diterima, belum diterima                                     | applicant (the application's email)                                                                   | apply / schedule or reschedule / accept or reject; controlled independently by `email_application_submitted`, `email_interview_scheduled` and `email_application_result` on the applicant account, even when its contact address differs                                                                                                                                                                                                                       |
| Lamaran baru                                                                                      | the posting's merchant owner                                                                          | a mentor applies, unless the owner turned `email_new_applicant` off; the applicant's name, the position and the time, without contact details                                                                                                                                                                                                                                                                                                                  |
| Kamu ditugaskan di kelas …                                                                        | the mentor                                                                                            | the class owner adds them as a tutor in Atur Tutor (not on acceptance, whose email names the class); class, store and role; once per assignment, regardless of switches                                                                                                                                                                                                                                                                                        |
| Pengumuman baru di kelas …                                                                        | the class's learners (active enrollment), the merchant and the other active tutors, except the author | a merchant/tutor creates a Pengumuman thread; one email per eligible non-author, respecting the resolved learner/mentor/merchant announcement switch; other badges, comments and edits send nothing                                                                                                                                                                                                                                                            |
| Jadwal sesi baru / diubah / dibatalkan                                                            | enrolled learners                                                                                     | a bootcamp meeting is created; its date, time, duration or link changes; or it is deleted                                                                                                                                                                                                                                                                                                                                                                      |
| Sesi dimulai 1 jam lagi / Kamu mengajar 1 jam lagi                                                | enrolled learners / the meeting's mentor                                                              | a job every 5 minutes, for bootcamp meetings starting in more than 10 and at most 60 minutes; once per recipient and start time (a moved meeting is reminded again); a user who is both gets the mentor email                                                                                                                                                                                                                                                  |
| Tugas dinilai                                                                                     | learner                                                                                               | a submission is graded                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Sertifikat terbit                                                                                 | learner                                                                                               | a certificate is issued                                                                                                                                                                                                                                                                                                                                                                                                                                        |

How sending works:

- Each email is written to the `email_outbox` table in the event's own transaction, under a savepoint, so an email problem never fails the event. A deduplication key per event means a repeated Duitku callback or job never queues it twice.
- A background job sends due emails every 30 seconds. A temporary SMTP failure (connection, login, 4xx) is retried after 1, 5, 15, 60 and 360 minutes; a permanent rejection (5xx for the recipient or message) or a sixth failure marks it `failed`.
- Each email expires 3 days after it was queued; an awaiting-payment email at its payment deadline and a meeting email when the meeting starts. Expired emails are `discarded`, not sent late. Sent, failed and discarded rows are deleted after 90 days.
- Until `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD` and `MAIL_SENDER` are all set, nothing is sent and the app logs one warning naming the missing variables; emails keep waiting until they expire.
- Mail to domains that cannot receive it is `discarded` with "Test address: not delivered" instead of sent: `example.com`, `example.net`, `example.org` and their subdomains, anything under `.example`, `.test`, `.invalid` or `.localhost`, the testers' `demo.pintarpintar.id` and the simulated users' `sim.pintarpintar.id`. Such mail would only bounce. `MAIL_DELIVER_TEST_ADDRESSES=true` sends it anyway, for a local mail sink only.
- Links point to `https://pintarpintar.id`; `FRONTEND_URL` overrides that for another environment. The header logo is a transparent white PNG the API serves at `https://api.pintarpintar.id/email-assets/logo-white.png` (from `src/api/email/assets`), so a mail app that recolours the header in dark mode shows no box around it; `API_PUBLIC_URL` overrides that address. A URL setting that is not an http(s) URL is ignored with one warning. Emails ask for the light colour scheme, which Apple Mail respects; the Gmail app may still darken them.
- Internal request emails (a new help ticket, merchant Pro request, certification request or merchant registration request) go to `info@pintarpintar.id`; `INTERNAL_NOTIFICATION_EMAIL` overrides that address, for example so a development server does not write to the production inbox. A value that is not one valid address is ignored with one warning. The recipient is fixed when the email is queued.
- Templates live in `src/api/email/templates/`, one file per email; the wording can change there without touching the logic.
- The SQL log never shows the parameters of statements on `email_outbox` or `password_reset_tokens` (`[redacted]`), so queued payloads and reset tokens stay out of the logs.

### Class discussions

Open to the class's merchant owner, its active assigned mentors, and enrolled learners (anyone else gets 404); learners can reply but not start threads (403).

- `GET /api/v1/discussions/threads` — `class_id` query parameter (required); paginated, newest first; each thread carries all its comments
- `POST /api/v1/discussions/threads` — `badge` defaults to `Tanya Jawab`
- `POST /api/v1/discussions/comments`

## Swagger

```bash
http://localhost:3001/api        # UI
http://localhost:3001/api-json   # OpenAPI JSON, e.g. for the frontend's generated client
```

Swagger is served locally and by the development image, and not in production: it is off when `NODE_ENV` is `production` and `ENV_FILE` is not `.env.dev`. Both images set `NODE_ENV=production`; the development image loads `.env.dev` and the production image (`Dockerfile.prod`) `.env.prod`, so no setting is needed. `SWAGGER_ENABLED=true` or `false` overrides that (another value is ignored with a warning). Generate the frontend client from the development API or a local one.

## HTTP security

- CORS: only listed browser origins may read API responses. `CORS_ORIGINS` (comma-separated origins such as `https://pintarpintar.id`, no path) replaces the default `https://pintarpintar.id`, `https://www.pintarpintar.id`, `https://dev.pintarpintar.id` and `http://localhost:3000`; outside production (`NODE_ENV` not `production`) any `http://localhost`, `127.0.0.1` or `[::1]` port is allowed too, for a frontend started locally on another port. Invalid entries are ignored with a warning. Calls without a browser origin are not affected: the Duitku callback, the frontend's server-side calls (home sections, the `/api/backend` proxy), the mobile apps, scripts and Postman. Requests from another origin still reach the API; the browser just does not let that page read the answer. No cookies are used, so no credentials are allowed.
- Every response carries `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` and `Referrer-Policy: no-referrer`, and no `X-Powered-By`. There is no Content-Security-Policy: the API answers JSON, and the Swagger UI needs its inline script.

## Observability (OpenTelemetry + Jaeger)

Tracing is initialized in [src/tracing.ts](src/tracing.ts) and loaded before Nest bootstrap from [src/main.ts](src/main.ts).

1. Start local dependencies and Jaeger:

```bash
$ docker compose --env-file .env.local up -d postgres redis jaeger
```

2. Make sure your env points to Jaeger's OTLP HTTP endpoint:

```bash
OTEL_ENABLED=true
OTEL_SERVICE_NAME=pintar-pintar-be
OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318/v1/traces
```

3. Run API and open Jaeger UI:

```bash
$ yarn start:local
# http://localhost:16686
```

4. Hit any API endpoint (for example from Swagger), then search traces in Jaeger with service `pintar-pintar-be`.

**Database log.** With `NODE_ENV=production` (the Docker image's runtime stage), the log never shows SQL parameter values. It shows:

- failed statements, with the SQLSTATE code and the constraint, table or column (not the message, which can quote values);
- statements slower than 400 ms, with their duration;
- TypeORM warnings and migration runs.

Successful statements are not logged. In development every statement is logged with its values, except that statements on `email_outbox` and `password_reset_tokens` show `[redacted]`. Traces carry statement text but no values.

**Error log.** Every error response is one line from the `HTTP` logger: `<status> <METHOD> <path>`, without the query string, request body or headers.

- A 4xx is a warning with the message the client received, without a stack.
- A 5xx is an error with its stack. In production a database error shows its SQLSTATE code and constraint or table instead of the database message, which can quote values.

## Required checks before pushing

Run these commands on the merged state of `development` before pushing. `npm test` alone is not sufficient: it does not compile files that no spec imports, so build-only errors can pass tests and fail on `npm run build`. Jest transpiles without type checking (ts-jest `isolatedModules`, needed to load the ESM-only `htmlparser2` packages that `sanitize-html` 2.18 uses), so the specs are type-checked by `tsc`.

```bash
$ npm run build
$ npx tsc --noEmit -p tsconfig.json
$ npm test
```

`npm run test:e2e` fails before running on Node 26 (a dependency uses the removed `SlowBuffer`); run it on Node 20 or 22.

Database schema changes require a reviewed TypeORM migration in `src/database/migrations/pintar-pintar/`. Runtime synchronization is disabled (`synchronize: false`) and must stay disabled: it previously dropped foreign keys, unique constraints, and indexes on the shared database. Pending migrations run automatically when the application starts (`migrationsRun: true`), so every entity change must ship with its migration in the same commit, or the application fails with a missing-column error.

Write migrations so they succeed both on a database built only from migrations and on one where the objects already exist (`IF NOT EXISTS`, catalog checks). Declare identifier columns with an explicit `type: 'uuid'`; an untyped `@Column({ name: 'x_id' })` maps to `varchar`.

## Create Migration

Write migrations by hand in `src/database/migrations/pintar-pintar/`, named `<timestamp>-<what-it-does>.ts`, idempotent (`IF NOT EXISTS`, catalog checks) and guarded: check existing data before adding a constraint, and abort with a clear message instead of failing halfway. `migration:generate` is not used, because entities describe columns only; constraints and indexes live in the migrations.

```bash
# apply to the local database, then check the status
$ npm run db:local:migrate
$ npm run db:local:status
```

Verify each migration locally on a database built only from migrations and on a copy of the shared schema. It must converge to the same schema, and a second run must be a no-op. `migration:revert` must restore the previous schema.

## Deployment and environment

Every variable the running application uses is listed in `.env.example` (Compose also takes optional `LOCAL_JAEGER_*` ports).

**Settings file in the image.** The `Dockerfile` copies the development settings file `.env.dev` (not `.env`) into the image and sets `ENV_FILE=.env.dev`, so create `.env.dev` in the build directory first. Git ignores every `.env.*` file except `.env.example`. Build for the server's platform:

```bash
$ docker buildx build --platform linux/amd64 -f Dockerfile -t <image>:<tag> . --load && docker push <image>:<tag>
```

The container must not set `ENV_FILE` to a file the image does not carry. Portainer keeps a container's environment, including values that came from an earlier image, when it redeploys with a new one; with a wrong `ENV_FILE` no settings load and the startup stops with "JWT_ADMIN_KEY must be set to sign and verify tokens".

**Required:**

- `DB_*`.
- `JWT_ADMIN_KEY`: the application refuses to start without it. Changing it signs every user out.
- The S3 settings (`AWS_*`) for uploads and private files.
- `ASSET_PUBLIC_BASE_URL`: responses carry image URLs only (no storage keys), so without it every avatar and cover is `null`; the application logs an error at startup when it is missing.
- The six `PAYMENT_*` settings, or paid checkout answers 503.

**Optional:**

- `PAYOUT_ACCOUNT_ENCRYPTION_KEY`: never change or remove it once used.
- `JWT_EXPIRES`: token lifetime (default `30d`).
- `ADMIN_USER_IDS`: comma-separated user ids allowed on admin routes (the internal request lists, all help tickets, daily transaction analytics). Empty or unset means nobody, so internal staff need it set to read those lists.
- `NODE_ENV`: `production` limits the database log to failures, slow statements (over 400 ms), warnings and migrations, without parameter values (see Observability); it is also the traces' environment name. The Docker image sets it.
- `DB_POOL_MAX` (optional): database connections per instance, a whole number from 1 to 90 (default 20); an invalid value stops the startup. A heavy page runs several queries at once, so a small pool queues requests under load.
- The `OTEL_*` tracing settings. Tracing is on by default and exports to `http://localhost:4318/v1/traces`; set `OTEL_ENABLED=false` (or `OTEL_SDK_DISABLED=true`) to turn it off.
- `ENV_FILE`, which selects the env file (default `.env`; the Docker image sets `.env.dev`). With `NODE_ENV=production`, any file other than `.env.dev` also turns Swagger off (see Swagger).
- `SWAGGER_ENABLED` (`true` or `false`): overrides whether Swagger is served (default: off only in production, see Swagger).
- `CORS_ORIGINS`: comma-separated browser origins allowed to call the API (default: the production, `www`, dev and `http://localhost:3000` frontends; see HTTP security). Set it only for another frontend address.
- The five email settings (`MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_SENDER`): without them the app runs and emails wait in the queue (see Automatic emails). `FRONTEND_URL` is optional (default `https://pintarpintar.id`), and so is `API_PUBLIC_URL` (default `https://api.pintarpintar.id`). When the login mailbox differs from the sender address (for example `mail@` sending as `info@`), the mail server must allow it, for example as an alias. Deliverability also needs the sending domain's SPF, DKIM and DMARC records and the server's reverse DNS.
- `INTERNAL_NOTIFICATION_EMAIL` (optional): the one address that receives internal request emails (default `info@pintarpintar.id`).
- `FIREBASE_PROJECT_ID` (`pintarpintar-107a8`): turns on Google sign-in (`POST /api/v1/auth/google` answers 503 without it). It is not a secret, and no service-account key is needed: tokens are checked against Google's published keys, so the server needs outbound HTTPS to `www.googleapis.com`.
- `MASTER_PASSWORD_HASH` (development and testing only; **remove it before production**): the bcrypt hash of the master password for sign-in, never the password itself. `npm run master-password:hash` asks for the password twice without showing it (at least 12 characters) and prints the line to paste, with the hash base64url-encoded: a plain bcrypt hash is full of `$`, which the startup's `dotenv-expand` (and Docker Compose or Portainer) read as variables, so it would arrive empty or broken. A plain hash still works when set as an environment variable that nothing expands. Every startup logs its state from `MasterPassword`: "is not set: master password sign-in is off" (unset or blank, sign-in works as before), an error for a value that is not a bcrypt hash (left off), or a warning while it is on. To change the password, generate a new line; to turn it off, delete the line.
- `REDIS_*` is not used: Redis is not wired into the application.

**Deploy steps:**

1. Before the first deploy to a database that does not yet have `1790840000000-restore-schema-integrity`, run that migration's read-only precondition check against it (`preconditions.sql` of the archived `restore-shared-schema-integrity` OpenSpec change, kept in the local OpenSpec workspace, not in this repository). Pending migrations then run automatically at startup (`migrationsRun: true`), and a migration whose guard fails stops the startup with its message.
2. The gateway posts payment notifications to `PAYMENT_CALLBACK_URL`, which must be `https://<api-host>/api/v1/payments/duitku/callback`. It must be public on port 80 or 443, and Cloudflare must let `POST /api/v1/payments/duitku/callback` through without a bot challenge. Unpaid orders expire every minute, and settlement runs every 30 minutes.
3. Withdrawals are processed manually:
   - after transferring, set the payout's `status` to `success`;
   - when a transfer fails, set it to `failed` and add the amount back to the merchant wallet's `earning_balance` and `settled_balance`.

## License

Nest is [MIT licensed](LICENSE).
