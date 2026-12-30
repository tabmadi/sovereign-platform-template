# The CI runner machine, per ADR-0116: NixOS with Docker and forgejo-runner. It is never the forge and never a
# cluster node, because a job controls the Docker of this machine, and that is root on it.
{
  config,
  lib,
  pkgs,
  ...
}:
let
  settings = import ./settings.nix;
  forge = import ../forge-host/settings.nix;
  # BuildKit collects its own cache during a build, so a big build does not fill the disk before runner-gc runs.
  buildkitConfig = pkgs.writeText "buildkitd.default.toml" ''
    [worker.oci]
      gc = true
      reservedSpace = "5GB"
      maxUsedSpace = "${toString buildkitCacheGB}GB"
  '';
  # Every slot reads this buildx configuration, so a builder name means one BuildKit container and one cache.
  buildxConfig = "/var/cache/runner-buildx";
  # The free space that runner-gc keeps. It frees Docker space first, then dead store paths.
  freeGB = 40;
  # The size of the one kept BuildKit cache.
  buildkitCacheGB = 20;
  names = map toString (lib.range 1 config.runner.instances);
  home = n: "/var/lib/gitea-runner/${n}";
  # The zot store of a job, outside the state directory. systemd maps that directory to the dynamic user, and Docker
  # mounts it unmapped, so zot in its container cannot write there. The service owns this one from its first start.
  zotStore = n: "/var/cache/runner-zot/${n}";
  # `just runner-token` writes the registration token here. It never enters the Nix store.
  tokenFile = "/var/lib/forgejo-runner/token";
  # Only slot 1 takes a `heavy` job, so two jobs that build and run a cluster never share the disk.
  labels =
    n:
    [
      "ubuntu-26.04:host"
      "ubuntu-latest:host"
    ]
    ++ lib.optional (n == "1") "heavy:host";
  # What a provider-hosted image carries and a job assumes: Node for JavaScript actions, and Docker for kind and images.
  tools = with pkgs; [
    bash
    coreutils
    curl
    findutils
    gawk
    gitMinimal
    git-lfs
    gnugrep
    gnupg
    gnused
    gnutar
    gzip
    jq
    nodejs
    unzip
    xz
    zstd
    docker
    config.nix.package
  ];

  # A job that dies before its post steps leaves its BuildKit builder or its kind cluster running. Nothing else on a
  # machine that outlives its jobs removes them. Anything younger than the job cap is left, because a live job can use it.
  # The jobs of a stopped runner leave their kind nodes and job registries running. They hold the registry and edge of
  # the machine, and the next job waits an hour for them. A runner that stops ends its jobs, so a cleanup is safe once
  # no runner instance is active.
  clusterReset = pkgs.writeShellApplication {
    name = "runner-cluster-reset";
    runtimeInputs = [
      pkgs.docker
      pkgs.findutils
      pkgs.systemd
      pkgs.util-linux
    ];
    text = ''
      # Slots that stop together all see no active slot, and each runs this. One at a time, the later runs find
      # nothing left. Two at once failed a removal that was already in progress, and a failed unit rolls a deploy back.
      exec 9>/run/runner-cluster-reset.lock
      flock 9
      # is-active succeeds when any of the units is active.
      if systemctl is-active --quiet ${
        lib.concatMapStringsSep " " (n: "gitea-runner-${n}") names
      }; then exit 0; fi
      # With Docker down there is nothing to remove now, and runner-boot-reset removes it at the next boot.
      if ! systemctl is-active --quiet docker.service; then exit 0; fi
      for label in io.x-k8s.kind.cluster platform.ci-job; do
        docker ps -aq --filter "label=$label" | xargs -r docker rm -f -v
      done
    '';
  };

  gc = pkgs.writeShellApplication {
    name = "runner-gc";
    runtimeInputs = with pkgs; [
      coreutils
      docker
      findutils
      procps
      systemd
      config.nix.package
    ];
    text = ''
      cutoff=$(date -d '-3 hours' +%s)
      # A job runs on the host, so a slot with a job has more than one process in its cgroup. A routine prune during
      # a job removes a layer that the job's pull reuses as "Already exists", and the pull fails mid-extract.
      busy_slot() {
        slots=(${lib.concatStringsSep " " names})
        for n in "''${slots[@]}"; do
          cg=$(systemctl show "gitea-runner-$n" -p ControlGroup --value)
          if [ -n "$cg" ] && [ "$(wc -l <"/sys/fs/cgroup$cg/cgroup.procs")" -gt 1 ]; then return 0; fi
        done
        return 1
      }
      old() { [ "$(date -d "$(docker inspect -f '{{.Created}}' "$1")" +%s)" -lt "$cutoff" ]; }
      avail() { df --output=avail -B1G / | tail -1; }
      # An idle builder runs docker-init and buildkitd. Any other process is a build step of a live job.
      busy() { [ "$(docker top "$1" -o pid 2>/dev/null | wc -l)" -gt 3 ]; }
      # The newest `ci-keep-` builder is the cache that every slot shares. An older one is from an earlier builder
      # configuration, and no job uses it again.
      keep=$(docker ps -a --filter name=buildx_buildkit_ci-keep- --format '{{.CreatedAt}}\t{{.Names}}' | sort -r | head -1 | cut -f2)
      docker ps -a --filter name=buildx_buildkit_ --format '{{.Names}}' | while read -r c; do
        [ "$c" != "$keep" ] || continue
        old "$c" || continue
        busy "$c" && continue
        docker rm -f -v "$c" >/dev/null && docker volume rm "''${c}_state" >/dev/null 2>&1 || true
      done
      # buildx reads the GC limit only when it creates a builder, and a builder from an older configuration has none.
      if [ -n "$keep" ]; then docker exec "$keep" buildctl prune --keep-storage ${
        toString (buildkitCacheGB * 1000)
      } >/dev/null 2>&1 || true; fi
      # An orphaned kind node or job registry also holds the ports and the lock that every later job needs.
      for label in io.x-k8s.kind.cluster platform.ci-job; do
        docker ps -a --filter "label=$label" --format '{{.Names}}' | while read -r c; do
          if old "$c"; then docker rm -f -v "$c" >/dev/null; fi
        done
      done
      # Without --all, Docker prunes only anonymous volumes, and a named kind volume stays.
      docker volume prune -af >/dev/null
      # A job's zot store gathers the first-party images of every commit. Past 20GB, and with no registry serving it,
      # it goes. The next job restores the third-party mirror from the Actions cache.
      if [ -z "$(docker ps -q --filter name=registry.localhost)" ]; then
        for d in /var/cache/runner-zot/*; do
          if [ -d "$d" ] && [ "$(du -s "$d" | cut -f1)" -gt 20000000 ]; then rm -rf "$d"; fi
        done
      fi
      # Go trims only entries unused for five days, so the build cache of a busy runner grows past the kubelet's disk
      # threshold, and kind evicts pods. Past 15GB, and with no go process running, it goes.
      if ! pgrep -x go >/dev/null; then
        for d in /var/lib/gitea-runner/*/.cache/go-build; do
          if [ -d "$d" ] && [ "$(du -s "$d" | cut -f1)" -gt 15000000 ]; then rm -rf "$d"; fi
        done
      fi
      # The routine prunes wait for a moment with no job. The low-disk prunes below do not wait.
      if ! busy_slot; then
        docker image prune -af --filter until=6h >/dev/null
        # An `until` filter leaves records much older than its limit, so a size limit bounds the default build cache.
        docker builder prune -af --max-used-space 5GB >/dev/null
      fi
      # The Nix auto-GC deletes the dead paths that the next job needs, and it stalls a build. So Docker space goes
      # first, and dead store paths go only for what is still missing.
      if [ "$(avail)" -lt ${toString freeGB} ]; then
        docker builder prune -af >/dev/null
        if [ -n "$keep" ]; then docker exec "$keep" buildctl prune --keep-storage 5000 >/dev/null 2>&1 || true; fi
        docker image prune -af --filter until=1h >/dev/null
      fi
      if [ "$(avail)" -lt ${toString freeGB} ]; then
        nix-store --gc --max-freed "$(((${toString freeGB} - $(avail)) * 1024 * 1024 * 1024))" >/dev/null
      fi
    '';
  };
in
{
  imports = [ ../forge-host/machine.nix ];

  options.runner.instances = lib.mkOption {
    type = lib.types.ints.positive;
    default = settings.instances;
    description = "The job slots of the machine, one runner unit each. settings.nix sets it, and the VM test runs two.";
  };

  config = {

    networking.hostName = "runner";

    # runner-gc keeps freeGB free, so this auto-GC during a build is a last resort. kind evicts pods at its
    # ephemeral-storage threshold. A high max-free makes one auto-GC delete most dead paths, and the next job builds them again.
    nix.settings = {
      min-free = 10 * 1024 * 1024 * 1024;
      max-free = 15 * 1024 * 1024 * 1024;
    };

    virtualisation.docker.enable = true;
    # The userland proxy timed out on a busy runner, so a published port never answered. The kernel maps the port instead.
    virtualisation.docker.daemon.settings.userland-proxy = false;
    # kind runs a kubelet in each node container. Each one holds inotify instances, and the default runs out.
    boot.kernel.sysctl = {
      "fs.inotify.max_user_watches" = 524288;
      "fs.inotify.max_user_instances" = 512;
    };
    # Every checkout runs `git init`, which prints a hint on each job while git has no default branch name.
    programs.git = {
      enable = true;
      lfs.enable = true;
      config.init.defaultBranch = "master";
    };
    environment.systemPackages = tools;

    # One job per instance, each with its own home, temp directory, and Actions cache. Tools unpack into both, and one
    # job's cache restore or registry logout otherwise lands under another job that is still running.
    services.gitea-actions-runner = {
      package = pkgs.forgejo-runner;
      instances = lib.genAttrs names (n: {
        enable = true;
        name = "runner-${n}";
        url = lib.mkDefault "https://${forge.domain}";
        inherit tokenFile;
        labels = labels n;
        hostPackages = tools;
        settings = {
          runner = {
            capacity = 1;
            # Above every workflow's timeout-minutes, which is the limit that ends a job.
            timeout = "3h";
            envs = {
              PATH = "/run/wrappers/bin:/run/current-system/sw/bin";
              XDG_RUNTIME_DIR = "${home n}/run";
              TMPDIR = "${home n}/tmp";
              ZOT_DATA = zotStore n;
              BUILDX_CONFIG = buildxConfig;
            };
          };
          cache = {
            enabled = true;
            dir = "${home n}/cache";
            host = settings.address;
            port = 40010 + lib.toInt n;
          };
          # The real path of the state directory, which DynamicUser links. git matches the `includeIf.gitdir` rule of
          # actions/checkout against the real path, and without a match the clone has no token.
          host.workdir_parent = "/var/lib/private/gitea-runner/${n}/work";
        };
      });
    };
    # `ubuntu-26.04` is the machine itself, as on a provider-hosted runner, so a job runs Docker directly.
    systemd.services =
      lib.listToAttrs (
        map (n: {
          name = "gitea-runner-${n}";
          value = {
            unitConfig.ConditionPathExists = tokenFile;
            # A job runs Docker directly. The order also makes a stop end the runners before Docker, so the cleanup
            # below still reaches Docker on a deploy.
            requires = [
              "docker.service"
              "runner-buildx-config.service"
            ];
            after = [
              "docker.service"
              "runner-buildx-config.service"
            ];
            serviceConfig = {
              # The token, and the egress file of the egress ADR of tabkit, so a job fetches as the machine does.
              EnvironmentFile = lib.mkForce [
                tokenFile
                "/etc/tabkit/egress.env"
              ];
              SupplementaryGroups = lib.mkForce [ "docker" ];
              # A deploy or a restart stops the runners and ends their jobs. The last runner to stop removes their clusters.
              ExecStopPost = "+${lib.getExe clusterReset}";
              # systemd mounts the state folder of the dynamic user noexec. A job runs the tools of its workspace, such as
              # node_modules/.bin/playwright, and a recipe runs its own script files.
              ExecPaths = [ "/var/lib/private/gitea-runner" ];
              # DynamicUser makes the rest of /var read-only, and buildx writes its builder state here.
              ReadWritePaths = [ buildxConfig ];
              ExecStartPre = lib.mkAfter [
                "${pkgs.coreutils}/bin/mkdir -p ${home n}/run ${home n}/tmp ${home n}/work"
                # As root, because the dynamic user changes across boots and the store must belong to the current one.
                "+${pkgs.bash}/bin/bash -c 'u=$(${pkgs.coreutils}/bin/id -u gitea-runner); for d in ${zotStore n} ${buildxConfig}; do ${pkgs.coreutils}/bin/mkdir -p $d; [ \"$(${pkgs.coreutils}/bin/stat -c %%u $d)\" = \"$u\" ] || ${pkgs.coreutils}/bin/chown -R \"$u:$u\" $d; done'"
              ];
            };
          };
        }) names
      )
      // {
        # buildx reads this file when it creates a builder. The slots share it, so one unit writes it, before any slot
        # starts. Two slots that wrote it at once failed one start, and a failed start rolls a deploy back.
        runner-buildx-config = {
          description = "Write the BuildKit configuration that every runner slot reads";
          serviceConfig = {
            Type = "oneshot";
            RemainAfterExit = true;
            ExecStart = [
              "${pkgs.coreutils}/bin/mkdir -p ${buildxConfig}"
              "${pkgs.coreutils}/bin/install -m 0644 ${buildkitConfig} ${buildxConfig}/buildkitd.default.toml"
            ];
          };
        };
        # A reboot ends every job. This runs before the runners start, so no runner is active yet.
        runner-boot-reset = {
          description = "Remove the clusters and registries of the jobs that a reboot ended";
          wantedBy = [ "multi-user.target" ];
          requires = [ "docker.service" ];
          after = [ "docker.service" ];
          before = map (n: "gitea-runner-${n}.service") names;
          serviceConfig = {
            Type = "oneshot";
            RemainAfterExit = true;
            ExecStart = lib.getExe clusterReset;
          };
        };
        runner-gc = {
          description = "Reclaim what finished CI jobs left behind";
          serviceConfig = {
            Type = "oneshot";
            ExecStart = lib.getExe gc;
          };
        };
      };
    # It exists before a runner starts, because ReadWritePaths needs it.
    systemd.tmpfiles.rules = [ "d ${buildxConfig} 0755 root root -" ];
    systemd.timers.runner-gc = {
      wantedBy = [ "timers.target" ];
      timerConfig = {
        # A heavy job can write tens of GB in an hour, and the Nix auto-GC then acts before this pass.
        OnCalendar = "*:0/15";
        Persistent = true;
      };
    };
    # BuildKit reaches the Actions cache on the address of the machine, from its own container.
    networking.firewall.allowedTCPPorts =
      map (n: 40010 + lib.toInt n) names ++ lib.optional settings.probe.enable settings.probe.port;

    # The registry probe of ADR-0500. The password hash is not a secret, so it may enter the store.
    services.prometheus.exporters.blackbox = lib.mkIf settings.probe.enable {
      enable = true;
      listenAddress = settings.address;
      inherit (settings.probe) port;
      configFile = pkgs.writeText "blackbox.yml" (
        builtins.toJSON {
          modules.registry_https = {
            prober = "http";
            timeout = "10s";
            http = {
              method = "GET";
              fail_if_not_ssl = true;
              preferred_ip_protocol = "ip4";
              # An authenticated registry answers 401 to a request with no credential.
              valid_status_codes = [
                200
                401
              ];
            };
          };
        }
      );
      extraFlags = [
        "--web.config.file=${
          pkgs.writeText "blackbox-web.yml" (
            builtins.toJSON { basic_auth_users.otel-cluster = settings.probe.passwordHash; }
          )
        }"
      ];
    };
    assertions = [
      {
        assertion = !settings.probe.enable || settings.probe.passwordHash != null;
        message = "infra/runner/settings.nix: set probe.passwordHash to the bcrypt hash of the probe password";
      }
    ];
  };
}
