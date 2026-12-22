import os

from fileora import create_app

app = create_app()

if __name__ == "__main__":
    port = int(os.environ.get("FILEORA_PORT", "5000"))
    app.run(host="127.0.0.1", port=port, debug=True, threaded=True)
