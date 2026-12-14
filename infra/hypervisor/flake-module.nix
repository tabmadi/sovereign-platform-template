# The hypervisor mode, per ADR-0208: the host, its deploy, and its QEMU copy. flake.nix loads this file only when it
# exists, so a project in another provisioning mode has none of it.
{
  inputs,
  lib,
  ...
}:
let
  system = "x86_64-linux";
  pkgs = inputs.nixos.legacyPackages.${system};
  settings = import ./settings.nix;
  keys = import "${pkgs.path}/nixos/tests/ssh-keys.nix" pkgs;
  # The forge kit builds the forge and the runner. A project without it reads none of this.
  guest = import ../forge-host/guest.nix { inherit inputs; };

  host =
    settings: extra:
    inputs.nixos.lib.nixosSystem {
      inherit system;
      specialArgs = {
        inherit settings;
        bundleTool = inputs.tabkit.packages.${system}.tabkit-platform;
        # The forge and the runner boot from their own NixOS image, with the admin keys of this host.
        guestImages = lib.genAttrs [ "forge" "runner" ] (
          name: guest.compressedImage name { tabkit.server.adminKeys = lib.mkForce settings.adminKeys; }
        );
      };
      modules = [
        inputs.tabkit.nixosModules.server
        inputs.tabkit.nixosModules.egress
        ../egress.nix
        inputs.disko.nixosModules.disko
        ./disk.nix
        ./host.nix
        extra
      ];
    };

  # The QEMU copy: one virtual disk, small VMs, and the public test key of nixpkgs. It listens only on a port of the
  # laptop, so the test key reaches nothing else.
  lab = settings // {
    hostName = "hypervisor-lab";
    disk = "/dev/vda";
    adminKeys = [ keys.snakeOilEd25519PublicKey ];
    uplink = {
      interface = "eth0";
      address = null;
      gateway = null;
    };
    nodes = {
      lab-cp-1.address = "10.0.10.11";
      lab-cp-2.address = "10.0.10.12";
      lab-cp-3.address = "10.0.10.13";
    };
    sizes = {
      node = {
        cores = 2;
        memory = 3072;
        disk = 10;
      };
      forge = {
        cores = 1;
        memory = 1024;
        disk = 8;
      };
      runner = {
        cores = 1;
        memory = 1024;
        disk = 8;
      };
    };
  };
  labExtra = {
    imports = [ "${inputs.nixos}/nixos/modules/profiles/qemu-guest.nix" ];
    # The lab is a closed site: the host drops each outbound path, and the nodes start from its registry.
    tabkit.egress.level = lib.mkForce "airgap";
    tabkit.egress.proxy = lib.mkForce null;
  };
in
{
  imports = [ inputs.tabkit.flakeModules.full-tier ];

  # The QEMU copy on one disk. lab.sh adds the offline network at run time.
  tabkit.fullTier.lab = {
    machine = "labConfigurations.hypervisor-lab";
    node = "hypervisor-lab";
    cpus = 8;
    memory = 14336;
    diskSize = 80;
    disks = 1;
    minFreeMemory = 16;
    minFreeDisk = 20;
    sshPort = 2222;
    adminKeys = [ keys.snakeOilEd25519PublicKey ];
  };

  flake.nixosConfigurations.hypervisor = host settings { };

  # The QEMU copies run only in `just hypervisor-test`. `nix flake check` evaluates every machine under
  # nixosConfigurations, and the real host already proves the same modules, so the copies live in their own output.
  flake.labConfigurations = {
    hypervisor-lab = host lab labExtra;
    # The firewall closes SSH, so a deploy of it must roll back by itself.
    hypervisor-lab-broken = host lab {
      imports = [ labExtra ];
      services.openssh.openFirewall = lib.mkForce false;
    };
    # A change that takes effect only at the next boot.
    hypervisor-lab-next = host lab {
      imports = [ labExtra ];
      environment.etc."lab-generation".text = "next";
    };
  };

  # A deploy that loses SSH rolls back by itself, per ADR-0208.
  tabkit.deploy.nodes = {
    hypervisor = {
      hostname = settings.address;
      sshOpts = (import ../forge-host/deploy-ssh.nix { inherit lib; }).jumpHost;
    };
  }
  # The QEMU copies deploy only in `just hypervisor-test`. The real host proves the same modules in the checks.
  // lib.genAttrs [ "hypervisor-lab" "hypervisor-lab-broken" "hypervisor-lab-next" ] (name: {
    machine = "labConfigurations.${name}";
    hostname = "127.0.0.1";
    confirmTimeout = 60;
    check = false;
  });

  perSystem =
    { pkgs, system, ... }:
    {
      tabkit.packages = [
        inputs.tabkit.inputs.deploy-rs.packages.${system}.default
        pkgs.nixos-anywhere
        pkgs.qemu_kvm
        pkgs.skopeo
        pkgs.socat
      ];
      packages = lib.optionalAttrs (system == "x86_64-linux") {
        # The private test key that logs in to the QEMU copy.
        hypervisor-lab-key = keys.snakeOilEd25519PrivateKey;
        # The installer of a closed site. It carries the host and its VM images, so the install needs no network.
        hypervisor-installer =
          (inputs.nixos.lib.nixosSystem {
            inherit system;
            modules = [
              ./installer.nix
              {
                _module.args = {
                  inherit settings;
                  target = inputs.self.nixosConfigurations.hypervisor.config.system.build;
                };
              }
            ];
          }).config.system.build.isoImage;
      };
      checks = lib.optionalAttrs (system == "x86_64-linux") {
        # No path leaves a closed site, and the host serves its DNS, its time, and its first registry.
        hypervisor-closed = pkgs.testers.runNixOSTest (import ./test-closed.nix { inherit inputs; });
      };
    };
}
