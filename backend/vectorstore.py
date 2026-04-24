from langchain_huggingface import HuggingFaceEmbeddings
from langchain_community.vectorstores import Chroma
from langchain_core.documents import Document
from data import KNOWLEDGE_BASE

def initialize_vectorstore():
    print("Initializing ChromaDB Vector Store...")
    docs = [
        Document(page_content=d["text"], metadata={"topic": d["topic"], "id": d["id"], "category": d["category"]}) 
        for d in KNOWLEDGE_BASE
    ]
    
    # NOTE: For production, replace with real embeddings:
    # from langchain_huggingface import HuggingFaceEmbeddings
    embeddings = HuggingFaceEmbeddings(model_name="all-MiniLM-L6-v2")
    
    
    # ChromaDB handles everything in memory, no C++ needed!
    vectorstore = Chroma.from_documents(docs, embeddings)
    retriever = vectorstore.as_retriever(search_kwargs={"k": 3})
    
    print("ChromaDB Index ready.")
    return retriever