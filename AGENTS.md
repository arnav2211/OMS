# CitSpray OMS — guide for AI coding agents

This is the live order management system of **Mangalam Agro / CitSpray** (aroma oils, Nagpur).
Real staff use it all day: telecallers make orders, packers pack, dispatch books couriers,
accounts checks payments. Every change you deploy is live for them immediately.
Claude Code also works on this repo, so other changes may land while you work (see "Git").

## Stack

| Part | Where | Notes |
|---|---|---|
| Backend | `backend/server.py` (FastAPI, one large file), `backend/stock_match.py`, `backend/flipkart_pdf.py` | MongoDB database `oms` (motor). All routes under `/api`. |
| Frontend | `frontend/` (React, CRA + craco, Tailwind, shadcn/ui in `src/components/ui`) | `@/` = `frontend/src`. API client `src/lib/api.js`. |
| Field tracking console | `track/` (static HTML/JS) | Served at https://track.mangalamagro.in |
| Field sales Android app | `android-field/` (plain Java WebView + location service) | Release with `android-field/release.sh`; APK at track.mangalamagro.in/field.apk |
| Live site | https://oms.mangalamagro.in | VPS `root@80.241.220.128`, SSH key `~/.ssh/oms_vps_ed25519` |

Server layout: repo at `/root/OMS`; docker containers `backend` (FastAPI, code at `/app`,
uploads `/app/uploads`) and `mongo` (DB `oms`); frontend build served from `/var/www/oms`.

## Git (read before committing)

- Work on `main`. Before starting: `git pull --rebase origin main`.
- Commit small, focused changes with clear messages (`feat(area): ...`, `fix(area): ...`), then `git push origin main`.
- **Never commit or edit files on the server.** The server only fast-forwards to `origin/main`;
  a commit made there blocks every later deploy (this happened on 2026-12-22).
- Never commit secrets: `backend/.env`, `android-field/keystore.properties`, `android-field/*.jks`, tokens, passwords.
- Never force-push. Don't rewrite history.

## Deploy

Only after the change is committed and pushed:

```bash
ssh -i ~/.ssh/oms_vps_ed25519 root@80.241.220.128 'setsid nohup /root/next-deploy.sh > /root/next-deploy.log 2>&1 < /dev/null &'
# poll until it prints ALL_DONE (takes ~3-4 min when the frontend changed)
ssh -i ~/.ssh/oms_vps_ed25519 root@80.241.220.128 'cat /root/next-deploy.log'
```

`next-deploy.sh` fast-forwards `/root/OMS` to origin/main, import-checks `server.py`, swaps the
backend blue-green (no downtime), rebuilds the frontend only if `frontend/` changed, copies `track/*`.

**Verify every deploy — the log can lie:**
- `fatal: Not possible to fast-forward` in the log = nothing was deployed. Fix the git state, don't ignore it.
- `FRONTEND_BUILD_FAILED` = old frontend still live; read `/root/frontend-build.log`.
- Check the served bundle actually contains your change:
  `m=$(grep -o "main\.[a-f0-9]*\.js" /var/www/oms/index.html); grep -c "<your data-testid or string>" /var/www/oms/static/js/$m`
  (there are many old `main.*.js` files in that folder — always use the one named in index.html).
- Backend: `docker exec backend grep -c "<new function name>" /app/server.py`, or call the endpoint.

Never run `/root/deploy-oms.sh`, never `docker-compose up` / recreate containers by hand
(compose v1 on this VPS has deleted the backend container before), never `pkill -f` a pattern
that also appears in your own SSH command line.

## Code rules

- React: declare **all hooks before any early `return`** (e.g. `if (loading) return ...`). Breaking this
  fails the production build silently-looking. Run a build or lint from `frontend/` when unsure.
- New backend module files must also be added to the import-check mount list in `/root/next-deploy.sh` (line 8).
- Add `data-testid` attributes to new interactive elements (used to verify deploys and in tests).
- Keep changes additive and backwards compatible with existing Mongo documents (old orders lack new fields).
- Formulations (`items[].formulation`, `formulation_cans`) are secret: only admin, and packaging when allowed. Never expose them to telecallers or the field login.
- Field executive login (`role: field_executive`) sees only his own customers/orders/PIs; keep that isolation.

## Business rules (from the owner — follow exactly)

- **Couriers:** book exactly the courier selected on the order. If it fails, **stop and ask the owner**,
  showing the cheapest working options across all providers (`rates_compare`). Never switch courier on your own.
- **Parcel boxes:** always size with `_amazon_box()` (divisor 2500) from the actual weight; never fixed default box sizes.
- **Biovik Organics:** never send them dispatch slips/WhatsApp (set `dispatch_notify.status = "skipped"`); never use XpressBees for them.
- **"Quotation"** means a one-page rate-only PDF (ref `MA/QT/...`), not an OMS proforma invoice.
- Never send customer data to the stock app (stock.mangalamagro.in) — only order number, product name, line index.
- Don't send real WhatsApp messages, book real shipments, or change real orders while testing. Use test data and clean it up.

## Other apps on the same server (don't touch unless asked)

CRM (crm.mangalamagro.in), stock app (stock.mangalamagro.in), books, tally, plot, Fragvansh site.
