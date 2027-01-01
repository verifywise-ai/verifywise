import os
from pathlib import Path
from urllib.parse import quote
from pydantic_settings import BaseSettings
import dotenv

# Load .env from EvalServer root (parent of src/)
env_path = Path(__file__).parent.parent.parent / ".env"
if env_path.exists():
    dotenv.load_dotenv(env_path)

class Settings(BaseSettings):
    db_user: str
    db_password: str
    db_host: str
    db_port: str
    db_name: str

    @property
    def sqlalchemy_database_url(self):
        # Quoted: a password may hold characters that mean something in a URL.
        user, password = quote(self.db_user, safe=""), quote(self.db_password, safe="")
        return f"postgresql+asyncpg://{user}:{password}@{self.db_host}:{self.db_port}/{self.db_name}"

settings = Settings() # type: ignore
