from sqlalchemy import Column, Integer, String, Text, Float, DateTime, func
from database import Base

class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(50), unique=True, index=True)
    created_at = Column(DateTime, server_default=func.now())

class Assessment(Base):
    __tablename__ = "assessments"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, index=True)
    categories = Column(Text) 
    score = Column(Integer, default=0)
    total_questions = Column(Integer, default=0)
    is_remedial = Column(Integer, default=0)
    created_at = Column(DateTime, server_default=func.now())

class Answer(Base):
    __tablename__ = "answers"
    id = Column(Integer, primary_key=True, index=True)
    assessment_id = Column(Integer, index=True)
    question_id = Column(Integer)
    selected_index = Column(Integer)
    is_correct = Column(Integer, default=0)
    rag_explanation = Column(Text, nullable=True)
    search_time_ms = Column(Float, nullable=True)