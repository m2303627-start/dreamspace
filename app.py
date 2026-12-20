from flask import Flask, render_template, request, jsonify, url_for, send_from_directory
from werkzeug.utils import secure_filename
from pathlib import Path
import sqlite3
import uuid
import os

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "dreamspace.db"
UPLOAD_DIR = BASE_DIR / "uploads"
ALLOWED_EXTENSIONS = {"png", "jpg", "jpeg", "webp", "gif"}
MAX_IMAGE_SIZE = 5 * 1024 * 1024  # 5 MB

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = MAX_IMAGE_SIZE + 1024 * 1024


def get_db():
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    return connection


def init_db():
    UPLOAD_DIR.mkdir(exist_ok=True)
    with get_db() as db:
        db.execute("""
            CREATE TABLE IF NOT EXISTS cards (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                caption TEXT DEFAULT '',
                category TEXT NOT NULL,
                image TEXT NOT NULL,
                completed INTEGER NOT NULL DEFAULT 0,
                pos_x REAL DEFAULT NULL,
                pos_y REAL DEFAULT NULL,
                z_index INTEGER DEFAULT 1,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """)
        # Миграция: добавить колонки позиции, если их ещё нет
        cols = {row[1] for row in db.execute("PRAGMA table_info(cards)").fetchall()}
        if "pos_x" not in cols:
            db.execute("ALTER TABLE cards ADD COLUMN pos_x REAL DEFAULT NULL")
        if "pos_y" not in cols:
            db.execute("ALTER TABLE cards ADD COLUMN pos_y REAL DEFAULT NULL")
        if "z_index" not in cols:
            db.execute("ALTER TABLE cards ADD COLUMN z_index INTEGER DEFAULT 1")


def allowed_file(filename):
    return "." in filename and filename.rsplit(".", 1)[1].lower() in ALLOWED_EXTENSIONS


def card_to_dict(row):
    card = dict(row)
    card["image_url"] = url_for("uploaded_file", filename=card["image"])
    card["completed"] = bool(card["completed"])
    return card


@app.route("/")
def index():
    return render_template("index.html")


@app.get("/uploads/<path:filename>")
def uploaded_file(filename):
    return send_from_directory(UPLOAD_DIR, filename)


@app.get("/api/cards")
def list_cards():
    with get_db() as db:
        rows = db.execute(
            "SELECT id, title, caption, category, image, completed, pos_x, pos_y, z_index "
            "FROM cards ORDER BY z_index ASC, id DESC"
        ).fetchall()
    return jsonify([card_to_dict(row) for row in rows])


@app.post("/api/cards")
def add_card():
    title = (request.form.get("title") or "").strip()
    caption = (request.form.get("caption") or "").strip()
    category = (request.form.get("category") or "Мечты").strip()
    image = request.files.get("image")

    if not title:
        return jsonify({"error": "Добавь подпись к карточке."}), 400
    if not image or not image.filename:
        return jsonify({"error": "Выбери изображение для карточки."}), 400
    if len(title) > 100 or len(caption) > 400:
        return jsonify({"error": "Текст слишком длинный."}), 400
    if not allowed_file(image.filename):
        return jsonify({"error": "Поддерживаются JPG, PNG, WEBP и GIF."}), 400

    extension = image.filename.rsplit(".", 1)[1].lower()
    filename = f"{uuid.uuid4().hex}.{extension}"
    safe_name = secure_filename(filename)
    image.save(UPLOAD_DIR / safe_name)

    try:
        with get_db() as db:
            # Новые карточки появляются чуть правее/ниже с небольшим разбросом
            count = db.execute("SELECT COUNT(*) FROM cards").fetchone()[0]
            base_x = 40 + (count % 4) * 40
            base_y = 40 + (count % 3) * 50
            cursor = db.execute(
                "INSERT INTO cards (title, caption, category, image, pos_x, pos_y, z_index) "
                "VALUES (?, ?, ?, ?, ?, ?, ?)",
                (title, caption, category, safe_name, base_x, base_y, count + 1)
            )
            row = db.execute(
                "SELECT id, title, caption, category, image, completed, pos_x, pos_y, z_index "
                "FROM cards WHERE id = ?",
                (cursor.lastrowid,)
            ).fetchone()
        return jsonify(card_to_dict(row)), 201
    except Exception:
        (UPLOAD_DIR / safe_name).unlink(missing_ok=True)
        raise


@app.patch("/api/cards/<int:card_id>")
def update_card(card_id):
    """Переключение статуса «воплощено» или обновление позиции."""
    data = request.get_json(silent=True) or {}
    with get_db() as db:
        row = db.execute(
            "SELECT id, completed, pos_x, pos_y, z_index FROM cards WHERE id = ?",
            (card_id,)
        ).fetchone()
        if row is None:
            return jsonify({"error": "Карточка не найдена."}), 404

        if "completed" in data or request.args.get("action") == "toggle":
            value = 0 if row["completed"] else 1
            db.execute("UPDATE cards SET completed = ? WHERE id = ?", (value, card_id))
            return jsonify({"id": card_id, "completed": bool(value)})

        # Обновление позиции и z-index
        pos_x = data.get("pos_x", row["pos_x"])
        pos_y = data.get("pos_y", row["pos_y"])
        z_index = data.get("z_index", row["z_index"])
        db.execute(
            "UPDATE cards SET pos_x = ?, pos_y = ?, z_index = ? WHERE id = ?",
            (pos_x, pos_y, z_index, card_id)
        )
        return jsonify({"id": card_id, "pos_x": pos_x, "pos_y": pos_y, "z_index": z_index})


@app.delete("/api/cards/<int:card_id>")
def delete_card(card_id):
    with get_db() as db:
        row = db.execute("SELECT image FROM cards WHERE id = ?", (card_id,)).fetchone()
        if row is None:
            return jsonify({"error": "Карточка не найдена."}), 404
        db.execute("DELETE FROM cards WHERE id = ?", (card_id,))
    (UPLOAD_DIR / row["image"]).unlink(missing_ok=True)
    return jsonify({"deleted": True})


@app.get("/health")
def health():
    return jsonify({"status": "ok", "application": "DreamSpace"})


if __name__ == "__main__":
    init_db()
    # host=0.0.0.0 нужен для удалённого доступа
    port = int(os.environ.get("PORT", 5000))
    app.run(host="0.0.0.0", port=port, debug=False)
