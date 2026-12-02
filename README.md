# KubeOS Dashboard

The web dashboard for **KubeOS**, built on [Headlamp](https://headlamp.dev/).

This repository holds only the KubeOS-specific layer:

| Path | What it is |
|---|---|
| `kubeos/` | Headlamp plugin: KubeOS theme, logo, title, node actions and the KubeOS pages |
| `deploy/binary/` | the host release: gateway, console, installer, `kubeos-trust-ca` |
| `vendor/headlamp/` | upstream's server binary and frontend, vendored by digest |

Nothing here modifies Headlamp itself. The upstream binary and frontend bundle are
used exactly as published. KubeOS delivers the dashboard as a **host service** (a
static binary + systemd units), because a KubeOS node runs its control plane as host
services and keeps no base Pods.

## Branches

`development` is the default branch and the only branch that receives work. `main`
is a release mirror, updated only when its maintainer asks for it by fast-forwarding
it to `development`. Nothing is committed to `main` directly and nothing is pushed to
it automatically. See `AGENTS.md`.

## Attribution

Based on Headlamp, Copyright The Kubernetes Authors, Apache-2.0. Headlamp is a
CNCF sandbox project; KubeOS is not affiliated with or endorsed by CNCF, the
Kubernetes project, or the Headlamp maintainers. See `NOTICE`.

## Versions that must move together

| Component | Pinned to | Why |
|---|---|---|
| Headlamp server binary + frontend | `v0.46.0` | `HEADLAMP_VERSION` in `deploy/binary/build-binary.sh`, verified by layer digest |
| Plugin SDK | `@kinvolk/headlamp-plugin` `^0.14.0` | the release paired with Headlamp 0.46 |

Bump them in one commit, then re-check that the theme still applies.

## Build

```sh
cd kubeos
npm install
npm run build            # -> kubeos/dist/{main.js,package.json}
cd -
deploy/binary/build-binary.sh   # -> release/kubeos-dashboard-<v>-linux-amd64.tar.gz
```

The plugin bundle is built once and committed, because the machine that builds
the ISO has no Node toolchain.

## Deploy as a binary (systemd, no container)

**Step by step from `git clone` to a running service: [`BUILD.md`](BUILD.md).** The short version
follows here.

The dashboard also ships as a **host service**: a static `headlamp-server` binary, the
built frontend, the KubeOS plugin, a systemd unit and an installer - no container runtime,
no Pod. This is the form KubeOS itself uses, because the node runs its control plane as
host services and keeps no base Pods.

```sh
cd kubeos && npm run build && cd -   # rebuild the plugin (it is committed)
deploy/binary/build-binary.sh                 # -> release/kubeos-dashboard-<v>-linux-amd64.tar.gz
```

On the node:

```sh
tar -xzf kubeos-dashboard-0.1.0-linux-amd64.tar.gz && cd kubeos-dashboard-0.1.0-linux-amd64
./install.sh --kubeconfig /etc/kubernetes/admin.conf
```

`build-binary.sh` needs only tar and sha256sum, and **no network**: the two pieces it
assembles - the static `headlamp-server` and the built frontend - are vendored in
[`vendor/headlamp/`](vendor/README.md), verified against their image layer digests on every
build. So a clone of this repository produces a deployable dashboard with no docker, no Go,
no Node and no registry account. Upstream publishes no standalone server binary, and
compiling Headlamp needs Go 1.26, so reusing the released binary keeps us on upstream's exact
build; vendoring it keeps that from turning into a dependency on `ghcr.io`. Upstream's
`LICENSE` and `NOTICE` travel in the tarball, since it redistributes upstream's binary.

Two things the installer handles that are easy to get wrong:

- **The cluster id is the kubeconfig context name.** Headlamp builds every URL as
  `/c/<context>/...`, so the installer renames the context in its *copy* of the kubeconfig
  to `main` - the same id the in-cluster deployment used, so existing links keep working.
- **`--app-name=KubeOS`** comes from the backend flag, so the page title carries the KubeOS
  name without the DOM rewriting the plugin used to do.

Everything else lives in [`deploy/binary/README.md`](deploy/binary/README.md): layout,
options (`--port`, `--san`, `--tls-cert/--tls-key`), the shared-identity model, and the
unit's hardening.

## Cluster usage metrics

The CPU and memory cards need the `metrics.k8s.io` API, which Kubernetes does not
provide by itself. Without a metrics server they quietly show capacity instead of
usage. See `deploy/metrics-server/` for the pinned metrics-server, why it needs
`--kubelet-insecure-tls` on KubeOS, and how to side-load the image offline:

```sh
kubectl apply -f deploy/metrics-server/components.yaml
```

## Node controls (top bar)

Three buttons sit in Headlamp's top bar, left of the settings and user icons:
**Restart**, **Power off** and **Shell**. They act on the node, not on a resource, so
they are reachable from every page.

A dashboard Pod cannot touch the host's systemd, so each control creates a short-lived
**privileged Pod** in `kubeos-system` — pinned to the node by `nodeSelector`, `hostPID`,
the host's `/` mounted at `/host`, image `ghcr.io/skmdab/kubeos-join-helper:0.1.0`
(already on every KubeOS node, so this works offline) — and that Pod asks the host's own
systemd:

```sh
nsenter -t 1 -m -u -i -n -p -- /usr/bin/systemctl reboot    # or poweroff
chroot /host /usr/bin/systemctl reboot                      # fallback
```

Safety, deliberately chosen:

- **A bare Pod with `restartPolicy: Never`, never a Job.** A Job whose Pod dies with the
  node is re-created by the controller and would reboot the node for ever.
- An idempotency marker under `/var/lib/kubeos` is written *before* the request, so the
  same Pod can never fire a shutdown twice.
- **Both actions are a plain confirmation** (user decision 2026-11-12): the dialog spells
  out the consequence instead of demanding the node name be retyped. Power off stays the
  red button, because it leaves the machine dark until someone is physically at it.
- **The Shell button creates nothing.** It opens a WebSocket to `kubeos-console.service`, a
  small PTY service on the node (`deploy/binary/console.py`, python3, standard library only),
  and paints an xterm. You get the node's own `root@<node>` shell - no Pod, no `kubectl exec`,
  no privileged container, and nothing left behind when you close it. It shares the
  dashboard's certificate on port `30444`, so **open `https://<node>:30444/` once per browser**
  and accept the warning: a browser can accept a certificate for a page but not for a
  WebSocket. The service needs a token, published as the Secret
  `kubeos-system/kubeos-console-token` (per machine, generated by `install.sh`); the plugin
  reads it through the API it already proxies. Honest limit: anyone who can read that Secret
  can open a root shell, but the dashboard's own kubeconfig is cluster-admin with no login,
  so that is the same set of people. `--console-port <n>` moves the port, `--no-console`
  leaves it out.

`?view=exec&container=<c>` deep links are **not** used for the shell: on Headlamp
v0.46.0 they crash the page (React "maximum update depth exceeded") because `PodDetails`
auto-launches the terminal from an effect whose guard resets when the activity takes over
the screen. The button calls `Activity.launch()` with `CommonComponents.Terminal`
directly, the same path the Pod page's own "Terminal / Exec" button takes.

## Authentication

The dashboard is a **host service**, not an in-cluster deployment: `kubeos-dashboard-auth`
(the gateway) listens on `30443` with TLS and a **login page** (the node's root password),
and `kubeos-dashboard` (Headlamp) listens on loopback behind it. There is no unauthenticated
dashboard and no NodePort.

- **The browser** signs in on the gateway; the session is a signed, `HttpOnly`, `Secure`,
  `SameSite=Strict` cookie with a 12-hour expiry, and logging out revokes it on the server.
- **The gateway** proxies `/console-api/*` to `kubeos-console` on `127.0.0.1:30444`; the
  console token is a per-machine secret (`kubeos-system/kubeos-console-token`) and the
  console is loopback-only.
- **The dashboard's kubeconfig** (`/etc/kubeos-dashboard/kubeconfig`) is the identity
  Headlamp uses to talk to the API; `install.sh` writes it from the node's admin kubeconfig
  (or the join string's handover kubeconfig on a worker). It is cluster-admin because the
  dashboard shows everything; the gateway login is what protects it.
- **The console** runs as root on the node for the Shell button and the node actions; it is
  reachable only through the gateway, never on the LAN.

`install.sh` sets all of this up; there is no Helm chart to install.

## Known limits

- **Page title**: Headlamp computes it from a build-time product name, which only
  a frontend rebuild can change. The plugin rewrites the title through the DOM,
  so it reads KubeOS, but the About/version text still says Headlamp.
- **Default theme**: `registerAppTheme` in plugin 0.14 has no "make it the
  default" option, so the plugin seeds `headlampThemePreference` and reloads once
  on a browser's very first visit. Until that reload the first paint is Light;
  after it the KubeOS theme is the stored choice and a user can still pick Light
  or Dark in *Settings → General → Themes*.
- **Terminal colours**: the KubeOS console palette is an installer UI palette
  (index 7 is the panel background, index 0 is body text). It does not map onto
  ANSI semantics, where black must be dark; copying it verbatim would make
  `\e[30m` render light. Terminals therefore keep Headlamp's auto-selected ANSI
  palette.
