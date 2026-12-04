from uuid import UUID, uuid4

import bcrypt
from psycopg.errors import Error
from psycopg_pool import AsyncConnectionPool

from ..model.options import Options
from ..model.user import User


class UserDao:
    """Manage user records in the database."""

    def __init__(self, pool: AsyncConnectionPool) -> None:
        self.pool = pool


    async def create_user(self,
                          email: str,
                          password: str,
                          name: str) -> UUID | None:
        """Create a user and return its ID"""
        user_id = uuid4()
        sql = """
            INSERT INTO users (id, name, email, password)
            VALUES (%s, %s, %s, %s)
        """
        try:
            async with self.pool.connection() as connection, connection.cursor() as cursor:
                await cursor.execute(sql,(user_id, name, email, password))
        except Error:
            return None

        return user_id


    async def email_exists(self, email: str) -> bool:
        """Check whether an email is already in use"""
        sql = "SELECT EXISTS (SELECT 1 FROM users WHERE email = %s)"

        async with self.pool.connection() as connection, connection.cursor() as cursor:
            await cursor.execute(sql, (email,))
            row = await cursor.fetchone()

        if row is None:
            return False
        return bool(row[0])


    async def authenticate_user(self, email: str, password: str) -> UUID | None:
        """Return the user's ID if their email and password match"""
        sql = "SELECT id, password FROM users WHERE email = %s"

        async with self.pool.connection() as connection, connection.cursor() as cursor:
            await cursor.execute(sql, (email,))
            row = await cursor.fetchone()

        if row is None:
            return None
        
        try:
            matches = bcrypt.checkpw(password.encode('utf-8'), row[1].encode('utf-8'))
        except ValueError:
            return None

        if matches:
            return row[0]

        return None


    async def get_user(self, user_id: UUID) -> User | None:
        """Return all user info given a user ID"""
        sql = """
            SELECT id, name, email, password
            FROM users 
            WHERE id = %s
        """

        async with self.pool.connection() as connection, connection.cursor() as cursor:
            await cursor.execute(sql, (user_id,))
            row = await cursor.fetchone()

        if row is None:
            return None

        return User(user_id=row[0],
                    name=row[1],
                    email=row[2],
                    password=row[3])


    async def update_user(self,
                          user_id: UUID,
                          name: str,
                          email: str,
                          password: str) -> bool:
        """Replace a user's information and return whether the user exists"""
        sql = """
            UPDATE users
            SET name = %s, email = %s, password = %s
            WHERE id = %s RETURNING id
        """
        try:
            async with self.pool.connection() as connection, connection.cursor() as cursor:
                await cursor.execute(sql,(name, email, password, user_id))
                row = await cursor.fetchone()

        except Error:
            return False

        return row is not None


    async def del_user(self, user_id: UUID) -> None:
        """Delete a user and their sessions, messages, and memories."""
        sql = """
            DELETE FROM users
            WHERE id = %s
        """
        async with self.pool.connection() as connection, connection.cursor() as cursor:
            await cursor.execute(sql, (user_id,))


    async def get_memories(self, user_id: UUID) -> dict[str, tuple[str, UUID]] | dict[str, str]:
        """Get a user's stored memories"""
        sql = """
            SELECT memory_key, content, session_id
            FROM user_memories
            WHERE user_id = %s
            ORDER BY memory_key ASC
        """
        async with self.pool.connection() as connection, connection.cursor() as cursor:
            await cursor.execute(sql, (user_id,))
            rows = await cursor.fetchall()

        memories = {}
        for row in rows:
            memories[row[0]] = (row[1], row[2])
        return memories

    async def remove_memory(self, user_id: UUID, memory_key: str) -> None:
        """Removes a memory entry"""
        if not memory_key.strip():
            raise ValueError("memory_key must not be empty")

        sql = """
            DELETE FROM user_memories
            WHERE user_id = %s AND memory_key = %s
        """
        async with self.pool.connection() as connection, connection.cursor() as cursor:
            await cursor.execute(sql, (user_id, memory_key))


    async def upsert_memory(self, user_id: UUID, memory_key: str, content: str, session_id: UUID) -> None:
        """Save a memory, replacing the content if the user's key already exists"""
        if not memory_key.strip():
            raise ValueError("memory_key must not be empty")

        sql = """
            INSERT INTO user_memories (user_id, memory_key, content, session_id)
            VALUES (%s, %s, %s, %s)
            ON CONFLICT (user_id, memory_key) DO UPDATE
            SET content = EXCLUDED.content
        """
        async with self.pool.connection() as connection, connection.cursor() as cursor:
            await cursor.execute(sql, (user_id, memory_key, content, session_id))

    # too lazy to make getters and setters for each customization option
    async def get_settings(self, user_id: UUID) -> Options:
        """Get a user's saved options"""
        sql = """
            SELECT sam_name, dark_mode, sam_profile_picture, profile_picture, name
            FROM users
            WHERE id = %s
        """
        async with self.pool.connection() as connection, connection.cursor() as cursor:
            await cursor.execute(sql, (user_id,))
            row = await cursor.fetchone()

        if not row:
            raise ValueError("user does not exist")

        return Options(sam_name=row[0] or "Sam",
                       dark_mode=row[1] or False,
                       sam_profile_picture=row[2] or "default",
                       profile_picture=row[3] or "default",
                       user_name=row[4])


    async def set_settings(self, user_id: UUID, options: Options) -> None:
        """Save a user's options"""
        sql = """
            UPDATE users
            SET sam_name = %s, dark_mode = %s, sam_profile_picture = %s, profile_picture = %s, name = %s
            WHERE id = %s
        """
        async with self.pool.connection() as connection, connection.cursor() as cursor:
            await cursor.execute(sql, (options.sam_name,
                                       options.dark_mode,
                                       options.sam_profile_picture,
                                       options.profile_picture,
                                       options.user_name,
                                       user_id))

