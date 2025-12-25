# main.py
import os
import socket
import json
from datetime import datetime
from fastapi import FastAPI, Depends, HTTPException, Request
from fastapi.security import HTTPBasic, HTTPBasicCredentials
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from dotenv import load_dotenv

load_dotenv()

# Настройки подключения
DB_HOST = "127.0.0.1"
DB_PORT = 8080
DB_NAME = "schema1"
COLLECTION = "security_events"

# Инииализация FastAPI
app = FastAPI(title="SIEM Core — Практика 4")
app.mount("/static", StaticFiles(directory="static"), name="static")
templates = Jinja2Templates(directory="templates")
security = HTTPBasic()

# Аутентификация
VALID_USERNAME = os.getenv("SIEM_USERNAME")
VALID_PASSWORD = os.getenv("SIEM_PASSWORD")
if not VALID_USERNAME or not VALID_PASSWORD:
    raise ValueError("SIEM_USERNAME and SIEM_PASSWORD must be set in .env")

def authenticate(credentials: HTTPBasicCredentials = Depends(security)):
    if credentials.username == VALID_USERNAME and credentials.password == VALID_PASSWORD:
        return credentials.username
    raise HTTPException(
        status_code=401,
        detail="Invalid credentials",
        headers={"WWW-Authenticate": "Basic"},
    )

# Работа с СУБД
def query_db(operation: str, query: dict = None, options: dict = None) -> dict:
    request = {
        "database": DB_NAME,
        "collection": COLLECTION,
        "operation": operation,
    }
    if query is not None:
        request["query"] = query
    if options is not None:
        request["options"] = options
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.settimeout(5)
            sock.connect((DB_HOST, DB_PORT))
            sock.sendall((json.dumps(request) + "\n").encode("utf-8"))
            raw_response = sock.recv(65536)
            response = json.loads(raw_response.decode("utf-8"))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Database connection error: {str(e)}")
    if response.get("status") != "success":
        raise HTTPException(status_code=500, detail=response.get("message", "Database query failed"))
    return response

# Маршруты: HTML-страницы
# Главвная страница (авторизация)
@app.get("/", response_class=HTMLResponse)
def root():
    return templates.TemplateResponse("login.html", {"request": {}})

@app.get("/login", response_class=HTMLResponse)
def login_page():
    return templates.TemplateResponse("login.html", {"request": {}})

# Дашброд
@app.get("/dashboard", response_class=HTMLResponse)
def dashboard(request: Request, username: str = Depends(authenticate)):
    return templates.TemplateResponse("dashboard.html", {
        "request": request,
        "username": username,
        "current_page": "dashboard"
    })

#Реестр событий
@app.get("/events", response_class=HTMLResponse)
def events_page(request: Request, username: str = Depends(authenticate)):
    return templates.TemplateResponse("events.html", {
        "request": request,
        "username": username,
        "current_page": "events"
    })

# Детальный просмотр события
# страница отдельного события
@app.get("/event/{event_id}", response_class=HTMLResponse)
def event_detail_page(request: Request, event_id: str, username: str = Depends(authenticate)):
    try:
        query = {"_id": event_id}
        resp = query_db("findOne", query=query)
        if not resp.get("data") or resp["data"] == {}:
            raise HTTPException(status_code=404, detail="Event not found")
        event_data = resp["data"]
    except Exception as e:
        return templates.TemplateResponse("event_detail.html", {
            "request": request,
            "username": username,
            "current_page": "events",
            "error": f"Ошибка загрузки события: {str(e)}"
        })
    return templates.TemplateResponse("event_detail.html", {
        "request": request,
        "username": username,
        "current_page": "events",
        "event": event_data
    })

# API: Получение одного события
#json-эндпоинт для детального просмотра
@app.get("/api/event/{event_id}", response_class=JSONResponse)
def api_event_detail(event_id: str, current_user: str = Depends(authenticate)):
    query = {"_id": event_id}
    resp = query_db("findOne", query=query)
    if not resp.get("data") or resp["data"] == {}:
        raise HTTPException(status_code=404, detail="Event not found")
    return resp["data"]

# API: Реестр событий с фильтрацией по времени
@app.get("/api/events")
def api_events(
    limit: int = 100,
    user: str = None,
    severity: str = None,
    event_type: str = None,
    hostname: str = None,
    start_time: str = None,
    end_time: str = None,
    current_user: str = Depends(authenticate)
):
    # Базовый фильтр (без времени)
    base_query = {}
    if user:
        base_query["user"] = user
    if severity:
        base_query["severity"] = severity
    if event_type:
        base_query["event_type"] = event_type
    if hostname:
        base_query["hostname"] = hostname

    # Получаем все подходящие документы из СУБД
    resp = query_db("find", query=base_query, options={"sort": "-timestamp"})
    raw_events = resp["data"] or []

    # Фильтруем по времени вручную
    filtered_events = []
    for ev in raw_events:
        ts_str = ev.get("timestamp")
        if not ts_str:
            continue
        try:
            ev_time = datetime.fromisoformat(ts_str.rstrip("Z"))
        except ValueError:
            continue

        include = True
        if start_time:
            try:
                start_dt = datetime.fromisoformat(start_time.rstrip("Z"))
                if ev_time < start_dt:
                    include = False
            except ValueError:
                pass
        if end_time and include:
            try:
                end_dt = datetime.fromisoformat(end_time.rstrip("Z"))
                if ev_time > end_dt:
                    include = False
            except ValueError:
                pass

        if include:
            filtered_events.append(ev)
            if limit > 0 and len(filtered_events) >= limit:
                break
    
    # Применяем лимит и возвращаем результат
    if limit > 0:
        result = filtered_events[:limit]
    else:
        result = filtered_events

    return JSONResponse(result)

# API: Дашборд
# Общая статистика 
@app.get("/api/stats")
def api_stats(current_user: str = Depends(authenticate)):
    resp = query_db("find")
    data = resp["data"] or []
    severity_dist = {}
    for ev in data:
        sev = ev.get("severity", "unknown")
        # Игнорируем "critical", если вдруг остался
        if sev == "critical":
            continue
        severity_dist[sev] = severity_dist.get(sev, 0) + 1
    return {
        "total_events": len(data),
        "severity_distribution": severity_dist
    }

# События по часам (график активности)
@app.get("/api/events_by_hour")
def api_events_by_hour(current_user: str = Depends(authenticate)):
    resp = query_db("find")
    hourly = {}
    for ev in (resp["data"] or []):
        ts = ev.get("timestamp", "")
        if len(ts) >= 13:
            hour_key = ts[:13]
            hourly[hour_key] = hourly.get(hour_key, 0) + 1
    items = sorted(hourly.items())
    return [{"hour": k, "count": v} for k, v in items]

# Топ пользователей по числу событий
@app.get("/api/top_users")
def api_top_users(current_user: str = Depends(authenticate)):
    resp = query_db("find")
    users = {}
    for ev in (resp["data"] or []):
        u = ev.get("user")
        if u and u.strip():
            users[u] = users.get(u, 0) + 1
    top = sorted(users.items(), key=lambda x: x[1], reverse=True)[:5]
    return [{"user": k, "count": v} for k, v in top]

# Топ процессов по числу событий
@app.get("/api/top_processes")
def api_top_processes(current_user: str = Depends(authenticate)):
    resp = query_db("find")
    procs = {}
    for ev in (resp["data"] or []):
        p = ev.get("process")
        if p and p.strip():
            procs[p] = procs.get(p, 0) + 1
    top = sorted(procs.items(), key=lambda x: x[1], reverse=True)[:5]
    return [{"process": k, "count": v} for k, v in top]

# Список используемых агентов
@app.get("/api/agents")
def api_agents(current_user: str = Depends(authenticate)):
    resp = query_db("find")
    data = resp["data"] or []
    agents = {}
    for ev in data:
        # Приоритет для запроса
        agent = ev.get("agent_id") or ev.get("hostname") or ev.get("source") or "unknown"
        if agent not in agents or ev["timestamp"] > agents[agent]:
            agents[agent] = ev["timestamp"]
    return [{"agent": k, "last_seen": v} for k, v in agents.items()]

# Последние события входа в систему 
@app.get("/api/last_logins")
def api_last_logins(current_user: str = Depends(authenticate)):
    login_types = ["login", "user_login", "USER_LOGIN", "authentication", "authentication_success"]
    resp = query_db("find")
    logins = []
    for ev in (resp["data"] or []):
        et = ev.get("event_type", "").lower()
        if any(t in et for t in [lt.lower() for lt in login_types]):
            logins.append(ev)
    logins.sort(key=lambda x: x["timestamp"], reverse=True)
    return logins[:5]

# Топ хостов по числу событий
@app.get("/api/hosts")
def api_hosts(current_user: str = Depends(authenticate)):
    resp = query_db("find")
    hosts = {}
    for ev in (resp["data"] or []):
        h = ev.get("hostname", "unknown")
        hosts[h] = hosts.get(h, 0) + 1
    top = sorted(hosts.items(), key=lambda x: x[1], reverse=True)[:5]
    return [{"host": k, "count": v} for k, v in top]

# Распределение по типам событий
@app.get("/api/event_types")
def api_event_types(current_user: str = Depends(authenticate)):
    resp = query_db("find")
    types = {}
    for ev in (resp["data"] or []):
        t = ev.get("event_type", "unknown")
        types[t] = types.get(t, 0) + 1
    return types
