import dotenv
dotenv.load_dotenv()

from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.ext.asyncio import create_async_engine
from contextlib import asynccontextmanager
from .config import settings
from .db_ssl import database_ssl

engine = create_async_engine(
    settings.sqlalchemy_database_url,
    connect_args={"server_settings": {"search_path": "verifywise"}, **database_ssl()},
    pool_size=settings.db_pool_size,
    max_overflow=settings.db_max_overflow,
    # A failed statement's error must not quote the values it was given: prompts are
    # among them. The driver's own message still can (utils/pg_text.error_name).
    hide_parameters=True,
)

from sqlalchemy.ext.asyncio import async_sessionmaker

Session = async_sessionmaker(engine, expire_on_commit=False)

Base = declarative_base()

@asynccontextmanager
async def get_db():
    async with Session() as session:
        yield session
