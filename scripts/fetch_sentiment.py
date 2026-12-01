#!/usr/bin/env python3
"""Build data/sentiment.json, a 0–100 A-share temperature from five market factors.

The page title follows 点点's zone names. None of the numbers come from
Xiaohongshu posts. Each factor is fetched on its own: a failure keeps the
last good score and marks that factor stale.

Scales (fixed, linear, clamped to 0–100):

- 成交热度 turnover: (上证 + 深证成指) 成交量 ÷ 前 20 个交易日均值.
  0.6× → 0, 1.6× → 100.
- 涨跌家数 breadth: 上涨家数 ÷ (上涨 + 下跌), 平盘不计入.
  15% → 0, 85% → 100.
  Only today's cross-section exists. History of this factor starts on the
  day the file is first written. Backfilled sessions drop it and renormalize.
- 封板强弱 limit: half 涨停÷(涨停+跌停), half the broken-board rate.
  涨停占比 20% → 0 and 80% → 100.
  炸板率 炸板÷(涨停+炸板) 50% → 0 and 10% → 100 (higher break rate is colder).
  A zero denominator on either half scores that half at 50.
- 赚钱效应 money: mean of today's % change for yesterday's limit-up names.
  −5% → 0, +5% → 100.
- 外部锚定 anchor: 融资余额 ÷ 前 60 个交易日均值.
  上交所 stock_margin_sse, plus 深交所 stock_margin_szse when that summary
  is actually reachable. 0.85× → 0, 1.15× → 100.
  If both margin sources fail, use the percentile of CSI300_RV in
  data/market.json (近一年). Higher realized vol is colder:
  score = 100 − percentile.

Score = 0.20×turnover + 0.30×breadth + 0.20×limit + 0.15×money + 0.15×anchor.
Missing factors (no stale stand-in) are dropped and the remaining weights
are renormalized. Stale stand-ins keep their original weight.

Zones, boundary included in the lower band: 0–20 极度恐慌, 20–40 偏冷,
40–60 中性, 60–80 偏热, 80–100 极度贪婪.
"""

from __future__ import annotations

import json
import math
import time
import traceback
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import pandas as pd
import requests

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "sentiment.json"
MARKET = ROOT / "data" / "market.json"
SH = ZoneInfo("Asia/Shanghai")

UT = "7eea3edcaed734bea9cbfc24409ed989"
POOL = "https://push2ex.eastmoney.com"
UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

# Integer weights so 0.15 + 0.15 does not drift.
POINTS = {
    "turnover": 20,
    "breadth": 30,
    "limit": 20,
    "money": 15,
    "anchor": 15,
}
META = [
    ("turnover", "成交热度", "发帖热度", "新浪财经"),
    ("breadth", "涨跌家数", "情绪语义", "新浪财经"),
    ("limit", "封板强弱", "互动结构", "东方财富"),
    ("money", "赚钱效应", "行为信号", "东方财富"),
    ("anchor", "外部锚定", "外部锚定", "上交所"),
]

NOTE = (
    "分数 = 0.20×成交热度 + 0.30×涨跌家数 + 0.20×封板强弱 + 0.15×赚钱效应 + 0.15×外部锚定。"
    "每项先按固定线性刻度换成 0–100 再加权；完全缺失的项从权重里拿掉并按其余权重归一，"
    "沿用上次成功值的项仍按原权重计入并标为 stale。"
    "成交热度：上证指数与深证成指成交量之和 ÷ 前20个交易日均值，0.6倍→1.6倍 = 0→100。"
    "涨跌家数：上涨家数÷（上涨+下跌），15%→85% = 0→100，平盘不计入。"
    "该项只有当日截面，历史自接入日起累积；回补的交易日不含此项。"
    "封板强弱：涨停÷（涨停+跌停）在 20%→80% 映射为 0→100，"
    "炸板率（炸板÷（涨停+炸板））在 50%→10% 映射为 0→100，两半等权；分母为 0 的半边记 50。"
    "赚钱效应：昨日涨停股今日涨跌幅的平均数，−5%→+5% = 0→100。"
    "外部锚定：上交所融资余额，深交所汇总能取到时两市相加，再除以前60个交易日均值，"
    "0.85倍→1.15倍 = 0→100。两市融资都取不到时，改用 data/market.json 里沪深300的20日历史波动"
    "在近一年样本中的分位，分位越高越冷，分数 = 100 − 分位。"
    "分区：0–20 极度恐慌，20–40 偏冷，40–60 中性，60–80 偏热，80–100 极度贪婪；边界算在较低一档。"
    "名称里的小红书只说明分区和因子外号沿用点点那套温度计，数字全部来自行情，不是小红书帖子。"
)


def log(msg: str) -> None:
    print(msg, flush=True)


def scale(value: float, low: float, high: float) -> float:
    """Map low → 0 and high → 100. high may be smaller than low."""
    if high == low:
        return 50.0
    raw = (float(value) - low) / (high - low) * 100.0
    return max(0.0, min(100.0, raw))


def clip_score(value: float) -> float:
    number = float(value)
    if not math.isfinite(number):
        raise RuntimeError("分数不是有限数")
    return round(max(0.0, min(100.0, number)), 1)


def combine(parts: dict[str, float]) -> float:
    used = {key: value for key, value in parts.items() if value is not None and key in POINTS}
    denom = sum(POINTS[key] for key in used)
    if denom <= 0:
        raise RuntimeError("没有可用因子")
    raw = sum(float(used[key]) * POINTS[key] for key in used) / denom
    return clip_score(raw)


def zone_of(score: float) -> str:
    if score <= 20:
        return "极度恐慌"
    if score <= 40:
        return "偏冷"
    if score <= 60:
        return "中性"
    if score <= 80:
        return "偏热"
    return "极度贪婪"


def signed(value: float, digits: int = 2) -> str:
    if value > 0:
        return f"+{value:.{digits}f}"
    if value < 0:
        return f"−{abs(value):.{digits}f}"
    return f"{0:.{digits}f}"


def yuan_text(amount: float) -> str:
    if not math.isfinite(amount) or amount <= 0:
        return ""
    if amount >= 1e12:
        return f"成交额{amount / 1e12:.2f}万亿"
    if amount >= 1e8:
        return f"成交额{amount / 1e8:.0f}亿"
    return f"成交额{amount:.0f}"


def iso_day(value) -> str:
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    text = str(value).strip()
    if len(text) >= 8 and text[:8].isdigit() and (len(text) == 8 or not text[4:5].isdigit()):
        return f"{text[:4]}-{text[4:6]}-{text[6:8]}"
    return text[:10]


def load_prev() -> dict:
    if not OUT.exists():
        return {}
    try:
        return json.loads(OUT.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return {}


def save(doc: dict) -> None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def prev_factor(prev: dict, fid: str) -> dict | None:
    for item in ((prev.get("latest") or {}).get("factors") or []):
        if item.get("id") == fid and item.get("score") is not None:
            kept = json.loads(json.dumps(item))
            kept["stale"] = True
            return kept
    return None


def blank_factor(fid: str, name: str, maps_to: str, source: str, err: Exception) -> dict:
    log(f"fail {fid} {err}")
    return {
        "id": fid,
        "name": name,
        "mapsTo": maps_to,
        "weight": POINTS[fid] / 100,
        "reading": "没有取到",
        "score": None,
        "source": source,
        "stale": True,
    }


def fresh_factor(fid: str, name: str, maps_to: str, source: str, reading: str, score: float) -> dict:
    return {
        "id": fid,
        "name": name,
        "mapsTo": maps_to,
        "weight": POINTS[fid] / 100,
        "reading": reading,
        "score": clip_score(score),
        "source": source,
        "stale": False,
    }


def keep_or_blank(prev: dict, fid: str, name: str, maps_to: str, source: str, err: Exception) -> dict:
    kept = prev_factor(prev, fid)
    if kept:
        log(f"fail {fid} {err} — keep {kept.get('score')}")
        kept["stale"] = True
        return kept
    return blank_factor(fid, name, maps_to, source, err)


def pool_session() -> requests.Session:
    session = requests.Session()
    session.headers.update({
        "User-Agent": UA,
        "Referer": "https://quote.eastmoney.com/ztb/detail",
        "Accept": "application/json,text/plain,*/*",
    })
    return session


def fetch_pool(session: requests.Session, endpoint: str, ymd: str, page: int, sort: str) -> dict:
    params = {
        "ut": UT,
        "dpt": "wz.ztzt",
        "Pageindex": page,
        "pagesize": 200,
        "sort": sort,
        "date": ymd,
    }
    last: Exception | None = None
    for attempt in range(3):
        try:
            time.sleep(0.12)
            response = session.get(POOL + endpoint, params=params, timeout=(8, 20))
            response.raise_for_status()
            payload = response.json()
            data = payload.get("data")
            if not isinstance(data, dict) or "tc" not in data:
                raise RuntimeError(f"{endpoint} {ymd} 没有 tc")
            return data
        except Exception as exc:
            last = exc
            log(f"  retry {endpoint} {ymd} p{page} {exc}")
            time.sleep(0.45 * (attempt + 1))
    raise last or RuntimeError(endpoint)


def pool_count(session: requests.Session, endpoint: str, ymd: str) -> int:
    # fbt:asc is the documented sort. Counts come from data.tc.
    # 跌停池和昨日涨停池在这个排序下经常只有 tc、明细为空，计数仍然可用。
    data = fetch_pool(session, endpoint, ymd, 0, "fbt:asc")
    return int(data.get("tc") or 0)


def zt_snapshot(session: requests.Session, ymd: str) -> tuple[int, str, tuple]:
    """Count plus a short fingerprint. qdate is the exchange's latest session, not the query."""
    data = fetch_pool(session, "/getTopicZTPool", ymd, 0, "fbt:asc")
    pool = data.get("pool") or []
    signature = (
        int(data.get("tc") or 0),
        tuple((str(row.get("c") or ""), row.get("amount")) for row in pool[:8]),
    )
    return signature[0], str(data.get("qdate") or ""), signature


def yesterday_move(session: requests.Session, ymd: str) -> tuple[float | None, int]:
    """Average today's % change of yesterday's limit-up names.

    sort=fbt:asc returns tc but an empty pool on this endpoint, so the
    mean is read with sort=zdp:desc and paginated. zdp is already in percent.
    """
    first = fetch_pool(session, "/getYesterdayZTPool", ymd, 0, "zdp:desc")
    total = int(first.get("tc") or 0)
    if total <= 0:
        return None, 0
    rows = list(first.get("pool") or [])
    page = 1
    while len(rows) < total and page < 8:
        nxt = fetch_pool(session, "/getYesterdayZTPool", ymd, page, "zdp:desc")
        batch = list(nxt.get("pool") or [])
        if not batch:
            break
        rows.extend(batch)
        page += 1
    dedup = {}
    for row in rows:
        code = str(row.get("c") or "")
        if code:
            dedup[code] = row
    if len(dedup) < max(1, int(total * 0.9)):
        raise RuntimeError(f"{ymd} 昨日涨停明细 {len(dedup)}/{total}")
    values = [float(row["zdp"]) for row in dedup.values() if row.get("zdp") is not None]
    if not values:
        raise RuntimeError(f"{ymd} 昨日涨停没有涨跌幅")
    magnitude = sorted(abs(value) for value in values)
    median = magnitude[len(magnitude) // 2]
    if median < 0.5 and max(magnitude) <= 1.5:
        values = [value * 100 for value in values]
    return sum(values) / len(values), total


def collect_pools(max_days: int = 30) -> list[dict]:
    """Walk backward over weekdays. Stop when 涨停池 returns 0 after a real session."""
    session = pool_session()
    days: list[dict] = []
    cursor = datetime.now(SH).date()
    leading_zeros = 0
    errors = 0
    for _ in range(90):
        if cursor.weekday() >= 5:
            cursor -= timedelta(days=1)
            continue
        ymd = cursor.strftime("%Y%m%d")
        try:
            zt, qdate, signature = zt_snapshot(session, ymd)
        except Exception as exc:
            errors += 1
            log(f"fail pool {cursor.isoformat()} {exc}")
            if errors >= 3:
                break
            cursor -= timedelta(days=1)
            continue
        # A date after the exchange's latest session echoes that session instead of returning 0.
        if qdate and ymd > qdate:
            log(f"  {cursor.isoformat()} 晚于交易所日期 {qdate}，跳过")
            cursor -= timedelta(days=1)
            continue
        if zt <= 0:
            if not days:
                leading_zeros += 1
                log(f"  {cursor.isoformat()} 涨停池 0，继续往前找")
                if leading_zeros >= 8:
                    break
                cursor -= timedelta(days=1)
                continue
            log(f"  {cursor.isoformat()} 涨停池 0，停止回补")
            break
        errors = 0
        try:
            dt = pool_count(session, "/getTopicDTPool", ymd)
            zb = pool_count(session, "/getTopicZBPool", ymd)
        except Exception as exc:
            errors += 1
            log(f"fail pool counts {cursor.isoformat()} {exc}")
            if errors >= 3:
                break
            cursor -= timedelta(days=1)
            continue
        try:
            money, money_n = yesterday_move(session, ymd)
        except Exception as exc:
            log(f"  money skip {cursor.isoformat()} {exc}")
            money, money_n = None, None
        if days and days[-1].get("sig") == signature and zt > 0:
            log(f"  {days[-1]['date']} 与 {cursor.isoformat()} 是同一张涨停池，丢掉较新的回声")
            days.pop()
        day = {
            "date": cursor.isoformat(),
            "zt": zt,
            "dt": dt,
            "zb": zb,
            "money": money,
            "money_n": money_n,
            "sig": signature,
        }
        days.append(day)
        log(f"pool {day['date']} zt={zt} dt={dt} zb={zb} money={None if money is None else round(money, 2)}")
        if len(days) >= max_days:
            break
        cursor -= timedelta(days=1)
    return days


def limit_parts(day: dict) -> tuple[float, str]:
    zt, dt, zb = int(day["zt"]), int(day["dt"]), int(day["zb"])
    if zt + dt > 0:
        seal_score = scale(zt / (zt + dt), 0.20, 0.80)
    else:
        seal_score = 50.0
    broken = None
    if zt + zb > 0:
        broken = zb / (zt + zb)
        broken_score = scale(broken, 0.50, 0.10)
    else:
        broken_score = 50.0
    score = clip_score(0.5 * seal_score + 0.5 * broken_score)
    broken_text = "—" if broken is None else f"{broken * 100:.0f}%"
    return score, f"涨停{zt} 跌停{dt} 炸板{broken_text}"


def money_parts(day: dict) -> tuple[float, str]:
    if day.get("money") is None:
        if day.get("money_n") == 0:
            return 50.0, "昨日无涨停"
        raise RuntimeError("昨日涨停涨跌幅没有取到")
    avg = float(day["money"])
    return clip_score(scale(avg, -5.0, 5.0)), f"昨日涨停 {signed(avg)}%"


def index_volume(symbol: str) -> pd.DataFrame:
    import akshare as ak

    frame = ak.index_zh_daily_sina(symbol=symbol)
    frame = frame.dropna(subset=["date", "volume"]).copy()
    frame["date"] = frame["date"].map(iso_day)
    frame["volume"] = pd.to_numeric(frame["volume"], errors="coerce")
    frame = frame[frame["volume"] > 0]
    return frame[["date", "volume"]]


def turnover_map() -> dict[str, float]:
    sh = index_volume("sh000001").rename(columns={"volume": "sh"})
    sz = index_volume("sz399001").rename(columns={"volume": "sz"})
    merged = sh.merge(sz, on="date").sort_values("date")
    if len(merged) < 40:
        raise RuntimeError("指数成交量历史太短")
    volume = merged["sh"] + merged["sz"]
    base = volume.rolling(20).mean().shift(1)
    ratios: dict[str, float] = {}
    for day, total, avg in zip(merged["date"], volume, base):
        if pd.isna(avg) or float(avg) <= 0:
            continue
        ratios[str(day)] = float(total) / float(avg)
    if len(ratios) < 20:
        raise RuntimeError("成交热度样本太短")
    return ratios


def breadth_now() -> tuple[float, str]:
    import akshare as ak

    frame = ak.stock_zh_a_spot_sina()
    change = pd.to_numeric(frame["涨跌幅"], errors="coerce")
    up = int((change > 0).sum())
    down = int((change < 0).sum())
    if up + down < 100:
        raise RuntimeError(f"涨跌样本太少 {up}/{down}")
    amount = float(pd.to_numeric(frame["成交额"], errors="coerce").fillna(0).sum())
    ratio = up / (up + down)
    log(f"  breadth up={up} down={down} amount={amount:.0f} median={float(pd.to_numeric(frame['成交额'], errors='coerce').median()):.0f}")
    bits = [f"{ratio * 100:.1f}%", f"{up}涨/{down}跌"]
    traded = yuan_text(amount)
    if traded:
        bits.append(traded)
    return clip_score(scale(ratio, 0.15, 0.85)), " · ".join(bits)


def sse_margin() -> pd.DataFrame:
    import akshare as ak

    frame = ak.stock_margin_sse(start_date="20240101", end_date="20300101")
    frame = frame.rename(columns={"信用交易日期": "date", "融资余额": "bal"})
    frame["date"] = frame["date"].map(iso_day)
    frame["bal"] = pd.to_numeric(frame["bal"], errors="coerce")
    frame = frame.dropna(subset=["date", "bal"]).sort_values("date")
    frame = frame[frame["bal"] > 0]
    if len(frame) < 80:
        raise RuntimeError("上交所融资余额太短")
    return frame[["date", "bal"]].drop_duplicates("date", keep="last")


def szse_balances(dates: list[str]) -> dict[str, float] | None:
    """stock_margin_szse is one trading day per call.

    The summary table is labeled in yuan in the footnote, but the figures are
    亿元 (about 1e4, not 1e12). They are scaled to yuan so they can be added
    to the Shanghai series. Two failures before any success means the source
    is unavailable.
    """
    import akshare as ak

    found: dict[str, float] = {}
    fails = 0
    for day in dates:
        try:
            frame = ak.stock_margin_szse(date=day.replace("-", ""))
            balance = float(pd.to_numeric(frame["融资余额"], errors="coerce").sum())
            if not math.isfinite(balance) or balance <= 0:
                raise RuntimeError("深交所融资余额为空")
            if balance < 1e7:
                balance *= 1e8
            found[day] = balance
            fails = 0
            log(f"  szse {day} {balance:.0f}")
        except Exception as exc:
            fails += 1
            log(f"  szse fail {day} {type(exc).__name__}: {exc}")
            if not found and fails >= 2:
                return None
            if fails >= 4:
                break
    return found or None


def ratio_map(frame: pd.DataFrame, window: int) -> dict[str, float]:
    balances = frame["bal"].tolist()
    dates = frame["date"].tolist()
    ratios: dict[str, float] = {}
    for index in range(window, len(balances)):
        base = sum(balances[index - window:index]) / window
        if base <= 0:
            continue
        ratios[dates[index]] = balances[index] / base
    if len(ratios) < 8:
        raise RuntimeError("融资余额均线样本太短")
    return ratios


def load_margin() -> tuple[dict[str, float], str]:
    sse = sse_margin()
    sse_ratios = ratio_map(sse, 60)
    recent = sse["date"].tolist()[-100:]
    szse = szse_balances(recent)
    if not szse:
        log("深交所融资余额没有取到，外部锚定只用上交所")
        return sse_ratios, "上交所"
    merged = sse.copy()
    merged["sz"] = merged["date"].map(szse)
    both = merged.dropna(subset=["sz"])
    if len(both) < 70:
        log(f"szse overlap {len(both)}，外部锚定只用上交所")
        return sse_ratios, "上交所"
    both = both.copy()
    both["bal"] = both["bal"] + both["sz"]
    try:
        both_ratios = ratio_map(both[["date", "bal"]], 60)
    except Exception as exc:
        log(f"combined margin {exc}，外部锚定只用上交所")
        return sse_ratios, "上交所"
    log(f"anchor uses both exchanges ratios={len(both_ratios)} rows={len(both)}")
    return both_ratios, "上交所、深交所"


def rv_scores() -> dict[str, tuple[float, float]]:
    """CSI300 realized-vol percentile. Returns date → (score, percentile)."""
    if not MARKET.exists():
        raise RuntimeError("market.json 不存在")
    doc = json.loads(MARKET.read_text(encoding="utf-8"))
    item = ((doc.get("series") or {}).get("CSI300_RV") or {})
    rows = ((item.get("ranges") or {}).get("一年") or [])
    if len(rows) < 30:
        rows = ((item.get("ranges") or {}).get("一月") or [])
    clean = []
    for row in rows:
        if not row or len(row) < 2 or row[1] is None:
            continue
        clean.append((iso_day(row[0]), float(row[1])))
    if len(clean) < 30:
        raise RuntimeError("沪深300波动样本太短")
    window: list[float] = []
    scores: dict[str, tuple[float, float]] = {}
    for day, value in clean:
        window.append(value)
        percentile = 100.0 * sum(1 for item in window if item <= value) / len(window)
        scores[day] = (clip_score(100.0 - percentile), percentile)
    return scores


def asof(mapping: dict, day: str, lag: int) -> tuple[str, object] | None:
    if day in mapping:
        return day, mapping[day]
    prior = [key for key in mapping if key <= day]
    if not prior:
        return None
    last = max(prior)
    gap = (datetime.strptime(day, "%Y-%m-%d") - datetime.strptime(last, "%Y-%m-%d")).days
    if gap > lag:
        return None
    return last, mapping[last]


def score_map_from_ratios(ratios: dict[str, float], low: float, high: float) -> dict[str, float]:
    return {day: clip_score(scale(value, low, high)) for day, value in ratios.items()}


def history_rows(days: list[dict], turnover_scores: dict[str, float], anchor_scores: dict[str, float]) -> list[list]:
    rows = []
    for day in reversed(days):
        stamp = day["date"]
        parts: dict[str, float] = {}
        if stamp not in turnover_scores:
            log(f"  history skip {stamp} 无成交热度")
            continue
        anchor = asof(anchor_scores, stamp, 7)
        if anchor is None:
            log(f"  history skip {stamp} 无外部锚定")
            continue
        if day.get("money") is None and day.get("money_n") != 0:
            log(f"  history skip {stamp} 无赚钱效应")
            continue
        parts["turnover"] = turnover_scores[stamp]
        parts["anchor"] = anchor[1]
        parts["limit"] = limit_parts(day)[0]
        parts["money"] = money_parts(day)[0]
        rows.append([stamp, combine(parts)])
    return rows


def upsert(history: list, stamp: str, score: float) -> list:
    kept = [row for row in history if row and row[0] != stamp]
    kept.append([stamp, score])
    kept.sort(key=lambda row: row[0])
    return kept[-260:]


def main() -> None:
    prev = load_prev()
    history = [row for row in (prev.get("history") or []) if isinstance(row, list) and len(row) >= 2]
    pool_days: list[dict] = []
    pool_error: Exception | None = None
    try:
        pool_days = collect_pools(30)
        if not pool_days:
            raise RuntimeError("涨跌停池没有交易日")
        log(f"pools {len(pool_days)} latest {pool_days[0]['date']}")
    except Exception as exc:
        pool_error = exc
        log(f"fail pools {exc}")
        traceback.print_exc()

    session_date = pool_days[0]["date"] if pool_days else datetime.now(SH).date().isoformat()

    ratios: dict[str, float] = {}
    turnover_scores: dict[str, float] = {}
    try:
        ratios = turnover_map()
        turnover_scores = score_map_from_ratios(ratios, 0.6, 1.6)
        log(f"turnover days={len(ratios)} latest_key={max(ratios)}")
    except Exception as exc:
        log(f"fail turnover-series {exc}")
        traceback.print_exc()

    margin_ratios: dict[str, float] = {}
    margin_source = "上交所"
    anchor_scores: dict[str, float] = {}
    anchor_kind = ""
    rv_detail: dict[str, tuple[float, float]] = {}
    try:
        margin_ratios, margin_source = load_margin()
        anchor_scores = score_map_from_ratios(margin_ratios, 0.85, 1.15)
        anchor_kind = "margin"
        log(f"anchor margin {margin_source} days={len(margin_ratios)}")
    except Exception as exc:
        log(f"fail margin {exc}")
        traceback.print_exc()
        try:
            rv_detail = rv_scores()
            anchor_scores = {day: pair[0] for day, pair in rv_detail.items()}
            anchor_kind = "rv"
            margin_source = "新浪财经"
            log(f"anchor fallback CSI300_RV days={len(rv_detail)}")
        except Exception as rv_exc:
            log(f"fail rv {rv_exc}")
            traceback.print_exc()

    factors: list[dict] = []
    for fid, name, maps_to, source in META:
        try:
            if fid == "turnover":
                if session_date not in ratios:
                    raise RuntimeError(f"{session_date} 没有成交量比")
                ratio = ratios[session_date]
                factors.append(fresh_factor(fid, name, maps_to, source, f"{ratio:.2f}×", scale(ratio, 0.6, 1.6)))
            elif fid == "breadth":
                score, reading = breadth_now()
                factors.append(fresh_factor(fid, name, maps_to, source, reading, score))
            elif fid == "limit":
                if pool_error or not pool_days:
                    raise pool_error or RuntimeError("涨跌停池没有取到")
                score, reading = limit_parts(pool_days[0])
                factors.append(fresh_factor(fid, name, maps_to, source, reading, score))
            elif fid == "money":
                if pool_error or not pool_days:
                    raise pool_error or RuntimeError("涨跌停池没有取到")
                score, reading = money_parts(pool_days[0])
                factors.append(fresh_factor(fid, name, maps_to, source, reading, score))
            elif fid == "anchor":
                if anchor_kind == "margin":
                    found = asof(margin_ratios, session_date, 7)
                    if found is None:
                        raise RuntimeError(f"{session_date} 附近没有融资余额")
                    asof_day, ratio = found
                    reading = f"{ratio:.2f}×60日"
                    if asof_day != session_date:
                        reading += f"（{asof_day[5:]}）"
                    factors.append(fresh_factor(fid, name, maps_to, margin_source, reading, scale(ratio, 0.85, 1.15)))
                elif anchor_kind == "rv":
                    found = asof(rv_detail, session_date, 7)
                    if found is None:
                        raise RuntimeError(f"{session_date} 附近没有波动分位")
                    _asof_day, (score, percentile) = found
                    factors.append(fresh_factor(
                        fid, name, maps_to, "新浪财经", f"近一年分位 {percentile:.0f}%", score,
                    ))
                else:
                    raise RuntimeError("融资与波动分位都没有取到")
            else:
                raise RuntimeError(fid)
            log(f"ok {fid} {factors[-1]['score']} {factors[-1]['reading']}")
        except Exception as exc:
            factors.append(keep_or_blank(prev, fid, name, maps_to, source, exc))

    usable = {item["id"]: item["score"] for item in factors if item.get("score") is not None}
    score = None
    zone = ""
    if usable:
        score = combine(usable)
        zone = zone_of(score)
        if len(history) < 8 and pool_days and turnover_scores and anchor_scores:
            try:
                rebuilt = history_rows(pool_days, turnover_scores, anchor_scores)
                if len(rebuilt) >= len(history):
                    history = rebuilt
                    log(f"backfill history {len(history)}")
            except Exception as exc:
                log(f"fail backfill {exc}")
                traceback.print_exc()
        history = upsert(history, session_date, score)
    else:
        log("no usable factors, history unchanged")

    doc = {
        "generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "latest": {
            "date": session_date,
            "score": score,
            "zone": zone,
            "factors": factors,
        },
        "history": history,
        "note": NOTE,
    }
    save(doc)
    log(f"wrote {OUT} date={session_date} score={score} zone={zone} history={len(history)}")


if __name__ == "__main__":
    main()
