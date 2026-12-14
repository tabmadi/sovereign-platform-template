# The SSH options of a deploy, with the trust of `on` in lib.sh: knownHosts pins the jump host, and a machine behind it
# is trusted on first contact. deploy-rs joins the options into NIX_SSHOPTS, so no option holds a space.
{ lib }:
let
  forge = import ./settings.nix;
  known = if forge.knownHosts == null then null else ../.. + "/${forge.knownHosts}";
  pinned =
    if known == null then
      "  StrictHostKeyChecking accept-new"
    else
      "  StrictHostKeyChecking yes\n  UserKnownHostsFile ${known}";
in
{
  # The options of a machine that `jump`, as `user@host`, reaches. A null jump connects directly.
  through =
    jump:
    lib.optionals (jump != null) [
      "-F"
      (builtins.toFile "deploy-ssh-config" ''
        Host ${lib.last (lib.splitString "@" jump)}
          ProxyJump none
        ${pinned}
        Host *
          ProxyJump ${jump}
          StrictHostKeyChecking accept-new
        Match all
          Include ~/.ssh/config
      '')
    ];

  # The options of the jump host itself.
  jumpHost = lib.optionals (known != null) [
    "-o"
    "StrictHostKeyChecking=yes"
    "-o"
    "UserKnownHostsFile=${known}"
  ];
}
