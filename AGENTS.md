# BudgetTracker — Agents & Architecture Guide

## Project Overview

**BudgetTracker** is a free, source-available personal finance management system (Apache 2.0 + Commons Clause)
with multi-currency support and advanced analytics. Built with a modern stack: FastAPI backend, React frontend,
PostgreSQL and Redis. The interface is a custom "liquid glass" design system — tokens, components, charts and
motion are all in the repository, no component library for the visual layer.

## Architecture

### Layered Architecture (Backend)

Each domain module follows a consistent layered pattern:

```
┌─────────────────────────────────────────────────┐
│  Router (HTTP layer)                            │
│  - FastAPI endpoints                            │
│  - Request/response models                      │
└───────────────────┬─────────────────────────────┘
                    │
┌───────────────────▼─────────────────────────────┐
│  ViewSet (orchestration)                        │
│  - Business logic coordination                  │
│  - Permission checks                            │
└───────────────────┬─────────────────────────────┘
                    │
┌───────────────────▼─────────────────────────────┐
│  Service (business logic)                       │
│  - Domain rules                                 │
│  - Transaction management                       │
└───────────────────┬─────────────────────────────┘
                    │
┌───────────────────▼─────────────────────────────┐
│  DAO (data access)                              │
│  - Database queries                             │
│  - SQLAlchemy models                            │
└─────────────────────────────────────────────────┘
```

### Domain Modules

1. **`src/users/`** — authentication (email/password, JWT in httpOnly cookies), email verification, sessions, Telegram link, Web Push subscriptions
2. **`src/finance/`** — accounts, categories, transactions, tags, templates, auto-rules, currency rates
3. **`src/analytics/`** — read-only reporting: summary, timeseries, category shares, account activity, category × month matrix
4. **`src/crypto/`** — crypto accounts, on-chain sync of watched addresses, CoinGecko prices
5. **`src/admin/`** — superuser endpoints
6. **`src/notifications/`** — email / push / Telegram delivery

Shared infrastructure lives next to the domains: `src/cache.py` (Redis), `src/viewset.py` (base viewset),
`src/permissions.py`, `src/exceptions.py`, `src/celery.py` (background workers, started with the `workers` profile).

### Key Design Decisions

- **Isolation by ownership**: all financial data filtered by `user_id` — cross-user access returns 404
- **Base currency normalization**: all analytics calculated in the user's base currency with personal exchange rates
- **Base period**: `users.default_period` stores a PeriodPicker preset ("thisMonth", "last30Days", …; see
  `users.schemas.DEFAULT_PERIODS` and `PERIOD_PRESETS` on the frontend). Overview and Analytics open with it;
  the URL `period` param on the analytics page overrides it, so a bare report link keeps the reader's own window
- **Cache strategy**: analytics aggregates cached for 60 s; category tree cached for 600 s with scope invalidation on writes
- **Fully free**: no paid tiers or limits, every feature is available to every user
- **JWT in httpOnly cookies**: no localStorage tokens; access token lives 15 minutes, refresh token 30 days
- **Account scope in analytics**: every analytics endpoint accepts `account_ids`; an empty list keeps the default
  statistics scope (all accounts except those excluded from statistics), a non-empty list asks for exactly those
  accounts — and an explicitly named account counts even if it is excluded from statistics

## Frontend

### Structure

```
frontend/src/
├── app/              # Bootstrap, router, session gate (AppRoot, main, SessionGate)
├── api/              # Typed API client: one module per domain + DTO mappers
├── store/            # Zustand stores (auth, finance, records)
├── hooks/            # useApiQuery, useTheme
├── __pages__/        # Route screens (Dashboard, Accounts, Records, Analytics, …)
├── __entities__/     # Account / Category / Transaction domain UI
├── __widgets__/      # Composed widgets (layout)
├── components/
│   ├── glass/        # GlassSurface, GlassBackdrop — the material itself
│   ├── charts/       # Custom SVG charts on d3-scale / d3-shape
│   ├── motion/       # Motion primitives (Stage, FadeIn, AnimatedNumber, Pressable…)
│   ├── layout/       # AppShell, TopBar, TabBar, SideRail, MoreSheet, Switchers
│   ├── data/         # Amount, PeriodPicker, AccountCard, …
│   ├── filters/      # FilterPanel
│   ├── records/      # Record dialogs, list motion
│   ├── settings/     # Settings layout
│   └── ui/           # Button, Card, dialogs, overlays, toast, toggles, field, DatePicker, empty-state
├── __shared__/       # Types, constants, utilities, motion tokens
├── styles/           # theme.css (tokens), globals.css, fonts
└── i18n/             # Russian / English locales
```

### Design system — "Liquid Glass"

**One source of truth: `frontend/src/styles/theme.css`.** Palette, surfaces, text, accent, semantic amounts,
glass, typography, radii/spacing and motion are CSS variables. `tailwind.config.js` maps those variables to
utilities; components read the tokens and never hardcode a colour, shadow, radius or duration of their own.

- **Themes**: light / dark / system through `useTheme`; the dark theme is the `.dark` class on `<html>`.
  `?theme=light|dark|system` in the URL overrides the stored preference — that is the QA/screenshot path.
- **Glass material**: `glassClass()` and `GlassSurface` in `components/glass/`; the refraction SVG filters are
  rendered once by `<GlassFilters />` in `app/AppRoot.tsx`. Do not restyle glass ad hoc — animate *inside* a
  glass surface instead.
- **Motion**: CSS tokens live in the motion block of `theme.css`; the JS mirror is
  `__shared__/motion/tokens.ts` (durations, easings, springs, reduced-motion table). Components animate through
  the primitives in `components/motion/` — `Stage`/`StageItem` (cascade), `FadeIn`/`PageEnter`,
  `AnimatedNumber`, `Pressable`, `LoadingDots`/`Shimmer`, `useStep` (sheet drag), `ScrollHost`.
  `<MotionConfig reducedMotion="user">` in `AppRoot` is the global safety net; every new animation still needs
  its own reduced-motion path. Animate transform and opacity only, and never invent a duration or curve.
- **Charts**: `components/charts/charts.tsx` — `LineChart`, `BarChart`, `ValueBarChart`,
  `StackedAreaChart`, `StackedBalanceChart`, `WaterfallChart`, `DeltaBarChart`, `DonutChart`,
  `CalendarHeatmap`. They are hand-built SVG on `d3-scale` / `d3-shape`; there is no charting library in the
  bundle, so a new chart is a memoized component in that file that reuses the shared padding, scale and tooltip
  helpers. The tooltip measures itself and clamps to the chart frame; hover targets the whole scrollable row.
- **Tints carry their alpha in the token**: an opacity modifier on a token colour
  (`bg-accent/12`, `bg-surface-1/85`, `text-fg-tertiary/70`) generates **no CSS at all** — Tailwind only
  applies `/NN` to a colour with an `<alpha-value>` hook, and every token here is a plain `var(--x)`
  string. The class looks right in the source and paints nothing, which is how the rail lost its active
  plate. Use a token that has the alpha baked in (`bg-accent-soft`, `bg-surface-hover`) or add one to
  `theme.css`; do not reach for `/NN`.
- **Two-line charts and the dashed line**: `LineChart` takes `series` for more than one line
  (`ChartSeries`: `key`, `name`, optional `color`, `dash`, `area`, `width`); `dashedKey` is the short form for
  one solid line plus a dashed companion (the balance forecast). A dashed line must not be normalised with
  `pathLength={1}` — the dash pattern is given in pixels, and at `pathLength=1` a `6 4` pattern stretches over
  the whole path and reads as solid. The solid line also ends on the boundary point the dashed line starts from,
  otherwise the curve looks broken where history stops.
- **Forms and dates**: use `components/ui/date-picker.tsx` (`react-day-picker` + the shared `.rdp-glass`
  calendar) for a single date and `components/data/PeriodPicker` for ranges. Never use
  `<input type="date">` — the native widget is inconsistent across browsers and platforms.

### State and data flow

- **Stores (Zustand)**: `auth` (session, current user), `finance` (accounts, categories, currencies),
  `records` (transaction list, filters, mutations).
- **Reads** go through `useApiQuery` (`hooks/useApi.ts`); data shared between pages lives in a store.
- **Records**: `records.create` posts, reloads accounts, reloads the list (the server owns the order) and then
  calls `announceArrival(id)` so the list can highlight and scroll to the new row — see
  `components/records/list-motion.tsx`.
- **Analytics page state lives in the URL** (`__pages__/Analytics/url-state.ts`): tab, period and chosen
  accounts are parsed from and written to search params, so a report can be bookmarked or pasted to someone
  else. The page keeps no filter state of its own. `AccountFilter.tsx` is the account selector.

### Routing

`app/main.tsx` declares the routes: `/login`, `/register`, `/verify-email`, `/` (dashboard),
`/accounts`, `/accounts/:accountId`, `/records`, `/analytics`, `/subscriptions`, `/auto-rules`,
`/crypto`, `/settings/*`, `/admin`. Guarded routes go through `SessionGate`; `/admin` additionally
requires a superuser.

## Features

- Unlimited accounts and multi-currency support with personal rates
- Accounts can be excluded from statistics; an analytics request that names them explicitly still counts them
- Extended analytics:
  - Period comparison with trends
  - Category breakdowns (income / expense), account activity, category × month matrix
  - Per-account balance curves (`split_by_account`)
  - Data export capabilities

## API Endpoints

### Authentication
- `POST /api/auth/register` — create an account (sends a verification email)
- `POST /api/auth/login` — authenticate (sets the JWT cookies)
- `POST /api/auth/verify-email` — confirm the email with auto-login
- `POST /api/auth/logout` — invalidate the session
- Telegram Mini App: `POST /api/auth/telegram` — sign in with signed `initData`

### Finance
- `GET/POST /api/finance/accounts` — account CRUD
- `GET/POST /api/finance/categories` — category tree (cached)
- `GET/POST /api/finance/transactions` — transaction management
- `GET /api/finance/currencies` — currency catalog
- `PUT/DELETE /api/finance/currencies/{code}/rate` — personal rates

### Analytics
All endpoints accept `start_date`, `end_date` and `account_ids` (repeated query parameter).

- `GET /api/analytics/summary` — period totals with comparison (`compare=true`)
- `GET /api/analytics/timeseries` — balance or cash-flow series (`metric`, `group_by`, `split_by_account`)
- `GET /api/analytics/by-category` — category shares (`rollup`)
- `GET /api/analytics/by-account` — account turnover
- `GET /api/analytics/matrix` — category × month report

## Development Workflow

### Running locally

```bash
# Start all services (postgres, redis, backend, frontend)
docker compose up --build

# Access points
# Frontend: http://localhost:5173
# Backend API: http://localhost:8000
# Swagger docs: http://localhost:8000/docs
```

### Frontend outside Docker

```bash
cd frontend
npm install
npm run dev            # Vite proxies /api to http://localhost:8000
```

### Quality gates

```bash
# Frontend: types, lint, production build
cd frontend && npx tsc --noEmit && npx eslint src --max-warnings=0 && npm run build

# Backend tests (inside the container)
docker compose exec backend python -m pytest tests -q
```

### Database Migrations

```bash
docker compose exec backend alembic upgrade head
docker compose exec backend alembic revision --autogenerate -m "description"
docker compose exec backend alembic downgrade -1
```

### Testing

```bash
docker compose exec backend python -m pytest tests -q
docker compose exec backend python -m pytest tests/finance -q
docker compose exec backend python -m pytest --cov=src tests
```

### Demo Data

```bash
docker compose exec backend python -m scripts.seed_demo
docker compose exec backend python -m scripts.seed_demo --reset
```

Default credentials are printed by the script or live in `frontend/src/__shared__/constants/demo.ts`.

## Key Implementation Details

### Currency Conversion

All monetary calculations use the formula:

```python
amount_base = amount * rate_to_base / base_rate
```

Where:
- `rate_to_base` — personal rate if set, otherwise catalog rate
- `base_rate` — rate of the user's base currency (e.g. BYN/USD)

The catalog itself is anchored to USD: `currencies.exchange_rate_to_base` is the price of one unit in
dollars, and any absolute rate must follow that convention (a sale/analysis layer divides by the base row).

### Daily Currency Rates

`backend/src/finance/rates.py` keeps the catalog fresh from **myfin.by** (the National Bank rates page —
the site has no JSON API, so the HTML table is parsed). A background loop started in the app lifespan
pulls at most twice a day, and the superuser endpoint `POST /api/finance/currencies/refresh` forces a pull.
Fetched BYN quotes are converted through the dollar row; a currency the source skips keeps its old rate.
Each refreshed row records `rate_source` ("myfin.by") and `rate_updated_at`, which the currencies screen
shows under the table. A manual rate edit clears both, and personal rates never credit the source.

### Cross-currency Transfers

A transfer carries two figures: `amount` debited in the source account's currency and `transfer_amount` credited
in the destination one. The service resolves the credit at the personal rates and **writes it into the record**
(`_transfer_credit` in `finance/service.py`), using the client's figure when the bank gave its own rate; a
same-currency transfer keeps it empty, because there the credit is the debit. Leaving it empty for a real
conversion made every reader re-derive the number, and the records list — which only had the debit — printed it
under the destination currency: "100 $ = 100 ₽". The record dialog fills the received amount as the debited one
is typed ("Курс: 1 USD = 3,03 BYN · можно поправить"); a figure typed by the reader wins and stops the follow.

### Transfer Fees

A transfer can carry an optional `transfer_fee`. The service does not fold it into the transferred amount:
it writes a **separate expense record** on the source account under «Финансовые расходы → Сборы, комиссии»
(created on first use) and mirrors the figure in `transactions.transfer_fee`. That fee record points back via
`fee_for_transaction_id`, so editing the fee rebuilds it, clearing it removes it, and deleting the transfer takes
it along — every path rolls back the account balance, because balances are maintained in the service, not by
cascades. A fee is an ordinary expense: it shows up in lists and reports, while the transfer itself stays excluded.

### Subscription Charges

A tracked subscription bills in the **account currency**: a USD-priced service attached to a RUB account
writes a RUB record (converted with the same personal/catalog rates the rest of the app uses), so the amount
can be edited later like any other record. The subscription's own figure is kept on the record in
`service_sub_amount` / `service_sub_currency_id` and shown muted next to the amount in the list.
`collect_due` skips (subscription, date) pairs that already have a record, so nothing bills twice.

Both the Subscriptions and the Auto-rules page open with **Upcoming charges**
(`components/data/UpcomingCharges.tsx`): the **three nearest charges**, one row per charge — date, name, amount in the
base currency, and the three summed in the header. Each rule's `next_payment_date` is expanded by its own frequency
(daily/weekly/monthly/quarterly/yearly) and the three earliest dates across all rules win, so a weekly rule cannot
fill the list by itself while a yearly one sits months away. There is no chart and no 30-day window: three dates read
faster than a bar strip and answer the same question. Computed on the client from the rules the page already loads —
no extra request.

Reminders (Telegram + Web Push) fire at 12:00 of "due date − `user.reminder_days_before`" in the user's
timezone and stay open for one day. A chat id of 0 or -1 is a seed/test placeholder, not a link: those accounts
are treated as "Telegram not connected", and a push subscription that answers 401/403 (stale VAPID keys) is
deleted instead of being retried forever. `service_sub_reminders` is the per-(subscription, due date) dedup log.

### Amount Filter

The records filter compares `transactions.amount` — the figure in the **account's currency**, not in the
base one — so "100…500" means 100–500 in each record's own currency unless the currency filter narrows it to
one. `components/filters/AmountRangeFilter.tsx` is the control: two typed bounds (an empty field means "no
limit on this side") that commit once the typing pauses. There is no slider: a fixed 0…5000 track showed no
numbers of its own and pushed every real amount into its first centimetre.

### Caching

- **Categories**: Redis, TTL 600 s, invalidated on every category or record change. Key pattern
  `bt:categories:{user_id}:…`.
- **Analytics**: summary, timeseries and category shares are cached for 60 s — charts must not hit the database
  on every render. Writes drop the affected scope.

### Transaction Exclusion Logic

A transfer is stored once, on the source account. The **records list** therefore counts it in both accounts'
history — filtering by account also matches `transfer_account_id` (`match_transfers_by_destination` in the DAO).
Aggregates keep the default: a transfer is counted once, on its source side.

Transfers are excluded from:
- Income / expense totals
- Category breakdowns
- Transaction counts

But included in:
- Balance calculations
- Balance series

### Account Scope in Analytics

`AnalyticsService._selected_account_ids` resolves the scope once per request:

- `account_ids` empty → the default statistics scope (accounts not excluded from statistics)
- `account_ids` non-empty → exactly those accounts; an account excluded from statistics is still counted
  because the user named it explicitly (a saved link to an "invisible" account must keep working)
- Transfers stay excluded from income / expense totals regardless of scope

## Deployment

### Production Build

```bash
cp .env.example .env
# Edit: DOMAIN, SECRET_KEY, POSTGRES_PASSWORD, ENVIRONMENT=PROD

docker compose -f docker-compose.prod.yml up --build -d
```

### Environment Variables

Critical for production:
- `SECRET_KEY` — JWT signing (minimum 32 chars)
- `POSTGRES_PASSWORD` — database password
- `ENVIRONMENT` — set to `PROD`
- `CORS_ORIGINS` — allowed frontend origins

## Troubleshooting

| Issue | Solution |
|-------|----------|
| Port conflicts | Override in `.env`: `BACKEND_HOST_PORT`, `FRONTEND_HOST_PORT` |
| Stale database | `docker compose down -v` (WARNING: deletes all data) |
| Migration errors | `docker compose exec backend alembic current` to check state |
| Frontend API errors | Check `VITE_API_PROXY_TARGET` and backend health (`/health`) |
| Cache issues | Redis restart or scope invalidation via the API |
| Theme looks wrong in QA | Add `?theme=light` / `?theme=dark` to the URL |

## Contributing

### Adding a New Domain Module

1. Create `backend/src/{module}/`
2. Implement the layers: `models.py`, `schemas.py`, `dao.py`, `service.py`, `viewsets.py`, `router.py`
3. Register the router in `backend/src/main.py`
4. Add permissions in `permissions.py`
5. Write tests in `backend/tests/{module}/`
6. Add an API client in `frontend/src/api/{module}.ts`
7. Add a store if the data is shared between pages

### Code Style

- **Backend**: Black formatter (line length 120), mypy, pytest
- **Frontend**: ESLint, Prettier, TypeScript strict mode; tokens from `theme.css`, never literal colours or timings
- **Commits**: Conventional commits (`feat:`, `fix:`, `docs:`, `refactor:`)

## Performance Considerations

- **Analytics queries**: aggregated at the database level, short-lived Redis cache
- **Category tree**: cached with scope invalidation, not re-fetched on every page
- **Transaction list**: paginated (default 50), server-side filtering
- **Charts**: SVG components memoized; the tooltip is the only per-frame work during hover

## Security

- **JWT**: httpOnly cookies, 15-minute access token, 30-day refresh token
- **Passwords**: bcrypt, work factor 12
- **Ownership**: all queries filtered by `user_id`; cross-user access returns 404
- **CORS**: restricted to configured origins
- **Rate limiting**: not implemented yet (TODO)

## Future Enhancements

- Bank statement import (CSV/OFX)
- Recurring transaction templates
- Budget limits per category
- Multi-user households
- Mobile app (React Native)
- Open banking API integration
