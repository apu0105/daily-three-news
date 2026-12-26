#!/usr/bin/env python3
"""
《三則》Daily Three — 每日三則重大新聞自動搜集腳本

特色：
- 僅使用 Python 3 標準函式庫，無需額外安裝套件。
- 抓取繁體中文權威新聞 RSS（中央社 CNA、BBC 中文網、Google News 台灣／國際／財經／科技）。
- 針對 Google News 解析相關報導清單，作為交叉報導熱度加分與多方查證連結。
- 優先採用中央社 CNA / BBC 中文網等含完整導言與直連網址的權威報導。
- 選配：若設定環境變數 GEMINI_API_KEY，會自動呼叫 Gemini API 產生
  編輯級「三點速讀」、「新聞背景」與「為什麼重要」繁體中文摘要。
- 同時更新 data/news.json 與 data/seed_fallback.js（供直接雙擊 HTML 離線開啟）。

使用方式：
  python3 scripts/fetch_daily_news.py --dry-run   # 僅試跑並印出結果，不寫檔
  python3 scripts/fetch_daily_news.py             # 正式抓取並更新資料庫
"""

from __future__ import annotations

import argparse
import datetime as dt
import html
import json
import os
import re
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import List, Optional

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_JSON = ROOT_DIR / "data" / "news.json"
SEED_JS = ROOT_DIR / "data" / "seed_fallback.js"

TAIPEI_TZ = dt.timezone(dt.timedelta(hours=8))

# 已驗證可正常回傳繁體中文標準 RSS 2.0 的新聞來源
RSS_FEEDS = [
    {
        "name": "中央社 政治",
        "source_label": "中央社 CNA",
        "url": "https://feeds.feedburner.com/rsscna/politics",
        "category_hint": "台灣焦點",
        "region_hint": "台灣",
        "weight": 1.35,
        "kind": "direct",
    },
    {
        "name": "中央社 國際",
        "source_label": "中央社 CNA",
        "url": "https://feeds.feedburner.com/rsscna/intworld",
        "category_hint": "國際局勢",
        "region_hint": "國際",
        "weight": 1.35,
        "kind": "direct",
    },
    {
        "name": "中央社 產經",
        "source_label": "中央社 CNA",
        "url": "https://feeds.feedburner.com/rsscna/finance",
        "category_hint": "財經政策",
        "region_hint": "台灣 · 全球",
        "weight": 1.25,
        "kind": "direct",
    },
    {
        "name": "中央社 科技",
        "source_label": "中央社 CNA",
        "url": "https://feeds.feedburner.com/rsscna/technology",
        "category_hint": "科技焦點",
        "region_hint": "全球科技",
        "weight": 1.25,
        "kind": "direct",
    },
    {
        "name": "中央社 生活",
        "source_label": "中央社 CNA",
        "url": "https://feeds.feedburner.com/rsscna/lifehealth",
        "category_hint": "台灣焦點",
        "region_hint": "台灣",
        "weight": 1.1,
        "kind": "direct",
    },
    {
        "name": "BBC 中文網",
        "source_label": "BBC 中文網",
        "url": "https://feeds.bbci.co.uk/zhongwen/trad/rss.xml",
        "category_hint": "國際局勢",
        "region_hint": "國際",
        "weight": 1.3,
        "kind": "direct",
    },
    {
        "name": "Google News 台灣焦點",
        "source_label": "Google News",
        "url": "https://news.google.com/rss/headlines/section/topic/NATION?hl=zh-TW&gl=TW&ceid=TW:zh-Hant",
        "category_hint": "台灣焦點",
        "region_hint": "台灣",
        "weight": 1.0,
        "kind": "google",
    },
    {
        "name": "Google News 國際新聞",
        "source_label": "Google News",
        "url": "https://news.google.com/rss/headlines/section/topic/WORLD?hl=zh-TW&gl=TW&ceid=TW:zh-Hant",
        "category_hint": "國際局勢",
        "region_hint": "國際",
        "weight": 1.05,
        "kind": "google",
    },
]

AUTHORITY_BONUS = {
    "中央社": 2.4,
    "BBC": 2.2,
    "公視": 1.9,
    "報導者": 1.9,
    "經濟日報": 1.5,
    "聯合": 1.3,
    "自由時報": 1.3,
    "自由財經": 1.3,
    "鉅亨網": 1.3,
    "風傳媒": 1.2,
}

# 排除彩券開獎、星座運勢等非重大新聞
NOISE_PATTERNS = re.compile(
    r"(今彩\s*539|大樂透|威力彩|雙贏彩|3星彩|4星彩|開獎|中獎號碼|星座運勢|今日運勢|塔羅|血型|彩券|統一發票.*中獎)"
)

# 重大公共利益／全球影響關鍵字加權
MAJOR_NEWS_KEYWORDS = [
    "出軌", "地震", "颱風", "空難", "爆炸", "疫情", "死亡", "逾", "辭世", "逝世",
    "停火", "空襲", "襲擊", "戰爭", "飛彈", "制裁", "關稅", "軍演", "侵擾", "國防",
    "總統", "立法院", "行政院", "央行", "升息", "降息", "法案", "協議", "會談",
    "台股", "美股", "大漲", "重挫", "暴跌", "AI", "人工智慧", "晶片", "半導體",
    "太空", "火箭", "衛星", "突破",
]

WEEKDAY_EN = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"]
WEEKDAY_ZH = ["星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"]

MAX_ARCHIVE_DAYS = 30
USER_AGENT = "Mozilla/5.0 (compatible; DailyThreeNewsCollector/2.0)"


@dataclass
class NewsCandidate:
    title: str
    url: str
    source: str
    summary: str
    category: str
    region: str
    published: dt.datetime
    is_direct: bool = True
    score: float = 0.0
    extra_sources: List[dict] = field(default_factory=list)
    related_headlines: List[str] = field(default_factory=list)


def strip_html(text: str) -> str:
    cleaned = html.unescape(text or "")
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    cleaned = cleaned.replace("\u3000", " ").replace("\xa0", " ")
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def clean_headline(raw_title: str) -> str:
    title = strip_html(raw_title)
    # 去除常見媒體分類尾綴，例如「| 生活」「- 社會」「| 產經」
    title = re.sub(r"\s*[\|｜]\s*[\u4e00-\u9fffA-Za-z]{2,8}$", "", title)
    title = re.sub(r"\s*-\s*(社會|政治|國際|生活|財經|科技|產經|娛樂|運動)$", "", title)
    return title.strip()


def split_google_title(raw_title: str, fallback_source: str) -> tuple[str, str]:
    title = strip_html(raw_title)
    if " - " in title:
        parts = title.rsplit(" - ", 1)
        if len(parts[1]) <= 24:
            return clean_headline(parts[0]), parts[1].strip()
    return clean_headline(title), fallback_source


def parse_google_description(desc_html: str) -> tuple[str, List[dict], List[str]]:
    """從 Google News 的 <ol><li> 清單拆解出乾淨相關標題與額外來源連結。"""
    items = re.findall(
        r'<li[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>(.*?)</a>(?:\s|&nbsp;)*<font[^>]*>(.*?)</font>',
        desc_html or "",
        flags=re.IGNORECASE | re.DOTALL,
    )
    extra_sources: List[dict] = []
    related_headlines: List[str] = []
    seen_sources: set[str] = set()
    for href, title_raw, src_raw in items:
        t = clean_headline(title_raw)
        s = strip_html(src_raw)
        u = html.unescape(href).strip()
        if t and s:
            related_headlines.append(f"{t}（{s}）")
        if s and u and s not in seen_sources:
            seen_sources.add(s)
            extra_sources.append({"name": s, "url": u})
    lead = related_headlines[0] if related_headlines else ""
    return lead, extra_sources, related_headlines


def char_ngrams(text: str, n: int = 2) -> set[str]:
    norm = re.sub(r"[\s\W_]+", "", text.lower())
    if len(norm) < n:
        return {norm} if norm else set()
    return {norm[i : i + n] for i in range(len(norm) - n + 1)}


def title_similarity(a: str, b: str) -> float:
    sa, sb = char_ngrams(a), char_ngrams(b)
    if not sa or not sb:
        return 0.0
    return len(sa & sb) / len(sa | sb)


def parse_pub_date(raw: Optional[str]) -> dt.datetime:
    if not raw:
        return dt.datetime.now(TAIPEI_TZ)
    try:
        parsed = parsedate_to_datetime(raw)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=dt.timezone.utc)
        return parsed.astimezone(TAIPEI_TZ)
    except Exception:
        return dt.datetime.now(TAIPEI_TZ)


def make_plate_keyword(title: str, category: str) -> str:
    # 未啟用 AI 時使用完整分類名稱，避免硬切標題產生斷詞
    return category


def fetch_rss_feed(feed: dict, timeout: int = 12) -> List[NewsCandidate]:
    req = urllib.request.Request(feed["url"], headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            xml_bytes = resp.read()
    except (urllib.error.URLError, TimeoutError) as exc:
        print(f"[警告] 無法抓取 {feed['name']}：{exc}", file=sys.stderr)
        return []

    try:
        root = ET.fromstring(xml_bytes)
    except ET.ParseError as exc:
        print(f"[警告] RSS 解析失敗 {feed['name']}：{exc}", file=sys.stderr)
        return []

    items = root.findall(".//item")
    is_google = feed.get("kind") == "google"
    candidates: List[NewsCandidate] = []
    for item in items[:20]:
        raw_title = item.findtext("title") or ""
        link = (item.findtext("link") or "").strip()
        raw_desc = item.findtext("description") or ""
        source_el = item.find("source")
        fallback_source = (
            source_el.text.strip()
            if source_el is not None and source_el.text
            else feed.get("source_label", feed["name"])
        )

        if is_google:
            title, source_name = split_google_title(raw_title, fallback_source)
            _, extra_sources, related = parse_google_description(raw_desc)
            # 排除主來源後保留額外來源
            extra_sources = [s for s in extra_sources if s["name"] != source_name][:2]
            summary = (
                f"多家媒體同步關注此事件，包括 {source_name}"
                + (f" 與 {'、'.join(s['name'] for s in extra_sources)}" if extra_sources else "")
                + "。"
            )
        else:
            title = clean_headline(raw_title)
            source_name = feed.get("source_label", fallback_source)
            summary = strip_html(raw_desc)
            extra_sources = []
            related = []

        if not title or not link:
            continue
        if NOISE_PATTERNS.search(title):
            continue

        published = parse_pub_date(item.findtext("pubDate"))
        age_hours = max(0.0, (dt.datetime.now(TAIPEI_TZ) - published).total_seconds() / 3600.0)
        if age_hours > 36:
            continue

        bonus = 0.0
        for kw, val in AUTHORITY_BONUS.items():
            if kw in source_name:
                bonus = max(bonus, val)

        # 重大公共事件關鍵字加權（上限 3.0）
        impact_hits = sum(1 for kw in MAJOR_NEWS_KEYWORDS if kw in title)
        impact_bonus = min(3.0, impact_hits * 0.9)

        # Google News 多家媒體聚合代表熱門話題
        cluster_bonus = min(2.4, len(related) * 0.45) if is_google else 0.5
        freshness = max(0.0, 2.2 - (age_hours / 16.0))
        score = (freshness + bonus + impact_bonus + cluster_bonus) * feed.get("weight", 1.0)

        candidates.append(
            NewsCandidate(
                title=title,
                url=link,
                source=source_name,
                summary=summary if summary else title,
                category=feed["category_hint"],
                region=feed["region_hint"],
                published=published,
                is_direct=not is_google,
                score=score,
                extra_sources=extra_sources,
                related_headlines=related[:4],
            )
        )
    return candidates


def deduplicate_and_cluster(candidates: List[NewsCandidate]) -> List[NewsCandidate]:
    """依標題相似度去重；同事件優先保留含完整導言的直連媒體報導，並累加跨媒體熱度。"""
    sorted_items = sorted(candidates, key=lambda c: (c.is_direct, c.score), reverse=True)
    clusters: List[NewsCandidate] = []
    for item in sorted_items:
        matched = None
        for existing in clusters:
            if title_similarity(item.title, existing.title) >= 0.26:
                matched = existing
                break
        if matched:
            existing_names = {matched.source} | {s["name"] for s in matched.extra_sources}
            for cand_src in [{"name": item.source, "url": item.url}] + item.extra_sources:
                if len(matched.extra_sources) >= 2:
                    break
                if cand_src["name"] not in existing_names:
                    matched.extra_sources.append(cand_src)
                    existing_names.add(cand_src["name"])
            for rel in item.related_headlines:
                if rel not in matched.related_headlines and len(matched.related_headlines) < 4:
                    matched.related_headlines.append(rel)
            matched.score += 1.6  # 多家媒體同時報導加權
        else:
            clusters.append(item)
    return sorted(clusters, key=lambda c: c.score, reverse=True)


def select_top_three(clusters: List[NewsCandidate]) -> List[NewsCandidate]:
    """優先挑出不同分類且含直連完整導言的三則最高分新聞。"""
    selected: List[NewsCandidate] = []
    used_categories: set[str] = set()

    # 第一輪：優先直連權威來源且分類不重複
    for item in clusters:
        if item.is_direct and item.category not in used_categories:
            selected.append(item)
            used_categories.add(item.category)
        if len(selected) == 3:
            return selected

    # 第二輪：補齊不同分類
    for item in clusters:
        if item not in selected and item.category not in used_categories:
            selected.append(item)
            used_categories.add(item.category)
        if len(selected) == 3:
            return selected

    # 第三輪：依分數補滿 3 則
    for item in clusters:
        if item not in selected:
            selected.append(item)
        if len(selected) == 3:
            break
    return selected


def summarize_with_gemini(items: List[NewsCandidate], date_str: str) -> Optional[dict]:
    """若設定 GEMINI_API_KEY，自動產生高品質繁體中文早報結構。"""
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None

    endpoint = (
        "https://generativelanguage.googleapis.com/v1beta/models/"
        f"gemini-2.5-flash:generateContent?key={api_key}"
    )
    articles_text = "\n\n".join(
        f"[{i+1}] 分類：{c.category}｜來源：{c.source}\n標題：{c.title}\n摘要：{c.summary}\n連結：{c.url}"
        for i, c in enumerate(items)
    )
    prompt = (
        f"你是台灣資深新聞編輯，請根據以下 {date_str} 的三則新聞素材，"
        "用客觀、精煉的繁體中文（台灣用語）輸出純 JSON 格式（不要包含 markdown 標記）。\n"
        "JSON 欄位格式：\n"
        '{"summary": "一句話導讀（32字內）", "stories": [{"subtitle": "副標", '
        '"excerpt": "導言摘要（75字內）", "plateKeyword": "4至5字大標關鍵詞", '
        '"takeaways": ["重點1", "重點2", "重點3"], '
        '"body": ["第一段", "第二段"], "impact": "為什麼這則新聞重要（60字內）"}]}\n\n'
        f"新聞素材：\n{articles_text}"
    )

    payload = json.dumps(
        {
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {"responseMimeType": "application/json", "temperature": 0.3},
        }
    ).encode("utf-8")

    req = urllib.request.Request(
        endpoint,
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        text = data["candidates"][0]["content"]["parts"][0]["text"]
        return json.loads(text)
    except Exception as exc:
        print(f"[警告] Gemini 摘要失敗，改用新聞原文導言：{exc}", file=sys.stderr)
        return None


def split_sentences(text: str) -> List[str]:
    parts = re.split(r"(?<=[。！？；])\s*", text.strip())
    return [p.strip() for p in parts if len(p.strip()) >= 8]


def build_edition(selected: List[NewsCandidate], now: dt.datetime, issue_num: int) -> dict:
    date_str = now.strftime("%Y-%m-%d")
    display_date = f"{now.year} 年 {now.month} 月 {now.day} 日"
    short_date = f"{now.month:02d} / {now.day:02d}"
    wd = now.weekday()

    ai_result = summarize_with_gemini(selected, display_date)
    ai_stories = ai_result.get("stories", []) if isinstance(ai_result, dict) else []

    stories = []
    for idx, item in enumerate(selected):
        rank = f"{idx + 1:02d}"
        ai = ai_stories[idx] if idx < len(ai_stories) else {}
        sources = [{"name": item.source, "url": item.url}] + item.extra_sources

        sentences = split_sentences(item.summary)
        # 移除中央社開頭括號電頭，讓前台導言更簡潔
        clean_summary = re.sub(r"^（[^）]{2,28}(?:電|專電|報導)）", "", item.summary).strip()
        if not clean_summary:
            clean_summary = item.summary

        excerpt = ai.get("excerpt") or (
            clean_summary[:95] + ("…" if len(clean_summary) > 95 else "")
        )

        if ai.get("takeaways"):
            takeaways = ai["takeaways"][:3]
        else:
            clean_sents = [re.sub(r"^（[^）]{2,28}(?:電|專電|報導)）", "", s).strip() for s in sentences]
            clean_sents = [s for s in clean_sents if s]
            takeaways = clean_sents[:2] if len(clean_sents) >= 2 else [f"核心焦點：{item.title}"]
            source_names = "、".join(s["name"] for s in sources[:3])
            takeaways.append(f"查證來源：{source_names}（{item.published.strftime('%m/%d %H:%M')} 更新）")
            while len(takeaways) < 3:
                takeaways.append("點擊下方原始連結可閱讀完整報導脈絡。")

        if ai.get("body"):
            body = ai["body"]
        else:
            body = [item.summary]
            if item.related_headlines:
                body.append("同事件延伸閱讀：" + "；".join(item.related_headlines[:3]) + "。")
            else:
                body.append(f"完整報導與最新進度可透過下方 {item.source} 原始連結查證。")

        impact = ai.get("impact") or (
            f"此則為當日 {item.category} 領域受矚目的重要事件，"
            f"由 {', '.join(s['name'] for s in sources[:3])} 同步關注報導。"
        )

        stories.append(
            {
                "id": f"{date_str}-{rank}",
                "rank": rank,
                "category": item.category,
                "region": item.region,
                "readTime": "1 分鐘",
                "plateKeyword": ai.get("plateKeyword") or make_plate_keyword(item.title, item.category),
                "image": "",
                "imageCaption": "",
                "title": item.title,
                "subtitle": ai.get("subtitle") or f"整理自 {item.source} · {item.published.strftime('%m/%d %H:%M')}",
                "excerpt": excerpt,
                "takeaways": takeaways[:3],
                "body": body,
                "impact": impact,
                "sources": sources,
            }
        )

    summary = (
        ai_result.get("summary")
        if isinstance(ai_result, dict) and ai_result.get("summary")
        else f"今日精選涵蓋 {'、'.join(s['category'] for s in stories)} 三大焦點新聞。"
    )

    return {
        "date": date_str,
        "issue": f"第 {issue_num:03d} 期",
        "displayDate": display_date,
        "shortDate": short_date,
        "weekday": WEEKDAY_EN[wd],
        "weekdayZh": WEEKDAY_ZH[wd],
        "isToday": True,
        "summary": summary,
        "stories": stories,
    }


def write_database(db: dict) -> None:
    json_text = json.dumps(db, ensure_ascii=False, indent=2) + "\n"
    DATA_JSON.write_text(json_text, encoding="utf-8")
    SEED_JS.write_text(f"window.DAILY_THREE_DATA = {json_text};\n", encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description="每日搜集三則重大繁體中文新聞")
    parser.add_argument("--dry-run", action="store_true", help="僅印出結果，不修改資料檔")
    args = parser.parse_args()

    now = dt.datetime.now(TAIPEI_TZ)
    all_candidates: List[NewsCandidate] = []
    for feed in RSS_FEEDS:
        items = fetch_rss_feed(feed)
        print(f"[抓取] {feed['name']}：{len(items)} 則近期候選")
        all_candidates.extend(items)

    if not all_candidates:
        print("[錯誤] 無法取得任何新聞候選，請檢查網路連線或 RSS 網址。", file=sys.stderr)
        return 1

    clusters = deduplicate_and_cluster(all_candidates)
    selected = select_top_three(clusters)
    if len(selected) < 3:
        print(f"[錯誤] 僅取得 {len(selected)} 則新聞，不足 3 則。", file=sys.stderr)
        return 1

    db = json.loads(DATA_JSON.read_text(encoding="utf-8")) if DATA_JSON.exists() else {"siteName": "三則", "editions": []}
    existing_editions = db.get("editions", [])
    today_str = now.strftime("%Y-%m-%d")

    # 計算期數：若今日已存在則沿用，否則加 1
    next_issue = len(existing_editions) + 1
    for ed in existing_editions:
        if ed.get("date") == today_str:
            m = re.search(r"(\d+)", ed.get("issue", ""))
            if m:
                next_issue = int(m.group(1))
            break

    new_edition = build_edition(selected, now, next_issue)

    if args.dry_run:
        print("\n=== 預覽今日精選三則（dry-run，未寫檔）===")
        print(json.dumps(new_edition, ensure_ascii=False, indent=2))
        return 0

    updated_editions = [new_edition]
    for ed in existing_editions:
        if ed.get("date") != today_str:
            ed_copy = dict(ed)
            ed_copy["isToday"] = False
            updated_editions.append(ed_copy)

    db["updatedAt"] = now.isoformat(timespec="seconds")
    db["editions"] = updated_editions[:MAX_ARCHIVE_DAYS]
    write_database(db)
    print(f"[完成] 已更新 {DATA_JSON} 與 {SEED_JS}（{new_edition['date']} {new_edition['issue']}）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
