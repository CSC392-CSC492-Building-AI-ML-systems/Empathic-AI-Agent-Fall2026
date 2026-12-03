from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel

from ..dependencies.auth import get_current_user


class change(BaseModel):
    input: str

class email_prompt(BaseModel):
     email:str

router = APIRouter(
    prefix="/account",
    tags=["account"],
    responses={404: {"description": "Not found"}},
)

@router.post("/verify_email")
async def check_email(
    request: Request,
    user_email: email_prompt
): 
    """ Verifies the user's email exists in the database,
        returns bool of the user's email existing in the database. """
    user_dao = request.app.state.user_dao
    # strip whitespace
    email = user_email.email.strip()
    verified = await user_dao.email_exists(email)
    return {"verified": verified}

@router.get("/get_settings")
async def get_settings(
    request: Request,
    user_id: Annotated[UUID, Depends(get_current_user)]
):
    """ Returns the personalization settings of the user. """
    user_dao = request.app.state.user_dao
    return await user_dao.get_settings(user_id)

@router.post("/change_user_pfp")
async def change_user_pfp(
    request: Request,
    input:change,
    user_id: Annotated[UUID, Depends(get_current_user)]
):
    """ Changes the user's saved profile picture in the database,
        returns the new url for the profile picture. """
    user_dao = request.app.state.user_dao

    settings = await user_dao.get_settings(user_id)
    settings.profile_picture = input.input
    await user_dao.set_settings(user_id, settings)

    return {"user_pfp": settings.profile_picture}

@router.post("/change_sam_pfp")
async def change_sam_pfp(
    request: Request,
    input:change,
    user_id: Annotated[UUID, Depends(get_current_user)]
):
    """ Changes Sam's saved profile picture in the database.
        returns the new url for the profile picture. """
    user_dao = request.app.state.user_dao

    settings = await user_dao.get_settings(user_id)
    settings.sam_profile_picture = input.input
    await user_dao.set_settings(user_id, settings)

    return {"sam_pfp": settings.sam_profile_picture}


@router.get("/dark_mode")
async def dark_mode(
    request: Request,
    user_id: Annotated[UUID, Depends(get_current_user)]
):
    """ Changes the user's dark mode configuration in the database.
        returns the new setting. """
    user_dao = request.app.state.user_dao

    settings = await user_dao.get_settings(user_id)
    settings.dark_mode = not settings.dark_mode
    await user_dao.set_settings(user_id, settings)

    return {"dark_mode": settings.dark_mode}

@router.post("/sam_name")
async def change_sam_name(
    request: Request,
    input:change,
    user_id: Annotated[UUID, Depends(get_current_user)]
):
    """ Changes Sam's saved name in the database.
        returns the new name for Sam. """
    user_dao = request.app.state.user_dao

    settings = await user_dao.get_settings(user_id)
    settings.sam_name = input.input
    await user_dao.set_settings(user_id, settings)

    return {"sam_name": settings.sam_name}
