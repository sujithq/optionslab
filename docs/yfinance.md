# yfinance ticker suggestions

In **Market → Add asset**, select **yfinance ticker suggestion (offline)**.
The picker shows tickers not yet in the portfolio, priced in its currency and
dated on or before its simulation date. The price and date appear together so
you can tell how old a suggestion is. Choose **Use suggestion** to review and
edit the observation, or **Manual entry** to keep your draft. Neither action
saves a quote. Only **Add observed stock** records the fields as a user
observation. Model volatility stays your assumption, not a yfinance estimate.

## Use your own tickers

On a computer with Python, internet access and
[yfinance](https://ranaroussi.github.io/yfinance/) installed, run:

```bash
python scripts/export-yfinance.py AAPL MSFT SAP.DE > tickers.json
```

The optional script requests only the tickers you pass. It exports the last
available non-missing daily `Close` with `auto_adjust=False`, rounded to two
decimal places, its exchange-local date, and its quote currency. It uses the
ticker as the editable name if Yahoo supplies no name. Only EUR and USD are
supported; no prices are converted. Use the data in accordance with
[Yahoo's terms](https://legal.yahoo.com/us/en/yahoo/terms/otos/index.html).

In the picker, choose **Load your yfinance snapshot** and select `tickers.json`.
This replaces the example list for this selection only. The file stays in
your browser; Python is not required to use it. A snapshot is a JSON array
with one row per ticker, no additional fields, and a 256 KiB size limit:

```json
[
  {
    "symbol": "CALM",
    "name": "Cal-Maine Foods",
    "currency": "USD",
    "price": "71.89",
    "asOfDate": "2024-08-21"
  }
]
```

The bundled examples use the last `Close` in the
[yfinance historical fixtures](https://github.com/ranaroussi/yfinance/tree/8bbe0698f6894af24caec2f06606b42bbb55b7c4/tests/data):
`CALM-1d-no-bad-divs.csv`, `IBE-MC-1d-no-bad-divs.csv`,
`NFE-1d-bad-stock-split-fixed.csv`, and `TISG-MI-1d-no-bad-divs.csv`.
They are not live quotes and do not refresh.
