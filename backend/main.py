import random
import json
from fastapi import FastAPI, HTTPException, Depends
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session

from database import engine, Base, get_db
from models import User, Assessment, Answer
from schemas import StartSessionReq, SubmitAnswerReq
from data import QUESTIONS_DB
from vectorstore import initialize_vectorstore
from agents import crew

# Create DB Tables
Base.metadata.create_all(bind=engine)

# Initialize App
app = FastAPI(title="AgriMind AI API")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

# Initialize FAISS on startup
retriever = initialize_vectorstore()

@app.get("/api/categories")
def get_categories():
    cats = list(set(q["category"] for q in QUESTIONS_DB))
    icons = {"Soil Management": "fa-mountain-sun", "Irrigation": "fa-droplet", "Pest Control": "fa-bug", "Crop Rotation": "fa-rotate", "Fertilization": "fa-flask", "Harvesting": "fa-wheat-awn", "Sustainable Farming": "fa-leaf"}
    return [{"name": c, "icon": icons.get(c, "fa-seedling"), "count": len([q for q in QUESTIONS_DB if q["category"] == c])} for c in cats]

@app.post("/api/start")
def start_session(req: StartSessionReq, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.username == req.username).first()
    if not user:
        user = User(username=req.username)
        db.add(user)
        db.commit()
        db.refresh(user)
    
    questions = [q for q in QUESTIONS_DB if q["category"] in req.categories]
    random.shuffle(questions)
    
    assessment = Assessment(user_id=user.id, categories=json.dumps(req.categories), total_questions=len(questions))
    db.add(assessment)
    db.commit()
    db.refresh(assessment)
    
    return {"assessment_id": assessment.id, "questions": questions}

@app.post("/api/submit")
async def submit_answer(req: SubmitAnswerReq, db: Session = Depends(get_db)):
    assessment = db.query(Assessment).filter(Assessment.id == req.assessment_id).first()
    if not assessment: raise HTTPException(404, "Assessment not found")
    
    question = next((q for q in QUESTIONS_DB if q["id"] == req.question_id), None)
    if not question: raise HTTPException(404, "Question not found")
    
    is_correct = req.selected_index == question["correct"]
    if is_correct: assessment.score += 1
    db.commit()

    result = {"is_correct": is_correct, "correct_index": question["correct"], "correct_text": question["options"][question["correct"]]}

    if not is_correct:
        rag_result = await crew.process_wrong_answer(retriever, question, req.selected_index, question["correct"])
        result.update({
            "rag_explanation": rag_result["explanation"],
            "rag_context": rag_result["rag_context"],
            "search_time_ms": rag_result["search_time_ms"],
            "retrieval_query": rag_result["retrieval_query"]
        })
        ans = Answer(assessment_id=req.assessment_id, question_id=req.question_id, selected_index=req.selected_index, is_correct=0, rag_explanation=json.dumps(rag_result["explanation"]), search_time_ms=rag_result["search_time_ms"])
    else:
        ans = Answer(assessment_id=req.assessment_id, question_id=req.question_id, selected_index=req.selected_index, is_correct=1)
        
    db.add(ans)
    db.commit()
    return result

@app.get("/api/results/{assessment_id}")
def get_results(assessment_id: int, db: Session = Depends(get_db)):
    assessment = db.query(Assessment).filter(Assessment.id == assessment_id).first()
    if not assessment: raise HTTPException(404, "Not found")
    
    answers = db.query(Answer).filter(Answer.assessment_id == assessment_id).all()
    cats = json.loads(assessment.categories)
    
    cat_scores = {c: {"correct": 0, "total": 0} for c in cats}
    for a in answers:
        q = next((q for q in QUESTIONS_DB if q["id"] == a.question_id), None)
        if q:
            cat_scores[q["category"]]["total"] += 1
            if a.is_correct: cat_scores[q["category"]]["correct"] += 1

    weak_cats = [c for c, s in cat_scores.items() if s["total"] > 0 and (s["correct"]/s["total"]) < 0.6]
    
    return {
        "score": assessment.score, "total": assessment.total_questions,
        "percentage": round((assessment.score / assessment.total_questions) * 100) if assessment.total_questions > 0 else 0,
        "category_scores": cat_scores, "weak_categories": weak_cats
    }