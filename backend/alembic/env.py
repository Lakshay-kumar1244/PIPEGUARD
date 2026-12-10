
from logging.config import fileConfig
from pathlib import Path
import sys

from alembic import context

from sqlalchemy import pool

# Add backend directory to Python import path
PROJECT_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = PROJECT_ROOT / "backend"

sys.path.insert(0, str(BACKEND_DIR))

# Import database configuration and SQLAlchemy models
from app.database import Base, engine, DATABASE_URL
from app import models

# Alembic configuration
config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# Metadata containing all registered database models
target_metadata = Base.metadata


def run_migrations_offline():
    """Run migrations without creating a database connection."""

    database_url = DATABASE_URL.render_as_string(
        hide_password=False
    ).replace("%", "%%")

    context.configure(
        url=database_url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online():
    """Run migrations using a live database connection."""

    with engine.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            compare_type=True,
        )

        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
