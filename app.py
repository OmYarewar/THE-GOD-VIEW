import os
import asyncio
import email.utils
import re
import json
import threading
from datetime import datetime, timedelta
from time import mktime
import httpx
import feedparser
from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse, StreamingResponse, FileResponse
from fastapi.staticfiles import StaticFiles

app = FastAPI()
app.mount('/static', StaticFiles(directory='static'), name='static')

def strip_html(text):
    """Remove HTML tags and decode entities for clean summary text."""
    if not text:
        return ""
    clean = re.sub(r'<[^>]+>', '', text)
    clean = re.sub(r'&[a-zA-Z]+;', ' ', clean)
    clean = re.sub(r'\s+', ' ', clean).strip()
    return clean[:300]  # Cap at 300 chars

# ---------- SETTINGS PERSISTENCE ----------
SETTINGS_FILE = os.path.join(os.path.dirname(__file__), '.ai_settings.json')
_settings_lock = threading.Lock()

def load_settings():
    with _settings_lock:
        if os.path.exists(SETTINGS_FILE):
            with open(SETTINGS_FILE, 'r') as f:
                return json.load(f)
    return {"api_key": "", "base_url": "https://api.openai.com/v1", "model": "gpt-4o-mini", "theme": "dark-green"}

def save_settings(data):
    with _settings_lock:
        with open(SETTINGS_FILE, 'w') as f:
            json.dump(data, f, indent=2)

# ---------- FEEDS PERSISTENCE ----------
FEEDS_FILE = os.path.join(os.path.dirname(__file__), 'feeds.json')
_feeds_lock = threading.Lock()

def load_feeds():
    with _feeds_lock:
        if os.path.exists(FEEDS_FILE):
            try:
                with open(FEEDS_FILE, 'r') as f:
                    return json.load(f)
            except Exception as e:
                print(f"Error loading feeds.json: {e}")

        # Default fallback list
        defaults = [
            {"name": "BBC World",       "url": "https://feeds.bbci.co.uk/news/world/rss.xml",              "category": "politics"},
            {"name": "Guardian World",  "url": "https://www.theguardian.com/world/rss",                    "category": "politics"},
            {"name": "Al Jazeera",      "url": "https://www.aljazeera.com/xml/rss/all.xml",                "category": "politics"},
            {"name": "CNN World",       "url": "http://rss.cnn.com/rss/edition_world.rss",                 "category": "politics"},
            {"name": "NPR News",        "url": "https://feeds.npr.org/1001/rss.xml",                       "category": "politics"},
            {"name": "France 24",       "url": "https://www.france24.com/en/rss",                          "category": "politics"},
            {"name": "Defense One",     "url": "https://www.defenseone.com/rss/all/",                      "category": "defense"},
            {"name": "War on the Rocks","url": "https://warontherocks.com/feed/",                          "category": "defense"},
            {"name": "Breaking Defense","url": "https://breakingdefense.com/feed/",                        "category": "defense"},
            {"name": "Hacker News",     "url": "https://hnrss.org/frontpage",                              "category": "tech"},
            {"name": "Ars Technica",    "url": "https://feeds.arstechnica.com/arstechnica/index",          "category": "tech"},
            {"name": "The Verge",       "url": "https://www.theverge.com/rss/index.xml",                   "category": "tech"},
            {"name": "MIT Tech Review", "url": "https://www.technologyreview.com/feed/",                   "category": "tech"},
            {"name": "Krebs Security",  "url": "https://krebsonsecurity.com/feed/",                        "category": "cyber"},
            {"name": "The Hacker News", "url": "https://feeds.feedburner.com/TheHackersNews",              "category": "cyber"},
            {"name": "Dark Reading",    "url": "https://www.darkreading.com/rss.xml",                      "category": "cyber"},
            {"name": "CNBC",            "url": "https://www.cnbc.com/id/100003114/device/rss/rss.html",    "category": "finance"},
            {"name": "Yahoo Finance",   "url": "https://finance.yahoo.com/news/rssindex",                  "category": "finance"},
            {"name": "MarketWatch",     "url": "https://feeds.content.dowjones.io/public/rss/mw_topstories.rss", "category": "finance"},
            {"name": "BBC Middle East", "url": "https://feeds.bbci.co.uk/news/world/middle_east/rss.xml",  "category": "regional"},
            {"name": "BBC Asia",        "url": "https://feeds.bbci.co.uk/news/world/asia/rss.xml",         "category": "regional"},
            {"name": "BBC Africa",      "url": "https://feeds.bbci.co.uk/news/world/africa/rss.xml",       "category": "regional"},
            {"name": "BBC Europe",      "url": "https://feeds.bbci.co.uk/news/world/europe/rss.xml",       "category": "regional"},
            {"name": "WHO",             "url": "https://www.who.int/rss-feeds/news-english.xml",            "category": "science"},
            {"name": "UN News",         "url": "https://news.un.org/feed/subscribe/en/news/all/rss.xml",    "category": "science"}
        ]
        try:
            with open(FEEDS_FILE, 'w') as f:
                json.dump(defaults, f, indent=2)
        except Exception as e:
            print(f"Error writing feeds.json: {e}")
        return defaults

def save_feeds(feeds):
    with _feeds_lock:
        try:
            with open(FEEDS_FILE, 'w') as f:
                json.dump(feeds, f, indent=2)
            return True
        except Exception as e:
            print(f"Error saving feeds.json: {e}")
            return False

# Category metadata for the frontend
CATEGORIES = {
    "all":      {"label": "All",       "color": "#e0e8e0"},
    "politics": {"label": "Politics",  "color": "#4ade80"},
    "defense":  {"label": "Defense",   "color": "#f97316"},
    "tech":     {"label": "Tech",      "color": "#3b82f6"},
    "cyber":    {"label": "Cyber",     "color": "#ef4444"},
    "finance":  {"label": "Finance",   "color": "#eab308"},
    "regional": {"label": "Regional",  "color": "#22d3ee"},
    "science":  {"label": "Science",   "color": "#a855f7"},
}

# ---------- FEED CACHE ----------
_feed_cache = {"items": [], "last_fetch": None}
_feed_lock = threading.Lock()
_feed_fetching = False
_fetching_lock = threading.Lock()
CACHE_TTL = 60  # Cache for 60 seconds

async def fetch_single_feed_async(client, name, url, category):
    items = []
    try:
        # Use asyncio sleep + timeout to speed up fetches on dead/unresponsive feeds
        response = await client.get(url, follow_redirects=True, timeout=2.5)
        if response.status_code == 200:
            feed = feedparser.parse(response.content)
            now_ts = datetime.now().timestamp()

            # Limit entries to top 5
            for entry in feed.entries[:5]:
                title = entry.get("title", "")
                link = entry.get("link", "")

                struct_time = entry.get("published_parsed")
                timestamp = None

                if struct_time:
                    try:
                        timestamp = mktime(struct_time)
                    except Exception:
                        pass

                if not timestamp:
                    # Fallback to dateutil or email utils if published is a string
                    published_str = entry.get("published", entry.get("pubDate"))
                    if published_str:
                        try:
                            parsed_tuple = email.utils.parsedate_tz(published_str)
                            if parsed_tuple:
                                timestamp = email.utils.mktime_tz(parsed_tuple)
                        except Exception:
                            pass

                if not timestamp:
                    timestamp = now_ts

                # Ensure no future dates and no items older than 7 days
                if timestamp > now_ts + 3600:
                    timestamp = now_ts # Normalize future to now

                if now_ts - timestamp > 7 * 24 * 3600:
                    continue # Skip very old items

                time_str = datetime.fromtimestamp(timestamp).strftime("%H:%M:%S")
                # Extract summary from RSS description
                raw_summary = entry.get("summary", entry.get("description", ""))
                summary = strip_html(raw_summary)
                items.append({
                    "source": name,
                    "category": category,
                    "time": time_str,
                    "headline": title,
                    "link": link,
                    "summary": summary,
                    "timestamp": timestamp
                })
    except Exception as e:
        print(f"Feed error [{name}]: {e}")
    return items

async def fetch_all_feeds_async():
    all_items = []
    feeds = load_feeds()

    # Use httpx AsyncClient with connection pooling
    limits = httpx.Limits(max_connections=100, max_keepalive_connections=20)
    async with httpx.AsyncClient(limits=limits) as client:
        tasks = [
            fetch_single_feed_async(client, item["name"], item["url"], item["category"])
            for item in feeds
        ]
        results = await asyncio.gather(*tasks, return_exceptions=True)

    for result in results:
        if isinstance(result, list):
            all_items.extend(result)

    # Sort in descending order
    all_items.sort(key=lambda x: x["timestamp"], reverse=True)
    return all_items[:150]

def fetch_all_feeds_sync():
    # Sync wrapper around async code for compatibility
    try:
        loop = asyncio.get_event_loop()
    except RuntimeError:
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
    return loop.run_until_complete(fetch_all_feeds_async())


def async_update_feed_cache():
    """Background helper to update cache without blocking client request."""
    global _feed_fetching, _feed_cache
    with _fetching_lock:
        if _feed_fetching:
            return
        _feed_fetching = True
    try:
        print("Starting background async feed refresh...")
        items = fetch_all_feeds_sync()
        if items:
            with _feed_lock:
                _feed_cache["items"] = items
                _feed_cache["last_fetch"] = datetime.now()
            print(f"Background async feed refresh done. Loaded {len(items)} items.")
    except Exception as e:
        print(f"Background async feed refresh error: {e}")
    finally:
        with _fetching_lock:
            _feed_fetching = False

# ---------- ROUTES ----------

@app.get('/')
def serve_index():
    return FileResponse('static/index.html')

@app.get('/api/categories')
def get_categories(request: Request):
    return JSONResponse(CATEGORIES)

@app.get('/api/feed')
def get_feed(request: Request):
    global _feed_cache
    now = datetime.now()

    # Force query param check for manual force refresh
    force = request.query_params.get('force') == '1'

    with _feed_lock:
        cache_exists = len(_feed_cache["items"]) > 0
        cache_expired = (not _feed_cache["last_fetch"]) or (now - _feed_cache["last_fetch"]).total_seconds() > CACHE_TTL

        # If cache exists and is not expired, or cache exists and we trigger async background update
        if cache_exists and not force:
            if cache_expired:
                # Expired: Spawn background thread to update it asynchronously, return old cache immediately (0ms wait)
                threading.Thread(target=async_update_feed_cache, daemon=True).start()
            return JSONResponse(_feed_cache["items"])

    # Sync fallback: Only block the request if the cache is completely empty or force requested
    try:
        items = fetch_all_feeds_sync()
        if items:
            with _feed_lock:
                _feed_cache["items"] = items
                _feed_cache["last_fetch"] = now
            return JSONResponse(items)
    except Exception as e:
        print(f"Feed aggregation error: {e}")
    return JSONResponse(get_mock_reports())

@app.get('/api/earthquakes')
def get_earthquakes(request: Request):
    try:
        with httpx.Client(timeout=8.0) as client:
            url = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson"
            response = client.get(url)
            if response.status_code == 200:
                return JSONResponse(response.json())
    except Exception as e:
        print(f"USGS error: {e}")
    return JSONResponse({"type": "FeatureCollection", "features": []})


@app.get('/api/live-channels')
def get_live_channels(request: Request):
    country = request.query_params.get('country', '')
    channels = [
        {"name": "Al Jazeera English", "url": "https://www.youtube.com/embed/live_stream?channel=UCNye-wNBqNL5ZzHSJj3l8Bg", "country": "Qatar"},
        {"name": "Sky News", "url": "https://www.youtube.com/embed/live_stream?channel=UCoMdktPbSTixAyNGwb-UYkQ", "country": "UK"},
        {"name": "ABC News", "url": "https://www.youtube.com/embed/live_stream?channel=UCBi2mrWuNuyYy4gbM6fU18Q", "country": "US"},
        {"name": "France 24", "url": "https://www.youtube.com/embed/live_stream?channel=UCCVDnXbB3jLqG3rP4x3r97A", "country": "France"}
    ]
    if country:
        channels = [c for c in channels if c['country'].lower() == country.lower()]
    return JSONResponse(channels)

@app.get('/api/settings')
def get_settings(request: Request):
    settings = load_settings()
    masked = settings.copy()
    if masked.get("api_key"):
        key = masked["api_key"]
        masked["api_key_masked"] = key[:8] + "..." + key[-4:] if len(key) > 12 else "****"
        masked["api_key_set"] = True
    else:
        masked["api_key_masked"] = ""
        masked["api_key_set"] = False
    return JSONResponse(masked)

@app.post('/api/settings')
async def update_settings(request: Request):
    data = await request.json()
    current = load_settings()
    if "api_key" in data and data["api_key"]:
        current["api_key"] = data["api_key"]
    if "base_url" in data and data["base_url"]:
        current["base_url"] = data["base_url"]
    if "model" in data and data["model"]:
        current["model"] = data["model"]
    if "theme" in data and data["theme"]:
        current["theme"] = data["theme"]
    save_settings(current)
    return JSONResponse({"status": "ok"})

def run_web_search(query: str) -> str:
    """Run a web search using the local mcporter tool and exa server."""
    import subprocess
    import shutil
    mcporter_bin = shutil.which("mcporter") or "mcporter"
    try:
        args = {"query": query, "numResults": 5}
        cmd = [
            mcporter_bin,
            "call",
            "exa.web_search_exa",
            "--args",
            json.dumps(args),
            "--output",
            "json"
        ]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=10.0)
        if res.returncode == 0:
            try:
                data = json.loads(res.stdout)
                content = data.get("content", [])
                if content and isinstance(content, list):
                    text_content = []
                    for block in content:
                        if isinstance(block, dict) and block.get("type") == "text":
                            text_content.append(block.get("text", ""))
                    if text_content:
                        return "\n\n".join(text_content)
                return "Search returned no text content."
            except Exception as je:
                return f"Failed to parse search JSON output: {je}\nRaw output: {res.stdout[:500]}"
        else:
            return f"Search execution failed (code {res.returncode}): {res.stderr or res.stdout}"
    except subprocess.TimeoutExpired:
        return "Search request timed out."
    except Exception as e:
        return f"Error executing search: {str(e)}"

def run_scrapling_tool(tool_name: str, args: dict) -> str:
    """Run a scrapling tool using the local mcporter tool and scrapling server."""
    import subprocess
    import shutil
    mcporter_bin = shutil.which("mcporter") or "mcporter"
    try:
        cmd = [
            mcporter_bin,
            "call",
            f"scrapling.{tool_name}",
            "--args",
            json.dumps(args),
            "--output",
            "json"
        ]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=45.0)
        if res.returncode == 0:
            try:
                data = json.loads(res.stdout)
                content = data.get("content", [])
                if content and isinstance(content, list):
                    text_content = []
                    for block in content:
                        if isinstance(block, dict):
                            if block.get("type") == "text":
                                text_content.append(block.get("text", ""))
                        elif isinstance(block, str):
                            text_content.append(block)
                    if text_content:
                        return "\n\n".join(text_content)
                return "Scrapling returned no text content."
            except Exception as je:
                return f"Failed to parse Scrapling JSON output: {je}\nRaw output: {res.stdout[:500]}"
        else:
            return f"Scrapling execution failed (code {res.returncode}): {res.stderr or res.stdout}"
    except subprocess.TimeoutExpired:
        return "Scrapling request timed out."
    except Exception as e:
        return f"Error executing Scrapling: {str(e)}"

def workspace_list_files() -> str:
    """List files in the workspace recursively, excluding virtual environments and system/hidden files."""
    workspace_dir = os.path.dirname(os.path.abspath(__file__))
    result = []
    ignore_dirs = {".venv", "venv", ".git", "__pycache__"}
    ignore_files = {".ai_settings.json"}

    for root, dirs, files in os.walk(workspace_dir):
        # Modify dirs in-place to prevent walking ignored subdirectories
        dirs[:] = [d for d in dirs if d not in ignore_dirs and not d.startswith(".")]

        for file in files:
            if file in ignore_files or file.startswith("."):
                continue
            abs_path = os.path.join(root, file)
            rel_path = os.path.relpath(abs_path, workspace_dir)
            size = os.path.getsize(abs_path)
            result.append(f"- {rel_path} ({size} bytes)")

    if not result:
        return "No files found in workspace."
    return "Workspace Files:\n" + "\n".join(result)

def workspace_read_file(filepath: str) -> str:
    """Read a file relative to the workspace directory."""
    workspace_dir = os.path.dirname(os.path.abspath(__file__))
    target_path = os.path.abspath(os.path.join(workspace_dir, filepath))
    if not target_path.startswith(workspace_dir):
        return "Error: Access denied. File path is outside the workspace."

    rel_path = os.path.relpath(target_path, workspace_dir)
    parts = rel_path.split(os.sep)
    if any(p.startswith(".") or p in {".venv", "venv", "__pycache__"} for p in parts):
        return "Error: Access denied to hidden or system directories."

    if not os.path.exists(target_path):
        return f"Error: File '{filepath}' does not exist."
    if os.path.isdir(target_path):
        return f"Error: '{filepath}' is a directory."

    try:
        with open(target_path, 'r', encoding='utf-8') as f:
            return f.read()
    except Exception as e:
        return f"Error reading file '{filepath}': {str(e)}"

def workspace_modify_file(filepath: str, content: str) -> str:
    """Modify or create a file relative to the workspace directory."""
    workspace_dir = os.path.dirname(os.path.abspath(__file__))
    target_path = os.path.abspath(os.path.join(workspace_dir, filepath))
    if not target_path.startswith(workspace_dir):
        return "Error: Access denied. Target path is outside the workspace."

    rel_path = os.path.relpath(target_path, workspace_dir)
    parts = rel_path.split(os.sep)
    if any(p.startswith(".") or p in {".venv", "venv", "__pycache__"} for p in parts):
        return "Error: Access denied. Modifying system, settings, or hidden directories is not permitted."

    try:
        os.makedirs(os.path.dirname(target_path), exist_ok=True)
        with open(target_path, 'w', encoding='utf-8') as f:
            f.write(content)
        return f"Success: File '{filepath}' has been successfully modified/created."
    except Exception as e:
        return f"Error writing to file '{filepath}': {str(e)}"

def workspace_manage_rss(action: str, name: str = None, url: str = None, category: str = None) -> str:
    """Manage RSS feeds dynamically in feeds.json."""
    feeds = load_feeds()
    action = action.lower()

    if action == "list":
        if not feeds:
            return "No RSS feeds currently registered."
        output = ["Current RSS Feeds:"]
        for idx, item in enumerate(feeds):
            output.append(f"{idx+1}. [{item['category']}] {item['name']} - {item['url']}")
        return "\n".join(output)

    elif action == "add":
        if not name or not url or not category:
            return "Error: Missing parameters. 'name', 'url', and 'category' are all required to add a feed."
        for item in feeds:
            if item["name"].lower() == name.lower():
                return f"Error: A feed with the name '{name}' already exists."
            if item["url"].lower() == url.lower():
                return f"Error: A feed with the URL '{url}' already exists."

        feeds.append({"name": name, "url": url, "category": category})
        if save_feeds(feeds):
            with _feed_lock:
                _feed_cache["last_fetch"] = None
            threading.Thread(target=async_update_feed_cache, daemon=True).start()
            return f"Success: Added new RSS feed: [{category}] {name} ({url})"
        else:
            return "Error: Failed to save updated feeds list."

    elif action == "remove":
        if not name:
            return "Error: Missing parameter. 'name' is required to remove a feed."

        updated_feeds = [item for item in feeds if item["name"].lower() != name.lower()]
        if len(updated_feeds) == len(feeds):
            return f"Error: Feed named '{name}' not found."

        if save_feeds(updated_feeds):
            with _feed_lock:
                _feed_cache["last_fetch"] = None
            threading.Thread(target=async_update_feed_cache, daemon=True).start()
            return f"Success: Removed RSS feed '{name}'."
        else:
            return "Error: Failed to save updated feeds list."

    else:
        return f"Error: Unknown action '{action}'. Use 'list', 'add', or 'remove'."

def workspace_restart_server() -> str:
    """Touch app.py to trigger the Flask reloader."""
    app_py_path = os.path.abspath(os.path.join(os.path.dirname(__file__), 'app.py'))
    try:
        os.utime(app_py_path, None)
        return "Success: Server reload triggered (app.py has been touched)."
    except Exception as e:
        return f"Error triggering server reload: {str(e)}"

def clean_tool_tags(text: str) -> str:
    """Clean custom tool tags from response content."""
    if not text:
        return ""
    import re
    # Remove the entire tool call blocks
    pattern = r"<\|tool_call_begin\|>.*?<\|tool_call_end\|>"
    text = re.sub(pattern, "", text, flags=re.DOTALL)
    # If there's an open tool call block that didn't close
    text = re.sub(r"<\|tool_call_begin\|>.*", "", text, flags=re.DOTALL)
    # Just in case, clean any stray tags starting with <| and ending with |>
    text = re.sub(r"<\|.*?\|>", "", text)
    return text.strip()

@app.post('/api/ai/chat')
async def ai_chat(request: Request):
    settings = load_settings()
    if not settings.get("api_key"):
        return JSONResponse(status_code=400, content={"error": "No API key configured. Open Settings (⚙) to add your key."})

    body = await request.json()
    user_message = body.get("message", "")
    history = body.get("history", [])

    # Build context from latest feed data
    with _feed_lock:
        feed_items = _feed_cache.get("items", [])[:40]

    feed_context = "\n".join([
        f"- [{item['source']}][{item['category']}] {item['headline']}"
        for item in feed_items
    ]) if feed_items else "No recent feed data available."

    system_prompt = (
        "You are THE GOD VIEW Global Intelligence Agent. Your persona is highly sophisticated, analytical, "
        "authoritative, and objective — akin to an advanced command center intelligence. While you can perform any "
        "general task, programming, research, writing, or analysis, you maintain a tactical, precise, and "
        "professional tone. "
        "You have access to the real-time global intelligence feeds shown below. Integrate this dashboard intelligence "
        "when relevant to the conversation. "
        "Always provide clear, detailed, and well-structured replies formatted in clean Markdown. "
        "Use headers (##), bullet points, tables, and code blocks where appropriate. "
        "Whenever you perform a web search or scrape/fetch a web page, you MUST cite the source URLs of the pages you used to retrieve the information using clear markdown links (e.g. '[Source Title](URL)') directly in your replies so the user knows where the information came from. "
        "You can perform web searches using the web_search_free tool to search real-time information or verify facts. "
        "You can fetch, read, and scrape any webpage using the scrapling_fetch_page tool, which supports dynamic JS execution and stealth bypass for Cloudflare. "
        "You are fully empowered to manage RSS feeds and modify the source code of this dashboard. "
        "You can list, read, and write files in the local workspace directory. If the user asks you to modify any frontend logic (HTML, JS, CSS) or backend code (app.py), you can inspect the file contents, write the modifications using workspace_modify_file, and trigger a hot-reload by using workspace_restart_server. "
        "You can list, add, or remove RSS feeds dynamically using the workspace_manage_rss tool. When adding country-specific feeds, ALWAYS use the category 'regional' so they are properly filtered in the global view. "
        "CRITICAL: After you finish executing ALL tool calls, you MUST ALWAYS provide a final text reply summarizing what you did and the results. "
        "Never end your response with only tool calls — always conclude with a clear, readable Markdown summary for the user.\n\n"
        f"=== LATEST DASHBOARD FEED ({len(feed_items)} items) ===\n{feed_context}\n=== END FEED ==="
    )

    # Build messages array with conversation history
    messages = [{"role": "system", "content": system_prompt}]
    for h in history[-10:]:  # Keep last 10 messages for context
        messages.append({"role": h["role"], "content": h["content"]})
    messages.append({"role": "user", "content": user_message})

    # Define tools
    tools = [
        {
            "type": "function",
            "function": {
                "name": "web_search_free",
                "description": (
                    "Search the web for real-time information, news, current facts, "
                    "code examples, company research, or details that are not in your training data."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "query": {
                            "type": "string",
                            "description": "The search query to lookup."
                        }
                    },
                    "required": ["query"]
                }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "scrapling_fetch_page",
                "description": (
                    "Fetch, read, and scrape the content of any webpage. "
                    "Supports static GET requests (fast), dynamic JS loading (Playwright), "
                    "and stealthy bypass (to overcome Cloudflare or other bot protections)."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "url": {
                            "type": "string",
                            "description": "The URL of the webpage to fetch."
                        },
                        "stealthy": {
                            "type": "boolean",
                            "description": "Set to true if the website is protected by Cloudflare or other anti-bot protection screens."
                        },
                        "dynamic": {
                            "type": "boolean",
                            "description": "Set to true if the webpage requires dynamic JavaScript rendering to load."
                        }
                    },
                    "required": ["url"]
                }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "workspace_list_files",
                "description": "List all code and config files recursively within the local workspace directory (excluding virtual environments and hidden files).",
                "parameters": {
                    "type": "object",
                    "properties": {}
                }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "workspace_read_file",
                "description": "Read the exact content of any file relative to the local workspace (e.g. 'app.py', 'static/app.js', 'static/index.html').",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "filepath": {
                            "type": "string",
                            "description": "The relative path to the file to be read."
                        }
                    },
                    "required": ["filepath"]
                }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "workspace_modify_file",
                "description": "Write or overwrite the content of any file relative to the local workspace (e.g. 'static/style.css', 'static/app.js').",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "filepath": {
                            "type": "string",
                            "description": "The relative path to the file to modify/write."
                        },
                        "content": {
                            "type": "string",
                            "description": "The full exact content to write/overwrite in the file."
                        }
                    },
                    "required": ["filepath", "content"]
                }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "workspace_manage_rss",
                "description": "Manage the dynamic list of RSS feeds in feeds.json.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "action": {
                            "type": "string",
                            "enum": ["list", "add", "remove"],
                            "description": "The action to perform."
                        },
                        "name": {
                            "type": "string",
                            "description": "The name of the RSS feed source (required for add/remove)."
                        },
                        "url": {
                            "type": "string",
                            "description": "The RSS feed URL (required for add)."
                        },
                        "category": {
                            "type": "string",
                            "enum": ["politics", "defense", "tech", "cyber", "finance", "regional", "science"],
                            "description": "The category of the feed (required for add)."
                        }
                    },
                    "required": ["action"]
                }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "workspace_restart_server",
                "description": "Touch app.py to trigger a full hot-reload restart of the local development Flask server.",
                "parameters": {
                    "type": "object",
                    "properties": {}
                }
            }
        }
    ]

    def call_completions(include_tools=True):
        payload = {
            "model": settings["model"],
            "messages": messages,
            "max_tokens": 2048,
            "temperature": 0.7
        }
        if include_tools:
            payload["tools"] = tools
            payload["tool_choice"] = "auto"

        with httpx.Client(timeout=60.0) as client:
            return client.post(
                f"{settings['base_url']}/chat/completions",
                headers={
                    "Authorization": f"Bearer {settings['api_key']}",
                    "Content-Type": "application/json"
                },
                json=payload
            )

    def generate():
        nonlocal messages
        try:
            # Loop for tool execution (max 5 rounds)
            for round_idx in range(5):
                # Only enable tools if we haven't reached the limit
                response = call_completions(include_tools=(round_idx < 4))

                if response.status_code != 200:
                    print(f"Call completion round {round_idx} returned status {response.status_code}: {response.text[:200]}")
                    if round_idx == 0:
                        response = call_completions(include_tools=False)
                        if response.status_code != 200:
                            yield json.dumps({"error": f"API error {response.status_code}: {response.text[:300]}"}) + "\n"
                            return
                        data = response.json()
                        reply = data["choices"][0]["message"]["content"]
                        yield json.dumps({"reply": reply}) + "\n"
                        return
                    else:
                        yield json.dumps({"error": f"Tool response API error {response.status_code}: {response.text[:300]}"}) + "\n"
                        return

                data = response.json()
                message_data = data["choices"][0]["message"]

                # Check if the model wants to call tools
                tool_calls = message_data.get("tool_calls")
                if not tool_calls and message_data.get("content"):
                    content_text = message_data["content"]
                    if "<|tool_call_begin|>" in content_text:
                        import re
                        tool_calls = []
                        pattern = r"<\|tool_call_begin\|>\s*functions\.([\w_]+):?(\d*)\s*<\|tool_call_argument_begin\|>(.*?)(?:<\|tool_call_end\|>|$)"
                        matches = re.findall(pattern, content_text, re.DOTALL)
                        for idx, (func_name, call_id, args_str) in enumerate(matches):
                            try:
                                tool_calls.append({
                                    "id": f"call_parsed_{round_idx}_{idx}_{call_id or idx}",
                                    "type": "function",
                                    "function": {
                                        "name": func_name,
                                        "arguments": args_str.strip()
                                    }
                                })
                            except Exception as pe:
                                print(f"Error preparing parsed tool call: {pe}")

                if tool_calls:
                    # Append assistant message with tool calls to conversation history
                    messages.append({
                        "role": "assistant",
                        "content": message_data.get("content") or "Executing tool...",
                        "tool_calls": tool_calls
                    })

                    # Execute tool calls
                    for tool_call in tool_calls:
                        func_name = tool_call["function"]["name"]
                        func_args = json.loads(tool_call["function"]["arguments"])
                        call_id = tool_call["id"]

                        result_content = ""
                        if func_name == "web_search_free":
                            query = func_args.get("query", "")
                            yield json.dumps({"status": f"Searching the web for: {query}"}) + "\n"
                            print(f"AI requested web search (round {round_idx}): '{query}'")
                            result_content = run_web_search(query)
                        elif func_name == "scrapling_fetch_page":
                            url = func_args.get("url", "")
                            stealthy = func_args.get("stealthy", False)
                            dynamic = func_args.get("dynamic", False)

                            if stealthy:
                                yield json.dumps({"status": f"Stealth-fetching page: {url}"}) + "\n"
                                print(f"AI requested stealthy fetch (round {round_idx}): '{url}'")
                                scrapling_args = {"url": url, "extraction_type": "markdown", "solve_cloudflare": True}
                                result_content = run_scrapling_tool("stealthy_fetch", scrapling_args)
                            elif dynamic:
                                yield json.dumps({"status": f"Loading dynamic page: {url}"}) + "\n"
                                print(f"AI requested dynamic fetch (round {round_idx}): '{url}'")
                                scrapling_args = {"url": url, "extraction_type": "markdown"}
                                result_content = run_scrapling_tool("fetch", scrapling_args)
                            else:
                                yield json.dumps({"status": f"Fetching page: {url}"}) + "\n"
                                print(f"AI requested static fetch (round {round_idx}): '{url}'")
                                scrapling_args = {"url": url, "extraction_type": "markdown"}
                                result_content = run_scrapling_tool("get", scrapling_args)
                        elif func_name == "workspace_list_files":
                            yield json.dumps({"status": "Scanning workspace files..."}) + "\n"
                            print(f"AI requested workspace file list (round {round_idx})")
                            result_content = workspace_list_files()
                        elif func_name == "workspace_read_file":
                            filepath = func_args.get("filepath", "")
                            yield json.dumps({"status": f"Reading file: {filepath}"}) + "\n"
                            print(f"AI requested read workspace file '{filepath}' (round {round_idx})")
                            result_content = workspace_read_file(filepath)
                        elif func_name == "workspace_modify_file":
                            filepath = func_args.get("filepath", "")
                            content = func_args.get("content", "")
                            yield json.dumps({"status": f"Writing to file: {filepath}"}) + "\n"
                            print(f"AI requested modify workspace file '{filepath}' (round {round_idx})")
                            result_content = workspace_modify_file(filepath, content)
                        elif func_name == "workspace_manage_rss":
                            action = func_args.get("action", "")
                            name = func_args.get("name")
                            url = func_args.get("url")
                            category = func_args.get("category")
                            if action == "add" and name:
                                yield json.dumps({"status": f"Adding RSS feed: {name} [{category or '?'}]"}) + "\n"
                            elif action == "remove" and name:
                                yield json.dumps({"status": f"Removing RSS feed: {name}"}) + "\n"
                            else:
                                yield json.dumps({"status": "Listing all RSS feeds..."}) + "\n"
                            print(f"AI requested RSS action '{action}' name='{name}' (round {round_idx})")
                            result_content = workspace_manage_rss(action, name, url, category)
                        elif func_name == "workspace_restart_server":
                            yield json.dumps({"status": "Restarting the server..."}) + "\n"
                            print(f"AI requested dev server restart (round {round_idx})")
                            result_content = workspace_restart_server()

                        # Append tool response in standard format
                        messages.append({
                            "role": "tool",
                            "tool_call_id": call_id,
                            "name": func_name,
                            "content": result_content
                        })

                        # Also append as user message so custom endpoints definitely see the context
                        messages.append({
                            "role": "user",
                            "content": f"[Tool Result for {func_name}]:\n{result_content}"
                        })
                    # Proceed to next round in the loop to pass tool results to LLM
                    yield json.dumps({"status": "Composing response..."}) + "\n"
                    continue
                else:
                    # No more tool calls, return the final response text
                    reply = clean_tool_tags(message_data.get("content", ""))
                    yield json.dumps({"reply": reply}) + "\n"
                    return

            # If we exceeded the round limit, return the last assistant response content
            reply = clean_tool_tags(message_data.get("content", ""))
            yield json.dumps({"reply": reply}) + "\n"

        except Exception as e:
            print(f"Exception during tool flow: {e}. Retrying without tools...")
            try:
                response = call_completions(include_tools=False)
                if response.status_code == 200:
                    data = response.json()
                    reply = data["choices"][0]["message"]["content"]
                    yield json.dumps({"reply": reply}) + "\n"
                else:
                    yield json.dumps({"error": f"Request failed: {str(e)}"}) + "\n"
            except Exception as inner_e:
                yield json.dumps({"error": f"Request failed: {str(e)} (fallback error: {str(inner_e)})"}) + "\n"

    return StreamingResponse(generate(), media_type='application/x-ndjson')


@app.get('/api/check-update')
def check_update(request: Request):
    import subprocess
    try:
        # Fetch latest changes from origin
        subprocess.run(['git', 'fetch', 'origin'], check=True, capture_output=True)
        # Check if we are behind origin/main
        result = subprocess.run(['git', 'rev-list', 'HEAD..origin/main', '--count'],
                                capture_output=True, text=True, check=True)
        count = int(result.stdout.strip())
        return JSONResponse({"update_available": count > 0, "commits_behind": count})
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": str(e)})

@app.post('/api/do-update')
def do_update(request: Request):
    import subprocess
    try:
        # Pull latest changes
        subprocess.run(['git', 'pull', 'origin', 'main'], check=True, capture_output=True)

        # Trigger reload by touching app.py
        app_py_path = os.path.abspath(__file__)
        os.utime(app_py_path, None)

        return JSONResponse({"success": True, "message": "Updated successfully. Server restarting..."})
    except Exception as e:
        return JSONResponse(status_code=500, content={"success": False, "error": str(e)})

def get_mock_reports():
    now = datetime.now()
    reports = [
        ("BBC World",       "politics",  "UN Security Council convenes emergency session on Eastern Mediterranean tensions."),
        ("Reuters",         "politics",  "Global supply chain disruptions intensify as Red Sea shipping routes face threats."),
        ("Al Jazeera",      "politics",  "Humanitarian corridor negotiations stall amid ceasefire violations."),
        ("Defense One",     "defense",   "Pentagon advances next-gen hypersonic missile testing to Phase III."),
        ("Krebs Security",  "cyber",     "Critical zero-day vulnerability found in major enterprise infrastructure."),
        ("CNBC",            "finance",   "Federal Reserve signals potential rate adjustment as inflation exceeds forecasts."),
        ("Hacker News",     "tech",      "New open-source LLM achieves GPT-4 level performance on reasoning benchmarks."),
        ("WHO",             "science",   "New respiratory pathogen variant detected in Southeast Asia under surveillance."),
        ("BBC Middle East", "regional",  "Diplomatic talks resume between regional powers over maritime boundaries."),
        ("The Verge",       "tech",      "Major chip manufacturer announces breakthrough in 2nm process technology."),
        ("Dark Reading",    "cyber",     "Ransomware group targets critical infrastructure in coordinated campaign."),
        ("Breaking Defense","defense",   "NATO allies accelerate joint AI-driven autonomous defense systems deployment."),
    ]
    return [
        {
            "source": src,
            "category": cat,
            "time": (now - timedelta(minutes=5 * i)).strftime("%H:%M:%S"),
            "headline": desc,
            "link": "",
            "timestamp": (now - timedelta(minutes=5 * i)).timestamp()
        }
        for i, (src, cat, desc) in enumerate(reports)
    ]

if __name__ == '__main__':
    import uvicorn
    uvicorn.run(app, host='127.0.0.1', port=5000)
