# THE GOD VIEW — Global Intelligence Dashboard

![Version](https://img.shields.io/badge/version-v1.0.0-blue.svg)
![Python](https://img.shields.io/badge/python-3.8+-green.svg)
![Flask](https://img.shields.io/badge/flask-3.0.3-lightgrey.svg)
![License](https://img.shields.io/badge/license-MIT-blue.svg)

**THE GOD VIEW** is a premium, high-fidelity real-time intelligence monitoring dashboard. It combines live geospatial telemetry, dynamic RSS news aggregation, and a fully integrated AI Analyst Agent capable of self-modifying the system, fetching/scraping web pages, and assisting in general tasks.

---

## 📑 Table of Contents

- [🌟 Key Features](#-key-features)
- [🛠️ Technology Stack](#-technology-stack)
- [🚀 Getting Started](#-getting-started)
  - [Prerequisites](#prerequisites)
  - [Installation & Running](#installation--running)
- [🔒 Security & Privacy](#-security--privacy)
- [📄 License](#-license)

---

## 🌟 Key Features

1. **Global Geospatial Telemetry**
   - Interactive SVG/GeoJSON vector map visualizing threat zones, geopolitical corridors, and active surveillance nodes.
   - Real-time global seismic monitoring utilizing the live USGS Earthquake API.

2. **Dynamic Live RSS Aggregation**
   - Aggregates multi-niche feed channels (Politics, Defense, Tech, Cyber, Finance, Regional, Science) dynamically persisted in `feeds.json`.
   - **High-Performance Non-Blocking Caching**: Feed request response times are optimized to `<5ms`. Expired cache cycles spawn asynchronous background fetch workers, ensuring a zero-lag user experience.

3. **AI Analyst Agent**
   - Interactive chat assistant with custom personality modeling (highly analytical, precise, command-center persona).
   - Multi-turn tool calling loop supporting web search, web page fetching (including Cloudflare/WAF bypass via stealthy Scraping integration), feed manipulation, and direct workspace modification.
   - Streamed NDJSON responses with real-time status logging and clean message markdown styling.

4. **Chat Session Manager**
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

### Installation & Running

We have provided a convenient shell script to automate the entire setup process.

1. **Clone the Repository**:
   ```bash
   git clone https://github.com/<your-username>/THE-GOD-VIEW.git
   cd THE-GOD-VIEW
   ```

2. **Add AI Model Settings**:
   Create a `.ai_settings.json` file in the root directory (do not commit this file to keep your credentials safe):
   ```json
   {
     "api_key": "your-api-key-here",
     "base_url": "https://integrate.api.nvidia.com/v1",
     "model": "moonshotai/kimi-k2.6"
   }
   ```

3. **Run the Application**:
   Simply execute the start script. It will automatically create a virtual environment, install dependencies from `requirements.txt`, and start the Flask development server.
   ```bash
   ./run.sh
   ```

4. **Access the Dashboard**:
   Open your browser and navigate to:
   ```
   http://127.0.0.1:5000/
   ```

---

## 🔒 Security & Privacy

This repository uses `.gitignore` to prevent committing configuration details and security keys. Make sure your personal `.ai_settings.json` is never pushed to public repositories to protect your API keys.

---

## 📄 License

This project is licensed under the MIT License - see the LICENSE file for details.
