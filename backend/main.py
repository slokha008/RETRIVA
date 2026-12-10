
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from database import supabase

app = FastAPI(
    title="RETRIVA API",
    description="Universal Recovery Network",
    version="1.0.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/")
def home():
    return {
        "message": "Welcome to RETRIVA",
        "platform": "Universal Recovery Network",
        "status": "online"
    }

@app.get("/health")
def health():
    try:
        supabase.table("organizations").select("id").limit(1).execute()
        return {
            "status": "healthy",
            "database": "connected"
        }
    except Exception as error:
        return {
            "status": "error",
            "database": "connection failed",
            "detail": str(error)
        }
