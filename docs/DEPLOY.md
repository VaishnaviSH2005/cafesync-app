# Deploying CafeOS on a VPS

Any Linux server with 2 GB RAM (add swap if the build runs out of memory), a domain name pointing at
it, and Docker works. These steps assume Ubuntu 24.04.

## 1. Prepare the server

```bash
sudo apt update && sudo apt install -y nginx certbot python3-certbot-nginx
curl -fsSL https://get.docker.com | sudo sh
sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw enable
```

Copy the project to `/opt/cafeos` (git clone, or `scp` without `node_modules`, `.next`, `.data` and `.env*`).

## 2. Settings

```bash
cd /opt/cafeos
cp docker/env.example docker/.env
chmod 600 docker/.env
nano docker/.env          # APP_URL and the secrets (openssl rand -hex 24 for each)
```

## 3. Start

```bash
docker compose -f docker/compose.prod.yml --env-file docker/.env up -d --build
curl http://127.0.0.1:3000/api/health      # {"status":"ok","db":true}
```

Create the plans and your own admin account (no demo data):

```bash
read -rs ADMIN_PW
docker compose -f docker/compose.prod.yml --env-file docker/.env run --rm \
  -e SEED_DEMO=false -e SEED_ADMIN_EMAIL=you@yourdomain.in -e SEED_ADMIN_PASSWORD="$ADMIN_PW" \
  migrate npm run db:seed
```

**Never run the demo seed on a live server** — its passwords are public.

## 4. Nginx and HTTPS

```bash
sudo cp docker/nginx.conf /etc/nginx/sites-available/cafeos
sudo nano /etc/nginx/sites-available/cafeos       # your domain
sudo ln -s /etc/nginx/sites-available/cafeos /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d cafe.yourdomain.in        # renews by itself
```

HTTPS is required: logins, "install app", offline menu and location checks do not work without it.

## 5. Backups

```bash
chmod +x docker/backup.sh && sudo docker/backup.sh
sudo crontab -e     # 30 2 * * * /opt/cafeos/docker/backup.sh
```

Copy `/var/backups/cafeos` and `docker/.env` somewhere off the server. To restore:

```bash
C="docker compose -f docker/compose.prod.yml --env-file docker/.env"
$C stop app
$C exec -T postgres pg_restore -U postgres -d cafeos --clean --if-exists < db-DATE.dump
$C start app
$C exec -T app tar -C /data -xzf - < uploads-DATE.tar.gz
```

Test a restore once before you rely on it.

## Updating

```bash
cd /opt/cafeos && git pull        # or copy the new files
sudo docker/backup.sh
docker compose -f docker/compose.prod.yml --env-file docker/.env up -d --build
```

## Before taking real customers

- **Messages:** set `NOTIFY_WEBHOOK_URL`. Without it OTP codes are not delivered, so café
  registration and table booking cannot be completed.
- **Payments:** each café adds its own Razorpay keys in Settings and points a Razorpay webhook at the
  address shown there. Make one small real payment and refund it before going live.
- **Printing:** install `print-agent/` on each café's counter PC (see its README) and run a test print.
- **Legal:** have `/terms` and `/privacy` reviewed, and ask your accountant to check the GST setup.
- **Logs:** `docker compose -f docker/compose.prod.yml logs -f app` — one JSON object per line.
  To send errors to Sentry, hook it in `src/instrumentation.ts`.
- **Scaling:** run one app container. Rate limits are kept in memory, so several containers would each
  count separately.
