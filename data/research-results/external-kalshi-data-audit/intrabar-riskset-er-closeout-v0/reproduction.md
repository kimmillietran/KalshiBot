# Reproduction — kalshi-kxbtc15m-intrabar-riskset-er-closeout-v0

Pinned input: PR #144 `market-paths.jsonl` at `9af190dbf33d5e0599c473919d2a794babc9427e`.

```bash
git show 9af190dbf33d5e0599c473919d2a794babc9427e:data/research-results/external-kalshi-data-audit/intrabar-timescale-path-char-v0/market-paths.jsonl > /tmp/paths.jsonl
python3 scripts/research/runIntrabarRisksetErCloseout.py \
  --paths-jsonl /tmp/paths.jsonl \
  --out-dir data/research-results/external-kalshi-data-audit/intrabar-riskset-er-closeout-v0
```

No RAW reconstruction. Does not modify PR #144.
