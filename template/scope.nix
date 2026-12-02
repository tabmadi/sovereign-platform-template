# The template scope, per TPL-0000. The template module of tabkit adds the lint-scope check and the templates output.
{ inputs, ... }:
{
  imports = [ inputs.tabkit.flakeModules.template ];

  tabkit.template = {
    extraVoice = [
      "github\\.com/tabmadi"
      "blueprints"
    ];
    # The workflow of the template scope must stay in .github/workflows/ to run, so the copy leaves it out by name.
    exclude = [ ".github/workflows/template.yml" ];
    description = "A self-hosted platform monorepo, with every reusable decision recorded as an ADR and enforced in CI";
    welcomeText = ''
      # A new project

      1. Pin the template version of this copy: `just template-pin ${inputs.self.rev or "master"}`
      2. Follow `Starting a project` in `README.md`.
    '';
  };
}
