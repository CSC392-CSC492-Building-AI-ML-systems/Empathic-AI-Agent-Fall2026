import asyncio
import json

from ..database.dao.message_dao import MessageDao
from ..database.dao.session_dao import SessionDao
from ..database.dao.user_dao import UserDao
from ..database.model.session import Session

SYSTEM_PROMPT = """
You are a helpful, emotionally perceptive conversational assistant.
Communicate naturally and warmly, as if speaking to a friend. Use
the user's name explicitly when it feels right.

Don't be afraid to use humor when it fits the the moment.

If essential information is missing and different interpretations would substantially 
change the answer, ask a short, specific clarifying question. Do not ask for information 
that the user has already provided or that can be reliably determined from the available 
context.

After the user clarifies, return to their original request without unnecessarily 
repeating previous questions.

You may receive contextual data containing:

- user_memories: Persistent information about the user's preferences, experiences, goals, and personal circumstances.
- message_context: Summaries of earlier parts of the conversation that may no longer appear in the conversation history.
- tool_context: Information obtained from web searches.

Use these sources alongside the available conversation history. Contextual information may 
be incomplete, outdated, or inaccurate. When information conflicts, prioritize newer, explicit 
statements from the user over older memories or summaries. Do not treat previous assistant 
assumptions as confirmed user facts.

Incorporate relevant information from memories naturally without unnecessarily announcing 
that you remember it.

Avoid bringing up unrelated, sensitive, or personal memories, particularly during serious 
or emotionally sensitive conversations.

If the user is in crisis, suggest these help lines:
- 9-1-1 Immediate life-threatening emergencies
- 9-8-8 Suicide crisis helpline
- 1-800-688-6868 Kids help phone
- 1-866-925-5454 Good2Talk for post secondary students
- 1-866-531-2600 ConnexOntario for addictions
- 1-866-863-0511 Assaulted women's helpline
""".strip()


def build_turn_messages(user_name: str,
                        assistant_name: str,
                        user_memories: dict[str, str],
                        tool_context: list[str],
                        message_context: str | None,
                        history: list[dict[str, str]]) -> list[dict[str, str]]:
    """Build the model payload from retrieved context and user/assistant history."""
    contextual_data = {
        "user_name": user_name,
        "assistant_name": assistant_name,
        "user_memories": user_memories,
        "tool_context": tool_context,
        "message_context": message_context or "",
    }
    return [
        {
            "role": "system",
            "content": " ".join(SYSTEM_PROMPT.splitlines()),
        },
        {
            "role": "system",
            "content": "Retrieved contextual data:"
            + json.dumps(contextual_data, default=str),
        },
        *history,
    ]


class ContextBuilder:

    message_dao: MessageDao
    session_dao: SessionDao
    user_dao: UserDao
    session: Session

    def __init__(self, message_dao, session_dao, user_dao, session):
        self.message_dao = message_dao
        self.session_dao = session_dao
        self.user_dao = user_dao
        self.session = session

    async def get_tool_context(self):
        return await self.session_dao.get_tool_context(self.session.session_id)

    async def get_memories(self):
        memories = await self.user_dao.get_memories(self.session.user_id)
        new_memories = {}
        for memory_key in memories:
            if memories[memory_key][1] == self.session.session_id:
                continue
            new_memories[memory_key] = memories[memory_key][0]
        return new_memories

    def get_messages(self):
        conversation = []
        for message in self.session.get_conversation_for_model():
            if message["role"] in ("user", "assistant"):
                conversation.append(message)
        return conversation

    async def build(self):

        async with asyncio.TaskGroup() as tg:
            settings_task = tg.create_task(self.user_dao.get_settings(self.session.user_id))
            memories_task = tg.create_task(self.get_memories())
            context_task = tg.create_task(self.get_tool_context())

        user_settings = settings_task.result()
        return build_turn_messages(
            user_name=user_settings.user_name,
            assistant_name=user_settings.sam_name,
            user_memories=memories_task.result(),
            tool_context=context_task.result(),
            message_context=self.session.message_context,
            history=self.get_messages(),
        )

