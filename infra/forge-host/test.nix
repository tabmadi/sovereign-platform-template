# The test of the forge mode, per ADR-0116. The forge serves plain HTTP on 3000 in place of its public name, and the
# runner registers with a token that the forge mints, as `just runner-token` does.
{ inputs }:
{ lib, ... }:
let
  testKey = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOhrqYkKdbuPJu3HPN3x0mxAhxy4X4MzCKmYq2gWWkYr test";
in
{
  name = "forge-runner";
  defaults = {
    imports = [
      inputs.tabkit.nixosModules.server
      inputs.tabkit.nixosModules.egress
      ../egress.nix
    ];
    tabkit.server.adminKeys = lib.mkForce [ testKey ];
    virtualisation.memorySize = 2048;
  };
  nodes = {
    forge = {
      imports = [ ./forge.nix ];
      services.forgejo.settings.server = {
        PROTOCOL = lib.mkForce "http";
        DOMAIN = lib.mkForce "forge";
        HTTP_PORT = lib.mkForce 3000;
        ROOT_URL = lib.mkForce "http://forge:3000/";
        ENABLE_ACME = lib.mkForce false;
        REDIRECT_OTHER_PORT = lib.mkForce false;
      };
      networking.firewall.allowedTCPPorts = [ 3000 ];
    };
    runner = {
      imports = [ ../runner/runner.nix ];
      # Two slots, so the test starts them at once, as a deploy does.
      runner.instances = 2;
      # Above the free space that runner-gc keeps, so a run takes the routine path and not the low-disk one. The disk
      # image is sparse, so the size costs nothing.
      virtualisation.diskSize = 48 * 1024;
      services.gitea-actions-runner.instances = lib.genAttrs [ "1" "2" ] (_: {
        url = lib.mkForce "http://forge:3000";
      });
    };
  };
  testScript = ''
    start_all()
    forge.wait_for_unit("forgejo.service")
    forge.wait_for_open_port(3000)
    forge.wait_for_open_port(2222)

    # The runner units wait for their token, so a fresh machine starts no runner.
    runner.wait_for_unit("docker.service")
    runner.fail("systemctl is-active gitea-runner-1 gitea-runner-2")

    token = forge.succeed(
        "runuser -u forgejo -- forgejo --work-path /var/lib/forgejo actions generate-runner-token"
    ).strip().splitlines()[-1]
    runner.succeed(f"install -d -m 0700 /var/lib/forgejo-runner && echo TOKEN={token} > /var/lib/forgejo-runner/token")
    # Both slots start in one transaction. They share the BuildKit configuration, and neither start may fail.
    runner.succeed("systemctl start gitea-runner-1 gitea-runner-2")
    forge.wait_until_succeeds(
        "runuser -u postgres -- psql -d forgejo -tAc 'select count(*) from action_runner' | grep -qx 2",
        timeout=180,
    )
    for n in ("1", "2"):
        runner.succeed(f"systemctl is-active gitea-runner-{n}")
        runner.succeed(f"[ $(systemctl show gitea-runner-{n} -p NRestarts --value) = 0 ]")
    runner.succeed("test -s /var/cache/runner-buildx/buildkitd.default.toml")
    # A job runs Docker directly.
    runner.succeed("systemctl show gitea-runner-1 -p SupplementaryGroups | grep -q docker")
    runner.succeed("systemctl list-timers runner-gc.timer | grep -q runner-gc")

    # runner-gc prunes an unused image only while no slot runs a job. A process in the cgroup of a slot stands in for
    # a job. The clock moves past the age limit of the prune.
    job = runner.succeed("setsid sleep 600 >/dev/null 2>&1 < /dev/null & echo $!").strip()
    runner.succeed(f"echo {job} > /sys/fs/cgroup$(systemctl show gitea-runner-1 -p ControlGroup --value)/cgroup.procs")
    runner.succeed("tar cf - -T /dev/null | docker import - stale")
    runner.succeed("date -s '+7 hours'")
    runner.succeed("systemctl start runner-gc")
    runner.succeed("docker image inspect stale")
    runner.succeed(f"kill {job}")
    runner.succeed("systemctl start runner-gc")
    runner.fail("docker image inspect stale")

    # The jobs and Docker fetch with the egress of the machine, per the egress ADR of tabkit.
    runner.succeed("docker info --format '{{.NoProxy}}' | grep -q '^localhost,127.0.0.1,'")
    runner.succeed(
        "pid=$(systemctl show gitea-runner-1 -p MainPID --value); "
        "tr '\\0' '\\n' < /proc/$pid/environ | grep -q '^NO_PROXY=localhost,127.0.0.1,'"
    )

    # A deploy stops Docker and the runners in one transaction. The runner stops first, and its cleanup removes the
    # containers of its jobs while Docker still runs. A failed unit would roll the deploy back.
    runner.succeed("tar cf - -T /dev/null | docker import - empty")
    runner.succeed("docker create --label platform.ci-job=1 empty /none")
    runner.succeed("systemctl stop docker.socket docker.service gitea-runner-1 gitea-runner-2")
    runner.fail("systemctl is-failed gitea-runner-1 gitea-runner-2")
    # With Docker down, the cleanup has nothing to reach, and it succeeds.
    runner.succeed("$(systemctl cat gitea-runner-1 | grep -o '/nix/store/[^ ]*/bin/runner-cluster-reset' | head -1)")
    runner.succeed("systemctl start docker.service")
    runner.succeed("[ -z \"$(docker ps -aq --filter label=platform.ci-job)\" ]")
  '';
}
