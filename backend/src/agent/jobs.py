import asyncio
import json
import logging
from dataclasses import dataclass, field
from uuid import UUID

from openai import OpenAIError
from psycopg import Error as PsycopgError

from ..database.dao.message_dao import MessageDao
from ..database.dao.session_dao import SessionDao
from ..database.dao.user_dao import UserDao
from ..database.model.session import Session, SessionNotFoundError
from .context import ContextBuilder
from .fine_tune import send_model
from .llm import model_compact, model_decide, model_web_search

TURN_LIMIT = 15
HISTORY_MESSAGE_LIMIT = 50
SESSION_CLOSED_REPLY = "This chat is closed. You can start a new chat."
logger = logging.getLogger(__name__)

@dataclass
class Decision:

    raw: str
    is_tool_call: bool
    call: str
    content: str
    memory_key: str | None = None

def parse(raw: str) -> Decision:
    """Parse the model's JSON response"""

    if not raw:
        raw = ""

    data = json.loads(raw)
    if not isinstance(data, dict):
        raise TypeError("Decision must be a JSON object")

    call = data.get("call")
    if not isinstance(call, str) or call not in JOB_TYPES:
        raise ValueError("Unknown decision call")

    content = data.get("content", "")
    if not isinstance(content, str):
        raise TypeError("Decision content must be a string")
    if call == "WEB-SEARCH" and not content.strip():
        raise ValueError("WEB-SEARCH requires a search query")

    memory_key = None
    if call in ("UPDATE-MEMORY", "REMOVE-MEMORY"):
        memory_key = data.get("memory_key")
        if not isinstance(memory_key, str) or not memory_key.strip():
            raise ValueError(f"{call} requires a memory_key")
        memory_key = memory_key.strip()
        if call == "UPDATE-MEMORY" and not content.strip():
            raise ValueError("UPDATE-MEMORY requires content")

    return Decision(raw, call != "RESPOND", call, content, memory_key)

"""
Class representing the first job created when a message arrives from the frontend.
"""
@dataclass(kw_only=True)
class GenericJob:
    message_dao: MessageDao
    session_dao: SessionDao
    user_dao: UserDao
    response_future: asyncio.Future
    queue: asyncio.Queue
    session_id: UUID
    message: str
    turn_count: int = 0
    session: Session | None = None
    decision: Decision | None = None
    updated_memory_keys: set[str] = field(default_factory=set)

    def _finish(self, response: str, terminated: bool = False) -> None:
        """Marks the future as complete returning a response to the frontend"""
        if not self.response_future.done():
            result = {"response": response}
            if terminated:
                result = {"response": response, "terminated": True}
            self.response_future.set_result(result)

    async def _decide(self, session: Session) -> None:
        """Queue the next job or resolve the request's response future."""
        if session.terminated:
            self._finish(SESSION_CLOSED_REPLY, terminated=True)
            return

        job = None

        if self.turn_count < TURN_LIMIT:
            memories = await self.user_dao.get_memories(session.user_id)
            for memory_key in memories:
                memories[memory_key] = memories[memory_key][0]
            tool_context = await self.session_dao.get_tool_context(self.session_id)
            raw = await model_decide(
                session,
                tool_context=tool_context,
                memories=memories,
                updated_memory_keys=sorted(self.updated_memory_keys),
            )
            decision = parse(raw)

            job = JOB_TYPES[decision.call](
                message_dao=self.message_dao,
                session_dao=self.session_dao,
                user_dao=self.user_dao,
                response_future=self.response_future,
                queue=self.queue,
                turn_count=self.turn_count + 1,
                session=session,
                session_id=self.session_id,
                message=self.message,
                decision=decision,
                updated_memory_keys=self.updated_memory_keys,
            )

            if decision.is_tool_call:
                await self.message_dao.add_message("tool", decision.raw, self.session_id)

        if job is None:
            job = ResponseJob(
                message_dao=self.message_dao,
                session_dao=self.session_dao,
                user_dao=self.user_dao,
                response_future=self.response_future,
                queue=self.queue,
                turn_count=self.turn_count + 1,
                session=session,
                session_id=self.session_id,
                message=self.message,
                decision=None,
            )

        await self.queue.put(job)

    async def run(self):
        """Runs this job"""
        await self.message_dao.add_message("user", self.message, self.session_id)
        session = await self.session_dao.get_session(self.session_id)
        if session is None:
            raise SessionNotFoundError
        await self._decide(session)

"""
TERMINAL STATE

Takes memories and contexts, sends them to Edward's fine tune model and gets the response.
Response is returned to the future this state holds.
"""
class ResponseJob(GenericJob):

    async def run(self):

        if not self.session:
            raise RuntimeError("Cannot generate a response without a session")

        context_builder = ContextBuilder(message_dao=self.message_dao,
                                         session_dao=self.session_dao,
                                         user_dao=self.user_dao,
                                         session=self.session)

        response = await send_model(context_builder)
        response_timestamp = await self.message_dao.add_message("assistant", response, self.session_id)
        self._finish(response)

        if len(self.session.messages) + 1 >= HISTORY_MESSAGE_LIMIT:
            try:
                history = [
                    *self.session.get_conversation_for_model(),
                    {"role": "assistant", "content": response}]

                compacted = await model_compact(
                    history=history,
                    curr_context=self.session.message_context)

                await self.session_dao.update_message_context(self.session_id, compacted)
                await self.session_dao.update_compaction_timestamp(self.session_id, response_timestamp)
            except (OpenAIError, PsycopgError, RuntimeError):
                logger.warning("Could not summarize chat %s", self.session_id)

"""
NON TERMINAL STATE

Removes a memory entry from the memory table then chooses the next state.
"""
class RemoveMemoryJob(GenericJob):

    async def run(self):

        if not self.session or not self.decision or not self.decision.memory_key:
            raise RuntimeError("Removing a memory requires a session and a decision with a memory key")
        await self.user_dao.remove_memory(self.session.user_id,
                                          self.decision.memory_key)
        await self._decide(self.session)

"""
NON TERMINAL STATE

Add/updates a memory entry from the memory table then chooses the next state.
"""
class UpdateMemoryJob(GenericJob):

    async def run(self):

        if not self.session or not self.decision or not self.decision.memory_key:
            raise RuntimeError("Updating a memory requires a session and a decision with a memory key")
        await self.user_dao.upsert_memory(self.session.user_id,
                                          self.decision.memory_key,
                                          self.decision.content,
                                          self.session.session_id)
        self.updated_memory_keys.add(self.decision.memory_key)
        await self._decide(self.session)

"""
NON TERMINAL STATE

Runs a websearch and stores the result in the tool context, then chooses the next state.
"""
class WebSearchJob(GenericJob):

    async def run(self):
        if not self.session or not self.decision:
            raise RuntimeError("Web search requires a session and a decision")
        result = await model_web_search(self.decision.content)
        await self.session_dao.add_tool_context(self.session_id, result)
        await self._decide(self.session)

"""
TERMINAL STATE

Terminates the current session and returns a response to the saved future.
"""
class TerminateSessionJob(GenericJob):
    async def run(self):
        await self.message_dao.add_message("assistant", "This chat has been terminated", self.session_id)
        await self.session_dao.terminate_session(self.session_id)
        self._finish(SESSION_CLOSED_REPLY, terminated=True)


JOB_TYPES: dict[str, type[GenericJob]] = {
    "RESPOND": ResponseJob,
    "UPDATE-MEMORY": UpdateMemoryJob,
    "REMOVE-MEMORY": RemoveMemoryJob,
    "WEB-SEARCH": WebSearchJob,
    "TERMINATE-SESSION": TerminateSessionJob,
}
