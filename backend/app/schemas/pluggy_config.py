import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict


class PluggyConfigRead(BaseModel):
    """A workspace Pluggy configuration; credential values are never returned."""

    id: uuid.UUID
    name: str
    configured: bool
    invalid: bool = False
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)
