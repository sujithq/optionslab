"""Export an optional local ticker suggestion file. Not part of the PWA."""

import argparse
import json
import re
import sys
from decimal import Decimal

import yfinance as yf


def suggestion(symbol):
    ticker = yf.Ticker(symbol)
    history = ticker.history(period="5d", interval="1d", auto_adjust=False)
    if history.empty:
        raise ValueError(f"{symbol}: no daily prices returned")
    closes = history["Close"].dropna()
    if closes.empty:
        raise ValueError(f"{symbol}: no daily closing price returned")
    metadata = ticker.get_history_metadata()
    currency = metadata.get("currency")
    if currency not in ("EUR", "USD"):
        raise ValueError(f"{symbol}: expected EUR or USD, got {currency!r}")
    price = Decimal(str(closes.iloc[-1])).quantize(Decimal("0.01"))
    if not price.is_finite() or price <= 0:
        raise ValueError(f"{symbol}: expected a positive closing price")
    return {
        "symbol": symbol,
        "name": metadata.get("longName") or metadata.get("shortName") or symbol,
        "currency": currency,
        "price": str(price),
        "asOfDate": closes.index[-1].date().isoformat(),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tickers", nargs="+", help="EUR or USD stock tickers")
    args = parser.parse_args()
    symbols = dict.fromkeys(ticker.strip().upper() for ticker in args.tickers)
    for symbol in symbols:
        if not re.fullmatch(r"[A-Z][A-Z0-9.-]{0,23}", symbol):
            parser.error(f"unsupported stock ticker: {symbol!r}")
    try:
        snapshot = [suggestion(symbol) for symbol in symbols]
    except (ValueError, OSError) as error:
        parser.exit(1, f"{error}\n")
    json.dump(snapshot, sys.stdout, indent=2, allow_nan=False)
    print()


if __name__ == "__main__":
    main()
