# Deployment Guide (Google Cloud Always Free + Tailscale)

This guide deploys Lifestyle Assistant on a **Google Cloud Always Free `e2-micro`** VM (Debian 13) and exposes it **privately over HTTPS via Tailscale**, so only your own authorized devices (phone, laptop) can access it. No web ports are opened to the public internet.

---

## 1. Google Cloud Setup

1. Create a Google Cloud account and set a **\$1/month billing budget alert** (*Billing → Budgets & alerts → Create budget*, with *Spending limit / Plafond de dépenses* turned **off** so credits/discounts are included).
2. Go to **Compute Engine → VM instances → Create instance** and use these exact Always Free settings:
   * **Name**: `lifestyle-assistant`
   * **Region**: `us-west1` (Oregon), `us-central1` (Iowa), or `us-east1` (South Carolina) *(must be one of these three to stay free)*
   * **Machine configuration**: Series **E2**, Machine type **`e2-micro`** *(only 1 `e2-micro` instance per account)*
   * **OS and storage**: **Debian GNU/Linux 13**, Boot disk type **Standard persistent disk** *(do not use Balanced or SSD)*, Size **15–30 GB** (30 GB max)
   * **Data protection**: Disable snapshot schedules *(not included in Always Free)*
   * **Observability**: Disable **Ops Agent**
   * **Networking / Firewall**: Leave **Allow HTTP traffic** and **Allow HTTPS traffic** **unchecked**
3. Click **Create**, wait for the green checkmark, and click **SSH** to open the browser terminal.

*(Note: Google's monthly price estimate ignores Always Free discounts; qualifying `e2-micro` + Standard persistent disk usage is credited automatically on the bill.)*

---

## 2. Install Node.js 22 LTS & Clone the Repository

The v2 server uses Node.js 22's built-in `node:sqlite` (still **zero npm dependencies**). In the VM SSH terminal:

```bash
sudo apt update && sudo apt install -y curl git ca-certificates
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node --version   # should print v22.x.x
git clone https://github.com/AlexandreMorinvil/lifestyle-assistant.git
```

> **Upgrading an existing VM from Node 20 → Node 22:** Run the `curl ... setup_22.x` + `sudo apt install -y nodejs` commands above *before* deploying v2. On first start after upgrading, `server.js` automatically backs up `data/data.json` to `data/backups/data-pre-sqlite-migration.json` and migrates all entries & settings into `data/lifestyle.db`.

---

## 3. Run 24/7 with `systemd`

Create and enable the background service so the server starts automatically on boot and restarts if it ever exits.
The deploy workflow in section 6 restarts the unit by its name, `lifestyle-assistant`. A VM set up before December 2026 runs it under the old name `habit-tracker`: see [Renaming an older `habit-tracker` service](#renaming-an-older-habit-tracker-service).

```bash
sudo tee /etc/systemd/system/lifestyle-assistant.service > /dev/null <<EOF
[Unit]
Description=Lifestyle Assistant
After=network.target

[Service]
Type=simple
User=$(whoami)
WorkingDirectory=$HOME/lifestyle-assistant
ExecStart=$(which node) server.js
Restart=always
RestartSec=3
Environment=PORT=4321
Environment=HOST=127.0.0.1
# Optional: require Authorization: Bearer <token> on all /api/v1/* endpoints.
# Generate a random token with: openssl rand -hex 32
# Environment=API_TOKEN=your-secret-token-here

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now lifestyle-assistant
sudo systemctl status lifestyle-assistant --no-pager
```

Useful service commands:

```bash
sudo systemctl status lifestyle-assistant --no-pager   # check status
sudo systemctl restart lifestyle-assistant             # restart after updates
journalctl -u lifestyle-assistant -n 50 --no-pager     # view recent logs
```

### Renaming an older `habit-tracker` service

VMs set up before December 2026 run the service as `habit-tracker`, and their sudoers rule (section 6) allows only that name.
Deploys made after the rename restart `lifestyle-assistant`, so rename the service on the VM **just before** merging
the change that renamed it in `scripts/deploy-remote.sh`, and merge right after:

```bash
# 1. Copy the unit (keeps your HOST and API_TOKEN settings) and keep a backup
sudo cp /etc/systemd/system/habit-tracker.service ~/habit-tracker.service.bak
sudo cp /etc/systemd/system/habit-tracker.service /etc/systemd/system/lifestyle-assistant.service

# 2. Allow the CI deploy to restart the new name
echo "$(whoami) ALL=(root) NOPASSWD: $(which systemctl) restart lifestyle-assistant, $(which systemctl) is-active lifestyle-assistant" | sudo tee /etc/sudoers.d/lifestyle-assistant-deploy > /dev/null
sudo chmod 440 /etc/sudoers.d/lifestyle-assistant-deploy
sudo visudo -cf /etc/sudoers.d/lifestyle-assistant-deploy

# 3. Switch. Removing the old unit stops an older deploy script from starting it again on the same port.
sudo systemctl disable --now habit-tracker
sudo rm /etc/systemd/system/habit-tracker.service
sudo systemctl daemon-reload
sudo systemctl enable --now lifestyle-assistant
sudo systemctl status lifestyle-assistant --no-pager
```

If the new service does not start, go back with
`sudo systemctl disable --now lifestyle-assistant`, `sudo cp ~/habit-tracker.service.bak /etc/systemd/system/habit-tracker.service`,
`sudo systemctl daemon-reload` and `sudo systemctl enable --now habit-tracker`.

After the next deploy succeeds, remove what is left of the old name:
`sudo rm /etc/sudoers.d/habit-tracker-deploy ~/habit-tracker.service.bak`. Logs from before the switch stay readable
with `journalctl -u habit-tracker`.

---

## 4. Private Access with Tailscale

### Install & connect Tailscale on the VM

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up
```

1. Open the login URL printed by `tailscale up` and sign in (free personal Tailscale account via Google, GitHub, or Apple).
2. In the **Tailscale Admin Console** (<https://login.tailscale.com/admin/machines>):
   * Click `...` next to `lifestyle-assistant` → **Disable key expiry** *(keeps the server permanently connected instead of requiring re-login every 6 months)*.
3. Choose either **Option A** (private HTTPS — recommended) or **Option B** (plain HTTP inside Tailscale's WireGuard tunnel, if you prefer not to issue a public Certificate Transparency record).

---

### Option A (Recommended): Private HTTPS via `tailscale serve`

1. In the **Tailscale Admin Console**, go to the **DNS** tab:
   * Ensure **MagicDNS** is enabled.
   * Under **HTTPS Certificates**, click **Enable HTTPS**.
   * *Privacy note*: Issuing a real Let's Encrypt certificate logs the machine's Tailscale hostname (e.g. `lifestyle-assistant.tailXXXXXX.ts.net`) in the public Certificate Transparency ledger. Only that hostname string is logged — nobody outside your Tailscale account can reach the URL, and your email, data, and public IP are not exposed. Avoid putting personal information in the machine name or tailnet name.
2. Back in the VM SSH terminal, expose local port `4321` privately over HTTPS (persists across reboots):

```bash
sudo tailscale serve --bg 4321
tailscale serve status
```

Tailscale prints your private HTTPS address, e.g.:

```text
https://lifestyle-assistant.<your-tailnet>.ts.net
```

Useful `tailscale serve` commands:

```bash
tailscale serve status        # show active private proxy & URL
sudo tailscale serve off      # stop serving
```

---

### Option B (No Certificate Transparency log): HTTP over Tailscale WireGuard

Tailscale already encrypts all traffic end-to-end with WireGuard even without HTTPS certificates. If you prefer to leave **HTTPS Certificates** disabled:

1. Keep your Google Cloud VM firewall closed (**Allow HTTP/HTTPS** unchecked, and do not open port `4321` in VPC firewall rules).
2. Update `/etc/systemd/system/lifestyle-assistant.service` so `server.js` listens on the VM's Tailscale interface (replace `HOST=127.0.0.1` with your VM's Tailscale IP from `tailscale ip -4`, or `HOST=0.0.0.0`), and set an `API_TOKEN`. **The token is required here:** on a non-loopback `HOST` the server refuses to start without one, because every device on your tailnet could otherwise read and change your data.

```bash
TAILSCALE_IP=$(tailscale ip -4)
API_TOKEN=$(openssl rand -hex 32)
sudo sed -i "s/Environment=HOST=.*/Environment=HOST=$TAILSCALE_IP/" /etc/systemd/system/lifestyle-assistant.service
sudo sed -i "s/^# *Environment=API_TOKEN=.*/Environment=API_TOKEN=$API_TOKEN/" /etc/systemd/system/lifestyle-assistant.service
grep -q '^Environment=API_TOKEN=' /etc/systemd/system/lifestyle-assistant.service || echo "API_TOKEN line missing: add it under [Service]"
sudo systemctl daemon-reload
sudo systemctl restart lifestyle-assistant
echo "Enter this token in each app under Settings → Backend connection: $API_TOKEN"
```

   If the service does not start, `journalctl -u lifestyle-assistant -n 20` shows the `Configuration error:` line explaining why.

3. Open the app from your Tailscale-connected devices at:

```text
http://lifestyle-assistant:4321
```

*(or `http://<TAILSCALE_IP>:4321`). Browsers will show a "Not Secure" indicator because it is plain HTTP, even though Tailscale encrypts the tunnel with WireGuard. HTTPS-only browser features (such as full PWA installation) require Option A.*

---

## 5. Connect Your Devices & Import Existing Data

1. Install the **Tailscale** app on each device you want to allow:
   * **Phone**: App Store (iOS) or Google Play (Android)
   * **Computer**: <https://tailscale.com/download> (Windows, macOS, Linux)
2. Sign in with the **same Tailscale account** and turn Tailscale **On**.
3. Open your private URL in the browser:
   * **Option A**: `https://lifestyle-assistant.<your-tailnet>.ts.net`
   * **Option B**: `http://lifestyle-assistant:4321`
   * Only devices signed into your Tailscale account can reach this address.
4. To import an existing local `data/data.json`, open the **💾 Data** tab in the app and restore the JSON file.
5. **Android Tablet App (Capacitor):** See [`mobile/README.md`](../mobile/README.md) to build and install the Android APK. Inside the tablet app, open **Settings → Backend connection**, enter your private Tailscale HTTPS URL (and optional `API_TOKEN`), and tap **Save & sync**. Changes made offline on the tablet automatically sync whenever Tailscale reconnects, and live changes sync immediately via SSE.

Useful troubleshooting commands on the VM:

```bash
tailscale status                                 # verify VM & devices are online
tailscale ip -4                                  # show VM's private 100.x.y.z IP
sudo systemctl status lifestyle-assistant --no-pager   # verify Node server is running
```

---

## 6. Automatic Updates via GitHub Actions + Tailscale SSH

This repository includes [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml). On every push to `main` (or manual run from the **Actions** tab), it:
1. Runs the same checks as pull requests (lint, formatting, type check, unit, integration, browser and Python tests) on the exact commit it will deploy, so a broken push never deploys.
2. Connects a temporary Tailscale node (`tag:ci`) to your tailnet.
3. Uses **Tailscale SSH** (no SSH keys to manage) to run [`scripts/deploy-remote.sh`](../scripts/deploy-remote.sh) on the VM, which:
   * backs up the database to `data/backups/pre-deploy-<date>-<commit>.db` (the newest 10 are kept),
   * checks out **exactly the tested commit** (`git checkout --detach <sha>`, so the VM's checkout is always on a detached HEAD),
   * restarts `lifestyle-assistant` and waits up to 30 seconds for `/api/v1/health` to report the new version. The job fails if it never does.
4. Writes the deployed version, commit and backup file in the run's summary page.

The health check uses the `PORT` and `HOST` from the service's unit file (default `http://127.0.0.1:4321`). To check another address, set `HEALTH_URL` in the deploy user's environment on the VM.

### One-time setup

#### A. Enable Tailscale SSH & Allow Passwordless Service Restart on the VM
In the VM SSH terminal, run:

```bash
sudo tailscale set --ssh
whoami

echo "$(whoami) ALL=(root) NOPASSWD: $(which systemctl) restart lifestyle-assistant, $(which systemctl) is-active lifestyle-assistant" | sudo tee /etc/sudoers.d/lifestyle-assistant-deploy > /dev/null
sudo chmod 440 /etc/sudoers.d/lifestyle-assistant-deploy
sudo visudo -cf /etc/sudoers.d/lifestyle-assistant-deploy
```

Note the username printed by `whoami` (you'll use it as `DEPLOY_USER` below). The `sudoers` rule only allows restarting/checking `lifestyle-assistant` without a password prompt during non-interactive CI deploys.

#### B. Configure Tailscale Access Controls & Server Tag
1. Open the Tailscale Admin Console → **Access controls** (<https://login.tailscale.com/admin/acls/file>).
2. Update the policy so `tag:ci` can **only** SSH into `tag:server` while your personal devices keep full access (note: comment out the default `{"src": ["*"], "dst": ["*"], "ip": ["*"]}` grant):

```jsonc
{
  "tagOwners": {
    "tag:ci": ["autogroup:owner"],
    "tag:server": ["autogroup:owner"]
  },
  "grants": [
    {
      "src": ["autogroup:member"],
      "dst": ["*"],
      "ip": ["*"]
    },
    {
      "src": ["tag:ci"],
      "dst": ["tag:server"],
      "ip": ["tcp:22"]
    }
  ],
  "ssh": [
    {
      "action": "check",
      "src": ["autogroup:member"],
      "dst": ["autogroup:self"],
      "users": ["autogroup:nonroot", "root"]
    },
    {
      "action": "accept",
      "src": ["autogroup:member"],
      "dst": ["tag:server"],
      "users": ["autogroup:nonroot"]
    },
    {
      "action": "accept",
      "src": ["tag:ci"],
      "dst": ["tag:server"],
      "users": ["autogroup:nonroot"]
    }
  ]
}
```

3. Click **Save**.
4. Go to **Machines** (<https://login.tailscale.com/admin/machines>) → click `...` next to your VM (`lifestyle-assistant`) → **Edit ACL tags** → add **`tag:server`** → **Save**.

#### C. Create a Tailscale OAuth Client
1. Go to **Settings → Trust credentials** (<https://login.tailscale.com/admin/settings/trust-credentials>).
2. Click the **Credential** button → select **OAuth** (optional description: `github-actions-deploy`).
3. Under **Keys → Auth Keys**, check **Write** and assign the tag **`tag:ci`** *(required before the generate button becomes active)*.
4. Click **Generate credential** and copy both the **Client ID** and **Client secret** (starts with `tskey-client-`, shown only once).

#### D. Add GitHub Repository Secrets
In your GitHub repo, go to **Settings → Secrets and variables → Actions → New repository secret** and add these 4 secrets:

| Secret Name | Value |
| --- | --- |
| `TS_OAUTH_CLIENT_ID` | Your Tailscale OAuth Client ID |
| `TS_OAUTH_SECRET` | Your Tailscale OAuth Client Secret |
| `DEPLOY_USER` | The Linux username from `whoami` on the VM |
| `DEPLOY_HOST` | Your VM's Tailscale hostname (e.g. `lifestyle-assistant.<your-tailnet>.ts.net`) |

*(If your GitHub repository is private and `git fetch` on the VM asks for credentials, run `git config --global credential.helper store` once on the VM and do one manual `git fetch` with your token, or configure a read-only GitHub deploy key.)*

### Manual update fallback
You can also always update manually over SSH. The checkout is on a detached HEAD, so use `fetch` and `checkout`
rather than `git pull`:

```bash
cd ~/lifestyle-assistant
git fetch --tags origin
git checkout --detach origin/main
sudo systemctl restart lifestyle-assistant
curl -fsS http://127.0.0.1:4321/api/v1/health
```

### Rollback

Every release is tagged (`v2.1.0`, …; see [CHANGELOG.md](../CHANGELOG.md)). To go back to an earlier one:

* **From GitHub (preferred):** **Actions → Test & Deploy → Run workflow**, and enter the tag or commit SHA in
  *Commit SHA or tag to deploy*. It must be a commit on `main`. The workflow tests that commit, backs up the
  database and deploys it like any other.
* **On the VM**, if GitHub Actions is unavailable:

  ```bash
  cd ~/lifestyle-assistant
  git fetch --tags origin
  git checkout --detach v2.0.0        # the tag or commit to go back to
  sudo systemctl restart lifestyle-assistant
  ```

If a release changed the data in a way the older version cannot read (the CHANGELOG says so, and the version is a
new major), also restore the database copy taken before that deploy:

```bash
sudo systemctl stop lifestyle-assistant     # needs your own sudo password: the CI rule only allows restart
cp data/lifestyle.db data/backups/before-restore.db
cp data/backups/pre-deploy-<date>-<commit>.db data/lifestyle.db
rm -f data/lifestyle.db-wal data/lifestyle.db-shm
sudo systemctl start lifestyle-assistant
```

---

## 7. Data & Backups

* The server stores all entries, settings, field-level sync timestamps, and revisions in `~/lifestyle-assistant/data/lifestyle.db` (SQLite WAL mode).
* The server automatically saves a daily rolling JSON backup in `~/lifestyle-assistant/data/backups/` (last 30 days kept).
* Each deploy first saves a copy of the database as `data/backups/pre-deploy-<date>-<commit>.db` (last 10 kept). To
  make one yourself while the server runs: `node scripts/backup-db.mjs data/backups/manual.db`.
* You can also download a JSON or CSV backup anytime from the **💾 Data** tab in the web or tablet interface.
