# Options pricing engine

## Model

OptionsLab uses the Black-Scholes-Merton closed form for European-style options.
Inputs are deterministic values:

- underlying and strike in per-share minor units
- `timeToExpiryYears`
- annual volatility
- annual risk-free rate
- dividend yield
- option type (`CALL` or `PUT`)

Outputs include theoretical premium, intrinsic/extrinsic value, break-even,
per-contract maximum loss, maximum profit (infinite for a call and finite for a
put), delta, gamma, theta, vega, and rho. Greeks use conventional annualized
units: theta is per calendar year and vega/rho are per one-unit volatility/rate,
respectively.

## Explicit edge behavior

- Expired or zero-time contracts return exact intrinsic value and zero
  extrinsic value and non-finite sensitivities.
- Positive-time European value is not clamped to current intrinsic value. Rates
  or dividends can produce an in-the-money option whose European premium is
  below intrinsic, so extrinsic value can be negative.
- With zero volatility, the payoff uses discounted forward value and
  calendar-time theta preserves the deterministic forward derivative.
- Deep ITM/OTM inputs use stable tail functions and clamp outputs only at
  floating-point epsilon, never to hide invalid input.
- Underlying and strike must be positive finite safe values; an extremely low
  positive price remains valid.
- Volatility and time must be non-negative. Rates and dividend yields must be
  finite and remain limited to numerically sane bounds.
- Current underlying volatility drives chains, executions, position marks, and
  the local simulated price process; portfolio defaults initialize new
  experiments rather than overriding later per-underlying changes.
- NaN, infinities, negative monetary inputs, and unsafe arithmetic are rejected
  with domain errors.

## Financial precision

The model returns finite JavaScript numbers because option valuation naturally
uses continuous mathematics. At the financial boundary, an execution price is
rounded to the nearest integer minor unit and then multiplied with integer
quantity and multiplier. Ledger calculations are integer-only after rounding.

`roundHalfToEven` is used where a tie exists for reproducibility, and all values
must fit in `Number.MAX_SAFE_INTEGER`.

## Quote provenance

The UI labels each premium as:

- **Theoretical**: model output from the current assumptions.
- **Manual execution**: a user-entered simulation premium.
- **Simulated quote**: the deterministic local market's theoretical/model quote.

No MVP UI label claims that a quote came from a real exchange. Volatility is
called assumed/model volatility unless it was genuinely inferred from an actual
market price, which is not an MVP capability.

## Testing

Tests cover put-call parity (including positive-time European values below
intrinsic), known at-the-money values, Greeks under finite differences,
intrinsic/extrinsic decomposition, execution break-even and complete-order put
profit, expired and zero-volatility cases, deep ITM/OTM inputs, invalid numbers,
ACT/365 time conversion, underlying-specific volatility, and all issue scenarios
A-E.
