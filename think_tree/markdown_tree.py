from __future__ import annotations

import re
import uuid
from pathlib import Path
from typing import Any


HEADING_RE = re.compile(r"^(#{1,6})\s+(.*\S)\s*$")
BULLET_RE = re.compile(r"^\s*(?:[-*+]|\d+[.)])\s+(.*\S)\s*$")
FENCE_RE = re.compile(r"^(```+|~~~+)")
SENTENCE_SPLIT_RE = re.compile(r"[。！？?!]+|\n{2,}")
MARKDOWN_NOISE_RE = re.compile(r"[*_`>#\[\]!()-]+")
PM_META_RE = re.compile(r"\s*<!--\s*pm:\s*(.*?)\s*-->\s*$")
PM_META_TOKEN_RE = re.compile(r"(\w+)=([^\s]+)")
HEX_COLOR_RE = re.compile(r"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$")


def _new_id() -> str:
    return uuid.uuid4().hex[:12]


def make_node(
    title: str,
    *,
    content: str = "",
    children: list[dict[str, Any]] | None = None,
    heading_level: int = 1,
    node_id: str | None = None,
    color: str = "",
) -> dict[str, Any]:
    return {
        "id": node_id or _new_id(),
        "title": title.strip() or "Untitled",
        "content": content.rstrip(),
        "children": children or [],
        "heading_level": max(1, min(6, heading_level)),
        "color": _clean_color(color),
    }


def build_sample_document() -> dict[str, Any]:
    return {
        "title": "Think Tree Sample",
        "preface": "把这里当成 Markdown 和可视化树之间的中间态。",
        "pages": [
            make_node(
                "done",
                content="记录已经跑通的实验、结论和结果。",
                children=[
                    make_node(
                        "模型回测",
                        content="树上只显示标题，具体步骤和数据写在右侧内容里。",
                        heading_level=2,
                    ),
                    make_node(
                        "部署记录",
                        content="环境、命令、截图、风险都可以放在节点内容里。",
                        heading_level=2,
                    ),
                ],
                heading_level=1,
            ),
            make_node(
                "todo",
                content="把接下来要继续拆解的事项放在这一页。",
                children=[
                    make_node(
                        "下一步实验",
                        content="继续往下拆成可以执行的子任务。",
                        heading_level=2,
                    ),
                ],
                heading_level=1,
            ),
        ],
    }


def read_markdown_file(path: str) -> str:
    file_path = Path(path).expanduser()
    encodings = ("utf-8-sig", "utf-8", "gb18030")
    last_error: Exception | None = None
    for encoding in encodings:
        try:
            return file_path.read_text(encoding=encoding)
        except UnicodeDecodeError as exc:
            last_error = exc
    if last_error is not None:
        raise ValueError(f"无法识别文件编码: {file_path}") from last_error
    return file_path.read_text(encoding="utf-8")


def write_markdown_file(path: str, markdown: str) -> str:
    file_path = Path(path).expanduser()
    file_path.parent.mkdir(parents=True, exist_ok=True)
    file_path.write_text(markdown, encoding="utf-8")
    return str(file_path.resolve())


def parse_markdown(markdown: str, *, source_name: str = "Untitled.md") -> dict[str, Any]:
    document = {
        "title": Path(source_name).stem or "Untitled",
        "preface": "",
        "pages": [],
    }
    preface_lines: list[str] = []
    stack: list[dict[str, Any]] = []
    current_node: dict[str, Any] | None = None
    in_fence = False
    fence_char = ""
    fence_len = 0

    for raw_line in markdown.splitlines():
        if not in_fence:
            heading_match = HEADING_RE.match(raw_line)
            if heading_match:
                level = len(heading_match.group(1))
                title, metadata = _extract_heading_metadata(heading_match.group(2).strip())
                node = make_node(title, heading_level=level, color=metadata.get("color", ""))
                node["_content_lines"] = []
                if level == 1:
                    document["pages"].append(node)
                    stack = [node]
                else:
                    if not document["pages"]:
                        implicit_page = make_node("未分类", heading_level=1)
                        implicit_page["_content_lines"] = []
                        document["pages"].append(implicit_page)
                        stack = [implicit_page]
                    while stack and stack[-1]["heading_level"] >= level:
                        stack.pop()
                    parent = stack[-1] if stack else document["pages"][-1]
                    parent["children"].append(node)
                    stack.append(node)
                current_node = node
                continue

        target_lines = preface_lines if current_node is None else current_node.setdefault("_content_lines", [])
        target_lines.append(raw_line)

        stripped = raw_line.strip()
        fence_match = FENCE_RE.match(stripped)
        if not fence_match:
            continue

        marker = fence_match.group(1)
        marker_char = marker[0]
        marker_len = len(marker)
        if not in_fence:
            in_fence = True
            fence_char = marker_char
            fence_len = marker_len
        elif marker_char == fence_char and marker_len >= fence_len:
            in_fence = False
            fence_char = ""
            fence_len = 0

    document["preface"] = _clean_block("\n".join(preface_lines))
    document["pages"] = [_finalize_node(page) for page in document["pages"]]
    if not document["pages"] and document["preface"]:
        document["pages"].append(make_node(document["title"], content=document["preface"], heading_level=1))
        document["preface"] = ""
    return document


def serialize_document(document: dict[str, Any]) -> str:
    lines: list[str] = []
    preface = _clean_block(document.get("preface", ""))
    if preface:
        lines.append(preface)

    for page in document.get("pages", []):
        if lines:
            lines.append("")
        lines.extend(_serialize_node(page, level=1))

    output = "\n".join(lines).rstrip()
    return f"{output}\n" if output else ""


def generate_child_suggestions(
    title: str,
    content: str = "",
    *,
    existing_titles: list[str] | None = None,
    max_items: int = 5,
) -> list[dict[str, Any]]:
    existing = {_normalize_key(item) for item in existing_titles or []}
    results: list[dict[str, Any]] = []

    def add_candidate(candidate_title: str, candidate_content: str = "") -> None:
        cleaned_title = _short_title(candidate_title)
        if not cleaned_title:
            return
        key = _normalize_key(cleaned_title)
        if key in existing:
            return
        existing.add(key)
        results.append(make_node(cleaned_title, content=candidate_content.strip(), heading_level=2))

    for line in content.splitlines():
        bullet_match = BULLET_RE.match(line)
        if bullet_match:
            bullet_text = bullet_match.group(1).strip()
            add_candidate(bullet_text, bullet_text)
        if len(results) >= max_items:
            return results[:max_items]

    cleaned_content = _clean_text_for_suggestions(content)
    for sentence in SENTENCE_SPLIT_RE.split(cleaned_content):
        sentence = sentence.strip()
        if len(sentence) < 6:
            continue
        add_candidate(sentence, sentence)
        if len(results) >= max_items:
            return results[:max_items]

    for default_title, default_content in _default_suggestions(title, content):
        add_candidate(default_title, default_content)
        if len(results) >= max_items:
            break

    return results[:max_items]


def _finalize_node(node: dict[str, Any]) -> dict[str, Any]:
    finalized = {
        "id": node.get("id") or _new_id(),
        "title": str(node.get("title", "Untitled")).strip() or "Untitled",
        "content": _clean_block("\n".join(node.get("_content_lines", []))) if "_content_lines" in node else _clean_block(node.get("content", "")),
        "children": [],
        "heading_level": max(1, min(6, int(node.get("heading_level", 1)))),
        "color": _clean_color(node.get("color", "")),
    }
    for child in node.get("children", []):
        finalized["children"].append(_finalize_node(child))
    return finalized


def _serialize_node(node: dict[str, Any], *, level: int) -> list[str]:
    clamped_level = max(1, min(6, level))
    title = str(node.get("title", "Untitled")).strip() or "Untitled"
    lines = [f"{'#' * clamped_level} {title}{_serialize_heading_metadata(node)}"]
    content = _clean_block(node.get("content", ""))
    if content:
        lines.append("")
        lines.append(content)
    for child in node.get("children", []):
        lines.append("")
        lines.extend(_serialize_node(child, level=min(clamped_level + 1, 6)))
    return lines


def _clean_block(text: str) -> str:
    return text.replace("\r\n", "\n").replace("\r", "\n").strip("\n")


def _clean_text_for_suggestions(text: str) -> str:
    cleaned_lines: list[str] = []
    in_fence = False
    for raw_line in text.splitlines():
        stripped = raw_line.strip()
        if FENCE_RE.match(stripped):
            in_fence = not in_fence
            continue
        if in_fence or not stripped:
            continue
        if stripped.startswith("![") or stripped.startswith(">"):
            continue
        cleaned_lines.append(stripped)
    return "\n".join(cleaned_lines)


def _default_suggestions(title: str, content: str) -> list[tuple[str, str]]:
    haystack = f"{title}\n{content}".lower()
    if "todo" in haystack or "待办" in haystack:
        return [
            ("目标", "把这个节点要解决的问题写清楚。"),
            ("下一步", "拆成一组马上可以执行的动作。"),
            ("风险", "记录可能卡住的地方和验证条件。"),
            ("资料", "补充链接、截图或参考代码。"),
            ("完成标准", "写清楚什么状态算真正做完。"),
        ]
    return [
        ("背景", "补充这个节点的上下文。"),
        ("现状", "记录目前已经知道的情况。"),
        ("下一步", "继续把它拆成可执行子任务。"),
        ("风险", "记录假设、风险和未验证点。"),
        ("资料", "把链接、截图、代码位置放在这里。"),
    ]


def _short_title(text: str, max_length: int = 28) -> str:
    compact = MARKDOWN_NOISE_RE.sub(" ", text)
    compact = re.sub(r"\s+", " ", compact).strip(" :，。？?")
    if not compact:
        return ""
    if len(compact) <= max_length:
        return compact
    return compact[: max_length - 1].rstrip() + "…"


def _normalize_key(text: str) -> str:
    return re.sub(r"\s+", "", text).lower()


def _extract_heading_metadata(title: str) -> tuple[str, dict[str, str]]:
    match = PM_META_RE.search(title)
    if not match:
        return title, {}
    metadata: dict[str, str] = {}
    for key, value in PM_META_TOKEN_RE.findall(match.group(1)):
        if key == "color":
            cleaned = _clean_color(value)
            if cleaned:
                metadata["color"] = cleaned
    clean_title = title[: match.start()].rstrip()
    return clean_title or title, metadata


def _serialize_heading_metadata(node: dict[str, Any]) -> str:
    color = _clean_color(node.get("color", ""))
    if not color:
        return ""
    return f" <!--pm: color={color}-->"


def _clean_color(value: Any) -> str:
    if not isinstance(value, str):
        return ""
    candidate = value.strip()
    if not candidate:
        return ""
    return candidate if HEX_COLOR_RE.fullmatch(candidate) else ""
