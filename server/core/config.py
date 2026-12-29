from functools import lru_cache

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str
    supabase_url: str
    supabase_jwks_url: str

    gemini_api_key: str = Field(min_length=1)
    gemini_classifier_model: str = "gemini-3.5-flash-lite"
    gemini_verifier_model: str = "gemini-3.8-flash"
    gemini_embedding_model: str = "models/gemini-embedding-001"

    groq_api_key: str = ""
    groq_fallback_model: str = "openai/gpt-oss-20b"

    jina_api_key: str = ""
    resend_api_key: str = ""
    resend_from_email: str = "alerts@changeradar.dev"

    internal_cron_secret: str = Field(min_length=16)
    scheduler_enabled: bool = False
    scheduler_interval_seconds: int = Field(default=60, ge=15, le=3600)
    frontend_origin: str = "http://localhost:5173"

    @field_validator("internal_cron_secret", "gemini_api_key")
    @classmethod
    def reject_placeholder(cls, value):
        if not value.strip() or value in {
            "generate_a_long_random_hex_string",
            "your_google_ai_studio_key",
        }:
            raise ValueError("Replace example credentials before startup")
        return value


@lru_cache
def get_settings() -> Settings:
    return Settings()
