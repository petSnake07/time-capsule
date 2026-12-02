"""Shared LAN demo identities, groups and retained vlogs (no password authentication)."""
from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Optional
import json
import re
import secrets
import sqlite3
import smtplib
import time
import uuid
from email.message import EmailMessage

from fastapi import APIRouter, Form, Header, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field


class ProfileInput(BaseModel):
    name: str = Field(min_length=1, max_length=50)
    email: str = Field(min_length=3, max_length=254)
    birthday: str = ""


class LoginInput(BaseModel):
    email: str


class GroupInput(BaseModel):
    name: str = Field(default="Group", max_length=80)


class JoinInput(BaseModel):
    code: str = Field(min_length=1, max_length=20)


class InviteInput(BaseModel):
    emails: list[str] = Field(min_length=1, max_length=50)


class GroupUpdate(BaseModel):
    name: Optional[str] = Field(default=None, max_length=80)
    locked: Optional[bool] = None


class CaptionInput(BaseModel):
    caption: str = Field(max_length=70)


class DemoStore:
    def __init__(self, root: Path):
        self.root = root
        self.media = root / "media"
        self.media.mkdir(parents=True, exist_ok=True)
        self.database = root / "demo.sqlite3"
        with self.connect() as db:
            db.executescript("""
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS profiles (
                    id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
                    birthday TEXT NOT NULL, photo TEXT
                );
                CREATE TABLE IF NOT EXISTS groups (
                    id TEXT PRIMARY KEY, name TEXT NOT NULL, code TEXT NOT NULL UNIQUE,
                    creator_id TEXT NOT NULL REFERENCES profiles(id), locked INTEGER NOT NULL DEFAULT 0
                );
                CREATE TABLE IF NOT EXISTS members (
                    group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
                    user_id TEXT NOT NULL REFERENCES profiles(id), joined_at REAL NOT NULL,
                    PRIMARY KEY(group_id, user_id)
                );
                CREATE TABLE IF NOT EXISTS vlogs (
                    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES profiles(id),
                    captured_at TEXT NOT NULL, hour_key TEXT NOT NULL, caption TEXT NOT NULL,
                    file TEXT NOT NULL, UNIQUE(user_id, hour_key)
                );
                CREATE TABLE IF NOT EXISTS group_vlogs (
                    group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
                    vlog_id TEXT NOT NULL REFERENCES vlogs(id) ON DELETE CASCADE,
                    PRIMARY KEY(group_id, vlog_id)
                );
                CREATE TABLE IF NOT EXISTS group_invites (
                    group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
                    email TEXT NOT NULL,
                    invited_at REAL NOT NULL,
                    PRIMARY KEY(group_id, email)
                );
            """)

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.database, timeout=15)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        try:
            with db:
                yield db
        finally:
            db.close()

    @staticmethod
    def user(db, user_id):
        user = db.execute("SELECT * FROM profiles WHERE id=?", (user_id,)).fetchone()
        if user is None:
            raise HTTPException(401, "Create or resume a demo profile first.")
        return user

    @staticmethod
    def member(db, group_id, user_id):
        group = db.execute("SELECT g.* FROM groups g JOIN members m ON m.group_id=g.id WHERE g.id=? AND m.user_id=?", (group_id, user_id)).fetchone()
        if group is None:
            raise HTTPException(404, "This group is no longer available to your profile.")
        return group

    @staticmethod
    def profile(row, private=False):
        data = {"id": row["id"], "name": row["name"], "photoUri": f'/demo/profiles/{row["id"]}/photo?v={row["photo"]}' if row["photo"] else None}
        if private:
            data.update(email=row["email"], birthday=row["birthday"])
        return data

    def group(self, db, group_id):
        row = db.execute("SELECT * FROM groups WHERE id=?", (group_id,)).fetchone()
        members = db.execute("SELECT p.* FROM members m JOIN profiles p ON p.id=m.user_id WHERE m.group_id=? ORDER BY m.joined_at, p.id", (group_id,)).fetchall()
        return {"id": row["id"], "name": row["name"], "code": row["code"], "creatorId": row["creator_id"], "locked": bool(row["locked"]), "members": [self.profile(p) for p in members]}

    @staticmethod
    def vlog(row, user_id):
        return {"id": row["id"], "userId": row["user_id"], "author": row["author"], "capturedAt": row["captured_at"], "caption": row["caption"], "uri": f'/demo/vlogs/{row["id"]}/video?userId={user_id}'}


def create_demo_router(root: Path, validate_video: Callable[[Path], None]) -> APIRouter:
    store = DemoStore(root)
    router = APIRouter(prefix="/demo", tags=["LAN demo"])

    @router.post("/profiles", status_code=201)
    def create_profile(body: ProfileInput):
        name, email = body.name.strip(), body.email.strip().lower()
        if not name or "@" not in email:
            raise HTTPException(422, "Enter a name and a valid demo email.")
        user_id = str(uuid.uuid4())
        with store.connect() as db:
            try:
                db.execute("INSERT INTO profiles(id,name,email,birthday) VALUES(?,?,?,?)", (user_id, name, email, body.birthday))
            except sqlite3.IntegrityError:
                raise HTTPException(409, "That demo email already exists. Use Log In to resume it.")
            return store.profile(store.user(db, user_id), private=True)

    @router.post("/profiles/login")
    def login(body: LoginInput):
        with store.connect() as db:
            row = db.execute("SELECT * FROM profiles WHERE email=?", (body.email.strip().lower(),)).fetchone()
            if row is None:
                raise HTTPException(404, "No demo profile has that email. Create an account first.")
            return store.profile(row, private=True)

    @router.patch("/profiles/me")
    def update_profile(body: ProfileInput, x_demo_user: str = Header()):
        with store.connect() as db:
            store.user(db, x_demo_user)
            if not body.name.strip() or "@" not in body.email:
                raise HTTPException(422, "Enter a name and valid demo email.")
            try:
                db.execute("UPDATE profiles SET name=?,email=?,birthday=? WHERE id=?", (body.name.strip(), body.email.strip().lower(), body.birthday, x_demo_user))
            except sqlite3.IntegrityError:
                raise HTTPException(409, "That demo email belongs to another profile.")
            return store.profile(store.user(db, x_demo_user), private=True)

    @router.delete("/profiles/me")
    def delete_profile(x_demo_user: str = Header()):
        with store.connect() as db:
            profile = store.user(db, x_demo_user)
            photo = profile["photo"]
            owned_groups = db.execute("SELECT id FROM groups WHERE creator_id=?", (x_demo_user,)).fetchall()
            for group in owned_groups:
                db.execute("DELETE FROM groups WHERE id=?", (group["id"],))
            owned_vlogs = db.execute("SELECT id, file FROM vlogs WHERE user_id=?", (x_demo_user,)).fetchall()
            db.execute("DELETE FROM vlogs WHERE user_id=?", (x_demo_user,))
            db.execute("DELETE FROM members WHERE user_id=?", (x_demo_user,))
            db.execute("DELETE FROM profiles WHERE id=?", (x_demo_user,))
        for vlog in owned_vlogs:
            (store.media / vlog["file"]).unlink(missing_ok=True)
        if photo:
            (store.media / photo).unlink(missing_ok=True)
        return {"deleted": True}

    @router.put("/profiles/me/photo")
    def put_photo(file: UploadFile, x_demo_user: str = Header()):
        try:
            content = file.file.read(8 * 1024 * 1024 + 1)
        finally:
            file.file.close()
        if not content or len(content) > 8 * 1024 * 1024 or not (file.content_type or "").startswith("image/"):
            raise HTTPException(422, "Choose a profile image smaller than 8 MB.")
        # A new filename also invalidates cached avatars on other phones.
        extension = {"image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif", "image/gif": "gif"}.get(file.content_type)
        if not extension:
            raise HTTPException(422, "Choose a JPEG, PNG, WebP, GIF or HEIC profile image.")
        filename = f"photo-{uuid.uuid4()}.{extension}"
        with store.connect() as db:
            old = store.user(db, x_demo_user)["photo"]
            (store.media / filename).write_bytes(content)
            db.execute("UPDATE profiles SET photo=? WHERE id=?", (filename, x_demo_user))
            result = store.profile(store.user(db, x_demo_user), private=True)
        if old:
            (store.media / old).unlink(missing_ok=True)
        return result

    @router.delete("/profiles/me/photo")
    def remove_photo(x_demo_user: str = Header()):
        with store.connect() as db:
            old = store.user(db, x_demo_user)["photo"]
            db.execute("UPDATE profiles SET photo=NULL WHERE id=?", (x_demo_user,))
            result = store.profile(store.user(db, x_demo_user), private=True)
        if old:
            (store.media / old).unlink(missing_ok=True)
        return result

    @router.get("/profiles/{user_id}/photo")
    def get_photo(user_id: str):
        with store.connect() as db:
            photo = store.user(db, user_id)["photo"]
        if not photo:
            raise HTTPException(404, "No profile photo.")
        return FileResponse(store.media / photo)

    @router.get("/groups")
    def list_groups(x_demo_user: str = Header()):
        with store.connect() as db:
            store.user(db, x_demo_user)
            ids = db.execute("SELECT group_id FROM members WHERE user_id=? ORDER BY joined_at, group_id", (x_demo_user,)).fetchall()
            return [store.group(db, row[0]) for row in ids]

    @router.post("/groups", status_code=201)
    def create_group(body: GroupInput, x_demo_user: str = Header()):
        group_id = str(uuid.uuid4())
        with store.connect() as db:
            store.user(db, x_demo_user)
            # Retry a rare invite-code collision while keeping creation atomic.
            for _ in range(10):
                code = "".join(secrets.choice("ABCDEFGHJKLMNPQRSTUVWXYZ23456789") for _ in range(6))
                try:
                    db.execute("INSERT INTO groups(id,name,code,creator_id) VALUES(?,?,?,?)", (group_id, body.name.strip() or "Group", code, x_demo_user))
                    break
                except sqlite3.IntegrityError:
                    continue
            else:
                raise HTTPException(503, "Could not create a unique group code. Try again.")
            db.execute("INSERT INTO members VALUES(?,?,?)", (group_id, x_demo_user, time.time()))
            return store.group(db, group_id)

    @router.post("/groups/join")
    def join_group(body: JoinInput, x_demo_user: str = Header()):
        with store.connect() as db:
            store.user(db, x_demo_user)
            # Serialize the lock check and join against concurrent lock changes.
            db.execute("BEGIN IMMEDIATE")
            group = db.execute("SELECT * FROM groups WHERE code=?", (body.code.strip().upper(),)).fetchone()
            if group is None:
                raise HTTPException(404, "No group has that code.")
            existing = db.execute("SELECT 1 FROM members WHERE group_id=? AND user_id=?", (group["id"], x_demo_user)).fetchone()
            if not existing:
                if group["locked"]:
                    raise HTTPException(409, "This group is locked. Ask a member to unlock it first.")
                db.execute("INSERT INTO members VALUES(?,?,?)", (group["id"], x_demo_user, time.time()))
            return store.group(db, group["id"])

    @router.post("/groups/{group_id}/invites")
    def invite_to_group(group_id: str, body: InviteInput, x_demo_user: str = Header()):
        cleaned = sorted({email.strip().lower() for email in body.emails if "@" in email.strip()})
        if not cleaned:
            raise HTTPException(422, "Enter at least one valid email address.")
        with store.connect() as db:
            store.member(db, group_id, x_demo_user)
            group = db.execute("SELECT * FROM groups WHERE id=?", (group_id,)).fetchone()
            if group["creator_id"] != x_demo_user:
                raise HTTPException(403, "Only the group creator can send invitations.")
            creator = store.user(db, x_demo_user)
            for email in cleaned:
                db.execute("INSERT OR REPLACE INTO group_invites(group_id,email,invited_at) VALUES(?,?,?)", (group_id, email, time.time()))
            code = group["code"]

        public_url = __import__("os").environ.get("PUBLIC_APP_URL", "")
        subject = f"You're invited to join {group['name']} on TimeCapsule"
        message = f"{creator['name']} invited you to join {group['name']} on TimeCapsule.\n\nGroup ID: {code}\n\nOpen the app and choose Join with code to join this group."
        sent = 0
        smtp_host = __import__("os").environ.get("SMTP_HOST")
        if smtp_host:
            port = int(__import__("os").environ.get("SMTP_PORT", "587"))
            username = __import__("os").environ.get("SMTP_USERNAME", "")
            password = __import__("os").environ.get("SMTP_PASSWORD", "")
            sender = __import__("os").environ.get("SMTP_FROM", username or "noreply@timecapsule.app")
            with smtplib.SMTP(smtp_host, port, timeout=20) as server:
                if __import__("os").environ.get("SMTP_TLS", "1") != "0": server.starttls()
                if username: server.login(username, password)
                for email in cleaned:
                    invite = EmailMessage()
                    invite["Subject"], invite["From"], invite["To"] = subject, sender, email
                    invite.set_content(message + (f"\n\nApp: {public_url}" if public_url else ""))
                    server.send_message(invite)
                    sent += 1
        return {"groupId": group_id, "code": code, "invited": len(cleaned), "sent": sent, "emailConfigured": bool(smtp_host)}

    @router.get("/groups/{group_id}")
    def get_group(group_id: str, x_demo_user: str = Header()):
        with store.connect() as db:
            store.member(db, group_id, x_demo_user)
            return store.group(db, group_id)

    @router.patch("/groups/{group_id}")
    def update_group(group_id: str, body: GroupUpdate, x_demo_user: str = Header()):
        with store.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            store.member(db, group_id, x_demo_user)
            if body.name is not None:
                db.execute("UPDATE groups SET name=? WHERE id=?", (body.name.strip() or "Group", group_id))
            if body.locked is not None:
                db.execute("UPDATE groups SET locked=? WHERE id=?", (int(body.locked), group_id))
            return store.group(db, group_id)

    @router.post("/groups/{group_id}/leave")
    def leave_group(group_id: str, x_demo_user: str = Header()):
        with store.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            store.member(db, group_id, x_demo_user)
            db.execute("DELETE FROM group_vlogs WHERE group_id=? AND vlog_id IN (SELECT id FROM vlogs WHERE user_id=?)", (group_id, x_demo_user))
            db.execute("DELETE FROM members WHERE group_id=? AND user_id=?", (group_id, x_demo_user))
            if not db.execute("SELECT 1 FROM members WHERE group_id=?", (group_id,)).fetchone():
                db.execute("DELETE FROM groups WHERE id=?", (group_id,))
        return {"ok": True}

    @router.delete("/groups/{group_id}")
    def delete_group(group_id: str, x_demo_user: str = Header()):
        with store.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            group = store.member(db, group_id, x_demo_user)
            if group["creator_id"] != x_demo_user:
                raise HTTPException(403, "Only the group creator can delete it.")
            db.execute("DELETE FROM groups WHERE id=?", (group_id,))
        return {"ok": True}

    @router.get("/groups/{group_id}/vlogs")
    def group_vlogs(group_id: str, x_demo_user: str = Header()):
        with store.connect() as db:
            store.member(db, group_id, x_demo_user)
            posts = db.execute("SELECT v.*,p.name AS author FROM vlogs v JOIN group_vlogs gv ON gv.vlog_id=v.id JOIN profiles p ON p.id=v.user_id JOIN members m ON m.group_id=gv.group_id AND m.user_id=v.user_id WHERE gv.group_id=? ORDER BY v.captured_at", (group_id,)).fetchall()
            return {"group": store.group(db, group_id), "posts": [store.vlog(row, x_demo_user) for row in posts]}

    @router.get("/vlogs")
    def personal_vlogs(x_demo_user: str = Header()):
        with store.connect() as db:
            user = store.user(db, x_demo_user)
            posts = db.execute("SELECT v.*,? AS author FROM vlogs v WHERE user_id=? ORDER BY captured_at DESC", (user["name"], x_demo_user)).fetchall()
            return [store.vlog(row, x_demo_user) for row in posts]

    @router.post("/vlogs", status_code=201)
    def upload_vlog(file: UploadFile, id: str = Form(), capturedAt: str = Form(), hourKey: str = Form(), utcOffsetMinutes: int = Form(default=0), caption: str = Form(default=""), groupIds: str = Form(default="[]"), x_demo_user: str = Header()):
        try:
            captured = datetime.fromisoformat(capturedAt.replace("Z", "+00:00"))
            hour = datetime.fromisoformat(hourKey.replace("Z", "+00:00"))
            if captured.tzinfo is None or hour.tzinfo is None:
                raise ValueError()
            captured = captured.astimezone(timezone.utc)
            hour = hour.astimezone(timezone.utc)
            groups = json.loads(groupIds)
            if not isinstance(groups, list) or len(groups) > 100 or any(not isinstance(g, str) for g in groups):
                raise ValueError()
            if len(caption) > 70 or not 0 <= (captured - hour).total_seconds() < 3600 or hour.second or hour.microsecond or captured.timestamp() > time.time() + 60:
                raise ValueError()
            local_time = captured.timestamp() - utcOffsetMinutes * 60
            expected_hour = (local_time // 3600) * 3600 + utcOffsetMinutes * 60
            if not -840 <= utcOffsetMinutes <= 840 or hour.timestamp() != expected_hour or not re.fullmatch(r"[A-Za-z0-9_-]{1,100}", id):
                raise ValueError()
        except (ValueError, TypeError, OverflowError):
            file.file.close()
            raise HTTPException(422, "The vlog has invalid recording details.")
        target = store.media / f"{uuid.uuid4()}.mp4"
        retained = False
        try:
            total = 0
            with target.open("wb") as destination:
                while chunk := file.file.read(1024 * 1024):
                    total += len(chunk)
                    if total > 32 * 1024 * 1024:
                        raise HTTPException(413, "The recording exceeds the 32 MB limit.")
                    destination.write(chunk)
            if not total:
                raise HTTPException(422, "The recording is empty.")
            validate_video(target)
            with store.connect() as db:
                db.execute("BEGIN IMMEDIATE")
                user = store.user(db, x_demo_user)
                for group_id in set(groups):
                    store.member(db, group_id, x_demo_user)
                previous = db.execute("SELECT * FROM vlogs WHERE id=?", (id,)).fetchone()
                if previous and (previous["user_id"] != x_demo_user or previous["captured_at"] != captured.isoformat()):
                    raise HTTPException(409, "That vlog ID is already in use.")
                if not previous:
                    try:
                        db.execute("INSERT INTO vlogs VALUES(?,?,?,?,?,?)", (id, x_demo_user, captured.isoformat(), hour.isoformat(), caption.strip(), target.name))
                    except sqlite3.IntegrityError:
                        raise HTTPException(409, "Vlog taken for this hour, Let's wait a bit~")
                for group_id in set(groups):
                    db.execute("INSERT OR IGNORE INTO group_vlogs VALUES(?,?)", (group_id, id))
                row = db.execute("SELECT v.*,? AS author FROM vlogs v WHERE id=?", (user["name"], id)).fetchone()
                result = store.vlog(row, x_demo_user)
            retained = not previous
            return result
        finally:
            file.file.close()
            if not retained:
                target.unlink(missing_ok=True)

    @router.patch("/vlogs/{vlog_id}")
    def edit_caption(vlog_id: str, body: CaptionInput, x_demo_user: str = Header()):
        with store.connect() as db:
            store.user(db, x_demo_user)
            changed = db.execute("UPDATE vlogs SET caption=? WHERE id=? AND user_id=?", (body.caption.strip(), vlog_id, x_demo_user)).rowcount
            if not changed:
                raise HTTPException(404, "Your vlog is no longer available.")
        return {"ok": True}

    @router.delete("/vlogs/{vlog_id}")
    def delete_vlog(vlog_id: str, x_demo_user: str = Header()):
        with store.connect() as db:
            row = db.execute("SELECT * FROM vlogs WHERE id=? AND user_id=?", (vlog_id, x_demo_user)).fetchone()
            if row is None:
                raise HTTPException(404, "Your vlog is no longer available.")
            db.execute("DELETE FROM vlogs WHERE id=?", (vlog_id,))
        (store.media / row["file"]).unlink(missing_ok=True)
        return {"ok": True}

    @router.get("/vlogs/{vlog_id}/video")
    def video(vlog_id: str, userId: str):
        with store.connect() as db:
            store.user(db, userId)
            row = db.execute("SELECT v.* FROM vlogs v WHERE v.id=? AND (v.user_id=? OR EXISTS(SELECT 1 FROM group_vlogs gv JOIN members m ON m.group_id=gv.group_id WHERE gv.vlog_id=v.id AND m.user_id=?))", (vlog_id, userId, userId)).fetchone()
            if row is None:
                raise HTTPException(404, "This video is no longer available to your profile.")
        return FileResponse(store.media / row["file"], media_type="video/mp4", headers={"Cache-Control": "no-store"})

    return router
