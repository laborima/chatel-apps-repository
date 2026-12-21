# Remote access: client certificates or family passkeys

SignalK (`briand.leslaborie.org`) and the family site (`family.leslaborie.org`) sit behind Traefik
on the Freebox VM. Access rules:

| From | Requirement |
|---|---|
| LAN `192.168.1.0/24`, including the public host name (the Freebox NAT loopback presents LAN clients as `192.168.1.254`) | none, SignalK login for admin and writes (the family portal `/portail/` always asks who you are) |
| Anywhere else | a client certificate issued by the private CA **and** listed in `allowed-clients.map`, **or** an Authelia session opened with a family passkey (hardware key) |

With a passkey, Authelia also decides what each family sees (rules per group in
`authelia/configuration.yml`), and SignalK logs the same person in through OIDC with the rights of
their groups: `admin` → admin, `maison` → read/write, others → read-only.

How it works:

1. Traefik asks for a client certificate on the TLS handshake but does not require one
   (`client-cert-optional`, `VerifyClientCertIfGiven`): TLS options are chosen per host
   before routing, so the LAN and remote routers must share them.
2. The `signalk-lan` router (`ClientIP(192.168.1.0/24)`, high priority) goes straight to SignalK.
3. Every other request goes through `require-client-cert` (name kept for the Docker labels):
   client-sent certificate and `Remote-*` headers are dropped, Traefik adds the verified
   certificate CN, and the `cert-check` nginx container (internal network only) answers 204 with
   `Remote-User`/`Remote-Groups` for an allowlisted CN. Without such a certificate it hands the
   request to Authelia (`/auth/api/authz/forward-auth`), which answers 200, 302 (login page) or 403.
4. The `websecure` entry point deletes headers with aliasing names (`aliasHeadersStrategy=delete`)
   so `X_Forwarded_Tls_Client_Cert_Info` cannot impersonate the real header in nginx.

## Files

| Repository | Server (compose folder) |
|---|---|
| `traefik/dynamic.yml` | `traefik/dynamic/dynamic.yml` (file provider, watched) |
| `traefik/family.yml` | `traefik/dynamic/family.yml` (routes of family.leslaborie.org) |
| `authelia/configuration.yml` | `authelia/config/configuration.yml` |
| `authelia/users_database.yml.sample` | `authelia/config/users_database.yml` (argon2 hashes, watched) |
| | `authelia/secrets/` (mode 700: session, storage, JWT and OIDC secrets, OIDC key, `signalk-oidc.env`, enrolment `passwords.txt`) |
| | `authelia/data/` (SQLite: passkeys, sessions; `notification.txt`: one-time codes) |
| `authelia/authelia-code.sh` | `/usr/local/bin/authelia-code` |
| `auto-update/*` | `/usr/local/sbin/stack-update`, `/etc/systemd/system/stack-update.{service,timer}`, `/etc/apt/apt.conf.d/52leslaborie-unattended` |
| CA certificate from the PKI | `traefik/client-ca.pem` |
| `cert-check/nginx.conf` | `cert-check/nginx.conf` |
| `cert-check/allowed-clients.map.sample` | `cert-check/allowed-clients.map` (CN → Authelia user name) |
| `cert-check/cert-groups.map.sample` | `cert-check/cert-groups.map` (user → groups) |
| `cert-check/share-tokens.map.sample` | `cert-check/share-tokens.map` (share link token → name, never committed) |
| `cert-check/family-share.sh` | `/usr/local/bin/family-share` |

The `cert-check` folder is mounted as a directory: edit files in place, a single-file bind mount
would keep serving the old inode.

The `docker-compose.yml` changes on the server:

```yaml
  traefik:
    command:
      - "--entrypoints.websecure.http.aliasHeadersStrategy=delete"
      - "--providers.file.directory=/etc/traefik/dynamic"
      - "--providers.file.watch=true"
    volumes:
      - ./traefik/dynamic:/etc/traefik/dynamic:ro
      - ./traefik/client-ca.pem:/etc/traefik/client-ca.pem:ro

  cert-check:
    image: nginx:stable-alpine-slim
    read_only: true
    user: "101:101"
    tmpfs:
      - /tmp
    volumes:
      - ./cert-check:/etc/nginx/cert-check:ro
    command: ["nginx", "-c", "/etc/nginx/cert-check/nginx.conf", "-g", "daemon off;"]

  authelia:
    image: authelia/authelia:4
    user: "1000:1000"            # not read_only: it writes /app/.healthcheck.env at startup
    environment:
      - X_AUTHELIA_CONFIG_FILTERS=template
      - AUTHELIA_IDENTITY_VALIDATION_RESET_PASSWORD_JWT_SECRET_FILE=/secrets/jwt
      - AUTHELIA_SESSION_SECRET_FILE=/secrets/session
      - AUTHELIA_STORAGE_ENCRYPTION_KEY_FILE=/secrets/storage
      - AUTHELIA_IDENTITY_PROVIDERS_OIDC_HMAC_SECRET_FILE=/secrets/oidc-hmac
    volumes:
      - ./authelia/config:/config:ro
      - ./authelia/secrets:/secrets:ro
      - ./authelia/data:/data

  traefik:
    networks:
      backend:
        aliases: [family.leslaborie.org]   # SignalK reaches the OIDC issuer directly

  signalk:
    env_file: [./authelia/secrets/signalk-oidc.env]   # SIGNALK_OIDC_CLIENT_SECRET
    environment:
      - SIGNALK_OIDC_ENABLED=true
      - SIGNALK_OIDC_ISSUER=https://family.leslaborie.org/auth
      - SIGNALK_OIDC_CLIENT_ID=signalk
      - SIGNALK_OIDC_REDIRECT_URI=https://briand.leslaborie.org/signalk/v1/auth/oidc/callback
      - SIGNALK_OIDC_SCOPE=openid profile email groups
      - SIGNALK_OIDC_DEFAULT_PERMISSION=readonly
      - SIGNALK_OIDC_AUTO_CREATE_USERS=true
      - SIGNALK_OIDC_ADMIN_GROUPS=admin
      - SIGNALK_OIDC_READWRITE_GROUPS=maison
      - SIGNALK_OIDC_PROVIDER_NAME=Clé Les Laborie
    labels:
      - "traefik.http.routers.signalk-https.tls.options=client-cert-optional@file"
      - "traefik.http.routers.signalk-https.middlewares=require-client-cert@file"
      - "traefik.http.routers.signalk-lan.rule=Host(`signalk.example.org`) && ClientIP(`192.168.1.0/24`)"
      - "traefik.http.routers.signalk-lan.priority=1000"
      - "traefik.http.routers.signalk-lan.tls.options=client-cert-optional@file"
```

## Devices

Issue a certificate (the PKI lives in `~/signalk-pki`, outside the repository; keep `ca/ca.key` offline):

```bash
signalk-access/pki/issue-client-cert.sh matthieu-tablet
```

Then add `"~CN%3Dmatthieu-tablet%22" briand;` (CN → Authelia user) to `allowed-clients.map` on the server and reload:
`docker exec cert-check nginx -s reload -c /etc/nginx/cert-check/nginx.conf`.
Removing the line revokes the device.

- **Android phone**: copy the `.p12`, then Settings → Security → Encryption & credentials →
  Install a certificate → VPN & app user certificate. Chrome asks once which certificate to use.
- **iPhone**: AirDrop or mail the `.p12`, then Settings → Profile Downloaded → Install. Safari uses it;
  other apps and in-app web views usually do not.
- **Wear OS watch (`chatel-watch`)**: set `signalk.clientCert` and `signalk.clientCertPassword` in
  `chatel-watch/local.properties`; the build bundles the `.p12` and OkHttp presents it.

## Family passkeys

One Authelia account per family key, with groups in `users_database.yml` (see the sample):
`admin` (everything), `maison` (house apps and SignalK writes), `windsurf` (Châtel Windsurf and the
harbour webcam), `family` (portal and family tree). The real accounts and who gets which key are
kept out of this public repository (private notes next to the family portal).

Enrol a key (before giving it): open https://family.leslaborie.org/auth/, sign in with the
account's enrolment password (`authelia/secrets/passwords.txt` on the VM), open the settings
(Two-Factor Authentication → WebAuthn credentials → Add), confirm with the one-time code shown by
`authelia-code` on the VM, then touch the key (set a PIN when the browser asks). Add a second
credential (the owner's phone) as a backup. From then on, "Sign in with a passkey" is enough.
Revoke a lost key: delete the credential in the same settings page, or
`docker exec authelia authelia storage user webauthn delete <account> --all`.

Add an account: generate a hash with
`docker run --rm authelia/authelia:4 authelia crypto hash generate argon2 --password '...'`,
add the user to `users_database.yml` (watched, no restart), and to `leslaborie/portail/site/portail/config.js`.

## Read-only share links (family tree)

For people who will not use a key (grandparents, friends), an NFC card can carry a share link
`https://family.leslaborie.org/g/<token>`. `cert-check` (port 8081, Traefik route `/g/`) checks the
token in `share-tokens.map`, sets a `family_share` cookie (one year, Secure, HttpOnly) and opens the
tree. From then on the gate lets that cookie through for **GET/HEAD on `/genealogy/` only**, with
`Remote-User: partage-<name>` and `Remote-Groups: lecture`: no other app, no write (any POST goes to
the login page). The tree reads `/genealogy/moi.json` to hide what writes.

```bash
family-share add grand-parents     # prints the URL to write on the NFC sticker
family-share list
family-share revoke grand-parents  # effective within seconds
```

The token is a bearer secret: whoever holds the card reads the tree. One link per person, so a lost
card is revoked without touching the others.

## Automatic updates

Nothing on this stack needs manual patching:

- `stack-update.timer` (nightly, about 04:00 UTC) pulls the floating tags (`traefik:v3`,
  `authelia/authelia:4`, `nginx:stable-alpine-slim`, `eclipse-mosquitto:2.1-alpine`), rebuilds the
  webcam relay on a fresh `node:24-alpine`, recreates what changed and checks that the gate still
  answers. Logs: `journalctl -u stack-update`.
- unattended-upgrades installs every Ubuntu update and Docker CE, and reboots at 04:45 UTC when needed.
- SignalK stays pinned on purpose (patched plugins such as signalk-tides): upgrade it by hand.
- On briand, Caddy comes from the Ubuntu archive and follows the same unattended upgrades.

## Checks

From outside the LAN (or over IPv6, which the LAN rule does not match):

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://signalk.example.org/signalk            # 302 to the login page
curl -s -o /dev/null -w '%{http_code}\n' --cert dev.pem --key dev.key https://signalk.example.org/signalk  # 200
```
