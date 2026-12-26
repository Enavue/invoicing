# Development workflow

Start with the [Windows setup](README.md#run-from-source). Use a branch per change and synthetic fixtures. Keep database migrations compatible with existing workspaces and cover both fresh startup and upgrade paths.

Run `npm.cmd run check` before native tests. This checks lint, frontend tests and the production asset build. Follow the [native checks](README.md#engineering-notes) and run the [assistant tests](docs/AUTOMATION.md) for worker changes. See [cloud verification](docs/CLOUD.md) for API changes.

Describe the user-visible effect, test results, skipped checks and migration risks in each pull request. Update the changelog and affected guides. Public visibility does not grant an open-source license. Contact the maintainer before proposing external code contributions.
