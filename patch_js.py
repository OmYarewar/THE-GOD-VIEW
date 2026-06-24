import re

with open('/app/static/app.js', 'r') as f:
    js = f.read()

# Add notification function
notif_func = """
// ===== NOTIFICATIONS =====
function showNotification(msg, type="info", persistent=false, customContent=null) {
    const container = document.getElementById("notification-container");
    if (!container) return;

    const notif = document.createElement("div");
    notif.className = `sys-notification ${type}`;

    let icon = "ℹ️";
    if (type === "success") icon = "✅";
    if (type === "warning") icon = "⚠️";
    if (type === "error") icon = "❌";

    let innerContent = customContent ? customContent : `<div class="notif-content">${esc(msg)}</div>`;

    notif.innerHTML = `
        <span class="notif-icon">${icon}</span>
        ${innerContent}
        <button class="notif-close">&times;</button>
    `;

    container.appendChild(notif);

    const closeBtn = notif.querySelector(".notif-close");
    closeBtn.onclick = () => {
        notif.classList.add("closing");
        setTimeout(() => notif.remove(), 300);
    };

    if (!persistent) {
        setTimeout(() => {
            if (notif.parentNode) {
                notif.classList.add("closing");
                setTimeout(() => { if (notif.parentNode) notif.remove(); }, 300);
            }
        }, 5000);
    }
}

"""

if "// ===== NOTIFICATIONS =====" not in js:
    # insert after the first comment block or at top
    js = notif_func + "\n" + js


# Modify selectCountry
old_select = """    // Auto-prompt AI analyst
    const autoPrompt = `Please find the latest RSS feed for news in ${name}. If you find a good one, add it to the regional category using workspace_manage_rss.`;
    const aiInput = document.getElementById("ai-input");
    if(aiInput && !document.getElementById("ai-send-btn").disabled) {
        aiInput.value = autoPrompt;
        setTimeout(() => {
            switchTab("ai");
            sendAIMessage();
        }, 500);
    }"""

new_select = """    // Auto-prompt AI analyst in background
    runBackgroundCountryScan(name);"""

js = js.replace(old_select, new_select)


# Add runBackgroundCountryScan function
bg_scan_func = """
async function runBackgroundCountryScan(countryName) {
    const prompt = `Please find the latest RSS feed for news in ${countryName}. If you find a good one, add it to the regional category using workspace_manage_rss.`;

    showNotification(`Scan began for ${countryName}...`, "info", true);

    let addedFeeds = 0;
    try {
        const res = await fetch("/api/ai/chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ message: prompt, history: [] }) // Empty history for isolated background task
        });

        if (!res.ok) {
            throw new Error(`Server error ${res.status}`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
            const { value, done } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\\n");
            buffer = lines.pop();

            for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed) continue;

                try {
                    const data = JSON.parse(trimmed);
                    if (data.status) {
                        // Check if a tool call was to add a feed
                        if (data.status.includes("Adding RSS feed")) {
                            addedFeeds++;
                        }
                    }
                } catch (e) {}
            }
        }

        // Remove the persistent scan notification by simulating close on first info notification that says 'Scan began'
        const notifs = document.querySelectorAll('.sys-notification.info .notif-content');
        notifs.forEach(n => {
            if (n.textContent.includes(`Scan began for ${countryName}`)) {
                n.closest('.sys-notification').querySelector('.notif-close').click();
            }
        });

        if (addedFeeds > 0) {
            showNotification(`Found ${addedFeeds} feed(s) for ${countryName}. Server restarting & loading...`, "success");
            // Automatically refresh feeds after a short delay
            setTimeout(fetchFeed, 2000);
        } else {
            const customContent = `
                <div class="notif-content">
                    <div>No feeds found for ${countryName}.</div>
                    <button class="ai-scan-btn" onclick="openAIForTopic('${countryName}')">
                        ⚡ AI Scan Topic
                    </button>
                </div>
            `;
            showNotification("", "warning", true, customContent);
        }

    } catch (e) {
        console.error("Background scan error:", e);
        showNotification(`Error scanning for ${countryName} feeds.`, "error");
    }
}

function openAIForTopic(topic) {
    const aiInput = document.getElementById("ai-input");
    if (aiInput) {
        aiInput.value = `Can you do a deep search for news RSS feeds regarding ${topic}?`;
        switchTab("ai");
        sendAIMessage();
    }
}
"""

if "runBackgroundCountryScan" not in js:
    js = js + "\n" + bg_scan_func

with open('/app/static/app.js', 'w') as f:
    f.write(js)
