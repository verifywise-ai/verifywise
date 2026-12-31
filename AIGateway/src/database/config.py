import os
from pathlib import Path
from urllib.parse import quote
from pydantic import Field
from pydantic_settings import BaseSettings
import dotenv

# Load .env from AIGateway root (parent of src/)
env_path = Path(__file__).parent.parent.parent / ".env"
if env_path.exists():
    dotenv.load_dotenv(env_path)

class Settings(BaseSettings):
    db_user: str
    db_password: str
    db_host: str
    db_port: str
    db_name: str
    # Connection pool of each gateway process (DB_POOL_SIZE, DB_MAX_OVERFLOW).
    # A process keeps up to pool_size connections open and opens up to
    # max_overflow more under load, so the gateway can hold
    # workers x replicas x (pool_size + max_overflow) connections in all.
    # The defaults are SQLAlchemy's own.
    db_pool_size: int = Field(default=5, ge=1)
    db_max_overflow: int = Field(default=10, ge=0)

    @property
    def sqlalchemy_database_url(self):
        # Quoted: a password may hold characters that mean something in a URL.
        user, password = quote(self.db_user, safe=""), quote(self.db_password, safe="")
        return f"postgresql+asyncpg://{user}:{password}@{self.db_host}:{self.db_port}/{self.db_name}"

settings = Settings() # type: ignore
