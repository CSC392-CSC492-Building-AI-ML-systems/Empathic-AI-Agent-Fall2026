import httpx
import psycopg
from fastapi import APIRouter, HTTPException, Request

router = APIRouter(
    prefix="/health",
    tags=["health"],
    responses={404: {"description": "Not found"}},
)

@router.get("/")
async def health():
    """ Tests if the API is responding. """
    return {"status": "healthy"}

@router.get("/database")
async def database_health(request: Request):
    """ Tests if the database is running correctly. """
    try:
        pool = request.app.state.pool

        async with pool.connection() as conn:
            await conn.execute("SELECT 1")

        return {
            "status": "healthy",
        }

    except psycopg.Error:
        raise HTTPException(
            status_code=503,
            detail={
                "status": "unhealthy",
                "service": "database"
            }
        )
    

@router.get("/auth")
async def auth_health(request: Request):
    """ Tests if the Supabase Authentication client is reachable. """
    settings = request.app.state.settings

    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.get(
                f"{settings.supabase_url}/auth/v1/health",
                headers={
                    "apikey": settings.supabase_publishable_key
                }
            )

        if response.status_code >= 500:
            raise HTTPException(status_code=503)

        return {
            "status": "healthy",
            "service": "supabase_auth"
        }

    except (httpx.HTTPError, HTTPException):
        raise HTTPException(
            status_code=503,
            detail={
                "status": "unhealthy",
                "service": "supabase_auth"
            }
        )

@router.get("/models")
async def model_health(request: Request):
    """ Tests if all model tokens/keys are set. """
    settings = request.app.state.settings

    providers = {
        "huggingface": bool(settings.hf_token),
        "openai": bool(settings.openai_api_key),
    }

    return {
        "status": (
            "healthy" if all(providers.values())
            else "degraded"
        ),
        "providers": providers
    }