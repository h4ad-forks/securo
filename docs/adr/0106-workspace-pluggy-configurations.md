# 0106. Workspace Pluggy configurations

- Status: Accepted
- Date: 2026-12-25
- Origin: fork change to run more than one Pluggy application in one instance

## Context

ADR 0006 and `docs/provider-settings.md` keep one credential pair per native
provider for the whole instance. Pluggy's client id and secret belong to a
Pluggy application, and every item id exists only in the application that
created it. A workspace that needs two applications, or two people sharing an
instance who each have their own Pluggy account, cannot use both: the one
instance-wide pair authenticates every sync and there is no place to record a
second pair.

## Decision

- **Pluggy configurations are workspace rows.** `pluggy_configs` holds a name
  and an encrypted client id and secret per row, with a unique name inside the
  workspace. `backend/app/services/pluggy_config_service.py` owns validation,
  encryption, the delete guard and resolution; `backend/app/api/pluggy_configs.py`
  exposes list, create, update and delete to workspace members (mutations are
  owner-only).
- **A connection records its configuration.** `bank_connections.pluggy_config_id`
  points at the row whose application owns its item. A null value keeps the
  legacy behaviour and uses the instance-wide pair from the environment or
  Admin Settings, so existing connections keep working after the migration.
- **Provider operations resolve per connection.** Connect tokens, callbacks,
  sync, holdings, trades and reauth resolve the connection's configuration into
  a copy of the instance settings before constructing the provider. A
  configuration id in a connect-token or callback request must belong to the
  requesting workspace.
- **The instance-wide screen stays.** Admin Settings still configures the
  default Pluggy pair; workspace configurations are an additional option in
  Workspace settings, not a replacement. A configuration in use by a bank
  connection cannot be deleted until its connections are removed.
- **Secrets follow the instance key.** Both values are encrypted with the
  credentials key derived from `SECRET_KEY`, rewritten by
  `app.core.instance_secrets.reencrypt_with` when the instance key rotates, and
  never returned by the API.

## Consequences

- One Securo instance can run Pluggy connections from more than one Pluggy
  application, including several in one workspace, without a second database.
- Native Pluggy connections now carry a nullable configuration id; providers
  other than Pluggy do not use the table.
- The configuration is chosen when a bank is connected. Moving an existing
  connection to another application requires reconnecting it through that
  application's widget.

## Enforced by

`backend/tests/test_pluggy_configs.py` (CRUD, encryption, workspace isolation,
owner gate, delete guard and provider resolution) and the existing connection
and provider suites.
