import test from 'node:test';
import assert from 'node:assert/strict';
import { runBacktest, DEFAULT_BACKTEST_PARAMS } from './backtester';
import type { Candle } from '../types/market';

function generateOscillatingMarket(count: number, trend = 0): Candle[] {
  const start = 1700000000000;
  const candles: Candle[] = [];
  let price = 100;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i * 0.22) * 3.8 + Math.cos(i * 0.09) * 2.2;
    const prev = price;
    price = Math.max(20, 100 + i * trend + wave);
    const high = Math.max(prev, price) + 1.2;
    const low = Math.min(prev, price) - 1.2;
    candles.push({
      time: start + i * 3600_000,
      open: prev,
      high,
      low,
      close: price,
      volume: 1500 + ((i * 37) % 1200),
    });
  }
  return candles;
}

test('runBacktest handles insufficient candles gracefully', () => {
  const short = generateOscillatingMarket(15);
  const res = runBacktest(short, DEFAULT_BACKTEST_PARAMS, '1h');
  assert.equal(res.metrics.totalTrades, 0);
  assert.equal(res.metrics.finalEquity, DEFAULT_BACKTEST_PARAMS.initialCapital);
  assert.equal(res.equityCurve.length, short.length);
});

test('runBacktest executes trades and enforces accounting invariants across strategies', () => {
  const candles = generateOscillatingMarket(240, 0.08);
  const strategies = ['quant-multifactor', 'ema-cross', 'rsi-reversion', 'bb-breakout'] as const;

  for (const strategy of strategies) {
    const res = runBacktest(candles, { ...DEFAULT_BACKTEST_PARAMS, strategy }, '1h');
    assert.ok(res.equityCurve.length > 100, `${strategy} equity curve populated`);
    assert.ok(res.metrics.maxDrawdownPct >= 0 && res.metrics.maxDrawdownPct <= 100);
    assert.ok(res.metrics.winRatePct >= 0 && res.metrics.winRatePct <= 100);
    assert.equal(
      res.metrics.winningTrades + res.metrics.losingTrades,
      res.metrics.totalTrades,
      `${strategy} win + loss equals total`
    );

    // Verify sum of net trade PnLs matches equity change within rounding tolerance
    const sumTradePnl = res.trades.reduce((s, t) => s + t.netPnl, 0);
    assert.ok(
      Math.abs(sumTradePnl - res.metrics.netPnl) < 0.05,
      `${strategy} PnL ledger reconciles: sum=${sumTradePnl.toFixed(4)} vs net=${res.metrics.netPnl.toFixed(4)}`
    );

    // Every drawdown point in curve is non-positive
    for (const pt of res.equityCurve) {
      assert.ok(pt.drawdownPct <= 0);
    }
  }
});

test('runBacktest respects allowShorts=false', () => {
  const candles = generateOscillatingMarket(220, -0.05);
  const res = runBacktest(
    candles,
    { ...DEFAULT_BACKTEST_PARAMS, strategy: 'ema-cross', allowShorts: false },
    '1h'
  );
  for (const t of res.trades) {
    assert.equal(t.direction, 'LONG');
  }
});
