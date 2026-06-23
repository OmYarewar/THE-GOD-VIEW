# THE GOD VIEW — Global Intelligence Dashboard

THE GOD VIEW is a premium, high-fidelity real-time intelligence monitoring dashboard. It combines live geospatial telemetry, dynamic RSS news aggregation, and a fully integrated AI Analyst Agent capable of self-modifying the system, fetching/scraping web pages, and assisting in general tasks.

![Dashboard Preview](static/preview.png) *(Note: Placeholder link for visual documentation)*

---

## 🌟 Key Features

1. **Global Geospatial Telemetry**:
   - Interactive SVG/GeoJSON vector map visualizing threat zones, geopolitical corridors, and active surveillance nodes.
   - Real-time global seismic monitoring utilizing the live USGS Earthquake API.
2. **Dynamic Live RSS Aggregation**:
   - Aggregates multi-niche feed channels (Politics, Defense, Tech, Cyber, Finance, Regional, Science) dynamically persisted in `feeds.json`.
   - **High-Performance Non-Blocking Caching**: Feed request response times are optimized to `<5ms`. Expired cache cycles spawn asynchronous background fetch workers, ensuring a zero-lag user experience.
3. **AI Analyst Agent**:
   - Interactive chat assistant with custom personality modeling (highly analytical, precise, command-center persona).
   - Multi-turn tool calling loop supporting web search, web page fetching (including Cloudflare/WAF bypass via stealthy Scraping integration), feed manipulation, and direct workspace modification.
   - Streamed NDJSON responses with real-time status logging and clean message markdown styling.
4. **Chat Session Manager**:
   - Dropdown manager to switch, create, and delete multiple localized chat sessions, fully persisted in `localStorage`.

---

## 🛠️ Technology Stack

- **Backend**: Python 3, Flask, `httpx`, `feedparser`, ThreadPool execution.
- **Frontend**: HTML5, Vanilla CSS (Premium Cyberpunk/Glassmorphic dark design system), Vanilla JavaScript (Modular ES6 architecture), Leaflet.js map layer.
- **AI Integrations**: Custom OpenAI-compatible completions endpoints (e.g., Moonshot Kimi models) featuring full structured tool calling capability.

---

## 🚀 Getting Started

### Prerequisites
- Python 3.8+ installed on your system.
- An API Key for the configured AI Model.

### Installation

1. **Clone the Repository**:
   ```bash
   git clone https://github.com/<your-username>/THE-GOD-VIEW.git
   cd THE-GOD-VIEW
   ```

2. **Configure Virtual Environment**:
   ```bash
   python3 -m venv .venv
   source .venv/bin/activate  # On Windows, use `.venv\Scripts\activate`
   ```

3. **Install Dependencies**:
   Ensure you have the required packages:
   ```bash
   pip install flask httpx feedparser jinja2
   ```

4. **Add AI Model Settings**:
   Create a `.ai_settings.json` file in the root directory (do not commit this file to keep your credentials safe):
   ```json
   {
     "api_key": "your-api-key-here",
     "base_url": "https://integrate.api.nvidia.com/v1",
     "model": "moonshotai/kimi-k2.6"
   }
   ```

### Running the Application

Start the Flask development server:
```bash
.venv/bin/python3 app.py
```

Open your browser and navigate to:
```
http://127.0.0.1:5000/
```

---

## 🔒 Security & Privacy

This repository uses `.gitignore` to prevent committing configuration details and security keys. Make sure your personal `.ai_settings.json` is never pushed to public repositories to protect your API keys.
