from __future__ import annotations

import mimetypes
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .markdown_tree import (
    build_sample_document,
    generate_child_suggestions,
    parse_markdown,
    read_markdown_file,
    serialize_document,
    write_markdown_file,
)


STATIC_DIR = Path(__file__).parent / "static"
DEFAULT_PROGRESS_FILE = Path.home() / "Desktop" / "progress.md"


class ParseRequest(BaseModel):
    markdown: str = ""
    source_name: str = "Untitled.md"


class ExportRequest(BaseModel):
    document: dict[str, Any]


class SaveRequest(BaseModel):
    path: str = Field(..., min_length=1)
    document: dict[str, Any]


class SuggestRequest(BaseModel):
    title: str = ""
    content: str = ""
    existing_titles: list[str] = Field(default_factory=list)
    max_items: int = Field(default=5, ge=1, le=12)


app = FastAPI(
    title="Think Tree",
    version="0.1.0",
    description="把 Markdown 层级笔记转换成可视化任务树，并支持节点级 Markdown 预览。",
)
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/", response_class=HTMLResponse)
def index() -> str:
    return (STATIC_DIR / "index.html").read_text(encoding="utf-8")


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "think-tree"}


@app.get("/api/sample")
def sample_document() -> dict[str, Any]:
    document = build_sample_document()
    return {"ok": True, "document": document, "markdown": serialize_document(document)}


@app.get("/api/default-path")
def default_path() -> dict[str, Any]:
    resolved_path = DEFAULT_PROGRESS_FILE.expanduser().resolve()
    return {"ok": True, "path": str(resolved_path), "exists": resolved_path.exists()}


@app.get("/api/document")
def load_document(path: str) -> dict[str, Any]:
    try:
        markdown = read_markdown_file(path)
        document = parse_markdown(markdown, source_name=Path(path).name)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=f"文件不存在: {path}") from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"读取失败: {exc}") from exc

    return {
        "ok": True,
        "path": str(Path(path).expanduser().resolve()),
        "document": document,
        "markdown": markdown,
    }


@app.get("/api/asset")
def load_asset(path: str) -> FileResponse:
    try:
        resolved_path = Path(path).expanduser().resolve()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"路径无效: {path}") from exc

    if not resolved_path.exists() or not resolved_path.is_file():
        raise HTTPException(status_code=404, detail=f"文件不存在: {path}")

    media_type, _ = mimetypes.guess_type(str(resolved_path))
    return FileResponse(resolved_path, media_type=media_type or "application/octet-stream")


@app.post("/api/parse")
def parse_document(payload: ParseRequest) -> dict[str, Any]:
    document = parse_markdown(payload.markdown, source_name=payload.source_name)
    return {"ok": True, "document": document, "markdown": serialize_document(document)}


@app.post("/api/export")
def export_document(payload: ExportRequest) -> dict[str, Any]:
    markdown = serialize_document(payload.document)
    return {"ok": True, "markdown": markdown}


@app.post("/api/save")
def save_document(payload: SaveRequest) -> dict[str, Any]:
    markdown = serialize_document(payload.document)
    try:
        saved_path = write_markdown_file(payload.path, markdown)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"保存失败: {exc}") from exc
    return {"ok": True, "path": saved_path, "markdown": markdown}


@app.post("/api/suggest")
def suggest_children(payload: SuggestRequest) -> dict[str, Any]:
    suggestions = generate_child_suggestions(
        payload.title,
        payload.content,
        existing_titles=payload.existing_titles,
        max_items=payload.max_items,
    )
    return {"ok": True, "items": suggestions}
