#!/usr/bin/env python3
"""合并 data/*.json、样式和脚本，生成可离线打开的单文件复习网站。"""
from __future__ import annotations

import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "data"
OUTPUT = ROOT.parent / "数据挖掘_复习网站.html"
ALLOWED_TYPES = {"选择题", "判断题", "填空题", "简答题", "计算题"}
BLOCK_TYPES = {"p", "ul", "ol", "formula", "note", "table"}


def fail(message: str) -> None:
    raise ValueError(message)


def validate(course: dict) -> dict:
    meta = course["meta"]
    if meta.get("title") != "数据挖掘":
        fail("网站标题必须为“数据挖掘”")
    if not re.fullmatch(r"data-mining-review-v1", meta.get("storageKey", "")):
        fail("localStorage 键不符合约定")

    chapters = course["chapters"]
    if [c.get("id") for c in chapters] != [f"c{i}" for i in range(1, 7)]:
        fail("章节必须严格为 c1～c6")
    if [c.get("number") for c in chapters] != list(range(1, 7)):
        fail("章节编号必须为 1～6")

    knowledge_ids: set[str] = set()
    question_ids: set[str] = set()
    counts = {"knowledge": 0, "questions": 0, "by_type": {}}

    for chapter in chapters:
        if not chapter.get("title") or not chapter.get("questions"):
            fail(f"{chapter['id']} 缺少标题或练习题")
        for item in chapter.get("knowledge", []):
            kid = item.get("id", "")
            if not kid or kid in knowledge_ids:
                fail(f"知识点 ID 为空或重复：{kid}")
            knowledge_ids.add(kid)
            if not item.get("title") or not item.get("blocks"):
                fail(f"{kid} 缺少标题或正文")
            for block in item["blocks"]:
                if block.get("type") not in BLOCK_TYPES:
                    fail(f"{kid} 含未知内容块：{block.get('type')}")
                if block["type"] in {"ul", "ol"} and not block.get("items"):
                    fail(f"{kid} 的列表为空")
                if block["type"] == "table" and (not block.get("headers") or not block.get("rows")):
                    fail(f"{kid} 的表格不完整")
                if block["type"] in {"p", "formula", "note"} and not block.get("text"):
                    fail(f"{kid} 的文本块为空")
            example = item.get("example")
            if not example or not example.get("question") or not example.get("answer"):
                fail(f"{kid} 缺少完整例题")
            if not example.get("steps"):
                fail(f"{kid} 例题缺少解析步骤")
            counts["knowledge"] += 1

        for question in chapter["questions"]:
            qid = question.get("id", "")
            if not qid or qid in question_ids:
                fail(f"题目 ID 为空或重复：{qid}")
            question_ids.add(qid)
            if question.get("type") not in ALLOWED_TYPES:
                fail(f"{qid} 题型无效：{question.get('type')}")
            if not question.get("topic") or not question.get("stem"):
                fail(f"{qid} 缺少 topic 或题干")
            qtype = question["type"]
            counts["by_type"][qtype] = counts["by_type"].get(qtype, 0) + 1
            if qtype in {"选择题", "判断题"}:
                options = question.get("options")
                answer_index = question.get("answerIndex")
                if not isinstance(options, list) or len(options) < 2:
                    fail(f"{qid} 选项不足")
                if not isinstance(answer_index, int) or not 0 <= answer_index < len(options):
                    fail(f"{qid} answerIndex 越界")
                if not question.get("explanation"):
                    fail(f"{qid} 缺少答案解析")
            elif qtype == "填空题":
                accepted = question.get("acceptedAnswers")
                if not isinstance(accepted, list) or not accepted or not question.get("explanation"):
                    fail(f"{qid} 填空答案或解析不完整")
            else:
                if not question.get("reference") or not question.get("steps"):
                    fail(f"{qid} 主观题缺少参考答案或步骤")
                if qtype == "计算题" and len(question["steps"]) < 3:
                    fail(f"{qid} 计算题推导步骤不足，不能只给结果")
            counts["questions"] += 1

    if counts["knowledge"] == 0 or counts["questions"] == 0:
        fail("内容不能为空")
    return counts


def e(value: object) -> str:
    return html.escape(str(value), quote=True)


def noscript_blocks(blocks: list[dict]) -> str:
    rendered = []
    for block in blocks:
        kind = block["type"]
        if kind == "p":
            rendered.append(f"<p>{e(block['text'])}</p>")
        elif kind in {"ul", "ol"}:
            tag = kind
            rendered.append(f"<{tag}>" + "".join(f"<li>{e(x)}</li>" for x in block["items"]) + f"</{tag}>")
        elif kind == "formula":
            caption = f"<br>{e(block.get('caption', ''))}" if block.get("caption") else ""
            rendered.append(f"<div class=\"formula-box\">{e(block['text'])}{caption}</div>")
        elif kind == "note":
            rendered.append(f"<div class=\"note-box\">{e(block['text'])}</div>")
        elif kind == "table":
            head = "".join(f"<th>{e(x)}</th>" for x in block["headers"])
            body = "".join("<tr>" + "".join(f"<td>{e(cell)}</td>" for cell in row) + "</tr>" for row in block["rows"])
            rendered.append(f"<div class=\"table-wrap\"><table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table></div>")
    return "\n".join(rendered)


def noscript_content(course: dict) -> str:
    parts: list[str] = []
    for chapter in course["chapters"]:
        cn = "一二三四五六"[chapter["number"] - 1]
        parts.append(f"<section class=\"noscript-chapter\"><h2>第{cn}章 {e(chapter['title'])}</h2><p>{e(chapter['description'])}</p>")
        for index, item in enumerate(chapter["knowledge"], 1):
            parts.append(f"<article><h3>{index}. {e(item['title'])}</h3>{noscript_blocks(item['blocks'])}")
            example = item["example"]
            parts.append(f"<aside class=\"example\"><p><strong>例题：</strong>{e(example['question'])}</p><ol class=\"steps\">")
            parts.extend(f"<li>{e(step)}</li>" for step in example["steps"])
            parts.append(f"</ol><p><strong>参考答案：</strong>{e(example['answer'])}</p>")
            caution = example.get("caution") or example.get("note")
            if caution:
                parts.append(f"<p><strong>待核实 / 注意：</strong>{e(caution)}</p>")
            parts.append("</aside></article>")
        parts.append("<h3>章节练习</h3>")
        for q_index, question in enumerate(chapter["questions"], 1):
            parts.append(f"<article class=\"noscript-question\"><h4>{chapter['number']}-{q_index} [{e(question['type'])}] {e(question['stem'])}</h4>")
            if question["type"] in {"选择题", "判断题"}:
                parts.append("<ol type=\"A\">" + "".join(f"<li>{e(option)}</li>" for option in question["options"]) + "</ol>")
                answer = question["options"][question["answerIndex"]]
                parts.append(f"<p><strong>答案：</strong>{e(answer)}</p><p>{e(question['explanation'])}</p>")
            elif question["type"] == "填空题":
                parts.append(f"<p><strong>可接受答案：</strong>{e(' / '.join(question['acceptedAnswers']))}</p><p>{e(question['explanation'])}</p>")
            else:
                parts.append("<ol>" + "".join(f"<li>{e(step)}</li>" for step in question["steps"]) + "</ol>")
                parts.append(f"<p><strong>参考答案：</strong>{e(question['reference'])}</p>")
                if question.get("explanation"):
                    parts.append(f"<p>{e(question['explanation'])}</p>")
            parts.append("</article>")
        parts.append("</section>")
    return "\n".join(parts)


def replace_token(template: str, token: str, value: str) -> str:
    if token not in template:
        fail(f"模板缺少占位符 {token}")
    return template.replace(token, value)


def main() -> None:
    meta = json.loads((DATA_DIR / "meta.json").read_text(encoding="utf-8"))
    chapters = [json.loads((DATA_DIR / f"ch{i}.json").read_text(encoding="utf-8")) for i in range(1, 7)]
    course = {"meta": meta, "chapters": chapters}
    counts = validate(course)

    template = (ROOT / "template.html").read_text(encoding="utf-8")
    styles = (ROOT / "styles.css").read_text(encoding="utf-8")
    core = (ROOT / "review_core.js").read_text(encoding="utf-8")
    app = (ROOT / "app.js").read_text(encoding="utf-8")
    for name, text in {"review_core.js": core, "app.js": app}.items():
        if "</script" in text.lower():
            fail(f"{name} 含提前结束 script 的文本")

    course_json = json.dumps(course, ensure_ascii=False, separators=(",", ":"))
    course_json = course_json.replace("<", "\\u003c").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")

    result = template
    result = replace_token(result, "__STYLES__", styles)
    result = replace_token(result, "__NOSCRIPT_CONTENT__", noscript_content(course))
    result = replace_token(result, "__COURSE_DATA__", course_json)
    result = replace_token(result, "__REVIEW_CORE__", core)
    result = replace_token(result, "__APP_JS__", app)

    OUTPUT.write_text(result, encoding="utf-8")
    manifest = {
        "output": str(OUTPUT),
        "bytes": OUTPUT.stat().st_size,
        "counts": counts,
        "chapters": [
            {"id": c["id"], "title": c["title"], "knowledge": len(c["knowledge"]), "questions": len(c["questions"])}
            for c in chapters
        ],
    }
    (ROOT / "build_manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(manifest, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
