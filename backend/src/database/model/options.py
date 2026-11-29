from dataclasses import dataclass


@dataclass
class Options:
    sam_name: str
    user_name: str
    dark_mode: bool
    sam_profile_picture: str
    profile_picture: str