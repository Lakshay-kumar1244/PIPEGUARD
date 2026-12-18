
import os
import hmac
import hashlib
from pathlib import Path

from dotenv import load_dotenv


PROJECT_ROOT = Path(__file__).resolve().parents[3]
ENV_FILE = PROJECT_ROOT / "infrastructure" / ".env"

load_dotenv(ENV_FILE)


def verify_github_webhook_signature(
    payload: bytes,
    signature_header: str
) -> bool:
    """
    Verify GitHub webhook signature using HMAC-SHA256.

    Args:
        payload: Raw HTTP request body in bytes.
        signature_header: Value of X-Hub-Signature-256 header.

    Returns:
        True if signature is valid, otherwise False.
    """

    webhook_secret = os.getenv("GITHUB_APP_WEBHOOK_SECRET")

    if not webhook_secret:
        raise RuntimeError(
            "GitHub App webhook secret is not configured"
        )

    if not payload or not signature_header:
        return False

    if not signature_header.startswith("sha256="):
        return False

    expected_signature = "sha256=" + hmac.new(
        webhook_secret.encode("utf-8"),
        payload,
        hashlib.sha256
    ).hexdigest()

    return hmac.compare_digest(
        expected_signature,
        signature_header
    )
