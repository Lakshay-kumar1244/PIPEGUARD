

import os
import re
import subprocess
import tempfile
import shutil
from pathlib import Path
from urllib.parse import urlparse

from app.services.github_encryption import decrypt_token


GIT_CLONE_TIMEOUT = 300


def clone_github_repository(
    clone_url: str,
    encrypted_access_token: str = None,
    installation_access_token: str = None,
    commit_sha: str = None
) -> str:
    """
    Clone a GitHub repository using either:
    1. Existing encrypted OAuth access token.
    2. Short-lived GitHub App installation access token.

    If commit_sha is provided, checkout that exact commit.
    """

    parsed_url = urlparse(clone_url)

    if (
        parsed_url.scheme != "https"
        or parsed_url.hostname != "github.com"
        or parsed_url.username
        or parsed_url.password
        or parsed_url.query
        or parsed_url.fragment
    ):
        raise ValueError("Invalid GitHub repository URL")

    # Validate commit SHA when provided.
    if commit_sha is not None:
        if not re.fullmatch(r"[0-9a-fA-F]{40}", commit_sha):
            raise ValueError("Invalid GitHub commit SHA")

    # Require exactly one authentication method.
    if bool(encrypted_access_token) == bool(installation_access_token):
        raise ValueError(
            "Provide exactly one GitHub authentication token"
        )

    # OAuth tokens remain encrypted at rest.
    if encrypted_access_token:
        access_token = decrypt_token(encrypted_access_token)
    else:
        # GitHub App installation tokens are already short-lived.
        access_token = installation_access_token

    workspace = tempfile.mkdtemp(prefix="pipeguard_scan_")

    credential_directory = tempfile.mkdtemp(
        prefix="pipeguard_git_credentials_"
    )

    try:
        askpass_path = Path(credential_directory) / "askpass.cmd"

        askpass_path.write_text(
            '@echo off\r\n'
            'echo %~1 | findstr /i "username" >nul\r\n'
            'if not errorlevel 1 (\r\n'
            '  echo x-access-token\r\n'
            ') else (\r\n'
            '  echo %PIPEGUARD_GIT_PASSWORD%\r\n'
            ')\r\n',
            encoding="utf-8"
        )

        hooks_directory = Path(credential_directory) / "empty-hooks"
        hooks_directory.mkdir()

        environment = os.environ.copy()
        environment["GIT_ASKPASS"] = str(askpass_path)
        environment["GIT_ASKPASS_REQUIRE"] = "force"
        environment["GIT_TERMINAL_PROMPT"] = "0"
        environment["PIPEGUARD_GIT_PASSWORD"] = access_token
        environment["GIT_CONFIG_NOSYSTEM"] = "1"

        # Clone the repository.
        command = [
            "git",
            "-c", f"core.hooksPath={hooks_directory}",
            "-c", "credential.helper=",
            "clone",
            "--depth", "1",
            "--no-recurse-submodules",
            clone_url,
            workspace
        ]

        result = subprocess.run(
            command,
            env=environment,
            capture_output=True,
            text=True,
            timeout=GIT_CLONE_TIMEOUT,
            check=False
        )

        if result.returncode != 0:
            raise RuntimeError("GitHub repository cloning failed")

        # Fetch and checkout the exact requested commit.
        if commit_sha:
            fetch_command = [
                "git",
                "-C", workspace,
                "-c", f"core.hooksPath={hooks_directory}",
                "-c", "credential.helper=",
                "fetch",
                "--depth", "1",
                "origin",
                commit_sha
            ]

            fetch_result = subprocess.run(
                fetch_command,
                env=environment,
                capture_output=True,
                text=True,
                timeout=GIT_CLONE_TIMEOUT,
                check=False
            )

            if fetch_result.returncode != 0:
                raise RuntimeError(
                    "Unable to fetch the requested GitHub commit"
                )

            checkout_command = [
                "git",
                "-C", workspace,
                "-c", f"core.hooksPath={hooks_directory}",
                "checkout",
                "--detach",
                "FETCH_HEAD"
            ]

            checkout_result = subprocess.run(
                checkout_command,
                env=environment,
                capture_output=True,
                text=True,
                timeout=GIT_CLONE_TIMEOUT,
                check=False
            )

            if checkout_result.returncode != 0:
                raise RuntimeError(
                    "Unable to checkout the requested GitHub commit"
                )
            # Verify that HEAD matches the requested commit.
            verify_result = subprocess.run(
                [
                    "git",
                    "-C", workspace,
                    "rev-parse",
                    "HEAD"
                ],
                env=environment,
                capture_output=True,
                text=True,
                timeout=GIT_CLONE_TIMEOUT,
                check=False
            )

            if (
                verify_result.returncode != 0
                or verify_result.stdout.strip().lower()
                != commit_sha.lower()
            ):
                raise RuntimeError(
                    "Checked-out commit does not match requested commit SHA"
                )


        return workspace

    except Exception:
        shutil.rmtree(workspace, ignore_errors=True)
        raise

    finally:
        shutil.rmtree(credential_directory, ignore_errors=True)

# import os
# import subprocess
# import tempfile
# import shutil
# from pathlib import Path
# from urllib.parse import urlparse

# from app.services.github_encryption import decrypt_token


# GIT_CLONE_TIMEOUT = 300


# def clone_github_repository(
#     clone_url: str,
#     encrypted_access_token: str
# ) -> str:

#     parsed_url = urlparse(clone_url)

#     if (
#         parsed_url.scheme != "https"
#         or parsed_url.hostname != "github.com"
#         or parsed_url.username
#         or parsed_url.password
#         or parsed_url.query
#         or parsed_url.fragment
#     ):
#         raise ValueError("Invalid GitHub repository URL")

#     access_token = decrypt_token(encrypted_access_token)

#     workspace = tempfile.mkdtemp(prefix="pipeguard_scan_")
#     credential_directory = tempfile.mkdtemp(
#         prefix="pipeguard_git_credentials_"
#     )

#     try:
#         askpass_path = Path(credential_directory) / "askpass.cmd"

#         askpass_path.write_text(
#             '@echo off\r\n'
#             'echo %~1 | findstr /i "username" >nul\r\n'
#             'if not errorlevel 1 (\r\n'
#             '  echo x-access-token\r\n'
#             ') else (\r\n'
#             '  echo %PIPEGUARD_GIT_PASSWORD%\r\n'
#             ')\r\n',
#             encoding="utf-8"
#         )

#         hooks_directory = Path(credential_directory) / "empty-hooks"
#         hooks_directory.mkdir()

#         environment = os.environ.copy()
#         environment["GIT_ASKPASS"] = str(askpass_path)
#         environment["GIT_ASKPASS_REQUIRE"] = "force"
#         environment["GIT_TERMINAL_PROMPT"] = "0"
#         environment["PIPEGUARD_GIT_PASSWORD"] = access_token
#         environment["GIT_CONFIG_NOSYSTEM"] = "1"

#         command = [
#             "git",
#             "-c", f"core.hooksPath={hooks_directory}",
#             "-c", "credential.helper=",
#             "clone",
#             "--depth", "1",
#             "--no-recurse-submodules",
#             clone_url,
#             workspace
#         ]

#         result = subprocess.run(
#             command,
#             env=environment,
#             capture_output=True,
#             text=True,
#             timeout=GIT_CLONE_TIMEOUT,
#             check=False
#         )

#         if result.returncode != 0:
#             raise RuntimeError("GitHub repository cloning failed")

#         return workspace

#     except Exception:
#         shutil.rmtree(workspace, ignore_errors=True)
#         raise

#     finally:
#         shutil.rmtree(credential_directory, ignore_errors=True)