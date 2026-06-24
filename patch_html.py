with open('/app/static/index.html', 'r') as f:
    content = f.read()

notif_html = """
    <!-- ===== NOTIFICATIONS ===== -->
    <div id="notification-container"></div>
"""

content = content.replace("    <script src=\"/static/app.js\"></script>", notif_html + "\n    <script src=\"/static/app.js\"></script>")

with open('/app/static/index.html', 'w') as f:
    f.write(content)
