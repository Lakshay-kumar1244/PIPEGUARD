import os
from datetime import datetime, timedelta, timezone
import secrets
import hashlib
import jwt
from dotenv import load_dotenv
from pathlib import Path
from pwdlib import PasswordHash
PROJECT_ROOT = Path(__file__).resolve().parents[2]
ENV_FILE = PROJECT_ROOT / "infrastructure" / ".env"

load_dotenv(ENV_FILE)

SECRET_KEY = os.getenv("JWT_SECRET_KEY")
ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")
ACCESS_TOKEN_EXPIRE_MINUTES = int(
    os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "30")
)

if not SECRET_KEY:
    raise ValueError("JWT_SECRET_KEY is missing from infrastructure/.env")
password_hash = PasswordHash.recommended()


def hash_password(password: str) -> str:
    return password_hash.hash(password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return password_hash.verify(plain_password, hashed_password)
def create_access_token(data: dict) -> str:
    to_encode = data.copy()

    expire = datetime.now(timezone.utc) + timedelta(
        minutes=ACCESS_TOKEN_EXPIRE_MINUTES
    )

    to_encode.update({"exp": expire})

    encoded_jwt = jwt.encode(
        to_encode,
        SECRET_KEY,
        algorithm=ALGORITHM
    )

    return encoded_jwt


def decode_access_token(token: str):
    try:
        payload = jwt.decode(
            token,
            SECRET_KEY,
            algorithms=[ALGORITHM]
        )
        return payload

    except jwt.InvalidTokenError:
        return None


def generate_cicd_token() -> str:
    """Generate a cryptographically secure CI/CD API token."""
    return "pg_ci_" + secrets.token_urlsafe(32)


def hash_cicd_token(token: str) -> str:
    """Return the SHA-256 hash of a CI/CD API token."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()
