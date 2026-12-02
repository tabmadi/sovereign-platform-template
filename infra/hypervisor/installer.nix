# The installer of a closed site, per ADR-0208: an ISO that holds the whole host. It changes no disk by itself. A person
# runs `install-host` and types the name of the disk.
{
  pkgs,
  modulesPath,
  settings,
  target,
  ...
}:
{
  imports = [ "${modulesPath}/installer/cd-dvd/installation-cd-minimal.nix" ];

  networking.hostName = "installer";
  users.users.root.openssh.authorizedKeys.keys = settings.adminKeys;
  isoImage.storeContents = [
    target.toplevel
    target.diskoScript
  ];
  # nixos-install copies from the store of the ISO as a substituter, so substitution itself stays on.
  nix.settings.substituters = pkgs.lib.mkForce [ ];

  environment.systemPackages = [
    (pkgs.writeShellApplication {
      name = "install-host";
      runtimeInputs = [
        pkgs.coreutils
        pkgs.util-linux
      ];
      text = ''
        disk=${settings.disk}
        [ "$(id -u)" -eq 0 ] || { echo "Run install-host as root" >&2; exit 1; }
        [ -b "$disk" ] || { echo "FAIL: $disk is not here. Set disk in settings.nix, and build the installer again" >&2; exit 1; }
        lsblk -o NAME,SIZE,MODEL,SERIAL,FSTYPE,LABEL,MOUNTPOINTS "$disk"
        echo "The install erases everything on $disk"
        read -rp "Type the name after /dev/disk/by-id/ to continue: " answer
        [ "/dev/disk/by-id/$answer" = "$disk" ] || { echo "Nothing changed" >&2; exit 1; }
        ${target.diskoScript}
        nixos-install --system ${target.toplevel} --no-root-passwd --no-channel-copy
        echo "Installed. Remove the installer, then restart the host"
      '';
    })
  ];
}
