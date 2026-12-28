"""
Transactional email helpers using Resend.
All templates are plain-text to keep things simple and reliable.
"""
import os
import resend

resend.api_key = os.environ.get("RESEND_API_KEY", "")
MAIL_FROM = os.environ.get("MAIL_FROM", "E-Terambere <no-reply@e-terambere.com>")
APP_URL = os.environ.get("APP_URL", "https://e-terambere.netlify.app").rstrip("/")


def _send(to: str, subject: str, text: str) -> None:
    resend.Emails.send({
        "from": MAIL_FROM,
        "to": [to],
        "subject": subject,
        "text": text,
    })


def send_invite(name: str, email: str, token: str) -> None:
    link = f"{APP_URL}/set-password?token={token}"
    _send(
        email,
        "You've been invited to E-Terambere",
        f"Hello {name},\n\n"
        f"An administrator has created an account for you on E-Terambere.\n\n"
        f"Click the link below to set your password and activate your account:\n"
        f"{link}\n\n"
        f"This link expires in 48 hours. If you did not expect this, ignore this email.\n",
    )


def send_reset(name: str, email: str, token: str) -> None:
    link = f"{APP_URL}/reset-password?token={token}"
    _send(
        email,
        "Reset your E-Terambere password",
        f"Hello {name},\n\n"
        f"We received a request to reset your password.\n\n"
        f"Click the link below to choose a new password:\n"
        f"{link}\n\n"
        f"This link expires in 1 hour. If you did not request this, ignore this email.\n",
    )


def send_password_changed(name: str, email: str) -> None:
    _send(
        email,
        "Your E-Terambere password was changed",
        f"Hello {name},\n\n"
        f"Your password was successfully changed.\n\n"
        f"If you did not make this change, contact your administrator immediately.\n",
    )
