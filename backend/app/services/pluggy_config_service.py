"""Workspace-owned Pluggy application configurations.

Each configuration is one Pluggy client id and secret, sealed with the
instance key. A bank connection points at the configuration its Pluggy item
belongs to; connections without one keep using the instance-wide Pluggy
credentials from the environment or Admin Settings.
"""

import uuid

from pydantic import SecretStr
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.services.crypto import decrypt, encrypt
from app.core.config import Settings
from app.models.bank_connection import BankConnection
from app.models.pluggy_config import PluggyConfig
from app.services.provider_settings import (
    SecretStorageUnavailable,
    can_store_secrets,
    resolve_settings,
)

MAX_NAME_LENGTH = 100
MAX_CREDENTIAL_LENGTH = 16000


class PluggyConfigNotFound(ValueError):
    pass


class PluggyConfigConflict(ValueError):
    pass


class PluggyConfigInUse(ValueError):
    pass


def _clean_name(value: object) -> str:
    if not isinstance(value, str):
        raise ValueError("Name must be a string")
    name = value.strip()
    if not name or len(name) > MAX_NAME_LENGTH or "\x00" in name:
        raise ValueError("Name must be between 1 and 100 characters")
    return name


def _clean_credential(value: object) -> str:
    if not isinstance(value, str):
        raise ValueError("Credential must be a string")
    cleaned = value.strip()
    if not cleaned or len(cleaned) > MAX_CREDENTIAL_LENGTH:
        raise ValueError("Credential must be a nonempty string of at most 16000 characters")
    return cleaned


def _seal_credential(value: str) -> str:
    sealed = encrypt(value)
    if sealed is None:
        raise SecretStorageUnavailable("Could not encrypt the Pluggy credential")
    return sealed


def config_summary(row: PluggyConfig) -> dict:
    """Whether the stored pair still opens; values and ciphertext never leave."""
    configured = bool(decrypt(row.client_id_encrypted) and decrypt(row.client_secret_encrypted))
    return {
        "id": row.id,
        "name": row.name,
        "configured": configured,
        "invalid": not configured,
        "created_at": row.created_at,
    }


async def list_configs(session: AsyncSession, workspace_id: uuid.UUID) -> list[PluggyConfig]:
    rows = await session.scalars(
        select(PluggyConfig)
        .where(PluggyConfig.workspace_id == workspace_id)
        .order_by(PluggyConfig.name, PluggyConfig.created_at)
    )
    return list(rows.all())


async def _name_taken(
    session: AsyncSession, workspace_id: uuid.UUID, name: str, exclude_id: uuid.UUID | None = None
) -> bool:
    statement = select(PluggyConfig.id).where(
        PluggyConfig.workspace_id == workspace_id,
        func.lower(PluggyConfig.name) == name.lower(),
    )
    if exclude_id is not None:
        statement = statement.where(PluggyConfig.id != exclude_id)
    return await session.scalar(statement) is not None


async def create_config(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    *,
    name: object,
    client_id: object,
    client_secret: object,
) -> PluggyConfig:
    if not can_store_secrets():
        raise SecretStorageUnavailable(
            "Set a unique SECRET_KEY of at least 32 characters before saving credentials"
        )
    clean_name = _clean_name(name)
    clean_client_id = _clean_credential(client_id)
    clean_secret = _clean_credential(client_secret)
    if await _name_taken(session, workspace_id, clean_name):
        raise PluggyConfigConflict("A Pluggy configuration with that name already exists")
    row = PluggyConfig(
        workspace_id=workspace_id,
        name=clean_name,
        client_id_encrypted=_seal_credential(clean_client_id),
        client_secret_encrypted=_seal_credential(clean_secret),
    )
    session.add(row)
    await session.commit()
    await session.refresh(row)
    return row


async def update_config(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    config_id: uuid.UUID,
    *,
    name: object = None,
    client_id: object = None,
    client_secret: object = None,
) -> PluggyConfig:
    row = await session.get(PluggyConfig, config_id)
    if row is None or row.workspace_id != workspace_id:
        raise PluggyConfigNotFound("Pluggy configuration not found")
    if name is not None:
        clean_name = _clean_name(name)
        if await _name_taken(session, workspace_id, clean_name, exclude_id=config_id):
            raise PluggyConfigConflict("A Pluggy configuration with that name already exists")
        row.name = clean_name
    if client_id is not None or client_secret is not None:
        if not can_store_secrets():
            raise SecretStorageUnavailable(
                "Set a unique SECRET_KEY of at least 32 characters before saving credentials"
            )
        if client_id is not None:
            row.client_id_encrypted = _seal_credential(_clean_credential(client_id))
        if client_secret is not None:
            row.client_secret_encrypted = _seal_credential(_clean_credential(client_secret))
    await session.commit()
    await session.refresh(row)
    return row


async def delete_config(session: AsyncSession, workspace_id: uuid.UUID, config_id: uuid.UUID) -> None:
    row = await session.get(PluggyConfig, config_id)
    if row is None or row.workspace_id != workspace_id:
        raise PluggyConfigNotFound("Pluggy configuration not found")
    in_use = await session.scalar(
        select(func.count())
        .select_from(BankConnection)
        .where(
            BankConnection.workspace_id == workspace_id,
            BankConnection.pluggy_config_id == config_id,
        )
    )
    if in_use:
        raise PluggyConfigInUse(
            "This Pluggy configuration is used by a bank connection. Remove those connections first."
        )
    await session.delete(row)
    await session.commit()


async def resolve_pluggy_settings(
    session: AsyncSession | None,
    workspace_id: uuid.UUID | None,
    config_id: uuid.UUID | None,
) -> Settings:
    """Settings for a Pluggy operation; a workspace config overrides the instance pair."""
    base = await resolve_settings(session, workspace_id)
    if config_id is None:
        return base
    if workspace_id is None:
        raise ValueError("Workspace is required to use a Pluggy configuration")
    if session is None:
        from app.core.database import async_session_maker

        async with async_session_maker() as owned_session:
            return await resolve_pluggy_settings(owned_session, workspace_id, config_id)
    row = await session.get(PluggyConfig, config_id)
    if row is None or row.workspace_id != workspace_id:
        raise PluggyConfigNotFound("Pluggy configuration not found")
    client_id = decrypt(row.client_id_encrypted)
    client_secret = decrypt(row.client_secret_encrypted)
    if not client_id or not client_secret:
        raise ValueError("Pluggy configuration credentials cannot be read; replace them")
    settings = base.model_copy(deep=True)
    settings.pluggy_client_id = client_id
    settings.pluggy_client_secret = SecretStr(client_secret)
    return settings


async def resolve_provider_settings(
    session: AsyncSession | None,
    provider_name: str,
    workspace_id: uuid.UUID | None,
    config_id: uuid.UUID | None,
) -> Settings:
    if provider_name == "pluggy":
        return await resolve_pluggy_settings(session, workspace_id, config_id)
    if config_id is not None:
        raise ValueError("Provider configuration is only supported for Pluggy")
    return await resolve_settings(session, workspace_id)
