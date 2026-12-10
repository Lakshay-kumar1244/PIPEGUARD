
import os
from pathlib import Path

from cryptography.fernet import Fernet, InvalidToken
from dotenv import load_dotenv


PROJECT_ROOT = Path(__file__).resolve().parents[3]
ENV_FILE = PROJECT_ROOT / "infrastructure" / ".env"

load_dotenv(ENV_FILE)


def get_fernet() -> Fernet:
    """
    Initialize Fernet using the encryption key
    stored in the environment configuration.
    """

    encryption_key = os.getenv("GITHUB_TOKEN_ENCRYPTION_KEY")

    if not encryption_key:
        raise RuntimeError(
            "GitHub token encryption key is not configured"
        )

    try:
        return Fernet(encryption_key.encode())

    except (ValueError, TypeError) as error:
        raise RuntimeError(
            "Invalid GitHub token encryption key"
        ) from error


def encrypt_token(token: str) -> str:
    """
    Encrypt a GitHub access or refresh token.
    """

    if not token:
        raise ValueError("Token cannot be empty")

    fernet = get_fernet()

    encrypted_token = fernet.encrypt(token.encode())

    return encrypted_token.decode()


def decrypt_token(encrypted_token: str) -> str:
    """
    Decrypt a previously encrypted GitHub token.
    """

    if not encrypted_token:
        raise ValueError("Encrypted token cannot be empty")

    fernet = get_fernet()

    try:
        decrypted_token = fernet.decrypt(
            encrypted_token.encode()
        )

        return decrypted_token.decode()

    except InvalidToken as error:
        raise ValueError(
            "Token decryption failed"
        ) from error
