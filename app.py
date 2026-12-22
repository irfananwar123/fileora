import os

from fileora import create_app

app = create_app()

if __name__ == "__main__":
    # Render injects PORT; Gunicorn normally calls `app:app` directly.
    port = int(os.environ.get("PORT") or os.environ.get("FILEORA_PORT") or "5000")
    app.run(host="0.0.0.0", port=port, debug=False, threaded=True)
