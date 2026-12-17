# CafeOS

Multi-tenant software for cafés and restaurants: QR table ordering, kitchen display, billing with GST,
printing, reservations, reports, and a platform admin to approve and manage cafés.

Next.js (App Router, TypeScript) · PostgreSQL + Prisma with Row-Level Security · Auth.js · Tailwind.

## Run it on your PC

Needs Node.js 22 and Docker Desktop.

```powershell
npm install
docker compose up -d
$env:PGSUPER_PASSWORD = "devpassword"; $env:PGPORT = "5440"; npm run db:setup   # first time only
npm run db:migrate
npm run db:seed       # demo cafés with two weeks of sales
npm run dev           # http://localhost:3000
```

**Using the app rather than changing it?** Run `npm run fast` instead of `npm run dev`. It spends a
few minutes building first, then every page opens quickly. Restart it after any code change.

### Demo logins (development only)

| Who | Email | Password |
| --- | --- | --- |
| Platform admin | admin@cafeos.in | Admin@12345 |
| Owner, Kaapi Katte | owner@kaapikatte.demo | Demo@12345 |
| Owner, Benne Mane | owner@bennemane.demo | Demo@12345 |
| Cashier | cashier@kaapi-katte.demo | Demo@12345 |
| Kitchen | kitchen@kaapi-katte.demo | Demo@12345 |

Public pages: `/c/kaapi-katte` (menu and table booking). A table's ordering page is behind its QR code —
see **Tables → QR codes** in the dashboard.

To scan QR codes with a phone on the same Wi-Fi, set `NEXT_PUBLIC_APP_URL=http://<your-PC-IP>:3000`
in `.env` and restart `npm run dev`. The address changes when you change networks. Do not print the
final table cards until the site is on its own domain: each QR code has the address inside it.

## Roles

| Can… | Owner | Manager | Cashier | Waiter | Kitchen |
| --- | :-: | :-: | :-: | :-: | :-: |
| Café settings, printers, payment keys, coupons | ✓ | | | | |
| Staff accounts | ✓ | ✓ | | | |
| Edit menu and tables | ✓ | ✓ | | | |
| Mark dishes sold out | ✓ | ✓ | ✓ | ✓ | ✓ |
| Take and change orders | ✓ | ✓ | ✓ | ✓ | |
| Cancel orders | ✓ | ✓ | ✓ | | |
| Reservations | ✓ | ✓ | ✓ | ✓ | |
| Kitchen display | ✓ | ✓ | | | ✓ |
| Bill, discount and take payment | ✓ | ✓ | ✓ | | |
| Reports | ✓ | ✓ | own shift | | |

Cashier, Waiter and Kitchen are starting points; the owner can tick individual permissions per person.
The platform admin manages cafés and plans but has no café permissions of their own (support access is
through "impersonate", which is audited). The exact map is in `src/server/auth/permissions.ts`.

## How cafés are kept apart

Every tenant table is protected twice: a Prisma extension adds the café's id to each query, and
PostgreSQL Row-Level Security refuses other cafés' rows even for raw SQL. `npm run demo:isolation`
shows it; `npm run test:isolation` proves it.

## Tests

```bash
npm test               # unit, tenant-isolation and HTTP API tests
npm run test:e2e       # browser journey: register → approve → order → bill (uses installed Chrome)
npm run typecheck && npm run lint
```

## Where things are

| Folder | Contents |
| --- | --- |
| `src/app` | Pages and API routes |
| `src/server` | Business logic (everything that touches the database) |
| `src/lib` | Pure rules: money, GST, reservations, CSV, translations |
| `prisma` | Schema, migrations, demo seed |
| `print-agent` | Program for the café's counter PC |
| `docker`, `docs/DEPLOY.md` | Production setup |

## Not included yet

AI menu import, multiple branches, combo builder, editable email templates, Cloudinary/S3 storage
(files are on the server's disk), and delivery of SMS/WhatsApp/email without your own relay
(`NOTIFY_WEBHOOK_URL`). Kannada text should be proofread by a native speaker.
