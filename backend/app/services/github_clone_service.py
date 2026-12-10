import os
import subprocess
import tempfile
import shutil
from pathlib import Path
from urllib.parse import urlparse

from app.services.github_encryption import decrypt_token


GIT_CLONE_TIMEOUT = 300


def clone_github_repository(
    clone_url: str,
    encrypted_access_token: str
) -> str:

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

    access_token = decrypt_token(encrypted_access_token)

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

        return workspace

    except Exception:
        shutil.rmtree(workspace, ignore_errors=True)
        raise

    finally:
        shutil.rmtree(credential_directory, ignore_errors=True)