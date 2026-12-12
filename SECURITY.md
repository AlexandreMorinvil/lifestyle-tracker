# Security

## Supported versions

Only the latest commit on `main` is supported. Fixes are not backported.

## Reporting a problem

Please report vulnerabilities privately through GitHub's
[private vulnerability reporting](../../security/advisories/new) for this repository, not in a public issue.
Include the steps to reproduce and the version (`GET /api/v1/health` returns it).

## Threat model

Lifestyle Assistant is a **single-user** app. The server is meant to run on `localhost` or on a private
[Tailscale](https://tailscale.com) network, **never on the public internet**.

**What it protects:** your sleep and activity history (personal health data) and the API token.

**Who it defends against, most likely first:**

1. **A web page open in one of your own browsers** that tries to reach the server with cross-site requests.
   - CORS is a strict allowlist: only the Android app's origins (`https://localhost`, `capacitor://localhost`) and
     `http://localhost`, `ionic://localhost`, plus the exact origins listed in `CORS_ORIGINS`. Wildcards such as
     `*.ts.net` are not accepted, because anyone can publish a `*.ts.net` site with Tailscale Funnel.
   - Every write endpoint requires `Content-Type: application/json`, which browsers cannot send cross-site without a
     CORS preflight. Other content types get `415`.
   - Pages served by the server carry a Content-Security-Policy (scripts only from the server itself, no framing),
     plus `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and `X-Frame-Options: DENY`.
2. **Another device on the same network**, when the server listens on a non-loopback address.
   - The server refuses to start on a non-loopback `HOST` without `API_TOKEN`, unless `ALLOW_NO_TOKEN=1` is set on
     purpose. Tokens are compared in constant time.

**Other safeguards:**

- A replace-mode import first saves the current data to `data/backups/pre-import-<timestamp>.json`, and the server
  also keeps a daily backup.
- Unexpected server errors return a generic `500 Internal server error`; details only go to the server log.
- The Android app disables Android's cloud backup (`android:allowBackup="false"`), so the server URL, the API token
  and the offline data stay on the device.

## Recommended configuration

Pick one:

- **`HOST=127.0.0.1` behind `tailscale serve`** (recommended). Only your tailnet devices can reach the server, over
  HTTPS. See [docs/deployment.md](docs/deployment.md), option A.
- **A non-loopback `HOST` with `API_TOKEN`** set to a long random value (`openssl rand -hex 32`). See
  [docs/deployment.md](docs/deployment.md), option B.

Keep the cloud firewall closed: the server must not be reachable from the internet. See the configuration table in
the [README](README.md#configuration) for every setting.

## Deliberately out of scope

- **Rate limiting** and **multiple user accounts**: not needed for one user on a private network.
- **Encryption at rest**: the SQLite database and JSON backups in `data/` are plain files. Protect them with the
  machine's disk encryption and file permissions.
- **Pointing the web app at a different server**: the Content-Security-Policy only allows the web app served by a
  server to talk to that same server. Open each server's own address instead. The Android app is not affected.
