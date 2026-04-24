from pydantic import BaseModel
from typing import List, Optional

class StartSessionReq(BaseModel):
    categories: List[str]
    username: Optional[str] = "guest_user"

class SubmitAnswerReq(BaseModel):
    assessment_id: int
    question_id: int
    selected_index: int