
import httpx


GITHUB_API_URL = "https://api.github.com"


async def get_github_user(access_token: str) -> dict:
    """
    Retrieve the authenticated GitHub user's profile.
    """

    headers = {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28"
    }

    async with httpx.AsyncClient(timeout=15.0) as client:
        response = await client.get(
            f"{GITHUB_API_URL}/user",
            headers=headers
        )

        response.raise_for_status()

        return response.json()


async def get_github_repositories(access_token: str) -> list:
    """
    Retrieve repositories accessible to the authenticated user.
    """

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
                f"{GITHUB_API_URL}/user/repos",
                headers=headers,
                params={
                    "per_page": 100,
                    "page": page,
                    "sort": "updated",
                    "affiliation": "owner,collaborator,organization_member"
                }
            )

            response.raise_for_status()

            batch = response.json()

            if not batch:
                break

            repositories.extend(batch)

            if len(batch) < 100:
                break

            page += 1

    return repositories

async def exchange_github_code(code: str) -> dict:
    import os

    client_id = os.getenv("GITHUB_CLIENT_ID")
    client_secret = os.getenv("GITHUB_CLIENT_SECRET")

    if not client_id or not client_secret:
        raise RuntimeError("GitHub OAuth credentials are not configured")

    headers = {
        "Accept": "application/json"
    }

    payload = {
        "client_id": client_id,
        "client_secret": client_secret,
        "code": code
    }

    async with httpx.AsyncClient(timeout=15.0) as client:
        response = await client.post(
            "https://github.com/login/oauth/access_token",
            headers=headers,
            data=payload
        )

        response.raise_for_status()
        result = response.json()

    if "error" in result or "access_token" not in result:
        raise RuntimeError("GitHub authorization code exchange failed")

    return result

async def refresh_github_token(refresh_token: str) -> dict:
    import os

    client_id = os.getenv("GITHUB_CLIENT_ID")
    client_secret = os.getenv("GITHUB_CLIENT_SECRET")

    if not client_id or not client_secret:
        raise RuntimeError("GitHub OAuth credentials are not configured")

    payload = {
        "client_id": client_id,
        "client_secret": client_secret,
        "grant_type": "refresh_token",
        "refresh_token": refresh_token
    }

    async with httpx.AsyncClient(timeout=15.0) as client:
        response = await client.post(
            "https://github.com/login/oauth/access_token",
            headers={"Accept": "application/json"},
            data=payload
        )

        response.raise_for_status()
        result = response.json()

    if "error" in result or "access_token" not in result:
        raise RuntimeError("GitHub token refresh failed")

    return result

