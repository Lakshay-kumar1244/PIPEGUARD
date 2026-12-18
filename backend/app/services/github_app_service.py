
import os
import json
import time
import base64
from pathlib import Path

import httpx

from dotenv import load_dotenv
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding


PROJECT_ROOT = Path(__file__).resolve().parents[3]
ENV_FILE = PROJECT_ROOT / "infrastructure" / ".env"

load_dotenv(ENV_FILE)

GITHUB_API_URL = "https://api.github.com"


def base64url_encode(data: bytes) -> str:
    """Encode bytes using URL-safe Base64 without padding."""
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def generate_github_app_jwt() -> str:
    """
    Generate a short-lived JWT for GitHub App authentication.
    Supports both environment-based and file-based private keys.
    """

    app_id = os.getenv("GITHUB_APP_ID")
    private_key_path = os.getenv("GITHUB_APP_PRIVATE_KEY_PATH")
    private_key_value = os.getenv("GITHUB_APP_PRIVATE_KEY")

    if not app_id or not (private_key_value or private_key_path):
        raise RuntimeError(
            "GitHub App ID or private key is not configured"
        )

    if private_key_value:
        private_key_bytes = private_key_value.replace(
            "\\n", "\n"
        ).encode("utf-8")

    else:
        key_path = Path(private_key_path)

        if not key_path.is_absolute():
            key_path = PROJECT_ROOT / key_path

        if not key_path.is_file():
            raise RuntimeError(
                "GitHub App private key file was not found"
            )

        private_key_bytes = key_path.read_bytes()

    try:
        private_key = serialization.load_pem_private_key(
            private_key_bytes,
            password=None
        )
    except (ValueError, TypeError) as error:
        raise RuntimeError(
            "Unable to load GitHub App private key"
        ) from error

    now = int(time.time())

    header = {
        "alg": "RS256",
        "typ": "JWT"
    }

    payload = {
        "iat": now - 60,
        "exp": now + 540,
        "iss": app_id
    }

    encoded_header = base64url_encode(
        json.dumps(header, separators=(",", ":")).encode()
    )

    encoded_payload = base64url_encode(
        json.dumps(payload, separators=(",", ":")).encode()
    )

    message = f"{encoded_header}.{encoded_payload}".encode()

    signature = private_key.sign(
        message,
        padding.PKCS1v15(),
        hashes.SHA256()
    )

    encoded_signature = base64url_encode(signature)

    return (
        f"{encoded_header}."
        f"{encoded_payload}."
        f"{encoded_signature}"
    )


async def get_installation_access_token(
    installation_id: int
) -> dict:
    """
    Generate an installation access token for a GitHub App installation.
    Works with personal accounts and GitHub organizations.
    """

    if not isinstance(installation_id, int) or installation_id <= 0:
        raise ValueError("Invalid GitHub installation ID")

    app_jwt = generate_github_app_jwt()

    headers = {
        "Authorization": f"Bearer {app_jwt}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28"
    }

    url = (
        f"{GITHUB_API_URL}/app/installations/"
        f"{installation_id}/access_tokens"
    )

    async with httpx.AsyncClient(timeout=20.0) as client:
        response = await client.post(url, headers=headers)

        if response.status_code >= 400:
            try:
                error_data = response.json()
                github_message = error_data.get(
                    "message",
                    "Unknown GitHub API error"
                )
            except ValueError:
                github_message = "Unable to read GitHub error response"

            raise RuntimeError(
                "GitHub installation access token request failed "
                f"(HTTP {response.status_code}): {github_message}"
            )

        token_data = response.json()

    if "token" not in token_data:
        raise RuntimeError(
            "GitHub did not return an installation access token"
        )

    return token_data


async def get_installation_repositories(
    installation_id: int
) -> list:
    """
    Retrieve repositories accessible to a GitHub App installation.
    """

    token_data = await get_installation_access_token(
        installation_id
    )

    access_token = token_data["token"]

    headers = {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28"
    }

    repositories = []
    page = 1

    async with httpx.AsyncClient(timeout=30.0) as client:
        while True:
            response = await client.get(
                f"{GITHUB_API_URL}/installation/repositories",
                headers=headers,
                params={
                    "per_page": 100,
                    "page": page
                }
            )

            response.raise_for_status()

            data = response.json()
            batch = data.get("repositories", [])

            if not batch:
                break

            repositories.extend(batch)

            if len(batch) < 100:
                break

            page += 1

    return repositories


async def create_github_check_run(
    installation_id: int,
    repository_full_name: str,
    commit_sha: str,
    check_name: str = "PIPEGUARD Security Scan",
    details_url: str = None
) -> dict:
    """Create an in-progress GitHub Check Run."""

    import re

    if not re.fullmatch(r"[0-9a-fA-F]{40}", commit_sha):
        raise ValueError("Invalid GitHub commit SHA")

    parts = repository_full_name.split("/")

    if len(parts) != 2 or not all(parts):
        raise ValueError("Invalid GitHub repository full name")

    token_data = await get_installation_access_token(installation_id)
    access_token = token_data["token"]

    headers = {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28"
    }

    payload = {
        "name": check_name,
        "head_sha": commit_sha,
        "status": "in_progress",
        "output": {
            "title": "Security scan in progress",
            "summary": "PIPEGUARD is scanning this commit."
        }
    }

    if details_url:
        payload["details_url"] = details_url

    url = (
        f"{GITHUB_API_URL}/repos/"
        f"{repository_full_name}/check-runs"
    )

    async with httpx.AsyncClient(timeout=20.0) as client:
        response = await client.post(
            url,
            headers=headers,
            json=payload
        )
        response.raise_for_status()
        return response.json()


async def update_github_check_run(
    installation_id: int,
    repository_full_name: str,
    check_run_id: int,
    conclusion: str,
    title: str,
    summary: str,
    details_url: str = None
) -> dict:
    """Complete a GitHub Check Run with scan results."""

    allowed_conclusions = {
        "success",
        "failure",
        "neutral",
        "cancelled",
        "timed_out",
        "action_required",
        "skipped"
    }

    if conclusion not in allowed_conclusions:
        raise ValueError("Invalid GitHub Check Run conclusion")

    parts = repository_full_name.split("/")

    if len(parts) != 2 or not all(parts):
        raise ValueError("Invalid GitHub repository full name")

    if not isinstance(check_run_id, int) or check_run_id <= 0:
        raise ValueError("Invalid GitHub Check Run ID")

    token_data = await get_installation_access_token(installation_id)
    access_token = token_data["token"]

    headers = {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28"
    }

    payload = {
        "status": "completed",
        "conclusion": conclusion,
        "completed_at": time.strftime(
            "%Y-%m-%dT%H:%M:%SZ",
            time.gmtime()
        ),
        "output": {
            "title": title,
            "summary": summary
        }
    }

    if details_url:
        payload["details_url"] = details_url

    url = (
        f"{GITHUB_API_URL}/repos/"
        f"{repository_full_name}/check-runs/{check_run_id}"
    )

    async with httpx.AsyncClient(timeout=20.0) as client:
        response = await client.patch(
            url,
            headers=headers,
            json=payload
        )
        response.raise_for_status()
        return response.json()
