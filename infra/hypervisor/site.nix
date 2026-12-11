# The closed site, per ADR-0208. At the `internal` and `airgap` levels, the host drops each outbound path, and it
# serves DNS, time, and the registry that the nodes start from. All three work before the cluster exists.
{
  config,
  lib,
  pkgs,
  ...
}:
let
  inherit (lib) mkOption types;
  cfg = config.hypervisor;
  inherit (cfg) site;
  set = lib.concatStringsSep ", ";
  passwords = "/var/lib/zot-auth";

  # The registry of the platform, in its build with no extensions. It has the version of the zot chart.
  zot = pkgs.stdenvNoCC.mkDerivation {
    pname = "zot-minimal";
    version = "2.1.23";
    src = pkgs.fetchurl {
      url = "https://github.com/project-zot/zot/releases/download/v2.1.23/zot-linux-amd64-minimal";
      hash = "sha256-im53aGvA53UXZsSYKM/2xmsRXIVNNQydk2uFVGP2yXM=";
    };
    dontUnpack = true;
    # The release is dynamically linked, and NixOS has no loader at the usual path.
    nativeBuildInputs = [ pkgs.autoPatchelfHook ];
    installPhase = "install -Dm0755 $src $out/bin/zot";
    doInstallCheck = true;
    installCheckPhase = "$out/bin/zot --version";
    meta.mainProgram = "zot";
  };
  zotConfig = (pkgs.formats.json { }).generate "zot.json" {
    distSpecVersion = "1.1.1";
    storage = {
      rootDirectory = "/var/lib/zot";
      # The images of a bundle stay until a person removes them.
      gc = false;
    };
    http = {
      address = cfg.private.gateway;
      port = toString site.registryPort;
      auth.htpasswd.path = "${passwords}/htpasswd";
      # Accepts Docker's manifest media types, as the platform's zot does. An image that upstream publishes in the
      # Docker format keeps its digest only in that format, and the bundle pins it by digest.
      compat = [ "docker2s2" ];
      accessControl.repositories."**" = {
        anonymousPolicy = [ "read" ];
        policies = [
          {
            users = [ "import" ];
            actions = [
              "read"
              "create"
              "update"
            ];
          }
        ];
      };
    };
    log.level = "warn";
  };

  # It checks each signature with the given key, and only the local registry gets the password.
  importBundle = pkgs.writeShellApplication {
    name = "import-bundle";
    runtimeInputs = [
      site.bundleTool
      config.nix.package
      pkgs.coreutils
      pkgs.gitMinimal
      pkgs.gnutar
      pkgs.skopeo
      pkgs.zstd
    ];
    text = ''
      [ "$#" -eq 2 ] || { echo "usage: import-bundle <file.tar.zst> <public-key>" >&2; exit 2; }
      export TMPDIR=/var/tmp
      auth="$(mktemp)"
      trap 'rm -f "$auth"' EXIT
      echo '{}' >"$auth"
      export REGISTRY_AUTH_FILE="$auth"
      export NIX_CONFIG="trusted-public-keys = $2
      substituters ="
      skopeo login --tls-verify=false -u import --password-stdin ${registry} <${passwords}/password >/dev/null
      tabkit-ops bundle import "$1" --registry ${registry} --plain-http
    '';
  };
  registry = "${cfg.private.gateway}:${toString site.registryPort}";
in
{
  options.hypervisor.site = {
    bundleTool = mkOption {
      type = types.package;
      description = "The package of `tabkit-ops`, which imports a bundle.";
    };
    closed = mkOption {
      type = types.bool;
      default = false;
      description = "Whether the site has no path to the internet. The egress level of the host sets it.";
    };
    ranges = mkOption {
      type = types.listOf types.str;
      default = [ ];
      description = "The internal ranges outside this host that a closed site reaches directly.";
    };
    dns = mkOption {
      type = types.listOf types.str;
      default = [ ];
      description = "The internal resolvers that answer other names. They are inside `ranges`.";
    };
    ntp = mkOption {
      type = types.listOf types.str;
      default = [ ];
      description = "The internal time servers, inside `ranges`. With none, the host serves its own clock.";
    };
    records = mkOption {
      type = types.attrsOf types.str;
      default = { };
      description = "The address of each name and its subdomains. The longest name wins.";
    };
    registryPort = mkOption {
      type = types.port;
      default = 5000;
      description = "The port of the registry on the private bridge.";
    };
  };

  config = lib.mkIf site.closed {
    networking.nameservers = lib.mkForce [ cfg.private.gateway ];
    networking.timeServers = lib.mkForce site.ntp;
    services.chrony.extraConfig = lib.mkAfter "local stratum 10";

    hypervisor.private.dns = lib.mkForce [ cfg.private.gateway ];
    services.dnsmasq.settings = {
      port = lib.mkForce 53;
      no-resolv = true;
      no-hosts = true;
      server = site.dns;
      address = lib.mapAttrsToList (name: address: "/${name}/${address}") site.records;
    };

    networking.firewall.interfaces.private0 = {
      allowedTCPPorts = [
        53
        site.registryPort
      ];
      allowedUDPPorts = [ 53 ];
    };

    # The forward rules of vms.nix close the VMs, and this chain closes the host. A reply, such as SSH, always passes.
    networking.nftables.tables.hypervisor-output = {
      family = "inet";
      content = ''
        chain output {
          type filter hook output priority filter; policy accept;
          oifname != "${cfg.uplink}" accept
          ct state established,related accept
          ct status dnat accept
          icmpv6 type { nd-neighbor-solicit, nd-neighbor-advert, nd-router-solicit } accept
          udp sport 68 udp dport 67 accept
          ${lib.optionalString (site.ranges != [ ]) "ip daddr { ${set site.ranges} } accept"}
          counter reject
        }
      '';
    };

    # Anyone on the bridge can pull. Only root on this host can read the password that a push needs.
    systemd.services.zot = {
      description = "The registry that the nodes start from";
      wantedBy = [ "multi-user.target" ];
      after = [ "network-online.target" ];
      wants = [ "network-online.target" ];
      serviceConfig = {
        ExecStartPre = "+${
          lib.getExe (
            pkgs.writeShellApplication {
              name = "zot-password";
              runtimeInputs = [
                pkgs.apacheHttpd
                pkgs.coreutils
                pkgs.openssl
              ];
              text = ''
                umask 077
                install -d -m 0750 -g zot ${passwords}
                [ -s ${passwords}/password ] || openssl rand -hex 32 >${passwords}/password
                htpasswd -niB import <${passwords}/password >${passwords}/htpasswd
                chown root:zot ${passwords}/htpasswd
                chmod 0640 ${passwords}/htpasswd
              '';
            }
          )
        }";
        ExecStart = "${lib.getExe zot} serve ${zotConfig}";
        User = "zot";
        Group = "zot";
        StateDirectory = "zot";
        Restart = "always";
        RestartSec = 5;
        NoNewPrivileges = true;
        PrivateTmp = true;
        ProtectHome = true;
        ProtectSystem = "strict";
      };
    };
    users.users.zot = {
      isSystemUser = true;
      group = "zot";
    };
    users.groups.zot = { };
    environment.systemPackages = [ importBundle ];
    # skopeo needs a policy file.
    virtualisation.containers.enable = true;
  };
}
