# env-as-code GitLab CI demo

This standalone project installs the packed library from `vendor/env-as-code.tgz`. Its jobs compile shared and environment-specific dotenv outputs from [env.mts](env.mts) and verify them in temporary directories.

| Job                   | What it checks                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------ |
| `test_staging`        | Staging receives its scoped API key. The generated API file has mode `0600` and the value stays out of logs. |
| `test_production`     | Production receives a different value under the same CI variable name.                                       |
| `test_missing_secret` | Review has no scoped API key. Generation fails and leaves the existing shared file untouched.                |

## Run locally

From the library root, install its dependencies and prepare a standalone Git project. Use `prepare.sh /path/to/new-directory` to choose where to create it.

```bash
pnpm install --frozen-lockfile
project=$(bash examples/gitlab-ci/prepare.sh)
(cd "$project" && gitlab-ci-local --home "$(mktemp -d)" --artifacts-to-source=false)
```

GitLab CI Local reads the synthetic staging and production values from [its local variables file](.gitlab-ci-local-variables.yml). The temporary home keeps your personal GitLab CI Local configuration out of the run. The same jobs can run without Docker by adding `--force-shell-executor --shell-isolation` with Node.js 24 and npm on your path. [GitLab CI Local documentation](https://github.com/firecow/gitlab-ci-local#project-file-variables)

## Run on a company GitLab later

Create a scratch GitLab project and add two project CI/CD variables of type **Variable**, both named `ENV_AS_CODE_DEMO_API_KEY`.

| Environment scope | Synthetic value        |
| ----------------- | ---------------------- |
| `staging`         | `demo-staging#only`    |
| `production`      | `demo-production#only` |

Leave the review environment without a matching variable and leave variable expansion disabled. Push the prepared Git project, including the tarball, and run the pipeline on a runner that can use the configured Node image. GitLab uses the two project variables for the jobs and ignores the GitLab CI Local fixtures file. No generated dotenv files are uploaded. [GitLab environment scopes](https://docs.gitlab.com/ci/environments/#limit-the-environment-scope-of-a-cicd-variable)
