import os
import json
import time
from langchain_groq import ChatGroq
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.output_parsers import StrOutputParser
from dotenv import load_dotenv

load_dotenv()

def build_llm():
    api_key = os.getenv("GROQ_API_KEY")
    if not api_key:
        return None

    return ChatGroq(
        model="llama-3.3-70b-versatile",
        temperature=0.3,
        max_tokens=1024,
        api_key=api_key
    )


llm = build_llm()

class AgriCrew:
    """Simulates a CrewAI multi-agent pipeline using LangChain."""
    
    # Agent 1: Retriever Agent
    retriever_prompt = ChatPromptTemplate.from_template(
        "You are an expert agricultural data retriever. Analyze this question and wrong answer, "
        "extract key agricultural concepts, and return a concise search query string.\n\n"
        "Question: {question}\nWrong Answer: {wrong_answer}\nCorrect Answer: {correct_answer}\n\nSearch Query:"
    )
    retriever_agent = retriever_prompt | llm | StrOutputParser() if llm else None

    # Agent 2: Educational Expert Agent
    expert_prompt = ChatPromptTemplate.from_template(
        "You are a senior agronomist AI tutor. A student got this wrong.\n"
        "Using the retrieved context, provide a deep explanation.\n\n"
        "Return STRICTLY as JSON with keys:\n"
        '- "why_wrong": 2-3 sentences explaining why the student is incorrect.\n'
        '- "why_correct": 2-3 sentences explaining the correct answer using context data.\n'
        '- "key_takeaway": 1 sentence core principle.\n'
        '- "related_topics": array of 2-3 related agricultural topics.\n\n'
        "Question: {question}\nStudent's Wrong Answer: {wrong_answer}\n"
        "Correct Answer: {correct_answer}\n\nRETRIEVED CONTEXT:\n{context}\n\nJSON:"
    )
    expert_agent = expert_prompt | llm | StrOutputParser() if llm else None

    def _build_fallback_query(self, question, wrong_idx, correct_idx):
        return " ".join([
            question["category"],
            question["text"],
            question["options"][wrong_idx],
            question["options"][correct_idx],
        ])

    def _build_fallback_explanation(self, question, correct_idx, context_str):
        related_topics = [question["category"]]
        return {
            "why_wrong": "That choice does not match the principle highlighted by the question prompt.",
            "why_correct": question["options"][correct_idx] + " is the correct answer based on the retrieved agriculture guidance.",
            "key_takeaway": "Focus on the core agronomy concept tied to the category before answering.",
            "related_topics": related_topics,
            "context_summary": context_str[:300] if context_str else "No retrieval context available.",
        }

    async def process_wrong_answer(self, retriever, question, wrong_idx, correct_idx):
        # Task 1: Retrieval Agent
        query = self._build_fallback_query(question, wrong_idx, correct_idx)
        if self.retriever_agent:
            try:
                query = await self.retriever_agent.ainvoke({
                    "question": question["text"],
                    "wrong_answer": question["options"][wrong_idx],
                    "correct_answer": question["options"][correct_idx]
                })
            except Exception:
                query = self._build_fallback_query(question, wrong_idx, correct_idx)
        
        # Task 2: FAISS Vector Search
        start_time = time.time()
        rag_docs = retriever.invoke(query)
        search_time = (time.time() - start_time) * 1000
        
        context_str = "\n\n".join([f"- {doc.page_content} (Source: {doc.metadata['topic']})" for doc in rag_docs])
        
        # Task 3: Expert Agent
        explanation = self._build_fallback_explanation(question, correct_idx, context_str)
        if self.expert_agent:
            try:
                raw_response = await self.expert_agent.ainvoke({
                    "question": question["text"],
                    "wrong_answer": question["options"][wrong_idx],
                    "correct_answer": question["options"][correct_idx],
                    "context": context_str
                })
                cleaned = raw_response.strip().replace("```json", "").replace("```", "")
                explanation = json.loads(cleaned)
            except Exception:
                explanation = self._build_fallback_explanation(question, correct_idx, context_str)

        return {
            "explanation": explanation,
            "rag_context": [{"topic": doc.metadata['topic'], "text": doc.page_content} for doc in rag_docs],
            "search_time_ms": round(search_time, 2),
            "retrieval_query": query
        }

# Initialize single instance
crew = AgriCrew()
