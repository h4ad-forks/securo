import uuid
from unittest.mock import AsyncMock, MagicMock, patch

import bcrypt
import pytest
from sqlalchemy import select

from app.agents.services.crypto import decrypt
from app.models.bank_connection import BankConnection
from app.models.pluggy_config import PluggyConfig
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember
from app.providers.base import ConnectTokenData, ConnectionData
from app.services.pluggy_config_service import (
    resolve_pluggy_settings,
    resolve_provider_settings,
)

SECRET = "pluggy-config-secret-value"


async def _create(client, headers, name="Pessoal", client_id="client-1", secret=SECRET):
    return await client.post(
        "/api/pluggy-configs",
        headers=headers,
        json={"name": name, "client_id": client_id, "client_secret": secret},
    )


@pytest.mark.asyncio
async def test_pluggy_config_crud_encrypts_credentials_and_hides_them(
    client, auth_headers, test_workspace, session
):
    response = await _create(client, auth_headers)
    assert response.status_code == 201
    body = response.json()
    assert body["name"] == "Pessoal"
    assert body["configured"] is True
    assert SECRET not in response.text
    assert "client-1" not in response.text
    config_id = uuid.UUID(body["id"])

    row = await session.get(PluggyConfig, config_id)
    assert row is not None
    assert row.workspace_id == test_workspace.id
    assert row.client_secret_encrypted != SECRET
    assert decrypt(row.client_secret_encrypted) == SECRET
    assert decrypt(row.client_id_encrypted) == "client-1"

    listed = await client.get("/api/pluggy-configs", headers=auth_headers)
    assert listed.status_code == 200
    assert [item["name"] for item in listed.json()] == ["Pessoal"]
    assert SECRET not in listed.text

    renamed = await client.patch(
        f"/api/pluggy-configs/{config_id}",
        headers=auth_headers,
        json={"name": "Trabalho"},
    )
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Trabalho"
    await session.refresh(row)
    assert decrypt(row.client_secret_encrypted) == SECRET

    replaced = await client.patch(
        f"/api/pluggy-configs/{config_id}",
        headers=auth_headers,
        json={"client_secret": "new-secret"},
    )
    assert replaced.status_code == 200
    assert "new-secret" not in replaced.text
    await session.refresh(row)
    assert decrypt(row.client_secret_encrypted) == "new-secret"

    removed = await client.delete(
        f"/api/pluggy-configs/{config_id}", headers=auth_headers
    )
    assert removed.status_code == 204
    session.expire_all()
    assert await session.get(PluggyConfig, config_id) is None


@pytest.mark.asyncio
async def test_pluggy_config_names_are_unique_per_workspace(client, auth_headers):
    assert (await _create(client, auth_headers, name="Casa")).status_code == 201
    duplicate = await _create(client, auth_headers, name="casa", client_id="other")
    assert duplicate.status_code == 409
    assert SECRET not in duplicate.text


@pytest.mark.asyncio
async def test_pluggy_config_requires_owner_and_keeps_other_workspaces_out(
    client, auth_headers, test_workspace, session, viewer_auth_headers
):
    created = await _create(client, auth_headers, name="Mine")
    assert created.status_code == 201
    config_id = uuid.UUID(created.json()["id"])

    viewer = await _create(client, viewer_auth_headers, name="Viewer")
    assert viewer.status_code == 403

    hashed = bcrypt.hashpw(b"otherpass123", bcrypt.gensalt()).decode()
    other = User(
        id=uuid.uuid4(),
        email="other@example.com",
        hashed_password=hashed,
        is_active=True,
        is_superuser=False,
        is_verified=True,
    )
    session.add(other)
    await session.flush()
    other_ws = Workspace(
        id=uuid.uuid4(), name="Other", created_by_user_id=other.id, default_currency="BRL"
    )
    session.add(other_ws)
    await session.flush()
    session.add(
        WorkspaceMember(workspace_id=other_ws.id, user_id=other.id, role="owner")
    )
    await session.commit()

    login = await client.post(
        "/api/auth/login",
        data={"username": "other@example.com", "password": "otherpass123"},
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    other_headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
    listed = await client.get("/api/pluggy-configs", headers=other_headers)
    assert listed.json() == []
    update = await client.patch(
        f"/api/pluggy-configs/{config_id}", headers=other_headers, json={"name": "Stolen"}
    )
    assert update.status_code == 404
    delete = await client.delete(
        f"/api/pluggy-configs/{config_id}", headers=other_headers
    )
    assert delete.status_code == 404

    with pytest.raises(ValueError):
        await resolve_pluggy_settings(session, other_ws.id, config_id)


@pytest.mark.asyncio
async def test_pluggy_config_delete_is_refused_while_a_connection_uses_it(
    client, auth_headers, test_workspace, test_user, session
):
    created = await _create(client, auth_headers)
    config_id = uuid.UUID(created.json()["id"])
    connection = BankConnection(
        id=uuid.uuid4(),
        user_id=test_user.id,
        workspace_id=test_workspace.id,
        provider="pluggy",
        pluggy_config_id=config_id,
        external_id="item-1",
        institution_name="Banco",
        credentials={"item_id": "item-1"},
        status="active",
    )
    session.add(connection)
    await session.commit()

    refused = await client.delete(
        f"/api/pluggy-configs/{config_id}", headers=auth_headers
    )
    assert refused.status_code == 409

    await session.delete(connection)
    await session.commit()
    removed = await client.delete(
        f"/api/pluggy-configs/{config_id}", headers=auth_headers
    )
    assert removed.status_code == 204


@pytest.mark.asyncio
async def test_resolve_provider_settings_uses_the_workspace_config(
    client, auth_headers, test_workspace, session
):
    created = await _create(
        client, auth_headers, name="App B", client_id="id-b", secret="secret-b"
    )
    config_id = uuid.UUID(created.json()["id"])
    settings = await resolve_provider_settings(session, "pluggy", test_workspace.id, config_id)
    assert settings.pluggy_client_id == "id-b"
    assert settings.pluggy_client_secret.get_secret_value() == "secret-b"


@pytest.mark.asyncio
async def test_connect_token_and_callback_carry_the_selected_config(
    client, auth_headers, test_workspace, test_user, session
):
    created = await _create(
        client, auth_headers, name="App B", client_id="id-b", secret="secret-b"
    )
    config_id = uuid.UUID(created.json()["id"])
    mock_provider = MagicMock()
    mock_provider.create_connect_token = AsyncMock(
        return_value=ConnectTokenData(access_token="tok")
    )
    mock_provider.handle_oauth_callback = AsyncMock(
        return_value=ConnectionData(
            external_id="item-b",
            institution_name="Banco B",
            credentials={"item_id": "item-b"},
            accounts=[],
        )
    )

    with patch("app.services.connection_service.get_provider", return_value=mock_provider) as gp:
        token_resp = await client.post(
            "/api/connections/connect-token",
            headers=auth_headers,
            json={"provider": "pluggy", "config_id": str(config_id)},
        )
        assert token_resp.status_code == 200
        assert gp.call_args.kwargs["settings"].pluggy_client_id == "id-b"

        callback = await client.post(
            "/api/connections/oauth/callback",
            headers=auth_headers,
            json={"code": "item-b", "provider": "pluggy", "config_id": str(config_id)},
        )
        assert callback.status_code == 200
        assert callback.json()["pluggy_config_id"] == str(config_id)
        assert gp.call_args.kwargs["settings"].pluggy_client_secret.get_secret_value() == "secret-b"

    row = await session.scalar(
        select(BankConnection).where(BankConnection.external_id == "item-b")
    )
    assert row is not None
    assert row.pluggy_config_id == config_id
    assert row.workspace_id == test_workspace.id


@pytest.mark.asyncio
async def test_connect_token_rejects_another_workspaces_config(
    client, auth_headers, test_workspace, session, test_user
):
    created = await _create(client, auth_headers, name="Mine")
    config_id = uuid.UUID(created.json()["id"])
    other_ws = Workspace(
        id=uuid.uuid4(), name="Other", created_by_user_id=test_user.id, default_currency="BRL"
    )
    session.add(other_ws)
    await session.flush()
    session.add(
        WorkspaceMember(workspace_id=other_ws.id, user_id=test_user.id, role="owner")
    )
    await session.commit()

    response = await client.post(
        "/api/connections/connect-token",
        headers={**auth_headers, "X-Workspace-Id": str(other_ws.id)},
        json={"provider": "pluggy", "config_id": str(config_id)},
    )
    assert response.status_code == 400


@pytest.mark.asyncio
async def test_provider_list_exposes_workspace_configs(client, auth_headers, test_workspace):
    created = await _create(client, auth_headers, name="Casa")
    assert created.status_code == 201
    response = await client.get("/api/connections/providers", headers=auth_headers)
    assert response.status_code == 200
    pluggy = next(p for p in response.json()["providers"] if p["name"] == "pluggy")
    assert pluggy["configured"] is True
    assert pluggy["configs"] == [
        {
            "id": created.json()["id"],
            "name": "Casa",
            "configured": True,
            "invalid": False,
        }
    ]
