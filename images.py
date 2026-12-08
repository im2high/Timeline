"""Validate the WebP container produced by the browser's image uploader."""
import base64
import binascii

from fastapi import HTTPException


def decode_webp(content: str) -> bytes:
    try:
        body = base64.b64decode(content, validate=True)
    except (binascii.Error, ValueError) as error:
        raise HTTPException(422, "Изображение не удалось прочитать.") from error
    if not (
        len(body) >= 20 and body[:4] == b"RIFF" and body[8:12] == b"WEBP"
        and body[12:16] in {b"VP8 ", b"VP8L", b"VP8X"}
        and int.from_bytes(body[4:8], "little") == len(body) - 8
    ):
        raise HTTPException(422, "Изображение должно быть в формате WebP.")
    return body
