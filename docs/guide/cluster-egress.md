# Cluster egress

Use this guide for the cluster and the machines of this platform at each egress level. The shared [egress guide](../egress.md) sets up each developer machine and each server first.

## Plan the network

- Use an HTTP proxy that accepts CONNECT, at an `http://` URL, per the egress proxy ADR of tabkit. A SOCKS or `https://` proxy URL fails in Bun and the Docker daemon.
- Use a stable address that the host, Docker networks, Talos nodes, and pods can reach.
- Give those systems a direct route to their internal DNS resolver. The proxy resolves public names for proxied HTTP requests.
- Keep internal services direct. Add their hostnames and network ranges to `NO_PROXY`. Include the Kubernetes API, node addresses, pod and service ranges, and local domains.
- Write each name in `NO_PROXY` without a leading dot, such as `cluster.local`. Go and Docker match a name with a leading dot on its subdomains only.
- Call a service by its full name, such as `kubernetes.default.svc`. No client resolves a short name before it reads `NO_PROXY`, so a short name goes to the proxy.
- Allow direct access to internal Git, Zot, the Nix cache, and object storage. Include their full names even when their addresses fall inside an exempt range.
- Allow separate routes for protocols such as SSH, Talos management, NTP, and SMTP. Use an approved jump host or relay where needed.
- If the proxy inspects TLS, install its CA in each client that uses it. Include the host, Nix, Docker, BuildKit, images that fetch dependencies, nodes, and pods.

The proxy must allow the hosts in the lockfiles, the image references, and any redirects they use. Confirm the list for the roles you run.

| Role | Public destinations through the proxy |
| --- | --- |
| Workstation and runner | Nix installer and caches, flake sources, Forgejo or GitHub, package registries, chart repositories, and browser downloads |
| Docker daemon and BuildKit | Image registries, token endpoints, and registry blob hosts. Build steps also use Go, Bun, and npm sources. |
| Server provisioning | Nix caches and flake sources, Talos Image Factory |
| Talos and Zot | Installer and Kubernetes images, the upstream image registries, and registry redirects |
| Argo CD | Git repositories and Helm chart sources |
| Enabled features | Model providers, external object storage, ACME and DNS provider APIs, and scanner databases |

Use an internal service when a firewall rule blocks a required public destination. If the proxy has no public route, follow [Run with internal sources](#run-with-internal-sources).

## Run a site proxy

Skip this section when the network already has a proxy.

1. Import the `egress-proxy` module of tabkit on a NixOS host. It runs Squid with the cache off.
2. List the public destinations of the table above in its allow-list.
3. List the addresses of the clients in its source list. The module refuses a proxy without one.

On a private network, the proxy listens on its private address. When the clients reach the proxy over the public internet, make the link WireGuard:

1. Give the proxy host a WireGuard interface. Make each Talos node, server, and remote laptop a peer of it.
2. On each client, set the allowed addresses of the proxy peer to the tunnel address of the proxy only.
3. Make the proxy listen only on its tunnel address. Use that address in the proxy URL of each egress file.

A network that blocks WireGuard needs the `internal` or `airgap` level.

## Set up a developer workstation

1. Choose the level of the machine, per the [egress guide](../egress.md).
2. Enter the dev shell, stage the egress file, and install the files that the command prints.
3. Check the machine, then start the full cluster.

```sh
nix develop
just egress-setup proxy http://proxy.example.net:3128
just egress-setup --check
just cluster-up
```

Without a level, `just egress-setup` checks the egress file that the machine has. With a loopback proxy, it checks that the proxy answers at the Docker bridge address.

`just egress-setup` writes the Docker build settings. It also writes the drop-ins of the Nix daemon and Docker, and prints the commands that install them as root.

Each cluster command reads the egress file. kind gets the proxy, and the Argo CD repo-server gets the address that the kind network reaches. Run `just cluster-up` after a change of the file.

Use a proxy address that Docker and Kubernetes reach. `127.0.0.1` inside a container points to the container. tabkit-ops replaces a loopback proxy with the gateway of each Docker network.

With `TABKIT_REGISTRY_MIRROR`, every image build takes its base images from the mirror. A Dockerfile mounts its Go modules and Bun packages from the Nix outputs `go-modules` and `bun-cache`, so a build step fetches nothing.

## Set up servers

### Forgejo, runner, and hypervisor

Every machine imports `infra/egress.nix`. Set the level, the proxy, and the mirrors there before you build the images. See [Setup modes](../reference/modes.md).

Use a proxy URL without credentials for runners that build pull request Dockerfiles. Build instructions can read proxy arguments. Use a restricted relay if the upstream proxy requires authentication.

For an internal Forgejo, set `enableAcme = false` in `infra/forge-host/settings.nix` before you deploy. Install the certificate chain and key at `/etc/forgejo/tls/fullchain.pem` and `/etc/forgejo/tls/key.pem`. Make them readable by the `forgejo` user and restrict access to the key. Install the site CA on Git clients, runners, and Argo CD.

At the internal and airgap levels, the forge is the source of the CI actions. Mirror three action repositories into the forge: `actions/checkout`, `actions/cache`, and `actions/upload-artifact`. Every other step is a local action or a `just` recipe.

The workflows install Nix only on a GitHub-hosted runner. A runner of this repo has Nix already. A hosted runner keeps its build cache in the image registry, so no step needs the cache service of a forge.

### Talos nodes

Generate the proxy patch from the egress file of a machine at the `proxy` level. Name the API endpoint, the node addresses, the pod and service ranges, and the internal registries as bypass entries.

```sh
just egress-talos 10.0.10.11 10.96.0.0/12 10.244.0.0/16 kube.internal registry.internal > talos-proxy.yaml
```

The patch sets each proxy variable in both letter cases. Keep it with the protected machine config patches. Pass it as a common `--config-patch` when you generate the [Talos machine configs](../../infra/talos/README.md). Apply it to every node before installation or bootstrap.

When the nodes reach the proxy through WireGuard, add the WireGuard interface of each node in a second patch.

Use an internal registry mirror for image pulls when the upstream registries need one. Stage the installer, Kubernetes images, and Cilium images before bootstrap if their sources are unavailable.

### Argo CD and workloads

Create a proxy Secret with the three uppercase keys from the host example. Include their lowercase forms for tools that use them. Use the protected secret flow from the [secrets runbook](secrets-runbook.md).

Create the Argo CD Secret in `argocd` before bootstrap. Pass a site values file to Argo CD with the following settings.

```yaml
argo-cd:
  repoServer:
    envFrom:
      - secretRef:
          name: outbound-proxy
```

```sh
ARGOCD_VALUES_FILE=/path/to/argocd-values.yaml \
  just argocd-bootstrap dev
```

Use the same values file for later runs of the bootstrap task. Use an internal Git origin for the bootstrap repository when one is available.
If the ApplicationSet controller calls a forge through the proxy, add the same Secret to `argo-cd.applicationSet.extraEnvFrom`.
For an internal Git server with a site CA, put its CA certificate under its hostname in `argo-cd.configs.tls.certificates`.
Follow the [GitOps bootstrap steps](gitops-runbook.md#bootstrap-a-deployed-environment) for the cluster age key.

| Workload | Setting in the environment values |
| --- | --- |
| Zot with upstream mirrors | Set `zot.proxySecretName` to the Secret in `platform`. |
| cert-manager with public TLS | Add the proxy keys from the Secret to `cert-manager.extraEnv` with `valueFrom.secretKeyRef`. |
| Other workloads with external dependencies | Set the chart's proxy or endpoint settings. Choose an internal endpoint if the client cannot use an HTTP proxy. |

Use site values for network policies. Add one rule for each workload that needs the proxy. The example permits Zot to reach one proxy address on TCP port `3128`. Match the real pod labels and update the IP when the proxy changes. Use an address from your own network.

```yaml
outboundProxyRules:
  - name: zot-outbound-proxy
    namespace: platform
    matchLabels:
      app: zot
    cidrs:
      - 192.0.2.10/32
    port: 3128
```

Apply the needed policy before first use if the namespace already has egress restrictions. For Argo CD, use `app.kubernetes.io/name: argocd-repo-server` in `argocd`.

Keep object storage, mail, and other internal dependencies on direct routes. Verify backups and restores with the chosen object storage. Restart affected pods after a proxy Secret change.

For public TLS, give cert-manager access to the CA and the DNS provider API through the proxy. Set `cert-manager.extraArgs` to use an internal recursive resolver for [DNS-01 checks](https://cert-manager.io/docs/configuration/acme/dns01/).

For site TLS, set `publicTls.enabled` to `false`. Use the site's issuer or provide the TLS Secrets `wildcard-tls` and `wildcard-ops-tls` in `platform`. Give clients the site CA.

## Run with internal sources

### Start a closed site on a hypervisor

This path needs no proxy, per [ADR-0208](../adr/0208-hypervisor-host.md#the-closed-site).

1. Set `level` in `infra/egress.nix` to `internal` or `airgap`. Set the internal Nix caches and their keys there too.
2. Set `site` in `infra/hypervisor/settings.nix`: the open ranges, and the address of each name.
3. Set `TMPDIR` to a directory on disk. Then run `just site-bundle site.tar.zst site.key` on a machine with access.
4. Write the ISO of `nix build .#hypervisor-installer` to a USB disk. Put the bundle on a second disk.
5. Start the host from the ISO. Check the disk, then run `install-host`. It erases that disk.
6. On the host, run `import-bundle site.tar.zst '<public key>'`, with the public half of `site.key`. The import needs free disk space in `/var/tmp` for the unpacked bundle.
7. Run `just site-mirrors > mirrors.yaml`. Add this patch when you generate the Talos machine configs, and use the host as the time server.

The bundle holds no build inputs of the CI checks. Seed them into the internal Nix cache before the runner works offline.

### Bring in new images

A chart bump or a new base image names images that the host registry lacks. A node pulls only from that registry, so the roll waits on them.

1. Run `just gen-image-allowlist` and commit the new image list.
2. On a machine that reaches both the internet and the host, run `just site-images`. It copies each missing image by its pin and skips the rest. It fails on an image that it cannot fetch.
3. Then publish or let Argo CD sync. `tabkit-ops image-audit <env>` names any image that the cluster still runs at an older version.

Use this path if the proxy cannot reach upstream sources. Use an import job with upstream access to stage the inputs. Mirror every pinned revision and image digest used by a job. Use the Nix installed on a self hosted runner.

1. Stage the OS packages and installers if provisioning also runs on the closed network.
2. Mirror the pinned Actions and point Forgejo and the workflows at the internal copies.
3. Configure the runner's Nix to trust the internal binary cache. Set internal endpoints for Actions cache and artifacts.
4. Set the Forgejo registry variables and credentials for internal Zot. Point Argo CD at internal Forgejo.

| Job | Inputs to import |
| --- | --- |
| PR checks | Locked flake sources, the dev shells, and Go, Bun, and Helm dependencies. Give Go commands outside Nix an internal module proxy. |
| Release and design preview | BuildKit, the Dockerfile frontend, base and copy stage images, Go modules, and Bun packages for the frontend and admin console. |
| Cluster, E2E, and Lighthouse | The image references in `infra/local/image-refs.txt`, kind, Zot, and Lighthouse images. Serve Helm subcharts and import the E2E shell with its Playwright browsers. Mirror the E2E packages in the root Bun lockfile. |
| Trivy scan | The vulnerability database and checks bundle. Refresh both on a schedule. Set `TRIVY_SKIP_DB_UPDATE`, `TRIVY_SKIP_CHECK_UPDATE`, and `TRIVY_OFFLINE_SCAN` to `true` for `just ci-scan`. |
| Scheduled jobs | Give `tabkit-ops ci-nightly-gate` a Forgejo endpoint. Run upstream discovery and public DNS checks on a network with access. |

Seed runner-local Zot from the internal registry before `cluster-up`. Keep fonts in the frontend and load them with `next/font/local`. Record the source revision, lockfiles, image digests, and scanner snapshot for each import. Import new pins before jobs use them. A cache that fetches on a miss needs upstream access during the job. Test cache reads with public substituters disabled.

When measuring job time, use the same commit and equivalent runners. Record setup, dependency preparation, builds, cluster startup, and tests. Measure the import job and warm runs as well.

## Verify the path through the firewall

1. Start with a fresh worker or VM. Block direct public egress and keep the proxy and internal services reachable.
2. Run `just check` or `just ci`. Include a cold Nix build so cached dependency outputs cannot hide network failures.
3. Build and push a service, the frontend, and the admin image. Verify the image signatures and attestations.
4. Run `just cluster-up`, `just verify`, `just e2e-install`, and `just e2e-smoke`. Run the full test and Lighthouse jobs for the roles you use.
5. Verify Argo CD sync, image pulls, and each enabled external service on the deployed cluster. Run the Trivy scan.
6. Check proxy and firewall logs. Confirm the public requests use the proxy and internal requests take their direct routes.

| Symptom | Check |
| --- | --- |
| Go or Helm fails inside Nix | Check the Nix daemon environment and repeat with the required output absent from the store. |
| Docker pulls work and BuildKit fails | Check the runner Docker CLI config and the proxy address reachable from the builder. |
| kind reports EOF while calling its API | Check the kind proxy environment and the API bypass. |
| A pod cannot resolve a public name | Check proxy reachability and test the HTTP request from the affected pod. Public DNS can be blocked when the proxy resolves the name. |
| Argo CD still shows a prior fetch failure | Check the repository from the repo-server. Run `argocd app get <app> --core --hard-refresh` after fixing access. |
| Talos waits for etcd during bootstrap | Check that the node can pull its installer and Kubernetes images. |
