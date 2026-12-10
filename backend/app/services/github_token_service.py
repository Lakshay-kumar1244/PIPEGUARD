from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from app.models import GitHubConnection
from app.services.github_encryption import (
    decrypt_token,
    encrypt_token
)
from app.services.github_service import refresh_github_token


async def get_valid_github_access_token(
    connection: GitHubConnection,
    db: Session
) -> str:

    now = datetime.now(timezone.utc)

    # Refresh the token shortly before it expires.
    if (
        connection.access_token_expires_at is None
        or connection.access_token_expires_at > now + timedelta(minutes=5)
    ):
        return decrypt_token(connection.access_token_encrypted)

    # An expired access token requires a valid refresh token.
    if (
        not connection.refresh_token_encrypted
        or (
            connection.refresh_token_expires_at
            and connection.refresh_token_expires_at <= now
        )
    ):
        raise RuntimeError(
            "GitHub authorization has expired. Reconnect your account."
        )

    old_refresh_token = decrypt_token(
        connection.refresh_token_encrypted
    )

    token_data = await refresh_github_token(old_refresh_token)

    new_access_token = token_data["access_token"]

    new_refresh_token = token_data.get(
        "refresh_token",
        old_refresh_token
    )

    connection.access_token_encrypted = encrypt_token(
        new_access_token
    )

    connection.refresh_token_encrypted = encrypt_token(
        new_refresh_token
    )

    if token_data.get("expires_in"):
        connection.access_token_expires_at = (
            now + timedelta(seconds=int(token_data["expires_in"]))
        )

    if token_data.get("refresh_token_expires_in"):
        connection.refresh_token_expires_at = (
            now + timedelta(
                seconds=int(token_data["refresh_token_expires_in"])
            )
        )

    if token_data.get("scope"):
        connection.scopes = token_data["scope"]

    db.commit()

    return new_access_token