# Feature: btc-feed

Live BTC spot price and 1-minute chart data for the trading dashboard.

**Current default:** Coinbase Exchange via BFF (`src/app/api/btc/*`), with optional
Kraken failover and mock fallback (`BTC_PROVIDER` env).

Historical note: Milestone 3 originally used a Binance BFF; that path was removed
after geo/HTTP 451 issues (see `docs/technical-debt.md` § Resolved in 4.6).

```
btc-feed/
  providers/
    interface.ts         # BtcPriceProvider contract
    coinbase.ts          # Coinbase Exchange (default)
    kraken.ts            # Kraken public REST
    fallback.ts          # Mock constants last resort
    composite.ts         # Sequential failover chain
    registry.ts          # registerBtcProvider / factories
    config.ts            # BTC_PROVIDER env resolution
    providerHealth.ts    # Circuit breaker + health scoring
    providerMetrics.ts   # Structured metric events
```
