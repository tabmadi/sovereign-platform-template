# The network test of a closed site, per ADR-0208, with the real modules of the host. It needs no proxy. Each VM is a
# test machine here. A control check proves that each blocked service answers where no rule of the host is in the way.
{ inputs }:
{ lib, pkgs, ... }:
let
  testKey = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOhrqYkKdbuPJu3HPN3x0mxAhxy4X4MzCKmYq2gWWkYr test";
  hostAddress = "198.51.100.2";
  edge = "198.51.100.3";
  # On documentation ranges, so no rule for private ranges matches them. Only the second one is in `ranges`.
  outsideAddress = "198.51.100.50";
  siteAddress = "198.51.100.129";
  gateway = "10.0.10.1";
  node = "10.0.10.11";
  echo = port: {
    "echo-${toString port}" = {
      wantedBy = [ "multi-user.target" ];
      after = [ "network.target" ];
      serviceConfig.ExecStart = "${pkgs.socat}/bin/socat TCP-LISTEN:${toString port},fork,reuseaddr SYSTEM:'echo $SOCAT_PEERADDR'";
    };
  };
  image = pkgs.dockerTools.buildImage {
    name = "seed";
    tag = "1";
    copyToRoot = pkgs.writeTextDir "seed" "seed";
  };
in
{
  name = "hypervisor-closed";

  nodes = {
    guest = {
      virtualisation.vlans = [ 2 ];
      networking.useDHCP = false;
      networking.interfaces.eth1.ipv4 = {
        addresses = lib.mkForce [
          {
            address = node;
            prefixLength = 24;
          }
        ];
        routes = [
          {
            address = "198.51.100.0";
            prefixLength = 24;
            via = gateway;
          }
        ];
      };
      networking.firewall.enable = false;
      environment.systemPackages = [
        pkgs.chrony
        pkgs.curl
        pkgs.dig
        pkgs.skopeo
        pkgs.socat
      ];
      systemd.services = echo 30443;
    };

    hypervisor = {
      imports = [
        inputs.tabkit.nixosModules.server
        ./site.nix
        ./vms.nix
      ];
      virtualisation.vlans = [
        1
        2
      ];
      networking.interfaces.eth1.ipv4.addresses = lib.mkForce [
        {
          address = hostAddress;
          prefixLength = 24;
        }
        {
          address = edge;
          prefixLength = 32;
        }
      ];
      networking.interfaces.eth2.ipv4.addresses = lib.mkForce [ ];
      systemd.network.networks."05-guest" = {
        matchConfig.Name = "eth2";
        networkConfig.Bridge = "private0";
      };
      tabkit.server = {
        enable = true;
        adminKeys = [ testKey ];
      };
      environment.systemPackages = [
        pkgs.skopeo
        pkgs.socat
      ];
      hypervisor = {
        uplink = "eth1";
        images.talos = pkgs.emptyFile;
        private = {
          inherit gateway;
          prefix = 24;
          dhcpRange = "10.0.10.100,10.0.10.200";
          dns = [ outsideAddress ];
        };
        public = {
          inherit edge;
          edgeTarget = node;
        };
        site = {
          closed = true;
          bundleTool = inputs.tabkit.packages.x86_64-linux.tabkit-platform;
          ranges = [ "198.51.100.128/25" ];
          records = {
            "site.test" = edge;
            "forge.site.test" = "10.0.10.30";
          };
        };
      };
    };

    outside = {
      virtualisation.vlans = [ 1 ];
      networking.interfaces.eth1.ipv4.addresses = lib.mkForce [
        {
          address = outsideAddress;
          prefixLength = 24;
        }
        {
          address = siteAddress;
          prefixLength = 24;
        }
      ];
      networking.firewall.enable = false;
      environment.systemPackages = [ pkgs.socat ];
      systemd.services = echo 25 // echo 53 // echo 443 // echo 8443;
      services.chrony = {
        enable = true;
        servers = lib.mkForce [ ];
        extraConfig = "allow all\nlocal stratum 8";
      };
    };
  };

  testScript = ''
    start_all()
    guest.wait_for_unit("echo-30443.service")
    outside.wait_for_unit("echo-8443.service")
    outside.wait_for_unit("chronyd.service")
    hypervisor.wait_for_unit("multi-user.target")
    hypervisor.wait_for_unit("dnsmasq.service")

    read = "socat -T 5 - TCP:{}:{},connect-timeout=5 </dev/null"

    with subtest("Inbound SSH and the edge work"):
        # The read succeeds with no output while sshd still makes its host keys, so the wait checks the banner itself.
        outside.wait_until_succeeds(read.format("${hostAddress}", 22) + " | grep -F SSH-2.0", timeout=120)
        outside.wait_until_succeeds(read.format("${edge}", 443) + " | grep -F ${outsideAddress}", timeout=60)

    with subtest("No direct path leaves, for a node and for the host"):
        for port in [25, 53, 443, 8443]:
            outside.succeed(read.format("${outsideAddress}", port) + " | grep .")
            guest.fail(read.format("${outsideAddress}", port) + " | grep .")
            hypervisor.fail(read.format("${outsideAddress}", port) + " | grep .")
        guest.fail("ping -c 2 -W 2 ${outsideAddress}")
        hypervisor.fail("ping -c 2 -W 2 ${outsideAddress}")
        guest.fail("chronyd -Q -t 10 'server ${outsideAddress} iburst'")

    with subtest("A listed range stays open, so the checks above fail because of the rules"):
        hypervisor.succeed(read.format("${siteAddress}", 8443) + " | grep .")
        assert guest.succeed(read.format("${siteAddress}", 8443)).strip() == "${hostAddress}"

    with subtest("A node takes its time and its names from the host"):
        guest.wait_until_succeeds("chronyd -Q -t 20 'server ${gateway} iburst'", timeout=120)
        dig = "dig +short +tries=1 +time=3 @${gateway}"
        assert guest.succeed(f"{dig} app.site.test").strip() == "${edge}"
        assert guest.succeed(f"{dig} forge.site.test").strip() == "10.0.10.30"
        assert guest.succeed(f"{dig} example.org").strip() == ""
        assert "REFUSED" in guest.succeed("dig +tries=1 +time=3 @${gateway} example.org")
        assert guest.succeed(read.format("${edge}", 443)).strip() == "${gateway}"

    with subtest("Only the host can push to the registry, and a node can pull"):
        registry = "${gateway}:5000"
        copy = "skopeo --insecure-policy copy"
        target = f"docker://{registry}/docker.io/library/seed:1"
        guest.wait_until_succeeds(f"curl -sf http://{registry}/v2/", timeout=60)
        guest.fail(f"{copy} --dest-tls-verify=false docker-archive:${image} {target}")
        hypervisor.succeed(
            f"skopeo login --tls-verify=false -u import --password-stdin {registry} < /var/lib/zot-auth/password",
            f"{copy} --dest-tls-verify=false docker-archive:${image} {target}",
        )
        guest.succeed(f"{copy} --src-tls-verify=false {target} dir:/tmp/seed")
        assert hypervisor.succeed("stat -c %a:%U /var/lib/zot-auth/password").strip() == "600:root"

    with subtest("A bundle imports only with its key, and a node can pull an image of it by digest"):
        guest.succeed(
            "mkdir -p /tmp/b/images/0",
            "nix-store --generate-binary-cache-key site-1 /tmp/site.key /tmp/site.pub",
            "nix-store --generate-binary-cache-key other-1 /tmp/other.key /tmp/other.pub",
            "skopeo --insecure-policy copy docker-archive:${image} oci:/tmp/b/images/0:image",
        )
        path = guest.succeed(
            "nix-build --no-out-link -E 'derivation { name = \"carried\"; system = builtins.currentSystem;"
            " builder = \"/bin/sh\"; args = [ \"-c\" \"echo carried > $out\" ]; }'"
        ).strip()
        guest.succeed(
            "nix --extra-experimental-features nix-command copy"
            f" --to 'file:///tmp/b/nix?compression=zstd&secret-key=/tmp/site.key' {path}"
        )
        digest = guest.succeed("skopeo inspect --raw oci:/tmp/b/images/0:image | sha256sum | cut -d' ' -f1").strip()
        name = f"docker.io/library/pinned@sha256:{digest}"
        guest.succeed(
            f"printf 'rev test\nimage 0 {name}\n' > /tmp/b/manifest.txt",
            "${pkgs.gnutar}/bin/tar --use-compress-program=${pkgs.zstd}/bin/zstd -cf /tmp/shared/b.tar.zst -C /tmp/b .",
        )
        good = guest.succeed("cat /tmp/site.pub").strip()
        bad = guest.succeed("cat /tmp/other.pub").strip()
        hypervisor.fail(f"import-bundle /tmp/shared/b.tar.zst '{bad}'")
        hypervisor.fail(f"test -e {path}")
        hypervisor.succeed(f"import-bundle /tmp/shared/b.tar.zst '{good}'")
        assert hypervisor.succeed(f"cat {path}").strip() == "carried"
        guest.succeed(f"{copy} --src-tls-verify=false docker://{registry}/{name} dir:/tmp/pinned")

    with subtest("The registry does not listen on the uplink, and keeps its images and password after a restart"):
        outside.fail(read.format("${hostAddress}", 5000))
        password = hypervisor.succeed("sha256sum /var/lib/zot-auth/password")
        hypervisor.succeed("systemctl restart zot.service")
        guest.wait_until_succeeds(f"{copy} --src-tls-verify=false {target} dir:/tmp/seed-again", timeout=60)
        assert hypervisor.succeed("sha256sum /var/lib/zot-auth/password") == password
  '';
}
