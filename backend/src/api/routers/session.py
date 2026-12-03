import asyncio
import logging
from typing import Annotated
from uuid import UUID

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Request,
    Response,
    status,
)
from pydantic import BaseModel

from ...agent.jobs import GenericJob
from ...agent.llm import model_get_name
from ...database.dao.session_dao import SessionDao
from ...database.model.session import SessionClosedError, SessionNotFoundError
from ..dependencies.auth import get_current_user

logger = logging.getLogger(__name__)


class Message(BaseModel):
    message: str


router = APIRouter(
    prefix="/session",
    tags=["session"],
    responses={404: {"description": "Not found"}},
)


async def save_generated_name(session_dao: SessionDao, session_id: UUID, message: str) -> None:
    try:
        name = await model_get_name(message)
        await session_dao.set_name(session_id, name)
    except Exception:
        logger.warning("Could not name chat %s", session_id, exc_info=True)


async def get_chat_reply(request: Request, session_id: UUID, message: str) -> dict[str, str]:
    state = request.app.state
    response_future = asyncio.get_running_loop().create_future()
    job = GenericJob(
        message_dao=state.message_dao,
        session_dao=state.session_dao,
        user_dao=state.user_dao,
        response_future=response_future,
        queue=state.job_queue,
        session_id=session_id,
        message=message,
    )
    await state.job_queue.put(job)
    try:
        return await response_future
    except SessionNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Session not found") from exc
    except SessionClosedError as exc:
        raise HTTPException(status_code=409, detail="This chat is closed") from exc
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Could not generate a reply") from exc


@router.post("/", status_code=status.HTTP_201_CREATED)
async def start_conversation_state(
        request: Request,
        message: Message,
        background_tasks: BackgroundTasks,
        user_id: Annotated[UUID, Depends(get_current_user)]
):
    """Create a session and return the agent's first reply."""
    session_dao = request.app.state.session_dao
    session_id = await session_dao.create_session(
        user_id=user_id,
        name="New Chat",
        context="",
        tool_context="",
        terminated=False,
    )
    reply = await get_chat_reply(request, session_id, message.message)
    background_tasks.add_task(save_generated_name, session_dao, session_id, message.message)
    return {"session_id": session_id, **reply}


@router.post("/{session_id}")
async def get_conversation_state(
        session_id: UUID,
        request: Request,
        response: Response,
        user_id: Annotated[UUID, Depends(get_current_user)]
):
    """ returns the session formatted for the frontend."""
    session_dao = request.app.state.session_dao
    session = await session_dao.get_session(session_id, include_full_history=True)

    # checks if session belongs to user
    if session is None or session.user_id != user_id:
        raise HTTPException(status_code=404, detail="Session not found")

    if session.terminated:
        response.headers["X-Chat-Closed"] = "true"
    return session.get_conversation_for_frontend()


@router.post("/{session_id}/message")
async def send_conversation_state(
        request: Request,
        session_id: UUID,
        message: Message,
        user_id: Annotated[UUID, Depends(get_current_user)]
):
    """sends a message to session with {session_id}. Returns the agent's response."""
    session_dao = request.app.state.session_dao

    # checks if session belongs to user
    session = await session_dao.get_session(session_id)
    if session is None or session.user_id != user_id:
        raise HTTPException(status_code=404, detail="Session not found")
    if session.terminated:
        raise HTTPException(status_code=409, detail="This chat is closed")
    return await get_chat_reply(request, session_id, message.message)


@router.post("/{session_id}/delete")
async def delete_session(
        request: Request,
        session_id: UUID,
        user_id: Annotated[UUID, Depends(get_current_user)]
):
    """ deletes the session with the given session id. """
    session_dao = request.app.state.session_dao

    # checks if session belongs to user
    session = await session_dao.get_session(session_id)
    if session is None or session.user_id != user_id:
        raise HTTPException(status_code=404, detail="Session not found")

    await session_dao.del_session(session_id)


@router.get("/get_sessions")
async def get_session(
        request: Request,
        user_id: Annotated[UUID, Depends(get_current_user)]
):
    """returns a list of session id and names according to the cookie of a logged in user.
       raises error if theres no valid user login."""
    session_dao = request.app.state.session_dao

    # gets session id and names
    session_ids = await session_dao.get_session_ids(user_id)
    sessions = []
    for sid in session_ids:
        sessions.append({"session_id": sid[0], "session_name": sid[1], "last_message_at": sid[2]})

    return {"sessions": sessions}


@router.get("/test-auth")
async def test_auth(
        user_id: Annotated[UUID, Depends(get_current_user)]
):
    return {"authenticated": True, "user_id": str(user_id)}


